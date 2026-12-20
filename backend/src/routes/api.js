import express from 'express';
import { getAllSettings, updateSettings } from '../db/database.js';
import { normalizePhoneNumber, normalizeProfileUrl } from '../services/deduplicator.js';
import {
  getDubaiDateString,
  parseRawPastedComments,
  processCommentsBatch,
} from '../services/pipeline.js';
import {
  getSchedulerStatus,
  reloadDailyScheduler,
  timeToCronExpression,
  triggerManualScan,
} from '../scheduler/dailyJob.js';
import { launchPlaywrightLoginSession } from '../scrapers/playwrightScraper.js';

function escapeCsvCell(value) {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function detectPlatformFromUrl(url) {
  const lower = String(url || '').toLowerCase();
  if (lower.includes('facebook.com') || lower.includes('fb.com') || lower.includes('fb.watch')) {
    return 'facebook';
  }
  return 'instagram';
}

function buildLeadsFilterQuery(query) {
  const conditions = [];
  const params = [];

  if (query.mobileOnly === 'true') {
    conditions.push("contact_status = 'HAS_MOBILE'");
  }

  if (query.status && query.status !== 'ALL') {
    conditions.push('status = ?');
    params.push(query.status);
  }

  if (query.platform && query.platform !== 'ALL') {
    conditions.push('platform = ?');
    params.push(query.platform.toLowerCase());
  }

  if (query.dateRange && query.dateRange !== 'all') {
    const now = new Date();
    if (query.dateRange === 'today') {
      // Dubai local midnight boundary (UTC+4)
      const dubaiToday = getDubaiDateString(now);
      const dubaiStartUtc = new Date(`${dubaiToday}T00:00:00+04:00`).toISOString();
      conditions.push('created_at >= ?');
      params.push(dubaiStartUtc);
    } else if (query.dateRange === '7d') {
      const cutoff = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
      conditions.push('created_at >= ?');
      params.push(cutoff);
    } else if (query.dateRange === '30d') {
      const cutoff = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
      conditions.push('created_at >= ?');
      params.push(cutoff);
    }
  }

  if (query.search && query.search.trim()) {
    const term = `%${query.search.trim()}%`;
    conditions.push(
      '(clean_name LIKE ? OR mobile_number LIKE ? OR requirement LIKE ? OR raw_comment LIKE ?)'
    );
    params.push(term, term, term, term);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  return { whereClause, params };
}

export function createApiRouter(db) {
  const router = express.Router();

  // Health & config status
  router.get('/health', (_req, res) => {
    const geminiConfigured = Boolean(
      process.env.GEMINI_API_KEY &&
        process.env.GEMINI_API_KEY !== 'your_gemini_api_key_here' &&
        process.env.GEMINI_API_KEY.length > 10
    );
    const apifyConfigured = Boolean(
      process.env.APIFY_API_TOKEN &&
        process.env.APIFY_API_TOKEN !== 'your_apify_api_token_here' &&
        process.env.APIFY_API_TOKEN.length > 10
    );

    res.json({
      ok: true,
      timezone: 'Asia/Dubai',
      dubai_date: getDubaiDateString(),
      integrations: {
        gemini_configured: geminiConfigured,
        apify_configured: apifyConfigured,
      },
      scheduler: getSchedulerStatus(db),
    });
  });

  // Dashboard KPI Stats
  router.get('/stats', (_req, res) => {
    const dubaiToday = getDubaiDateString();
    const dubaiStartUtc = new Date(`${dubaiToday}T00:00:00+04:00`).toISOString();

    const totalLeads = db.prepare('SELECT COUNT(*) as c FROM leads').get().c;
    const withMobile = db
      .prepare("SELECT COUNT(*) as c FROM leads WHERE contact_status = 'HAS_MOBILE'")
      .get().c;
    const todayLeads = db
      .prepare('SELECT COUNT(*) as c FROM leads WHERE created_at >= ?')
      .get(dubaiStartUtc).c;
    const newLeads = db.prepare("SELECT COUNT(*) as c FROM leads WHERE status = 'New'").get().c;
    const contactedLeads = db
      .prepare("SELECT COUNT(*) as c FROM leads WHERE status = 'Contacted'")
      .get().c;
    const convertedLeads = db
      .prepare("SELECT COUNT(*) as c FROM leads WHERE status = 'Converted'")
      .get().c;
    const activeWatchlist = db
      .prepare('SELECT COUNT(*) as c FROM watchlist_urls WHERE active = 1')
      .get().c;
    const runAgg = db
      .prepare(
        'SELECT COALESCE(SUM(old_comments_skipped), 0) as old_skipped, COALESCE(SUM(duplicates_blocked), 0) as dupes_blocked FROM daily_runs'
      )
      .get();
    const lastRun = db
      .prepare('SELECT * FROM daily_runs ORDER BY id DESC LIMIT 1')
      .get();

    res.json({
      total_leads: totalLeads,
      leads_with_mobile: withMobile,
      today_leads: todayLeads,
      new_leads: newLeads,
      contacted_leads: contactedLeads,
      converted_leads: convertedLeads,
      active_watchlist: activeWatchlist,
      total_old_skipped: runAgg.old_skipped,
      total_duplicates_blocked: runAgg.dupes_blocked,
      last_run: lastRun || null,
      scheduler: getSchedulerStatus(db),
    });
  });

  // List leads with filters
  router.get('/leads', (req, res) => {
    const { whereClause, params } = buildLeadsFilterQuery(req.query);
    const leads = db
      .prepare(
        `SELECT * FROM leads ${whereClause} ORDER BY
          CASE WHEN status = 'New' THEN 0 WHEN status = 'Contacted' THEN 1 WHEN status = 'Converted' THEN 2 ELSE 3 END,
          datetime(last_seen_at) DESC, id DESC`
      )
      .all(...params);

    res.json({ leads, total: leads.length });
  });

  // Export Leads CSV (Excel-ready UTF-8 BOM with exact columns requested)
  router.get('/leads/export', (req, res) => {
    const { whereClause, params } = buildLeadsFilterQuery(req.query);
    const leads = db
      .prepare(`SELECT * FROM leads ${whereClause} ORDER BY datetime(created_at) DESC, id DESC`)
      .all(...params);

    const headers = [
      'Date Added',
      'Name',
      'Mobile Number',
      'Requirement',
      'Platform',
      'Profile Link',
      'Post Date',
    ];

    const rows = leads.map((lead) => [
      lead.created_at ? lead.created_at.slice(0, 10) : '',
      lead.clean_name || '',
      lead.mobile_number || '',
      lead.requirement || '',
      lead.platform === 'facebook' ? 'Facebook' : 'Instagram',
      lead.profile_url || '',
      lead.comment_timestamp ? lead.comment_timestamp.slice(0, 10) : lead.comment_age_label || '',
    ]);

    const csvContent =
      '\uFEFF' +
      [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');

    const dateTag = getDubaiDateString();
    const suffix = req.query.dateRange === 'today' ? 'todays-leads' : 'leads';

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="uae-bank-${suffix}-${dateTag}.csv"`
    );
    res.send(csvContent);
  });

  // Update a lead (status, mobile_number, requirement, notes)
  router.patch('/leads/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM leads WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ error: 'Lead not found' });
    }

    const allowedStatuses = ['New', 'Contacted', 'Converted', 'Not Interested'];
    const status =
      req.body.status && allowedStatuses.includes(req.body.status)
        ? req.body.status
        : existing.status;

    let mobileNumber = existing.mobile_number;
    let mobileSource = existing.mobile_source;
    if (req.body.mobile_number !== undefined) {
      if (!req.body.mobile_number || !String(req.body.mobile_number).trim()) {
        mobileNumber = null;
        mobileSource = null;
      } else {
        const normalized = normalizePhoneNumber(req.body.mobile_number);
        if (!normalized) {
          return res.status(400).json({ error: 'Invalid mobile number format.' });
        }
        mobileNumber = normalized;
        mobileSource = 'manual';
      }
    }

    const contactStatus = mobileNumber ? 'HAS_MOBILE' : 'DM_REQUIRED';
    const requirement =
      req.body.requirement !== undefined ? String(req.body.requirement).trim() : existing.requirement;
    const notes = req.body.notes !== undefined ? String(req.body.notes) : existing.notes;

    try {
      db.prepare(`
        UPDATE leads
        SET status = ?, mobile_number = ?, contact_status = ?, mobile_source = ?, requirement = ?, notes = ?
        WHERE id = ?
      `).run(status, mobileNumber, contactStatus, mobileSource, requirement, notes, id);

      const updated = db.prepare('SELECT * FROM leads WHERE id = ?').get(id);
      return res.json({ lead: updated });
    } catch (err) {
      return res.status(409).json({ error: `Could not update lead: ${err.message}` });
    }
  });

  // Delete a lead
  router.delete('/leads/:id', (req, res) => {
    const id = Number(req.params.id);
    const info = db.prepare('DELETE FROM leads WHERE id = ?').run(id);
    if (info.changes === 0) {
      return res.status(404).json({ error: 'Lead not found' });
    }
    res.json({ deleted: true, id });
  });

  // Watchlist CRUD
  router.get('/watchlist', (_req, res) => {
    const urls = db.prepare('SELECT * FROM watchlist_urls ORDER BY id DESC').all();
    res.json({ urls });
  });

  router.post('/watchlist', (req, res) => {
    const rawUrl = String(req.body.url || '').trim();
    if (!rawUrl) {
      return res.status(400).json({ error: 'Post/Reel/Video URL is required' });
    }
    const platform = req.body.platform || detectPlatformFromUrl(rawUrl);
    const label = String(req.body.label || '').trim();
    const now = new Date().toISOString();

    try {
      const info = db
        .prepare(`
          INSERT INTO watchlist_urls (url, platform, label, active, created_at)
          VALUES (?, ?, ?, 1, ?)
        `)
        .run(rawUrl, platform, label, now);

      const item = db
        .prepare('SELECT * FROM watchlist_urls WHERE id = ?')
        .get(info.lastInsertRowid);
      return res.status(201).json({ item });
    } catch (err) {
      return res.status(409).json({ error: 'This URL is already in your watchlist.' });
    }
  });

  router.patch('/watchlist/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM watchlist_urls WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ error: 'Watchlist URL not found' });
    }

    const active = req.body.active !== undefined ? (req.body.active ? 1 : 0) : existing.active;
    const label = req.body.label !== undefined ? String(req.body.label).trim() : existing.label;

    db.prepare('UPDATE watchlist_urls SET active = ?, label = ? WHERE id = ?').run(
      active,
      label,
      id
    );
    const updated = db.prepare('SELECT * FROM watchlist_urls WHERE id = ?').get(id);
    res.json({ item: updated });
  });

  router.delete('/watchlist/:id', (req, res) => {
    const id = Number(req.params.id);
    db.prepare('DELETE FROM watchlist_urls WHERE id = ?').run(id);
    res.json({ deleted: true, id });
  });

  // Daily Runs History
  router.get('/runs', (_req, res) => {
    const runs = db
      .prepare('SELECT * FROM daily_runs ORDER BY id DESC LIMIT 30')
      .all();
    res.json({ runs });
  });

  // Manual Trigger: "Run Today's Scan Now"
  router.post('/runs/trigger', async (req, res) => {
    try {
      const maxAgeDays = req.body?.max_age_days ? Number(req.body.max_age_days) : undefined;
      const run = await triggerManualScan(db, { maxAgeDays });
      res.json({ run });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  // Raw Comment Paste Ingestion (runs through exact 30-day filter + dedup + AI + phone extraction)
  router.post('/runs/raw-paste', async (req, res) => {
    const rawText = String(req.body.raw_text || '').trim();
    const platform = req.body.platform === 'facebook' ? 'facebook' : 'instagram';
    const postUrl = String(req.body.post_url || '').trim();
    const maxAgeDays = req.body.max_age_days ? Number(req.body.max_age_days) : undefined;

    if (!rawText) {
      return res.status(400).json({ error: 'Please paste at least one comment.' });
    }

    const parsedComments = parseRawPastedComments(rawText, { platform, postUrl });
    const startedAt = new Date().toISOString();
    const runDate = getDubaiDateString();

    const insertInfo = db
      .prepare(`
        INSERT INTO daily_runs (run_date, started_at, trigger_type, scraper_mode, status, posts_scanned)
        VALUES (?, ?, 'raw_paste', 'raw_paste', 'running', 1)
      `)
      .run(runDate, startedAt);
    const runId = insertInfo.lastInsertRowid;

    try {
      const batchStats = await processCommentsBatch(db, parsedComments, {
        maxAgeDays,
        scraperMode: 'raw_paste',
        bioEnrichmentEnabled: false,
      });

      db.prepare(`
        UPDATE daily_runs
        SET
          finished_at = ?,
          status = 'completed',
          posts_scanned = 1,
          new_comments_checked = ?,
          old_comments_skipped = ?,
          duplicates_blocked = ?,
          new_leads_added = ?,
          leads_updated = ?,
          leads_with_mobile = ?
        WHERE id = ?
      `).run(
        new Date().toISOString(),
        batchStats.new_comments_checked,
        batchStats.old_comments_skipped,
        batchStats.duplicates_blocked,
        batchStats.new_leads_added,
        batchStats.leads_updated,
        batchStats.leads_with_mobile,
        runId
      );

      const run = db.prepare('SELECT * FROM daily_runs WHERE id = ?').get(runId);
      return res.json({ run, stats: batchStats });
    } catch (err) {
      db.prepare(`
        UPDATE daily_runs SET finished_at = ?, status = 'failed', error_message = ? WHERE id = ?
      `).run(new Date().toISOString(), err.message, runId);
      return res.status(500).json({ error: err.message });
    }
  });

  // Settings GET & PUT
  router.get('/settings', (_req, res) => {
    const settings = getAllSettings(db);
    res.json({ settings, scheduler: getSchedulerStatus(db) });
  });

  router.put('/settings', (req, res) => {
    const allowedKeys = [
      'cron_time',
      'cron_expression',
      'timezone',
      'automation_enabled',
      'scraper_mode',
      'max_age_days',
      'bio_enrichment_enabled',
      'discovery_enabled',
      'discovery_keywords',
    ];

    const payload = {};
    for (const key of allowedKeys) {
      if (req.body[key] !== undefined) {
        payload[key] = String(req.body[key]);
      }
    }

    if (payload.cron_time && !req.body.cron_expression) {
      payload.cron_expression = timeToCronExpression(payload.cron_time);
    }

    const updated = updateSettings(db, payload);
    const scheduler = reloadDailyScheduler(db);
    res.json({ settings: updated, scheduler });
  });

  // Optional Playwright interactive login helper
  router.post('/playwright/launch-login', async (req, res) => {
    try {
      const startUrl =
        req.body.platform === 'facebook'
          ? 'https://www.facebook.com/'
          : 'https://www.instagram.com/';
      const info = await launchPlaywrightLoginSession(startUrl);
      res.json(info);
    } catch (err) {
      res.status(500).json({
        error: `Could not launch Playwright browser: ${err.message}. Ensure Chromium is installed (npx playwright install chromium).`,
      });
    }
  });

  return router;
}
