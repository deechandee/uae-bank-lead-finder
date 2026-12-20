import 'dotenv/config';
import { getDb } from './database.js';
import { computeCommentHash, markCommentSeen, upsertLead } from '../services/deduplicator.js';
import { getDubaiDateString } from '../services/pipeline.js';

export function seedDatabase(db = getDb()) {
  const now = new Date();
  const hoursAgo = (h) => new Date(now.getTime() - h * 60 * 60 * 1000).toISOString();
  const daysAgo = (d) => new Date(now.getTime() - d * 24 * 60 * 60 * 1000).toISOString();

  const sampleLeads = [
    {
      clean_name: 'Tariq Al Mansoori',
      raw_author_name: 'tariq_almansoori_dxb',
      platform: 'instagram',
      profile_url: 'https://www.instagram.com/tariq_almansoori_dxb/',
      mobile_number: '+971504829134',
      mobile_source: 'comment',
      requirement:
        'Has an active IFZA freezone consulting license and needs urgent help opening a UAE corporate bank account after Wio Business rejected his application.',
      raw_comment:
        'Brother I got my IFZA trade license last month and Wio rejected my corporate account twice. Need help opening Mashreq or ENBD urgently. WhatsApp me on 050 482 9134.',
      comment_age_label: '3 hours ago',
      comment_timestamp: hoursAgo(3),
      post_url: 'https://www.instagram.com/reel/DUBAI_BANKING_01/',
      intent_score: 96,
      status: 'New',
      created_at: hoursAgo(2),
      first_seen_at: hoursAgo(2),
      last_seen_at: hoursAgo(2),
    },
    {
      clean_name: 'Elena Petrova',
      raw_author_name: 'Elena Petrova',
      platform: 'facebook',
      profile_url: 'https://www.facebook.com/elena.petrova.ecommerce',
      mobile_number: '+971557392018',
      mobile_source: 'bio',
      requirement:
        'Non-resident e-commerce founder with a Meydan Free Zone LLC looking for a low/zero-balance UAE corporate bank account supporting USD and AED transfers.',
      raw_comment:
        'Can non-residents with a Meydan Free Zone e-commerce license still open a zero-balance corporate account with USD IBAN? Please share details and fees.',
      comment_age_label: '1 day ago',
      comment_timestamp: daysAgo(1),
      post_url: 'https://www.facebook.com/watch/?v=9988776655',
      intent_score: 91,
      status: 'New',
      created_at: hoursAgo(4),
      first_seen_at: hoursAgo(4),
      last_seen_at: hoursAgo(4),
    },
    {
      clean_name: 'Rohan Mehta',
      raw_author_name: 'rohan.mehta.trading',
      platform: 'instagram',
      profile_url: 'https://www.instagram.com/rohan.mehta.trading/',
      mobile_number: '+971526148820',
      mobile_source: 'comment',
      requirement:
        'Dubai Mainland LLC (General Trading) facing KYC compliance hold at Emirates NBD; seeking an alternative corporate account with FAB or ADCB.',
      raw_comment:
        'Our Dubai Mainland general trading LLC has been stuck in ENBD compliance review for 5 weeks. Looking for a faster corporate bank option like FAB or ADCB — call/WA 00971 52 614 8820.',
      comment_age_label: '4 days ago',
      comment_timestamp: daysAgo(4),
      post_url: 'https://www.instagram.com/reel/DUBAI_BANKING_01/',
      intent_score: 94,
      status: 'New',
      created_at: daysAgo(2),
      first_seen_at: daysAgo(2),
      last_seen_at: daysAgo(2),
    },
    {
      clean_name: 'Omar Hassan',
      raw_author_name: 'Omar Hassan',
      platform: 'facebook',
      profile_url: 'https://www.facebook.com/omar.hassan.logistics',
      mobile_number: '+971589204471',
      mobile_source: 'comment',
      requirement:
        'New RAKEZ logistics & freight company seeking Mashreq NeoBiz or RAKBANK corporate account setup assistance with minimal initial deposit.',
      raw_comment:
        'Just received our RAKEZ license for freight forwarding. Which bank is best right now for low minimum balance — Mashreq NeoBiz or RAKBANK? Reach me on +971 58 920 4471.',
      comment_age_label: '9 days ago',
      comment_timestamp: daysAgo(9),
      post_url: 'https://www.facebook.com/groups/dubaistartups/posts/44332211/',
      intent_score: 88,
      status: 'Contacted',
      created_at: daysAgo(6),
      first_seen_at: daysAgo(6),
      last_seen_at: daysAgo(6),
    },
  ];

  let inserted = 0;
  for (const lead of sampleLeads) {
    const res = upsertLead(db, lead);
    if (res.action === 'inserted') inserted += 1;

    const hash = computeCommentHash(
      lead.platform,
      res.lead.normalized_profile_url,
      lead.raw_comment
    );
    markCommentSeen(db, {
      commentHash: hash,
      platform: lead.platform,
      normalizedProfileUrl: res.lead.normalized_profile_url,
      postUrl: lead.post_url,
      commentTimestamp: lead.comment_timestamp,
      classification: 'BUYER_LEAD',
    });
  }

  // Seed sample Watchlist URLs if empty
  const watchCount = db.prepare('SELECT COUNT(*) as c FROM watchlist_urls').get().c;
  if (watchCount === 0) {
    const insertWatch = db.prepare(`
      INSERT OR IGNORE INTO watchlist_urls (url, platform, label, active, last_scanned_at, created_at)
      VALUES (?, ?, ?, 1, ?, ?)
    `);
    insertWatch.run(
      'https://www.instagram.com/reel/DUBAI_BANKING_01/',
      'instagram',
      'Dubai Corporate Banking Tips Reel (IG)',
      hoursAgo(2),
      daysAgo(10)
    );
    insertWatch.run(
      'https://www.facebook.com/watch/?v=9988776655',
      'facebook',
      'UAE Freezone Bank Account Q&A Video (FB)',
      hoursAgo(2),
      daysAgo(8)
    );
  }

  // Seed realistic Daily Run History if empty
  const runCount = db.prepare('SELECT COUNT(*) as c FROM daily_runs').get().c;
  if (runCount === 0) {
    const insertRun = db.prepare(`
      INSERT INTO daily_runs (
        run_date, started_at, finished_at, trigger_type, scraper_mode, status,
        posts_scanned, new_comments_checked, old_comments_skipped, duplicates_blocked,
        new_leads_added, leads_updated, leads_with_mobile
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertRun.run(
      getDubaiDateString(new Date(now.getTime() - 24 * 60 * 60 * 1000)),
      daysAgo(1),
      daysAgo(1),
      'scheduled',
      'apify',
      'completed',
      2,
      19,
      34,
      6,
      2,
      0,
      2
    );

    insertRun.run(
      getDubaiDateString(now),
      hoursAgo(2),
      hoursAgo(2),
      'scheduled',
      'apify',
      'completed',
      2,
      14,
      27,
      9,
      2,
      1,
      2
    );
  }

  return { seededLeads: inserted };
}

// Allow direct CLI execution: `npm run seed`
const isDirectRun =
  process.argv[1] &&
  (process.argv[1].endsWith('seed.js') || process.argv[1].endsWith('seed'));

if (isDirectRun) {
  const result = seedDatabase();
  console.log(`Seed complete: ${result.seededLeads} sample UAE banking leads ensured.`);
}
