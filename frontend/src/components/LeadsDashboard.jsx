import React, { useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Download,
  ExternalLink,
  MessageCircle,
  Phone,
  PhoneCall,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import { api } from '../api/client.js';

const STATUS_OPTIONS = ['New', 'Contacted', 'Converted', 'Not Interested'];

const STATUS_STYLES = {
  New: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Contacted: 'bg-blue-50 text-blue-700 border-blue-200',
  Converted: 'bg-violet-50 text-violet-700 border-violet-200',
  'Not Interested': 'bg-slate-100 text-slate-500 border-slate-200',
};

function formatDisplayPhone(e164) {
  if (!e164) return '';
  // Format UAE +971 50 123 4567 nicely
  const uaeMobile = e164.match(/^\+971(5\d)(\d{3})(\d{4})$/);
  if (uaeMobile) {
    return `+971 ${uaeMobile[1]} ${uaeMobile[2]} ${uaeMobile[3]}`;
  }
  const uaeLandline = e164.match(/^\+971([234679])(\d{3})(\d{4})$/);
  if (uaeLandline) {
    return `+971 ${uaeLandline[1]} ${uaeLandline[2]} ${uaeLandline[3]}`;
  }
  return e164;
}

function buildWhatsAppUrl(lead) {
  const digits = String(lead.mobile_number || '').replace(/\D/g, '');
  const firstName = (lead.clean_name || 'there').split(' ')[0];
  const message = `Hi ${firstName}, saw your comment regarding UAE corporate bank account opening. We assist UAE Freezone & Mainland companies with corporate account setup — happy to share your options when convenient.`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export default function LeadsDashboard({
  leads,
  stats,
  loading,
  filters,
  onFiltersChange,
  onLeadUpdated,
  onLeadDeleted,
  onNotify,
}) {
  const [copiedId, setCopiedId] = useState(null);
  const [expandedComments, setExpandedComments] = useState({});
  const [editingPhoneId, setEditingPhoneId] = useState(null);
  const [phoneDraft, setPhoneDraft] = useState('');

  const handleCopy = async (lead) => {
    if (!lead.mobile_number) return;
    try {
      await navigator.clipboard.writeText(lead.mobile_number);
      setCopiedId(lead.id);
      onNotify(`Copied ${lead.mobile_number}`, 'success');
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      onNotify('Could not copy to clipboard', 'error');
    }
  };

  const handleStatusChange = async (lead, newStatus) => {
    try {
      const { lead: updated } = await api.updateLead(lead.id, { status: newStatus });
      onLeadUpdated(updated);
      onNotify(`${lead.clean_name} marked as "${newStatus}"`, 'success');
    } catch (err) {
      onNotify(err.message, 'error');
    }
  };

  const handleSaveManualPhone = async (lead) => {
    try {
      const { lead: updated } = await api.updateLead(lead.id, { mobile_number: phoneDraft });
      onLeadUpdated(updated);
      setEditingPhoneId(null);
      setPhoneDraft('');
      onNotify(`Saved mobile number for ${lead.clean_name}`, 'success');
    } catch (err) {
      onNotify(err.message, 'error');
    }
  };

  const handleDelete = async (lead) => {
    if (!window.confirm(`Remove ${lead.clean_name} from your lead list?`)) return;
    try {
      await api.deleteLead(lead.id);
      onLeadDeleted(lead.id);
      onNotify(`Removed ${lead.clean_name}`, 'success');
    } catch (err) {
      onNotify(err.message, 'error');
    }
  };

  const toggleRawComment = (id) => {
    setExpandedComments((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const exportTodayUrl = api.getExportUrl({
    mobileOnly: filters.mobileOnly,
    dateRange: 'today',
  });

  const exportCurrentViewUrl = api.getExportUrl({
    mobileOnly: filters.mobileOnly,
    dateRange: filters.dateRange,
    status: filters.status,
    search: filters.search,
  });

  return (
    <div className="space-y-6">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Today&apos;s New Leads
            </span>
            <Sparkles className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900">{stats?.today_leads ?? 0}</span>
            <span className="text-xs text-slate-500">added today (Dubai)</span>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              With Mobile / WhatsApp
            </span>
            <PhoneCall className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-emerald-700">
              {stats?.leads_with_mobile ?? 0}
            </span>
            <span className="text-xs text-slate-500">
              of {stats?.total_leads ?? 0} buyer leads
            </span>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Awaiting Outreach
            </span>
            <UserCheck className="w-4 h-4 text-amber-600" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900">{stats?.new_leads ?? 0}</span>
            <span className="text-xs text-slate-500">
              {stats?.contacted_leads ?? 0} contacted · {stats?.converted_leads ?? 0} converted
            </span>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Noise Blocked (&gt;30d &amp; Dupes)
            </span>
            <ShieldCheck className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900">
              {(stats?.total_old_skipped ?? 0) + (stats?.total_duplicates_blocked ?? 0)}
            </span>
            <span className="text-xs text-slate-500">
              {stats?.total_old_skipped ?? 0} old · {stats?.total_duplicates_blocked ?? 0} dupes
            </span>
          </div>
        </div>
      </div>

      {/* Filter & Export Controls Bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          {/* Prominent Toggle: With Mobile Number Only vs All Buyer Leads */}
          <div className="inline-flex rounded-lg bg-slate-100 p-1 border border-slate-200 self-start">
            <button
              type="button"
              onClick={() => onFiltersChange({ ...filters, mobileOnly: true })}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-sm font-semibold transition ${
                filters.mobileOnly
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Phone className="w-4 h-4" />
              With Mobile Number Only
            </button>
            <button
              type="button"
              onClick={() => onFiltersChange({ ...filters, mobileOnly: false })}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-sm font-semibold transition ${
                !filters.mobileOnly
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Users className="w-4 h-4" />
              All Buyer Leads
            </button>
          </div>

          {/* Export Buttons */}
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={exportTodayUrl}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold shadow-sm transition"
            >
              <Download className="w-4 h-4" />
              Export Today&apos;s Leads (CSV / Excel-ready)
            </a>
            {filters.dateRange !== 'today' && (
              <a
                href={exportCurrentViewUrl}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-medium transition"
              >
                <Download className="w-4 h-4" />
                Export Filtered ({leads.length})
              </a>
            )}
          </div>
        </div>

        {/* Date Range Pills + Status Filter + Search */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-3 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: 'today', label: "Today's New Leads" },
              { id: '7d', label: 'Last 7 Days' },
              { id: '30d', label: 'Last 30 Days' },
              { id: 'all', label: 'All Fresh' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onFiltersChange({ ...filters, dateRange: item.id })}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition border ${
                  filters.dateRange === item.id
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={filters.status}
              onChange={(e) => onFiltersChange({ ...filters, status: e.target.value })}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              <option value="ALL">All Statuses</option>
              {STATUS_OPTIONS.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>

            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={filters.search}
                onChange={(e) => onFiltersChange({ ...filters, search: e.target.value })}
                placeholder="Search name, phone, Wio, IFZA..."
                className="pl-9 pr-3 py-1.5 w-64 rounded-lg border border-slate-200 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Primary Actionable Outreach Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200">
            <thead className="bg-slate-50">
              <tr>
                <th className="px-5 py-3.5 text-left text-xs font-bold uppercase tracking-wider text-slate-500 w-[21%]">
                  Name
                </th>
                <th className="px-5 py-3.5 text-left text-xs font-bold uppercase tracking-wider text-slate-500 w-[27%]">
                  Mobile / WhatsApp Number
                </th>
                <th className="px-5 py-3.5 text-left text-xs font-bold uppercase tracking-wider text-slate-500 w-[37%]">
                  Requirement
                </th>
                <th className="px-5 py-3.5 text-left text-xs font-bold uppercase tracking-wider text-slate-500 w-[15%]">
                  Status
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {loading ? (
                <tr>
                  <td colSpan={4} className="px-5 py-12 text-center text-sm text-slate-500">
                    Loading fresh UAE corporate banking leads...
                  </td>
                </tr>
              ) : leads.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-5 py-12 text-center">
                    <p className="text-sm font-semibold text-slate-700">
                      No matching leads for this filter.
                    </p>
                    <p className="text-xs text-slate-500 mt-1">
                      Try switching to &ldquo;Last 30 Days&rdquo; or &ldquo;All Buyer Leads&rdquo;, or run a
                      scan from Watchlist &amp; Daily Automation.
                    </p>
                  </td>
                </tr>
              ) : (
                leads.map((lead) => {
                  const isExpanded = Boolean(expandedComments[lead.id]);
                  const isIg = lead.platform === 'instagram';

                  return (
                    <tr
                      key={lead.id}
                      className={`hover:bg-slate-50/70 transition ${
                        lead.status === 'Not Interested' ? 'opacity-60' : ''
                      }`}
                    >
                      {/* 1. NAME + PLATFORM BADGE */}
                      <td className="px-5 py-4 align-top">
                        <div className="flex flex-col gap-1.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-semibold text-slate-900 text-sm">
                              {lead.clean_name}
                            </span>
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold tracking-wide ${
                                isIg
                                  ? 'bg-pink-50 text-pink-700 border border-pink-200'
                                  : 'bg-blue-50 text-blue-700 border border-blue-200'
                              }`}
                            >
                              {isIg ? 'IG' : 'FB'}
                            </span>
                          </div>

                          <div className="flex items-center gap-2 text-xs text-slate-500">
                            {lead.profile_url && (
                              <a
                                href={lead.profile_url}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-800 underline decoration-slate-300"
                              >
                                Profile
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                            {lead.intent_score ? (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 font-medium text-[11px]">
                                Intent {lead.intent_score}%
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </td>

                      {/* 2. MOBILE / WHATSAPP NUMBER */}
                      <td className="px-5 py-4 align-top">
                        {editingPhoneId === lead.id ? (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={phoneDraft}
                              onChange={(e) => setPhoneDraft(e.target.value)}
                              placeholder="050 123 4567"
                              className="w-36 rounded-md border border-slate-300 px-2 py-1 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-emerald-500"
                            />
                            <button
                              type="button"
                              onClick={() => handleSaveManualPhone(lead)}
                              className="px-2 py-1 rounded-md bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingPhoneId(null)}
                              className="px-2 py-1 rounded-md bg-slate-100 text-slate-600 text-xs hover:bg-slate-200"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : lead.mobile_number ? (
                          <div className="space-y-2">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-mono font-bold text-sm text-slate-900">
                                {formatDisplayPhone(lead.mobile_number)}
                              </span>
                              {lead.mobile_source && (
                                <span className="text-[10px] uppercase tracking-wider font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">
                                  via {lead.mobile_source}
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5 flex-wrap">
                              <a
                                href={buildWhatsAppUrl(lead)}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#25D366] hover:bg-[#1ebe5d] text-white text-xs font-semibold shadow-sm transition"
                              >
                                <MessageCircle className="w-3.5 h-3.5" />
                                Open WhatsApp Chat
                              </a>
                              <button
                                type="button"
                                onClick={() => handleCopy(lead)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium transition"
                                title="Copy E.164 mobile number"
                              >
                                {copiedId === lead.id ? (
                                  <>
                                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                                    Copied
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3.5 h-3.5" />
                                    Copy
                                  </>
                                )}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-2">
                            <a
                              href={lead.profile_url || '#'}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-semibold transition"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              No Public Number — Open Profile to DM
                            </a>
                            <div>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingPhoneId(lead.id);
                                  setPhoneDraft('');
                                }}
                                className="text-[11px] text-slate-500 hover:text-emerald-700 underline"
                              >
                                + Add mobile manually
                              </button>
                            </div>
                          </div>
                        )}
                      </td>

                      {/* 3. REQUIREMENT + COLLAPSIBLE RAW COMMENT & AGE */}
                      <td className="px-5 py-4 align-top">
                        <p className="text-sm text-slate-800 leading-relaxed font-medium">
                          {lead.requirement}
                        </p>

                        <div className="mt-2 flex items-center gap-3 flex-wrap text-xs text-slate-500">
                          <span className="inline-flex items-center gap-1 text-slate-500">
                            <Clock className="w-3.5 h-3.5" />
                            {lead.comment_age_label || 'Recent (<30d)'}
                          </span>

                          {lead.raw_comment && (
                            <button
                              type="button"
                              onClick={() => toggleRawComment(lead.id)}
                              className="inline-flex items-center gap-1 text-indigo-600 hover:text-indigo-800 font-medium"
                            >
                              {isExpanded ? (
                                <>
                                  Hide raw comment
                                  <ChevronUp className="w-3.5 h-3.5" />
                                </>
                              ) : (
                                <>
                                  Raw comment
                                  <ChevronDown className="w-3.5 h-3.5" />
                                </>
                              )}
                            </button>
                          )}

                          {lead.post_url && (
                            <a
                              href={lead.post_url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-slate-400 hover:text-slate-700"
                            >
                              Source post
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>

                        {isExpanded && lead.raw_comment && (
                          <div className="mt-2.5 p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600 whitespace-pre-line">
                            &ldquo;{lead.raw_comment}&rdquo;
                          </div>
                        )}
                      </td>

                      {/* 4. STATUS */}
                      <td className="px-5 py-4 align-top">
                        <div className="flex items-center gap-2">
                          <select
                            value={lead.status}
                            onChange={(e) => handleStatusChange(lead, e.target.value)}
                            className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-500 cursor-pointer ${
                              STATUS_STYLES[lead.status] || STATUS_STYLES.New
                            }`}
                          >
                            {STATUS_OPTIONS.map((st) => (
                              <option key={st} value={st} className="bg-white text-slate-900">
                                {st}
                              </option>
                            ))}
                          </select>

                          <button
                            type="button"
                            onClick={() => handleDelete(lead)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition"
                            title="Delete lead"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
