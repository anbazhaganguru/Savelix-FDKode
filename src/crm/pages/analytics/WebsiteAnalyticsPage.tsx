import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  Globe,
  ArrowLeft,
  Users,
  TrendingUp,
  Tag,
  BarChart2,
  RefreshCw,
  ShieldCheck
} from 'lucide-react';
import { Card } from '../../components/ui/Card.js';
import { Button } from '../../components/ui/Button.js';
import { Badge } from '../../components/ui/Badge.js';
import { EmptyState } from '../../components/ui/EmptyState.js';
import { PlatformAppIcon } from '../../components/analytics/PlatformAppIcon.js';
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
        setError(err.message || 'Unable to load website analytics right now.');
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
          <div className="flex items-center gap-2 mb-2">
            <Link
              to="/crm/analytics"
              className="text-xs text-savelix-purple hover:text-savelix-plum inline-flex items-center gap-1 font-bold transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Back to Analytics Hub
            </Link>
          </div>
          <div className="flex items-center gap-3">
            <PlatformAppIcon platform="website" size="sm" />
            <div>
              <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
                Website Performance
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                Consultation enquiries, completed consultations, and service demand from verified clinic records.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={selectedDays}
            onChange={(e) => handleDaysChange(Number(e.target.value))}
            aria-label="Filter website performance time window"
            className="text-xs bg-white border border-slate-300 rounded-xl px-3 py-2 font-semibold text-slate-700 hover:border-slate-400 focus:outline-none focus:ring-2 focus:ring-savelix-purple/20 cursor-pointer shadow-2xs min-h-[38px]"
          >
            <option value={7}>Last 7 Days</option>
            <option value={14}>Last 14 Days</option>
            <option value={30}>Last 30 Days</option>
            <option value={90}>Last 90 Days</option>
            <option value={0}>All Time</option>
          </select>
          <Badge variant="success" dot>Verified Clinic Data</Badge>
          <Button
            variant="outline"
            size="sm"
            onClick={() => loadData(selectedDays)}
            isLoading={isLoading}
            leftIcon={<RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />}
            className="text-xs font-semibold rounded-xl min-h-[38px]"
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
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Total Enquiries</span>
            <div className="w-9 h-9 rounded-xl bg-savelix-lavender text-savelix-plum flex items-center justify-center shadow-2xs">
              <Users className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 text-2xl sm:text-3xl font-extrabold text-slate-900 font-mono tracking-tight">
            {data ? data.total_inquiries.toLocaleString('en-IN') : isLoading ? '...' : 0}
          </div>
          <p className="text-xs text-slate-500 mt-1 font-medium">Direct website enquiries</p>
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
          <p className="text-xs text-slate-500 mt-1 font-medium">Completed consultations</p>
        </Card>

        <Card variant="elevated" hover className="border-slate-200/90">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Most Requested Service</span>
            <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shadow-2xs">
              <BarChart2 className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 text-sm font-bold text-slate-900 truncate">
            {data && data.service_distribution[0]
              ? formatServiceName(data.service_distribution[0].service)
              : '—'}
          </div>
          <p className="text-xs text-slate-500 mt-1 font-medium">
            {data && data.service_distribution[0] ? `${data.service_distribution[0].count} requests` : 'No records available'}
          </p>
        </Card>

        <Card variant="elevated" hover className="border-slate-200/90">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Primary Source</span>
            <div className="w-9 h-9 rounded-xl bg-purple-50 text-savelix-purple flex items-center justify-center shadow-2xs">
              <Tag className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 text-sm font-bold text-slate-900 capitalize truncate">
            {data && data.utm_sources[0]
              ? data.utm_sources[0].source
              : 'Direct / Organic'}
          </div>
          <p className="text-xs text-slate-500 mt-1 font-medium">
            {data && data.utm_sources[0] ? `${data.utm_sources[0].count} enquiries` : 'Awaiting source activity'}
          </p>
        </Card>
      </div>

      {/* Two Column Detailed Breakdowns */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Clinical Services Demand Distribution */}
        <Card variant="elevated" className="border-slate-200/90">
          <div className="flex items-center justify-between pb-3.5 border-b border-slate-100">
            <h3 className="text-sm font-bold text-slate-900 tracking-tight">Requested Services Breakdown</h3>
            <span className="text-[11px] text-slate-500 font-medium">Ranked by enquiries</span>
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
                      <span className="font-mono text-slate-600 font-semibold">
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
                title="No Service Enquiries Yet"
                description="Requested clinic departments (Psychiatry, Therapy, Rehabilitation) will appear here as consultation enquiries arrive."
              />
            )}
          </div>
        </Card>

        {/* Where Enquiries Come From */}
        <Card variant="elevated" className="border-slate-200/90">
          <div className="flex items-center justify-between pb-3.5 border-b border-slate-100">
            <h3 className="text-sm font-bold text-slate-900 tracking-tight">Where Enquiries Come From</h3>
            <span className="text-[11px] text-slate-500 font-medium">Website visitor sources</span>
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
                      <span className="font-mono text-slate-600 font-semibold">
                        {item.count} enquiries ({pct}%)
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
                title="No Source Records Available"
                description="Campaign and referral sources will appear automatically as new patient enquiries arrive."
              />
            )}
          </div>
        </Card>
      </div>

      {/* Daily Enquiry Summary */}
      <Card variant="elevated" className="border-slate-200/90">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3.5 border-b border-slate-100">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-900 tracking-tight">
              Daily Enquiry Summary ({selectedDays === 0 ? 'All Time' : `Last ${selectedDays} Days`})
            </h3>
            <p className="text-xs text-slate-500">Consultation requests received through the clinic website</p>
          </div>
          <span className="text-xs text-slate-500 font-mono font-medium">
            {data ? `${data.daily_volume.length} active day(s)` : ''}
          </span>
        </div>

        <div className="mt-4 overflow-x-auto">
          {data && data.daily_volume.length > 0 ? (
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 font-bold uppercase tracking-wider text-[11px] bg-slate-50/70">
                  <th className="py-3 px-3.5">Date</th>
                  <th className="py-3 px-3.5">Enquiries</th>
                  <th className="py-3 px-3.5">Relative Volume</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono">
                {data.daily_volume.map((row) => {
                  const maxDay = Math.max(...data.daily_volume.map((d) => d.count), 1);
                  const barPct = Math.round((row.count / maxDay) * 100);
                  return (
                    <tr key={row.date} className="hover:bg-slate-50/60 transition-colors">
                      <td className="py-3 px-3.5 font-bold text-slate-800 whitespace-nowrap">{row.date}</td>
                      <td className="py-3 px-3.5 text-slate-700 font-semibold whitespace-nowrap">{row.count} enquiries</td>
                      <td className="py-3 px-3.5 w-1/2 min-w-[140px]">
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
            <div className="py-10 text-center text-xs text-slate-500 bg-slate-50/70 rounded-xl border border-dashed border-slate-200">
              No consultation enquiries recorded in the selected date window.
            </div>
          )}
        </div>
      </Card>

      {/* Website Visitor Insights (Clean Admin Status) */}
      <Card variant="elevated" className="border-slate-200/90">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3.5 border-b border-slate-100">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2">
              <Globe className="w-4 h-4 text-emerald-600" />
              Website Visitor Insights
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Website visitor statistics are not available yet. Your consultation enquiries are still being tracked normally.
            </p>
          </div>
          <Badge variant="warning" dot>Visitor Tracking Not Connected</Badge>
        </div>

        <div className="mt-4">
          <div className="p-3.5 bg-amber-50/80 border border-amber-200/70 rounded-xl text-amber-950 text-xs shadow-2xs flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-amber-700 flex-shrink-0 mt-0.5" />
            <div>
              <span className="font-bold block text-xs sm:text-sm mb-0.5">Only Verified Data Is Shown</span>
              <span className="leading-relaxed">
                No estimated or placeholder visitor counts, page views, or session figures are shown until website visitor tracking is connected.
              </span>
            </div>
          </div>
        </div>
      </Card>
    </div>
  );
};

export default WebsiteAnalyticsPage;
