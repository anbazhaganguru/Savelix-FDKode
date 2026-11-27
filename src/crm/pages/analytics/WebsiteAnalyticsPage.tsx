import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  Globe,
  ArrowLeft,
  Users,
  TrendingUp,
  Tag,
  BarChart2,
  RefreshCw
} from 'lucide-react';
import { Card } from '../../components/ui/Card.js';
import { Button } from '../../components/ui/Button.js';
import { Badge } from '../../components/ui/Badge.js';
import { EmptyState } from '../../components/ui/EmptyState.js';
import { leadService, type WebsiteAnalytics } from '../../services/leadService.js';

export const WebsiteAnalyticsPage: React.FC = () => {
  const [data, setData] = useState<WebsiteAnalytics | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedDays, setSelectedDays] = useState<number>(14);

  const loadData = (days = selectedDays) => {
    setIsLoading(true);
    setError(null);
    leadService
      .fetchWebsiteAnalytics({ days })
      .then((res) => {
        setData(res);
      })
      .catch((err) => {
        setError(err.message || 'Failed to load website analytics.');
      })
      .finally(() => {
        setIsLoading(false);
      });
  };

  const handleDaysChange = (days: number) => {
    setSelectedDays(days);
    loadData(days);
  };

  useEffect(() => {
    loadData(14);
  }, []);

  const formatServiceName = (name: string) => {
    return name
      .replace(/_/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase());
  };

  return (
    <div className="space-y-6 sm:space-y-8 animate-fadeIn">
      {/* Navigation Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1.5">
            <Link
              to="/crm/analytics"
              className="text-xs text-savelix-purple hover:text-savelix-plum inline-flex items-center gap-1 font-bold transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Back to Analytics Hub
            </Link>
          </div>
          <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 flex items-center gap-2.5 tracking-tight">
            <div className="w-8 h-8 rounded-xl bg-savelix-lavender/70 flex items-center justify-center text-savelix-purple">
              <Globe className="w-4 h-4" />
            </div>
            SAVELIX Website Telemetry & Lead Attribution
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Authoritative consultation inquiries, conversion ratios, and clinical service demand directly from verified clinic records.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={selectedDays}
            onChange={(e) => handleDaysChange(Number(e.target.value))}
            className="text-xs bg-white border border-slate-300 rounded-xl px-3 py-2 font-semibold text-slate-700 hover:border-slate-400 focus:outline-none focus:ring-2 focus:ring-savelix-purple/20 cursor-pointer shadow-2xs"
          >
            <option value={7}>Last 7 Days</option>
            <option value={14}>Last 14 Days</option>
            <option value={30}>Last 30 Days</option>
            <option value={90}>Last 90 Days</option>
            <option value={0}>All Time</option>
          </select>
          <Badge variant="success" dot>Authoritative Data</Badge>
          <Button
            variant="outline"
            size="sm"
            onClick={() => loadData(selectedDays)}
            isLoading={isLoading}
            leftIcon={<RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />}
            className="text-xs font-semibold rounded-xl"
          >
            Refresh
          </Button>
        </div>
      </div>

      {/* Error Alert */}
      {error && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-2xl p-4 text-xs sm:text-sm font-medium shadow-xs">
          {error}
        </div>
      )}

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card variant="elevated" hover className="border-slate-200/90">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Total Inquiries</span>
            <div className="w-9 h-9 rounded-xl bg-savelix-lavender text-savelix-plum flex items-center justify-center shadow-2xs">
              <Users className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 text-2xl sm:text-3xl font-extrabold text-slate-900 font-mono tracking-tight">
            {data ? data.total_inquiries : isLoading ? '...' : 0}
          </div>
          <p className="text-xs text-slate-400 mt-1 font-medium">Direct website submissions</p>
        </Card>

        <Card variant="elevated" hover className="border-slate-200/90">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Conversion Rate</span>
            <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shadow-2xs">
              <TrendingUp className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 text-2xl sm:text-3xl font-extrabold text-slate-900 font-mono tracking-tight">
            {data ? `${data.conversion_rate}%` : isLoading ? '...' : '0%'}
          </div>
          <p className="text-xs text-slate-400 mt-1 font-medium">Confirmed / Completed consultations</p>
        </Card>

        <Card variant="elevated" hover className="border-slate-200/90">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Top Requested Care</span>
            <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shadow-2xs">
              <BarChart2 className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 text-sm font-bold text-slate-900 truncate">
            {data && data.service_distribution[0]
              ? formatServiceName(data.service_distribution[0].service)
              : '—'}
          </div>
          <p className="text-xs text-slate-400 mt-1 font-medium">
            {data && data.service_distribution[0] ? `${data.service_distribution[0].count} requests` : 'No data in period'}
          </p>
        </Card>

        <Card variant="elevated" hover className="border-slate-200/90">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Primary Channel</span>
            <div className="w-9 h-9 rounded-xl bg-purple-50 text-savelix-purple flex items-center justify-center shadow-2xs">
              <Tag className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 text-sm font-bold text-slate-900 capitalize truncate">
            {data && data.utm_sources[0]
              ? data.utm_sources[0].source
              : 'Direct / Organic'}
          </div>
          <p className="text-xs text-slate-400 mt-1 font-medium">
            {data && data.utm_sources[0] ? `${data.utm_sources[0].count} inbound leads` : 'Awaiting campaigns'}
          </p>
        </Card>
      </div>

      {/* Two Column Detailed Breakdowns */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Clinical Services Demand Distribution */}
        <Card variant="elevated" className="border-slate-200/90">
          <div className="flex items-center justify-between pb-3.5 border-b border-slate-100">
            <h3 className="text-sm font-bold text-slate-900 tracking-tight">Clinical Service Demand</h3>
            <span className="text-[11px] text-slate-400 font-mono font-medium">Ranked by volume</span>
          </div>

          <div className="mt-4 space-y-3">
            {data && data.service_distribution.length > 0 ? (
              data.service_distribution.map((item) => {
                const total = data.total_inquiries || 1;
                const pct = Math.round((item.count / total) * 100);
                return (
                  <div key={item.service} className="p-2.5 rounded-xl border border-slate-100 space-y-1.5 shadow-2xs">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-slate-800">
                        {formatServiceName(item.service)}
                      </span>
                      <span className="font-mono text-slate-500 font-semibold">
                        {item.count} ({pct}%)
                      </span>
                    </div>
                    <div className="w-full bg-slate-100 h-2.5 rounded-full overflow-hidden p-0.5">
                      <div
                        className="bg-gradient-to-r from-savelix-plum to-savelix-purple h-full rounded-full transition-all duration-300"
                        style={{ width: `${Math.max(4, pct)}%` }}
                      />
                    </div>
                  </div>
                );
              })
            ) : (
              <EmptyState
                icon={BarChart2}
                title="No Service Inquiries Yet"
                description="Clinical requests by department (Psychiatry, Therapy, Rehab) will show volume percentages as patient submissions arrive."
                badge="Clean Database"
              />
            )}
          </div>
        </Card>

        {/* Marketing UTM Sources & Channels */}
        <Card variant="elevated" className="border-slate-200/90">
          <div className="flex items-center justify-between pb-3.5 border-b border-slate-100">
            <h3 className="text-sm font-bold text-slate-900 tracking-tight">Acquisition Channels (UTM / Referrer)</h3>
            <span className="text-[11px] text-slate-400 font-mono font-medium">Inbound traffic origin</span>
          </div>

          <div className="mt-4 space-y-3">
            {data && data.utm_sources.length > 0 ? (
              data.utm_sources.map((item) => {
                const total = data.total_inquiries || 1;
                const pct = Math.round((item.count / total) * 100);
                return (
                  <div key={item.source} className="p-2.5 rounded-xl border border-slate-100 space-y-1.5 shadow-2xs">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-slate-800 capitalize">
                        {item.source}
                      </span>
                      <span className="font-mono text-slate-500 font-semibold">
                        {item.count} leads ({pct}%)
                      </span>
                    </div>
                    <div className="w-full bg-slate-100 h-2.5 rounded-full overflow-hidden p-0.5">
                      <div
                        className="bg-gradient-to-r from-savelix-purple to-savelix-purple-hover h-full rounded-full transition-all duration-300"
                        style={{ width: `${Math.max(4, pct)}%` }}
                      />
                    </div>
                  </div>
                );
              })
            ) : (
              <EmptyState
                icon={Tag}
                title="No Campaign Referrals Logged"
                description="Marketing campaigns with utm_source, utm_medium, and utm_campaign tags will be categorized here automatically upon intake."
                badge="UTM Ready"
              />
            )}
          </div>
        </Card>
      </div>

      {/* Daily Ingestion Intake Table */}
      <Card variant="elevated" className="border-slate-200/90">
        <div className="flex items-center justify-between pb-3.5 border-b border-slate-100">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-900 tracking-tight">
              Recent Daily Intake History ({selectedDays === 0 ? 'All Time' : `${selectedDays}-Day Window`})
            </h3>
            <p className="text-xs text-slate-400">Timestamped submissions received through public consultation forms</p>
          </div>
          <span className="text-xs text-slate-500 font-mono font-medium">
            {data ? `${data.daily_volume.length} active days` : ''}
          </span>
        </div>

        <div className="mt-4 overflow-x-auto">
          {data && data.daily_volume.length > 0 ? (
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 font-bold uppercase tracking-wider text-[11px] bg-slate-50/70">
                  <th className="py-3 px-3.5">Date</th>
                  <th className="py-3 px-3.5">Submissions</th>
                  <th className="py-3 px-3.5">Visual Distribution</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono">
                {data.daily_volume.map((row) => {
                  const maxDay = Math.max(...data.daily_volume.map((d) => d.count), 1);
                  const barPct = Math.round((row.count / maxDay) * 100);
                  return (
                    <tr key={row.date} className="hover:bg-slate-50/60 transition-colors">
                      <td className="py-3 px-3.5 font-bold text-slate-800">{row.date}</td>
                      <td className="py-3 px-3.5 text-slate-700 font-semibold">{row.count} inquiries</td>
                      <td className="py-3 px-3.5 w-1/2">
                        <div className="w-full bg-slate-100 h-2.5 rounded-full overflow-hidden p-0.5">
                          <div
                            className="bg-emerald-500 h-full rounded-full transition-all duration-300"
                            style={{ width: `${Math.max(6, barPct)}%` }}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <div className="py-10 text-center text-xs text-slate-400 bg-slate-50/70 rounded-xl border border-dashed border-slate-200">
              No daily intake records in the selected window. The database is in an authoritative clean state.
            </div>
          )}
        </div>
      </Card>

      {/* Web Traffic Analytics (GA4) Integration Status */}
      <Card variant="elevated" className="border-slate-200/90">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3.5 border-b border-slate-100">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2">
              <Globe className="w-4 h-4 text-savelix-purple" />
              Website Traffic Analytics (Google Analytics 4 / GA4)
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Distinction: First-party metrics above measure real consultation submissions. General visitor traffic requires Google Analytics 4.
            </p>
          </div>
          <Badge variant="warning" dot>Pending Authorization</Badge>
        </div>

        <div className="mt-4 space-y-4 text-xs text-slate-600 leading-relaxed">
          <div className="p-3.5 bg-amber-50/80 border border-amber-200/70 rounded-xl text-amber-900 text-xs shadow-2xs">
            <span className="font-bold block text-sm mb-0.5">Zero Synthetic Data Policy:</span>
            No estimated or synthetic visitor counts, page views, bounce rates, or average session durations are displayed. Traffic telemetry will activate only when authorized GA4 API credentials are configured.
          </div>

          <div>
            <span className="font-bold text-slate-800 block mb-2">Required Production Credentials:</span>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/80 shadow-2xs">
                <span className="font-mono font-bold text-xs text-slate-900 block">VITE_GA4_MEASUREMENT_ID</span>
                <span className="text-[11px] text-slate-500 mt-0.5 block">Website client-side tag (e.g. G-XXXXXXXXXX) for browser stream.</span>
              </div>
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/80 shadow-2xs">
                <span className="font-mono font-bold text-xs text-slate-900 block">GA4_PROPERTY_ID</span>
                <span className="text-[11px] text-slate-500 mt-0.5 block">Google Analytics 4 Property ID (e.g. properties/123456789).</span>
              </div>
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/80 shadow-2xs">
                <span className="font-mono font-bold text-xs text-slate-900 block">GOOGLE_APPLICATION_CREDENTIALS</span>
                <span className="text-[11px] text-slate-500 mt-0.5 block">GCP Service Account JSON key with Analytics Data API (v1beta) Viewer role.</span>
              </div>
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/80 shadow-2xs">
                <span className="font-mono font-bold text-xs text-slate-900 block">Google Analytics Data API</span>
                <span className="text-[11px] text-slate-500 mt-0.5 block">Server-side reporting endpoint to fetch active users, sessions, and pageviews.</span>
              </div>
            </div>
          </div>
        </div>
      </Card>
    </div>
  );
};

export default WebsiteAnalyticsPage;
