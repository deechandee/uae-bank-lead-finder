import React, { useCallback, useEffect, useState } from 'react';
import {
  Building2,
  CalendarClock,
  CheckCircle2,
  ListChecks,
  Play,
  RefreshCw,
  Settings2,
  XCircle,
} from 'lucide-react';
import { api } from './api/client.js';
import LeadsDashboard from './components/LeadsDashboard.jsx';
import WatchlistAutomation from './components/WatchlistAutomation.jsx';

export default function App() {
  const [activeTab, setActiveTab] = useState('leads');
  const [leads, setLeads] = useState([]);
  const [stats, setStats] = useState(null);
  const [settings, setSettings] = useState(null);
  const [watchlist, setWatchlist] = useState([]);
  const [runs, setRuns] = useState([]);
  const [health, setHealth] = useState(null);
  const [loadingLeads, setLoadingLeads] = useState(true);
  const [isScanning, setIsScanning] = useState(false);
  const [toast, setToast] = useState(null);

  const [filters, setFilters] = useState({
    mobileOnly: true,
    dateRange: '30d',
    status: 'ALL',
    search: '',
  });

  const showToast = useCallback((message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => {
      setToast((current) => (current?.message === message ? null : current));
    }, 4500);
  }, []);

  const fetchLeads = useCallback(async () => {
    setLoadingLeads(true);
    try {
      const data = await api.getLeads(filters);
      setLeads(data.leads || []);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoadingLeads(false);
    }
  }, [filters, showToast]);

  const fetchMetadata = useCallback(async () => {
    try {
      const [statsRes, settingsRes, watchRes, runsRes, healthRes] = await Promise.all([
        api.getStats(),
        api.getSettings(),
        api.getWatchlist(),
        api.getRuns(),
        api.getHealth(),
      ]);
      setStats(statsRes);
      setSettings(settingsRes.settings);
      setWatchlist(watchRes.urls || []);
      setRuns(runsRes.runs || []);
      setHealth(healthRes);
    } catch (err) {
      showToast(`API connection issue: ${err.message}`, 'error');
    }
  }, [showToast]);

  useEffect(() => {
    fetchLeads();
  }, [fetchLeads]);

  useEffect(() => {
    fetchMetadata();
  }, [fetchMetadata]);

  const handleTriggerScanNow = async () => {
    setIsScanning(true);
    try {
      const res = await api.triggerScanNow();
      const run = res.run;
      if (run?.status === 'failed') {
        showToast(`Scan finished with notice: ${run.error_message}`, 'error');
      } else {
        showToast(
          `Scan complete: +${run.new_leads_added} new leads (${run.leads_with_mobile} w/ mobile), ${run.old_comments_skipped} old (>30d) skipped.`,
          'success'
        );
      }
      await Promise.all([fetchLeads(), fetchMetadata()]);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setIsScanning(false);
    }
  };

  const handleLeadUpdated = (updatedLead) => {
    setLeads((prev) => prev.map((l) => (l.id === updatedLead.id ? updatedLead : l)));
    fetchMetadata();
  };

  const handleLeadDeleted = (deletedId) => {
    setLeads((prev) => prev.filter((l) => l.id !== deletedId));
    fetchMetadata();
  };

  const schedulerActive = settings?.automation_enabled === 'true';

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Top Navigation Header */}
      <header className="bg-slate-950 text-white border-b border-slate-800 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3.5 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center">
              <Building2 className="w-5 h-5 text-emerald-400" />
            </div>
            <div>
              <h1 className="text-base sm:text-lg font-bold tracking-tight text-white">
                UAE Corporate Bank Account — Daily Lead Finder
              </h1>
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400 mt-0.5">
                <span className="inline-flex items-center gap-1">
                  <CalendarClock className="w-3.5 h-3.5 text-emerald-400" />
                  {schedulerActive
                    ? `Auto-scan daily at ${settings?.cron_time || '09:00'} Asia/Dubai`
                    : 'Auto-scan paused'}
                </span>
                <span>·</span>
                <span>Strict ≤{settings?.max_age_days || '30'}d Freshness Filter</span>
                <span>·</span>
                <span
                  className={
                    health?.integrations?.gemini_configured ? 'text-emerald-400' : 'text-amber-300'
                  }
                >
                  {health?.integrations?.gemini_configured
                    ? 'Gemini 2.5 Flash Active'
                    : 'Heuristic Mode (Add GEMINI_API_KEY)'}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                fetchLeads();
                fetchMetadata();
              }}
              className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 transition"
              title="Refresh data"
            >
              <RefreshCw className="w-4 h-4" />
            </button>

            <button
              type="button"
              disabled={isScanning}
              onClick={handleTriggerScanNow}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs sm:text-sm font-bold shadow-sm transition disabled:opacity-60"
            >
              <Play className={`w-4 h-4 ${isScanning ? 'animate-pulse' : ''}`} />
              {isScanning ? 'Scanning Watchlist...' : "Run Today's Scan Now"}
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex items-center gap-1">
          <button
            type="button"
            onClick={() => setActiveTab('leads')}
            className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold border-b-2 transition ${
              activeTab === 'leads'
                ? 'border-emerald-400 text-white'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <ListChecks className="w-4 h-4" />
            Daily Actionable Leads
            {stats?.total_leads !== undefined && (
              <span className="ml-1 px-2 py-0.5 rounded-full bg-slate-800 text-emerald-300 text-[11px]">
                {stats.total_leads}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('watchlist')}
            className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold border-b-2 transition ${
              activeTab === 'watchlist'
                ? 'border-emerald-400 text-white'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Settings2 className="w-4 h-4" />
            Watchlist &amp; Daily Automation
            <span className="ml-1 px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 text-[11px]">
              {watchlist.filter((w) => w.active).length} active
            </span>
          </button>
        </div>
      </header>

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 max-w-md">
          <div
            className={`flex items-center gap-2.5 px-4 py-3 rounded-xl shadow-lg border text-xs font-semibold ${
              toast.type === 'error'
                ? 'bg-rose-50 border-rose-200 text-rose-800'
                : 'bg-slate-900 border-slate-800 text-white'
            }`}
          >
            {toast.type === 'error' ? (
              <XCircle className="w-4 h-4 text-rose-600 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            )}
            <span>{toast.message}</span>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 flex-1">
        {activeTab === 'leads' ? (
          <LeadsDashboard
            leads={leads}
            stats={stats}
            loading={loadingLeads}
            filters={filters}
            onFiltersChange={setFilters}
            onLeadUpdated={handleLeadUpdated}
            onLeadDeleted={handleLeadDeleted}
            onNotify={showToast}
          />
        ) : (
          <WatchlistAutomation
            settings={settings}
            watchlist={watchlist}
            runs={runs}
            integrations={health?.integrations}
            isScanning={isScanning}
            onSettingsSaved={(updatedSettings) => {
              setSettings(updatedSettings);
              fetchMetadata();
            }}
            onWatchlistChanged={fetchMetadata}
            onScanNow={handleTriggerScanNow}
            onRawPasteDone={() => {
              fetchLeads();
              fetchMetadata();
            }}
            onNotify={showToast}
          />
        )}
      </main>
    </div>
  );
}
