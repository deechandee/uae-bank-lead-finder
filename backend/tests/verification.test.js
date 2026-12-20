import test from 'node:test';
import assert from 'node:assert/strict';
import { createDatabase } from '../src/db/database.js';
import { evaluateCommentFreshness, isFreshComment } from '../src/utils/dateFilter.js';
import {
  normalizePhoneNumber,
  normalizeProfileUrl,
  upsertLead,
} from '../src/services/deduplicator.js';
import {
  extractPhoneFromProfilePayload,
  extractPhoneFromText,
} from '../src/services/contactExtractor.js';
import { processCommentsBatch } from '../src/services/pipeline.js';

const FIXED_NOW = new Date('2026-12-21T09:00:00+04:00');

test('1. Strict 30-day freshness filter rejects 45-day-old comments (2mo & old ISO) and accepts fresh timestamps', () => {
  // REJECT: 45-day-old ISO date, 2mo, 1mo, 5w, 5w+, 1y, 2 years
  const fortyFiveDaysAgoIso = new Date(FIXED_NOW.getTime() - 45 * 24 * 60 * 60 * 1000).toISOString();
  assert.equal(isFreshComment(fortyFiveDaysAgoIso, { maxAgeDays: 30, now: FIXED_NOW }), false);
  assert.equal(isFreshComment('2mo', { maxAgeDays: 30, now: FIXED_NOW }), false);
  assert.equal(isFreshComment('1mo', { maxAgeDays: 30, now: FIXED_NOW }), false);
  assert.equal(isFreshComment('3 months ago', { maxAgeDays: 30, now: FIXED_NOW }), false);
  assert.equal(isFreshComment('5w', { maxAgeDays: 30, now: FIXED_NOW }), false);
  assert.equal(isFreshComment('5w+', { maxAgeDays: 30, now: FIXED_NOW }), false);
  assert.equal(isFreshComment('1y', { maxAgeDays: 30, now: FIXED_NOW }), false);
  assert.equal(isFreshComment('2 years', { maxAgeDays: 30, now: FIXED_NOW }), false);

  // ACCEPT: Just now, Xm, Xh, Xd (1-29 days), 1w-4w, exact date within 30 days
  const tenDaysAgoIso = new Date(FIXED_NOW.getTime() - 10 * 24 * 60 * 60 * 1000).toISOString();
  assert.equal(isFreshComment('Just now', { maxAgeDays: 30, now: FIXED_NOW }), true);
  assert.equal(isFreshComment('15m', { maxAgeDays: 30, now: FIXED_NOW }), true);
  assert.equal(isFreshComment('6h', { maxAgeDays: 30, now: FIXED_NOW }), true);
  assert.equal(isFreshComment('29d', { maxAgeDays: 30, now: FIXED_NOW }), true);
  assert.equal(isFreshComment('1w', { maxAgeDays: 30, now: FIXED_NOW }), true);
  assert.equal(isFreshComment('4w', { maxAgeDays: 30, now: FIXED_NOW }), true);
  assert.equal(isFreshComment(tenDaysAgoIso, { maxAgeDays: 30, now: FIXED_NOW }), true);

  // Configurable 2-day fast incremental mode
  assert.equal(isFreshComment('2d', { maxAgeDays: 2, now: FIXED_NOW }), true);
  assert.equal(isFreshComment('5d', { maxAgeDays: 2, now: FIXED_NOW }), false);
  assert.equal(isFreshComment('1w', { maxAgeDays: 2, now: FIXED_NOW }), false);

  const rejectedInfo = evaluateCommentFreshness('2mo', { maxAgeDays: 30, now: FIXED_NOW });
  assert.equal(rejectedInfo.isFresh, false);
  assert.equal(rejectedInfo.reason, 'older_than_max_age_months');
});

test('2. UAE mobile numbers in comments & bios normalize strictly to E.164 (+971...)', () => {
  // Direct normalization variants
  assert.equal(normalizePhoneNumber('050 123 4567'), '+971501234567');
  assert.equal(normalizePhoneNumber('00971501234567'), '+971501234567');
  assert.equal(normalizePhoneNumber('+971-55-890-1234'), '+971558901234');
  assert.equal(normalizePhoneNumber('971 052 333 4455'), '+971523334455');
  assert.equal(normalizePhoneNumber('04 321 9876'), '+97143219876');
  assert.equal(normalizePhoneNumber('٠٥٦١١١٢٢٣٣'), '+971561112233');

  // Extraction from comment text (including spaced & spoken obfuscated numbers)
  const fromSpaced = extractPhoneFromText('Need IFZA bank account help, WA 0 5 4 - 7 7 7 - 8 8 9 9');
  assert.equal(fromSpaced.mobile_number, '+971547778899');

  const fromSpoken = extractPhoneFromText(
    'Please call me on zero five eight 444 five five 66 for Wio rejection help'
  );
  assert.equal(fromSpoken.mobile_number, '+971584445566');

  // Extraction from public profile bio / wa.me link
  const fromBioLink = extractPhoneFromProfilePayload({
    biography: 'Founder in Dubai',
    external_url: 'https://wa.me/971509998877?text=Hi',
  });
  assert.equal(fromBioLink.mobile_number, '+971509998877');
  assert.equal(fromBioLink.source, 'bio');

  const fromBioText = extractPhoneFromProfilePayload({
    biography: 'E-commerce CEO | Dubai | WhatsApp: 055 222 3344',
  });
  assert.equal(fromBioText.mobile_number, '+971552223344');
});

test('3. Multi-layer deduplication blocks duplicate lead rows by profile URL & phone, and pipeline skips >30d comments before AI', async () => {
  const db = createDatabase(':memory:');
  let aiCallCount = 0;

  const mockClassifier = async ({ author_name, comment_text }) => {
    aiCallCount += 1;
    const phone = extractPhoneFromText(comment_text).mobile_number;
    return {
      classification: 'BUYER_LEAD',
      clean_name: author_name,
      mobile_number: phone,
      requirement: `Needs banking help: ${comment_text.slice(0, 60)}`,
      intent_score: 90,
      used_ai: false,
    };
  };

  const fortyFiveDaysAgoIso = new Date(FIXED_NOW.getTime() - 45 * 24 * 60 * 60 * 1000).toISOString();

  // Verify profile URL normalization strips query strings, trailing slashes, and lowercases handles
  assert.equal(
    normalizeProfileUrl('https://www.instagram.com/Tariq_DXB/?igshid=MzRlODBiNWFlZA==', 'instagram'),
    'instagram.com/tariq_dxb'
  );

  // Batch 1: 1 old comment (45 days old), 1 old relative comment (2mo), 1 fresh comment with mobile
  const batch1 = [
    {
      author_name: 'Old ISO Lead',
      profile_url: 'https://instagram.com/old_iso_user/',
      comment_text: 'Need corporate account 050 111 2222',
      timestamp_raw: fortyFiveDaysAgoIso,
      platform: 'instagram',
    },
    {
      author_name: 'Old Relative Lead',
      profile_url: 'https://instagram.com/old_rel_user/',
      comment_text: 'Need corporate account 050 333 4444',
      timestamp_raw: '2mo',
      platform: 'instagram',
    },
    {
      author_name: 'Khalid Al Noor',
      profile_url: 'https://www.instagram.com/Khalid_AlNoor/?igshid=abc123',
      comment_text: 'Wio rejected my IFZA license, please WhatsApp 050 123 4567',
      timestamp_raw: '2d',
      platform: 'instagram',
    },
  ];

  const stats1 = await processCommentsBatch(db, batch1, {
    maxAgeDays: 30,
    now: FIXED_NOW,
    classifyFn: mockClassifier,
    bioEnrichmentEnabled: false,
  });

  // Both old comments MUST be discarded BEFORE AI call
  assert.equal(stats1.old_comments_skipped, 2);
  assert.equal(aiCallCount, 1);
  assert.equal(stats1.new_leads_added, 1);
  assert.equal(stats1.leads_with_mobile, 1);

  // Batch 2:
  // (a) Exact same comment again -> blocked by seen_comments hash WITHOUT calling AI!
  // (b) Same person commenting on a NEW post with a different tracking query param -> updates existing row, NO duplicate row!
  // (c) Different profile URL but SAME phone number (00971501234567) -> blocked by mobile_number uniqueness, merges into existing lead!
  const batch2 = [
    {
      author_name: 'Khalid Al Noor',
      profile_url: 'https://instagram.com/khalid_alnoor',
      comment_text: 'Wio rejected my IFZA license, please WhatsApp 050 123 4567',
      timestamp_raw: '2d',
      platform: 'instagram',
    },
    {
      author_name: 'Khalid Al Noor',
      profile_url: 'https://instagram.com/khalid_alnoor/?utm_source=ig_web',
      comment_text: 'Also asking if Mashreq NeoBiz accepts software consultancy.',
      timestamp_raw: '3h',
      platform: 'instagram',
    },
    {
      author_name: 'Khalid Business Page',
      profile_url: 'https://instagram.com/khalid_biz_alt/',
      comment_text: 'Same owner here, reach me on 00971501234567 for ADCB account.',
      timestamp_raw: '1h',
      platform: 'instagram',
    },
  ];

  const stats2 = await processCommentsBatch(db, batch2, {
    maxAgeDays: 30,
    now: FIXED_NOW,
    classifyFn: mockClassifier,
    bioEnrichmentEnabled: false,
  });

  // First comment skipped before AI; next 2 called AI (total AI calls = 1 + 2 = 3)
  assert.equal(aiCallCount, 3);
  assert.equal(stats2.new_leads_added, 0);
  assert.equal(stats2.leads_updated, 2);
  assert.equal(stats2.duplicates_blocked, 3);

  // Verify ONLY 1 lead row exists in SQLite `leads` table, with normalized mobile + appended context
  const allLeads = db.prepare('SELECT * FROM leads').all();
  assert.equal(allLeads.length, 1);
  assert.equal(allLeads[0].mobile_number, '+971501234567');
  assert.equal(allLeads[0].contact_status, 'HAS_MOBILE');
  assert.match(allLeads[0].requirement, /Mashreq NeoBiz/);
  assert.match(allLeads[0].requirement, /ADCB account/);

  // Verify direct upsertLead also prevents duplicate on same phone
  const directDup = upsertLead(db, {
    clean_name: 'Duplicate Attempt',
    platform: 'facebook',
    profile_url: 'https://facebook.com/dup.attempt',
    mobile_number: '050-123-4567',
    requirement: 'Follow-up inquiry for FAB',
  });
  assert.equal(directDup.action, 'updated');
  assert.equal(directDup.duplicateBlocked, true);
  assert.equal(db.prepare('SELECT COUNT(*) as c FROM leads').get().c, 1);
});
