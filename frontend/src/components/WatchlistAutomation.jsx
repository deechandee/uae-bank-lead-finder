import React, { useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  ClipboardPaste,
  Clock,
  Globe,
  Link2,
  Play,
  Plus,
  Power,
  Save,
  Search,
  ShieldAlert,
  Trash2,
  XCircle,
} from 'lucide-react';
import { api } from '../api/client.js';

const SAMPLE_RAW_PASTE = `Zaid Al Harbi | https://instagram.com/zaid_harbi_dxb/?igshid=abc123 | 1d | Need UAE corporate bank account for my Shams freezone company, Wio rejected us. WhatsApp 050 881 4422
Old Comment Guy | https://instagram.com/old_user_45d/ | 2mo | Looking for business bank account 055 111 2233
UAE Setup Agency | https://instagram.com/pro_agency_dubai/ | 3h | We offer 100% guaranteed UAE corporate bank account opening! DM us today!
Nadia Kareem | https://facebook.com/nadia.kareem.studio | 4h | Hi, I have a Dubai Mainland LLC and need help opening Mashreq NeoBiz or FAB account, please message me.`;

export default function WatchlistAutomation({
  settings,
  watchlist,
  runs,
  integrations,
  isScanning,
  onSettingsSaved,
  onWatchlistChanged,
  onScanNow,
  onRawPasteDone,
  onNotify,
}) {
  const [form, setForm] = useState({
    automation_enabled: 'true',
    cron_time: '09:00',
    timezone: 'Asia/Dubai',
    scraper_mode: 'apify',
    max_age_days: '30',
    bio_enrichment_enabled: 'true',
    discovery_enabled: 'false',
    discovery_keywords: '',
  });
  const [savingSettings, setSavingSettings] = useState(false);

  const [newUrl, setNewUrl] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [newPlatform, setNewPlatform] = useState('auto');
  const [addingUrl, setAddingUrl] = useState(false);

  const [pasteText, setPasteText] = useState('');
  const [pastePlatform, setPastePlatform] = useState('instagram');
  const [pastePostUrl, setPastePostUrl] = useState('');
  const [processingPaste, setProcessingPaste] = useState(false);
  const [lastPasteStats, setLastPasteStats] = useState(null);

  useEffect(() => {
    if (settings) {
      setForm({
        automation_enabled: settings.automation_enabled ?? 'true',
        cron_time: settings.cron_time ?? '09:00',
        timezone: settings.timezone ?? 'Asia/Dubai',
        scraper_mode: settings.scraper_mode ?? 'apify',
        max_age_days: settings.max_age_days ?? '30',
        bio_enrichment_enabled: settings.bio_enrichment_enabled ?? 'true',
        discovery_enabled: settings.discovery_enabled ?? 'false',
        discovery_keywords: settings.discovery_keywords ?? '',
      });
    }
  }, [settings]);

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const res = await api.updateSettings(form);
      onSettingsSaved(res.settings, res.scheduler);
      onNotify(
        `Automation saved (${
          res.settings.automation_enabled === 'true'
            ? `Daily ${res.settings.cron_time} Asia/Dubai`
            : 'Paused'
        })`,
        'success'
      );
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleAddWatchlist = async (e) => {
    e.preventDefault();
    if (!newUrl.trim()) return;
    setAddingUrl(true);
    try {
      const body = { url: newUrl.trim(), label: newLabel.trim() };
      if (newPlatform !== 'auto') body.platform = newPlatform;
      await api.addWatchlistUrl(body);
      setNewUrl('');
      setNewLabel('');
      onWatchlistChanged();
      onNotify('Added URL to daily watchlist', 'success');
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setAddingUrl(false);
    }
  };

  const handleToggleUrl = async (item) => {
    try {
      await api.updateWatchlistUrl(item.id, { active: !item.active });
      onWatchlistChanged();
    } catch (err) {
      onNotify(err.message, 'error');
    }
  };

  const handleDeleteUrl = async (item) => {
    try {
      await api.deleteWatchlistUrl(item.id);
      onWatchlistChanged();
      onNotify('Removed URL from watchlist', 'success');
    } catch (err) {
      onNotify(err.message, 'error');
    }
  };

  const handleRunRawPaste = async () => {
    if (!pasteText.trim()) return;
    setProcessingPaste(true);
    setLastPasteStats(null);
    try {
      const res = await api.ingestRawPaste({
        raw_text: pasteText,
        platform: pastePlatform,
        post_url: pastePostUrl,
      });
      setLastPasteStats(res.stats);
      onRawPasteDone();
      onNotify(
        `Processed paste: +${res.stats.new_leads_added} new leads, ${res.stats.old_comments_skipped} old (>30d) skipped, ${res.stats.duplicates_blocked} duplicates blocked`,
        'success'
      );
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setProcessingPaste(false);
    }
  };

  const handleLaunchPlaywrightLogin = async (platform) => {
    try {
      const res = await api.launchPlaywrightLogin(platform);
      onNotify(res.message, 'success');
    } catch (err) {
      onNotify(err.message, 'error');
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Grid: Daily Automation Settings + Watchlist Manager */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Automation Schedule & Scraper Settings */}
        <form
          onSubmit={handleSaveSettings}
          className="lg:col-span-5 bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-5"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Clock className="w-4 h-4 text-emerald-600" />
                Daily Automation Schedule
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Runs automatically in Dubai time (Asia/Dubai)
              </p>
            </div>

            <button
              type="button"
              onClick={() =>
                setForm((prev) => ({
                  ...prev,
                  automation_enabled: prev.automation_enabled === 'true' ? 'false' : 'true',
                }))
              }
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold border transition ${
                form.automation_enabled === 'true'
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-slate-100 text-slate-500 border-slate-200'
              }`}
            >
              <Power className="w-3.5 h-3.5" />
              {form.automation_enabled === 'true' ? 'AUTO ON' : 'AUTO OFF'}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Daily Run Time (Dubai)
              </label>
              <input
                type="time"
                value={form.cron_time}
                onChange={(e) => setForm({ ...form, cron_time: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Freshness Window
              </label>
              <select
                value={form.max_age_days}
                onChange={(e) => setForm({ ...form, max_age_days: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                <option value="30">Strict 30 Days (Full Scan)</option>
                <option value="2">2 Days (Fast Daily Mode)</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Scraper Mode
            </label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: 'apify', label: 'Apify Cloud' },
                { id: 'playwright', label: 'Local Playwright' },
                { id: 'raw_paste', label: 'Raw Paste' },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setForm({ ...form, scraper_mode: m.id })}
                  className={`px-2.5 py-2 rounded-lg text-xs font-semibold border transition ${
                    form.scraper_mode === m.id
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {form.scraper_mode === 'apify' && !integrations?.apify_configured && (
              <p className="mt-2 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2">
                Add <code className="font-mono">APIFY_API_TOKEN</code> in{' '}
                <code className="font-mono">backend/.env</code> to run Apify Cloud scans.
              </p>
            )}

            {form.scraper_mode === 'playwright' && (
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => handleLaunchPlaywrightLogin('instagram')}
                  className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-medium"
                >
                  Open IG Login Session
                </button>
                <button
                  type="button"
                  onClick={() => handleLaunchPlaywrightLogin('facebook')}
                  className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-medium"
                >
                  Open FB Login Session
                </button>
              </div>
            )}
          </div>

          <div className="space-y-2.5 pt-2 border-t border-slate-100">
            <label className="flex items-center justify-between cursor-pointer">
              <div>
                <span className="text-xs font-semibold text-slate-800 block">
                  Step B: Public Profile / Bio Mobile Enrichment
                </span>
                <span className="text-[11px] text-slate-500">
                  Checks public Bio &amp; wa.me links if buyer comment has no number (5s–9s delay)
                </span>
              </div>
              <input
                type="checkbox"
                checked={form.bio_enrichment_enabled === 'true'}
                onChange={(e) =>
                  setForm({ ...form, bio_enrichment_enabled: e.target.checked ? 'true' : 'false' })
                }
                className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
            </label>

            <label className="flex items-center justify-between cursor-pointer pt-2">
              <div>
                <span className="text-xs font-semibold text-slate-800 flex items-center gap-1">
                  <Search className="w-3.5 h-3.5 text-indigo-600" />
                  Daily Keyword Discovery (Optional)
                </span>
                <span className="text-[11px] text-slate-500">
                  Auto-discover new UAE banking posts via Apify hashtags
                </span>
              </div>
              <input
                type="checkbox"
                checked={form.discovery_enabled === 'true'}
                onChange={(e) =>
                  setForm({ ...form, discovery_enabled: e.target.checked ? 'true' : 'false' })
                }
                className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
            </label>

            <textarea
              rows={2}
              value={form.discovery_keywords}
              onChange={(e) => setForm({ ...form, discovery_keywords: e.target.value })}
              placeholder="UAE corporate bank account, Wio bank rejected, IFZA bank account..."
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          <div className="flex items-center justify-between pt-2">
            <button
              type="submit"
              disabled={savingSettings}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              {savingSettings ? 'Saving...' : 'Save Automation Settings'}
            </button>

            <button
              type="button"
              disabled={isScanning}
              onClick={onScanNow}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" />
              {isScanning ? 'Scanning...' : "Run Today's Scan Now"}
            </button>
          </div>
        </form>

        {/* Watchlist URLs Manager */}
        <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 p-5 shadow-sm flex flex-col">
          <div className="border-b border-slate-100 pb-3 mb-4">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Link2 className="w-4 h-4 text-emerald-600" />
              Monitored FB &amp; IG Watchlist URLs
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Add high-engagement Instagram Reels, Posts, and Facebook Videos about UAE business
              banking. Comments older than 30 days are automatically discarded.
            </p>
          </div>

          <form onSubmit={handleAddWatchlist} className="grid grid-cols-1 sm:grid-cols-12 gap-2 mb-4">
            <input
              type="url"
              required
              value={newUrl}
              onChange={(e) => setNewUrl(e.target.value)}
              placeholder="https://www.instagram.com/reel/... or https://www.facebook.com/..."
              className="sm:col-span-6 rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
            <input
              type="text"
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              placeholder="Label (optional)"
              className="sm:col-span-3 rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
            <select
              value={newPlatform}
              onChange={(e) => setNewPlatform(e.target.value)}
              className="sm:col-span-2 rounded-lg border border-slate-200 px-2 py-2 text-xs text-slate-700"
            >
              <option value="auto">Auto</option>
              <option value="instagram">IG</option>
              <option value="facebook">FB</option>
            </select>
            <button
              type="submit"
              disabled={addingUrl}
              className="sm:col-span-1 inline-flex items-center justify-center rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white py-2 transition disabled:opacity-50"
              title="Add Watchlist URL"
            >
              <Plus className="w-4 h-4" />
            </button>
          </form>

          <div className="divide-y divide-slate-100 border border-slate-100 rounded-lg overflow-hidden flex-1">
            {watchlist.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No watchlist URLs added yet. Paste a Facebook or Instagram post/reel URL above.
              </div>
            ) : (
              watchlist.map((item) => (
                <div
                  key={item.id}
                  className="p-3 flex items-center justify-between gap-3 hover:bg-slate-50"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          item.platform === 'instagram'
                            ? 'bg-pink-50 text-pink-700 border border-pink-200'
                            : 'bg-blue-50 text-blue-700 border border-blue-200'
                        }`}
                      >
                        {item.platform === 'instagram' ? 'IG' : 'FB'}
                      </span>
                      <span className="text-xs font-semibold text-slate-800 truncate">
                        {item.label || item.url}
                      </span>
                    </div>
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[11px] text-slate-500 hover:text-indigo-600 truncate block mt-0.5"
                    >
                      {item.url}
                    </a>
                    {item.last_scanned_at && (
                      <span className="text-[10px] text-slate-400">
                        Last scanned: {new Date(item.last_scanned_at).toLocaleString()}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleToggleUrl(item)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border ${
                        item.active
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-slate-100 text-slate-500 border-slate-200'
                      }`}
                    >
                      {item.active ? 'Active' : 'Paused'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteUrl(item)}
                      className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Raw Comment Paste Pipeline Tester / Ingestion */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <ClipboardPaste className="w-4 h-4 text-indigo-600" />
              Raw Paste Comment Ingestion (Instant Filter &amp; AI Test)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Format: <code className="font-mono">Name | Profile URL | Age (e.g. 2d, 2mo) | Comment text</code>{' '}
              or JSON array. Runs the exact 30-day freshness filter, deduplicator, phone extractor, and Gemini AI classifier.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setPasteText(SAMPLE_RAW_PASTE)}
            className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 underline self-start sm:self-center"
          >
            Load Sample Batch (Fresh + 2mo Old + Competitor)
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
          <select
            value={pastePlatform}
            onChange={(e) => setPastePlatform(e.target.value)}
            className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700"
          >
            <option value="instagram">Instagram Comments</option>
            <option value="facebook">Facebook Comments</option>
          </select>
          <input
            type="url"
            value={pastePostUrl}
            onChange={(e) => setPastePostUrl(e.target.value)}
            placeholder="Source post URL (optional)"
            className="sm:col-span-3 rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-800"
          />
        </div>

        <textarea
          rows={4}
          value={pasteText}
          onChange={(e) => setPasteText(e.target.value)}
          placeholder="Paste comments here..."
          className="w-full rounded-lg border border-slate-200 p-3 text-xs font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            disabled={processingPaste || !pasteText.trim()}
            onClick={handleRunRawPaste}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition disabled:opacity-50"
          >
            <Globe className="w-4 h-4" />
            {processingPaste ? 'Processing...' : 'Run 30-Day Filter, Dedup & AI Extraction'}
          </button>

          {lastPasteStats && (
            <div className="flex flex-wrap items-center gap-3 text-xs font-semibold">
              <span className="text-emerald-700">
                +{lastPasteStats.new_leads_added} New Leads ({lastPasteStats.leads_with_mobile} w/ Mobile)
              </span>
              <span className="text-amber-700">
                {lastPasteStats.old_comments_skipped} Old (&gt;30d) Skipped
              </span>
              <span className="text-slate-600">
                {lastPasteStats.duplicates_blocked} Duplicates Blocked
              </span>
              <span className="text-rose-600">
                {lastPasteStats.non_buyer_discarded} Competitors/Spam Filtered
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Daily Run History Logs */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Activity className="w-4 h-4 text-emerald-600" />
              Daily Run History &amp; Filter Audit Log
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Tracks every automated &amp; manual run, including how many old (&gt;30d) and duplicate comments were blocked.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-xs">
            <thead className="bg-slate-50 text-slate-500 uppercase tracking-wider font-bold">
              <tr>
                <th className="px-4 py-3 text-left">Run Date</th>
                <th className="px-4 py-3 text-left">Trigger / Mode</th>
                <th className="px-4 py-3 text-left">Status</th>
                <th className="px-4 py-3 text-right">Posts</th>
                <th className="px-4 py-3 text-right">Checked</th>
                <th className="px-4 py-3 text-right">Old (&gt;30d) Skipped</th>
                <th className="px-4 py-3 text-right">Dupes Blocked</th>
                <th className="px-4 py-3 text-right">New Leads</th>
                <th className="px-4 py-3 text-right">With Mobile</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {runs.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-slate-500">
                    No runs logged yet.
                  </td>
                </tr>
              ) : (
                runs.map((run) => (
                  <tr key={run.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-medium text-slate-900">
                      <div>{run.run_date}</div>
                      <div className="text-[10px] text-slate-400">
                        {new Date(run.started_at).toLocaleTimeString()}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-600 capitalize">
                      {run.trigger_type} · <span className="font-mono">{run.scraper_mode}</span>
                    </td>
                    <td className="px-4 py-3">
                      {run.status === 'completed' ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Completed
                        </span>
                      ) : run.status === 'failed' ? (
                        <span
                          className="inline-flex items-center gap-1 text-rose-600 font-semibold"
                          title={run.error_message || ''}
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          Failed
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-amber-600 font-semibold">
                          <ShieldAlert className="w-3.5 h-3.5" />
                          Running
                        </span>
                      )}
                      {run.error_message && (
                        <p className="text-[10px] text-rose-500 mt-0.5 max-w-xs truncate" title={run.error_message}>
                          {run.error_message}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-mono">{run.posts_scanned}</td>
                    <td className="px-4 py-3 text-right font-mono">{run.new_comments_checked}</td>
                    <td className="px-4 py-3 text-right font-mono font-bold text-amber-700">
                      {run.old_comments_skipped}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-bold text-indigo-700">
                      {run.duplicates_blocked}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-bold text-emerald-700">
                      +{run.new_leads_added}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-bold text-emerald-800">
                      {run.leads_with_mobile}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
