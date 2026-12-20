import cron from 'node-cron';
import { getAllSettings } from '../db/database.js';
import { executeWatchlistScan } from '../services/pipeline.js';

let scheduledTask = null;
let isScanRunning = false;

/**
 * Convert HH:MM (e.g., "09:30") into a daily cron expression ("30 9 * * *").
 */
export function timeToCronExpression(timeStr) {
  const match = String(timeStr || '09:00').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return '0 9 * * *';
  const hour = Math.min(23, Math.max(0, parseInt(match[1], 10)));
  const minute = Math.min(59, Math.max(0, parseInt(match[2], 10)));
  return `${minute} ${hour} * * *`;
}

export function startDailyScheduler(db) {
  stopDailyScheduler();

  const settings = getAllSettings(db);
  const enabled = settings.automation_enabled === 'true';
  const cronExpr = settings.cron_expression || timeToCronExpression(settings.cron_time || '09:00');
  const timezone = settings.timezone || 'Asia/Dubai';

  if (!enabled) {
    console.log('[DailyScheduler] Automation is currently paused.');
    return { active: false, cronExpression: cronExpr, timezone };
  }

  if (!cron.validate(cronExpr)) {
    console.error(`[DailyScheduler] Invalid cron expression: ${cronExpr}. Falling back to 0 9 * * *.`);
  }

  const safeExpr = cron.validate(cronExpr) ? cronExpr : '0 9 * * *';

  scheduledTask = cron.schedule(
    safeExpr,
    async () => {
      if (isScanRunning) {
        console.log('[DailyScheduler] Skipping scheduled trigger — another scan is already running.');
        return;
      }
      isScanRunning = true;
      console.log(`[DailyScheduler] Running automated daily scan (${safeExpr} ${timezone})...`);
      try {
        const result = await executeWatchlistScan(db, { triggerType: 'scheduled' });
        console.log(
          `[DailyScheduler] Completed: status=${result.status}, new_leads=${result.new_leads_added}, old_skipped=${result.old_comments_skipped}, dupes_blocked=${result.duplicates_blocked}`
        );
      } catch (err) {
        console.error('[DailyScheduler] Scan failed:', err.message);
      } finally {
        isScanRunning = false;
      }
    },
    {
      scheduled: true,
      timezone,
    }
  );

  console.log(`[DailyScheduler] Active: "${safeExpr}" (${timezone})`);
  return { active: true, cronExpression: safeExpr, timezone };
}

export function stopDailyScheduler() {
  if (scheduledTask) {
    scheduledTask.stop();
    scheduledTask = null;
  }
}

export function reloadDailyScheduler(db) {
  return startDailyScheduler(db);
}

export async function triggerManualScan(db, options = {}) {
  if (isScanRunning) {
    throw new Error('A scan is already running. Please wait for it to finish.');
  }
  isScanRunning = true;
  try {
    return await executeWatchlistScan(db, {
      triggerType: 'manual',
      maxAgeDaysOverride: options.maxAgeDays,
    });
  } finally {
    isScanRunning = false;
  }
}

export function getSchedulerStatus(db) {
  const settings = getAllSettings(db);
  return {
    automation_enabled: settings.automation_enabled === 'true',
    cron_expression: settings.cron_expression || '0 9 * * *',
    cron_time: settings.cron_time || '09:00',
    timezone: settings.timezone || 'Asia/Dubai',
    is_scan_running: isScanRunning,
  };
}
