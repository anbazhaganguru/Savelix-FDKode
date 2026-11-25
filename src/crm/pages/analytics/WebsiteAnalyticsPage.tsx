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
    <div className="space-y-6">
      {/* Navigation Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Link
              to="/crm/analytics"
              className="text-xs text-savelix-plum hover:underline inline-flex items-center gap-1 font-medium"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Back to Analytics Hub
            </Link>
          </div>
          <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <Globe className="w-5 h-5 text-savelix-purple" />
            SAVELIX Website Telemetry & Lead Attribution
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Real first-party marketing conversion intelligence directly from canonical PostgreSQL leads.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedDays}
            onChange={(e) => handleDaysChange(Number(e.target.value))}
            className="text-xs bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 font-medium text-slate-700 hover:border-slate-300 focus:outline-none focus:ring-2 focus:ring-savelix-purple/20 cursor-pointer"
          >
            <option value={7}>Last 7 Days</option>
            <option value={14}>Last 14 Days</option>
            <option value={30}>Last 30 Days</option>
            <option value={90}>Last 90 Days</option>
            <option value={0}>All Time</option>
          </select>
          <Badge variant="success">Authoritative Data</Badge>
          <Button
            variant="outline"
            size="sm"
            onClick={() => loadData(selectedDays)}
            isLoading={isLoading}
            leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
          >
            Refresh
          </Button>
        </div>
      </div>

      {/* Error Alert */}
      {error && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-lg p-3 text-xs">
          {error}
        </div>
      )}

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 uppercase">Total Inquiries</span>
            <div className="w-8 h-8 rounded-lg bg-savelix-lavender text-savelix-plum flex items-center justify-center">
              <Users className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2 text-2xl font-extrabold text-slate-900">
            {data ? data.total_inquiries : isLoading ? '...' : 0}
          </div>
          <p className="text-xs text-slate-400 mt-1">Direct website submissions</p>
        </Card>

        <Card>
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 uppercase">Conversion Rate</span>
            <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <TrendingUp className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2 text-2xl font-extrabold text-slate-900">
            {data ? `${data.conversion_rate}%` : isLoading ? '...' : '0%'}
          </div>
          <p className="text-xs text-slate-400 mt-1">Confirmed / Completed consultations</p>
        </Card>

        <Card>
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 uppercase">Top Requested Care</span>
            <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
              <BarChart2 className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2 text-sm font-bold text-slate-900 truncate">
            {data && data.service_distribution[0]
              ? formatServiceName(data.service_distribution[0].service)
              : '—'}
          </div>
          <p className="text-xs text-slate-400 mt-1">
            {data && data.service_distribution[0] ? `${data.service_distribution[0].count} requests` : 'No data'}
          </p>
        </Card>

        <Card>
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 uppercase">Primary Channel</span>
            <div className="w-8 h-8 rounded-lg bg-purple-50 text-savelix-purple flex items-center justify-center">
              <Tag className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2 text-sm font-bold text-slate-900 capitalize truncate">
            {data && data.utm_sources[0]
              ? data.utm_sources[0].source
              : 'Direct / Organic'}
          </div>
          <p className="text-xs text-slate-400 mt-1">
            {data && data.utm_sources[0] ? `${data.utm_sources[0].count} inbound leads` : 'No campaigns'}
          </p>
        </Card>
      </div>

      {/* Two Column Detailed Breakdowns */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Clinical Services Demand Distribution */}
        <Card>
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <h3 className="text-sm font-bold text-slate-900">Clinical Service Demand</h3>
            <span className="text-[11px] text-slate-400 font-mono">Ranked by volume</span>
          </div>

          <div className="mt-4 space-y-3">
            {data && data.service_distribution.length > 0 ? (
              data.service_distribution.map((item) => {
                const total = data.total_inquiries || 1;
                const pct = Math.round((item.count / total) * 100);
                return (
                  <div key={item.service} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-800">
                        {formatServiceName(item.service)}
                      </span>
                      <span className="font-mono text-slate-500">
                        {item.count} ({pct}%)
                      </span>
                    </div>
                    <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                      <div
                        className="bg-savelix-plum h-full rounded-full"
                        style={{ width: `${Math.max(4, pct)}%` }}
                      />
                    </div>
                  </div>
                );
              })
            ) : (
              <p className="text-xs text-slate-400 py-6 text-center">No service data available yet.</p>
            )}
          </div>
        </Card>

        {/* Marketing UTM Sources & Channels */}
        <Card>
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <h3 className="text-sm font-bold text-slate-900">Acquisition Channels (UTM / Referrer)</h3>
            <span className="text-[11px] text-slate-400 font-mono">Inbound traffic origin</span>
          </div>

          <div className="mt-4 space-y-3">
            {data && data.utm_sources.length > 0 ? (
              data.utm_sources.map((item) => {
                const total = data.total_inquiries || 1;
                const pct = Math.round((item.count / total) * 100);
                return (
                  <div key={item.source} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-700 capitalize">
                        {item.source}
                      </span>
                      <span className="font-mono text-slate-500">
                        {item.count} leads ({pct}%)
                      </span>
                    </div>
                    <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                      <div
                        className="bg-savelix-purple h-full rounded-full"
                        style={{ width: `${Math.max(4, pct)}%` }}
                      />
                    </div>
                  </div>
                );
              })
            ) : (
              <p className="text-xs text-slate-400 py-6 text-center">No campaign referrals logged yet.</p>
            )}
          </div>
        </Card>
      </div>

      {/* Daily Ingestion Intake Table */}
      <Card>
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Recent Daily Intake History ({selectedDays === 0 ? 'All Time' : `${selectedDays}-Day Window`})
            </h3>
            <p className="text-xs text-slate-400">Timestamped submissions received through public consultation forms</p>
          </div>
          <span className="text-xs text-slate-500 font-mono">
            {data ? `${data.daily_volume.length} active days` : ''}
          </span>
        </div>

        <div className="mt-4 overflow-x-auto">
          {data && data.daily_volume.length > 0 ? (
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 font-semibold uppercase tracking-wider">
                  <th className="py-2.5 px-3">Date</th>
                  <th className="py-2.5 px-3">Submissions</th>
                  <th className="py-2.5 px-3">Visual Distribution</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono">
                {data.daily_volume.map((row) => {
                  const maxDay = Math.max(...data.daily_volume.map((d) => d.count), 1);
                  const barPct = Math.round((row.count / maxDay) * 100);
                  return (
                    <tr key={row.date} className="hover:bg-slate-50/60">
                      <td className="py-2.5 px-3 font-semibold text-slate-800">{row.date}</td>
                      <td className="py-2.5 px-3 text-slate-700">{row.count} inquiries</td>
                      <td className="py-2.5 px-3 w-1/2">
                        <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                          <div
                            className="bg-emerald-500 h-full rounded-full"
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
            <p className="text-xs text-slate-400 py-6 text-center">No 14-day history records available.</p>
          )}
        </div>
      </Card>

      {/* Web Traffic Analytics (GA4) Integration Status */}
      <Card>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Globe className="w-4 h-4 text-slate-500" />
              Website Traffic Analytics (Google Analytics 4 / GA4)
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Distinction: First-party metrics above measure real consultation submissions. General visitor traffic requires Google Analytics 4.
            </p>
          </div>
          <Badge variant="warning">Not Connected / Pending Authorization</Badge>
        </div>

        <div className="mt-4 space-y-4 text-xs text-slate-600 leading-relaxed">
          <div className="p-3 bg-amber-50/70 border border-amber-200/60 rounded-lg text-amber-900 text-xs">
            <span className="font-semibold block">Zero Synthetic Data Policy:</span>
            No estimated or synthetic visitor counts, page views, bounce rates, or average session durations are displayed. Traffic telemetry will activate only when authorized GA4 API credentials are configured.
          </div>

          <div>
            <span className="font-semibold text-slate-800 block mb-1">Required Production Credentials:</span>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-2">
              <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                <span className="font-mono font-semibold text-[11px] text-slate-800 block">VITE_GA4_MEASUREMENT_ID</span>
                <span className="text-[11px] text-slate-500">Website client-side tag (e.g. G-XXXXXXXXXX) for browser stream.</span>
              </div>
              <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                <span className="font-mono font-semibold text-[11px] text-slate-800 block">GA4_PROPERTY_ID</span>
                <span className="text-[11px] text-slate-500">Google Analytics 4 Property ID (e.g. properties/123456789).</span>
              </div>
              <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                <span className="font-mono font-semibold text-[11px] text-slate-800 block">GOOGLE_APPLICATION_CREDENTIALS</span>
                <span className="text-[11px] text-slate-500">GCP Service Account JSON key with Analytics Data API (v1beta) Viewer role.</span>
              </div>
              <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                <span className="font-mono font-semibold text-[11px] text-slate-800 block">Google Analytics Data API</span>
                <span className="text-[11px] text-slate-500">Server-side reporting endpoint to fetch active users, sessions, and pageviews.</span>
              </div>
            </div>
          </div>
        </div>
      </Card>
    </div>
  );
};
