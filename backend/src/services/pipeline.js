import { getAllSettings } from '../db/database.js';
import { evaluateCommentFreshness } from '../utils/dateFilter.js';
import {
  computeCommentHash,
  isCommentSeen,
  markCommentSeen,
  normalizeProfileUrl,
  upsertLead,
} from './deduplicator.js';
import { classifyComment } from './aiClassifier.js';
import { enrichContactFromProfile, extractPhoneFromText } from './contactExtractor.js';
import {
  discoverPostsApify,
  fetchCommentsApify,
  fetchProfileBioApify,
} from '../scrapers/apifyScraper.js';
import {
  fetchCommentsPlaywright,
  fetchProfileBioPlaywright,
} from '../scrapers/playwrightScraper.js';

export function getDubaiDateString(date = new Date()) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dubai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(date);
}

/**
 * Core processing pipeline for any batch of scraped or pasted comments.
 * Strictly enforces:
 * 1. Freshness filter (<= maxAgeDays, default 30 days) BEFORE AI or DB lead insert
 * 2. SHA-256 seen_comments dedup BEFORE AI call
 * 3. Gemini 2.5 Flash classification + Step A phone extraction
 * 4. Step B public profile/bio mobile enrichment for BUYER_LEAD without mobile
 * 5. Multi-layer lead deduplication & upsert
 */
export async function processCommentsBatch(db, comments, options = {}) {
  const settings = getAllSettings(db);
  const maxAgeDays = Number(options.maxAgeDays ?? settings.max_age_days ?? 30);
  const scraperMode = options.scraperMode || settings.scraper_mode || 'apify';
  const bioEnrichmentEnabled =
    options.bioEnrichmentEnabled !== undefined
      ? Boolean(options.bioEnrichmentEnabled)
      : settings.bio_enrichment_enabled === 'true';

  const now = options.now instanceof Date ? options.now : new Date();
  const classifyFn = options.classifyFn || classifyComment;
  const bioEnrichFn =
    options.bioEnrichFn ||
    (async (profileUrl, platform) =>
      enrichContactFromProfile({
        profileUrl,
        platform,
        scraperMode,
        apifyFetcher: scraperMode === 'apify' ? fetchProfileBioApify : null,
        playwrightFetcher: scraperMode === 'playwright' ? fetchProfileBioPlaywright : null,
      }));

  const stats = {
    new_comments_checked: 0,
    old_comments_skipped: 0,
    duplicates_blocked: 0,
    new_leads_added: 0,
    leads_updated: 0,
    leads_with_mobile: 0,
    non_buyer_discarded: 0,
    processed_leads: [],
  };

  for (const comment of comments) {
    const platform = String(comment.platform || 'instagram').toLowerCase() === 'facebook'
      ? 'facebook'
      : 'instagram';
    const rawText = String(comment.comment_text || '').trim();
    if (!rawText) continue;

    // 1. STRICT 30-DAY (or configurable max_age_days) FRESHNESS FILTER — BEFORE AI OR DB
    const freshness = evaluateCommentFreshness(comment.timestamp_raw, { maxAgeDays, now });
    if (!freshness.isFresh) {
      stats.old_comments_skipped += 1;
      continue;
    }

    // 2. MULTI-LAYER COMMENT HASH DEDUP — SKIP ALREADY-SCANNED COMMENTS INSTANTLY
    const normalizedProfile = normalizeProfileUrl(
      comment.profile_url || comment.author_name,
      platform
    );
    const commentHash = computeCommentHash(platform, normalizedProfile, rawText);

    if (isCommentSeen(db, commentHash)) {
      stats.duplicates_blocked += 1;
      continue;
    }

    stats.new_comments_checked += 1;

    // 3. GEMINI AI CLASSIFICATION + STEP A REGEX PHONE EXTRACTION
    const stepAPhone = extractPhoneFromText(rawText);
    const aiResult = await classifyFn({
      author_name: comment.author_name,
      comment_text: rawText,
      platform,
      post_context: comment.post_context || '',
    });

    const classification = aiResult?.classification || 'IRRELEVANT';

    // Record in seen_comments immediately so it is never re-processed by Gemini
    markCommentSeen(db, {
      commentHash,
      platform,
      normalizedProfileUrl: normalizedProfile,
      postUrl: comment.post_url || null,
      commentTimestamp: freshness.parsedDate ? freshness.parsedDate.toISOString() : null,
      classification,
    });

    // Discard COMPETITOR, SPAM, IRRELEVANT completely from leads table
    if (classification !== 'BUYER_LEAD') {
      stats.non_buyer_discarded += 1;
      continue;
    }

    let finalMobile = aiResult.mobile_number || stepAPhone.mobile_number || null;
    let mobileSource = finalMobile ? 'comment' : null;

    // 4. STEP B: PUBLIC PROFILE / BIO ENRICHMENT IF NO PHONE IN COMMENT
    if (!finalMobile && bioEnrichmentEnabled && comment.profile_url) {
      const bioResult = await bioEnrichFn(comment.profile_url, platform);
      if (bioResult?.mobile_number) {
        finalMobile = bioResult.mobile_number;
        mobileSource = bioResult.mobile_source || 'bio';
      }
    }

    // 5. UPSERT INTO LEADS TABLE WITHOUT DUPLICATES
    const upsertResult = upsertLead(db, {
      clean_name: aiResult.clean_name || comment.author_name || 'Unknown Lead',
      raw_author_name: comment.author_name || null,
      platform,
      profile_url: comment.profile_url || (normalizedProfile ? `https://${normalizedProfile}` : null),
      normalized_profile_url: normalizedProfile,
      mobile_number: finalMobile,
      mobile_source: mobileSource,
      requirement: aiResult.requirement || rawText.slice(0, 180),
      raw_comment: rawText,
      comment_age_label: freshness.ageLabel,
      comment_timestamp: freshness.parsedDate ? freshness.parsedDate.toISOString() : now.toISOString(),
      post_url: comment.post_url || null,
      intent_score: aiResult.intent_score || 75,
    });

    if (upsertResult.action === 'inserted') {
      stats.new_leads_added += 1;
      if (upsertResult.lead.mobile_number) {
        stats.leads_with_mobile += 1;
      }
    } else if (upsertResult.action === 'updated') {
      stats.leads_updated += 1;
      stats.duplicates_blocked += 1;
    }

    stats.processed_leads.push(upsertResult.lead);
  }

  return stats;
}

/**
 * Execute a full daily scan across all active watchlist URLs (+ optional discovery),
 * logging detailed metrics to the `daily_runs` table.
 */
export async function executeWatchlistScan(db, { triggerType = 'manual', maxAgeDaysOverride } = {}) {
  const settings = getAllSettings(db);
  const scraperMode = settings.scraper_mode || 'apify';
  const maxAgeDays = Number(maxAgeDaysOverride ?? settings.max_age_days ?? 30);
  const startedAt = new Date().toISOString();
  const runDate = getDubaiDateString();

  const runInsert = db
    .prepare(`
      INSERT INTO daily_runs (run_date, started_at, trigger_type, scraper_mode, status)
      VALUES (?, ?, ?, ?, 'running')
    `)
    .run(runDate, startedAt, triggerType, scraperMode);
  const runId = runInsert.lastInsertRowid;

  const totals = {
    posts_scanned: 0,
    new_comments_checked: 0,
    old_comments_skipped: 0,
    duplicates_blocked: 0,
    new_leads_added: 0,
    leads_updated: 0,
    leads_with_mobile: 0,
  };

  const errors = [];

  try {
    if (scraperMode === 'raw_paste') {
      throw new Error(
        'Scraper Mode is set to Raw Paste. Use the "Raw Comment Paste" tab to ingest comments, or switch Scraper Mode to Apify Cloud / Local Playwright for automated watchlist scans.'
      );
    }

    let targets = db
      .prepare('SELECT * FROM watchlist_urls WHERE active = 1 ORDER BY id DESC')
      .all();

    // Optional Daily Keyword Discovery
    if (settings.discovery_enabled === 'true' && scraperMode === 'apify') {
      try {
        const discovered = await discoverPostsApify(settings.discovery_keywords, 3);
        const insertWatch = db.prepare(`
          INSERT OR IGNORE INTO watchlist_urls (url, platform, label, active, created_at)
          VALUES (?, ?, ?, 1, ?)
        `);
        const nowIso = new Date().toISOString();
        for (const item of discovered) {
          insertWatch.run(item.url, item.platform, item.label, nowIso);
        }
        targets = db
          .prepare('SELECT * FROM watchlist_urls WHERE active = 1 ORDER BY id DESC')
          .all();
      } catch (discErr) {
        errors.push(`Discovery warning: ${discErr.message}`);
      }
    }

    if (targets.length === 0) {
      throw new Error('No active Watchlist URLs found. Add at least one FB or IG post/reel URL.');
    }

    for (const target of targets) {
      try {
        const rawComments =
          scraperMode === 'playwright'
            ? await fetchCommentsPlaywright(target.url, target.platform)
            : await fetchCommentsApify(target.url, target.platform);

        totals.posts_scanned += 1;

        const batchStats = await processCommentsBatch(db, rawComments, {
          maxAgeDays,
          scraperMode,
        });

        totals.new_comments_checked += batchStats.new_comments_checked;
        totals.old_comments_skipped += batchStats.old_comments_skipped;
        totals.duplicates_blocked += batchStats.duplicates_blocked;
        totals.new_leads_added += batchStats.new_leads_added;
        totals.leads_updated += batchStats.leads_updated;
        totals.leads_with_mobile += batchStats.leads_with_mobile;

        db.prepare('UPDATE watchlist_urls SET last_scanned_at = ? WHERE id = ?').run(
          new Date().toISOString(),
          target.id
        );
      } catch (postErr) {
        errors.push(`[${target.url}]: ${postErr.message}`);
      }
    }

    const finalStatus =
      totals.posts_scanned === 0 && errors.length > 0 ? 'failed' : 'completed';

    db.prepare(`
      UPDATE daily_runs
      SET
        finished_at = ?,
        status = ?,
        posts_scanned = ?,
        new_comments_checked = ?,
        old_comments_skipped = ?,
        duplicates_blocked = ?,
        new_leads_added = ?,
        leads_updated = ?,
        leads_with_mobile = ?,
        error_message = ?
      WHERE id = ?
    `).run(
      new Date().toISOString(),
      finalStatus,
      totals.posts_scanned,
      totals.new_comments_checked,
      totals.old_comments_skipped,
      totals.duplicates_blocked,
      totals.new_leads_added,
      totals.leads_updated,
      totals.leads_with_mobile,
      errors.length > 0 ? errors.join(' | ') : null,
      runId
    );

    return db.prepare('SELECT * FROM daily_runs WHERE id = ?').get(runId);
  } catch (err) {
    db.prepare(`
      UPDATE daily_runs
      SET finished_at = ?, status = 'failed', error_message = ?
      WHERE id = ?
    `).run(new Date().toISOString(), err.message, runId);

    return db.prepare('SELECT * FROM daily_runs WHERE id = ?').get(runId);
  }
}

/**
 * Parse pasted comments from the UI ("Raw Paste" mode).
 * Supports:
 * 1. JSON array of comment objects
 * 2. Pipe-delimited lines: `Author Name | Profile URL or @handle | Age/Date (e.g. 2d) | Comment text`
 * 3. Plain lines (auto-parsed cleanly with default timestamp "Just now")
 */
export function parseRawPastedComments(rawText, { platform = 'instagram', postUrl = '' } = {}) {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) return [];

  // Attempt JSON array parse first
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed.map((item) => ({
          author_name: item.author_name || item.name || item.username || 'Pasted Lead',
          profile_url: item.profile_url || item.profileUrl || item.username || '',
          comment_text: item.comment_text || item.text || item.comment || '',
          timestamp_raw: item.timestamp_raw || item.timestamp || item.date || 'Just now',
          post_url: item.post_url || postUrl,
          platform: item.platform || platform,
        }));
      }
    } catch {
      // Fall through to line parser
    }
  }

  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  return lines.map((line, idx) => {
    if (line.includes('|')) {
      const parts = line.split('|').map((p) => p.trim());
      if (parts.length >= 4) {
        return {
          author_name: parts[0],
          profile_url: parts[1],
          timestamp_raw: parts[2],
          comment_text: parts.slice(3).join(' | '),
          post_url: postUrl,
          platform,
        };
      }
      if (parts.length === 3) {
        return {
          author_name: parts[0],
          profile_url: parts[0],
          timestamp_raw: parts[1],
          comment_text: parts[2],
          post_url: postUrl,
          platform,
        };
      }
      if (parts.length === 2) {
        return {
          author_name: parts[0],
          profile_url: parts[0],
          timestamp_raw: 'Just now',
          comment_text: parts[1],
          post_url: postUrl,
          platform,
        };
      }
    }

    // Fallback: single raw comment line
    return {
      author_name: `Prospect ${idx + 1}`,
      profile_url: '',
      timestamp_raw: 'Just now',
      comment_text: line,
      post_url: postUrl,
      platform,
    };
  });
}
