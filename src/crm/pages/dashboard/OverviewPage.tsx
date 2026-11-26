import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  UserPlus,
  Clock,
  CheckCircle2,
  XCircle,
  ArrowRight,
  ShieldCheck,
  TrendingUp,
  BarChart3,
  AlertCircle,
  RefreshCw,
  Globe,
  Camera,
  Share2,
  MessageCircle,
  Search,
  Users,
  Compass,
  HelpCircle,
  Calendar,
  FileText,
  Layers,
  Filter,
  Info
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.js';
import { Card } from '../../components/ui/Card.js';
import { Button } from '../../components/ui/Button.js';
import { RoleBadge } from '../../components/ui/Badge.js';
import { leadService, type DashboardMetrics } from '../../services/leadService.js';

interface SourceConfig {
  label: string;
  color: string;
  barColor: string;
  textColor: string;
  bgColor: string;
  icon: React.ElementType;
  description: string;
}

const SOURCE_CONFIGS: Record<string, SourceConfig> = {
  website: {
    label: 'Website Direct',
    color: '#8065A8',
    barColor: 'bg-[#8065A8]',
    textColor: 'text-savelix-purple',
    bgColor: 'bg-savelix-lavender/50',
    icon: Globe,
    description: 'Inbound visitors arriving directly via website domain'
  },
  instagram: {
    label: 'Instagram',
    color: '#E1306C',
    barColor: 'bg-[#E1306C]',
    textColor: 'text-[#E1306C]',
    bgColor: 'bg-pink-50',
    icon: Camera,
    description: 'Campaign ads and bio links from Instagram'
  },
  facebook: {
    label: 'Facebook',
    color: '#1877F2',
    barColor: 'bg-[#1877F2]',
    textColor: 'text-[#1877F2]',
    bgColor: 'bg-blue-50',
    icon: Share2,
    description: 'Meta lead ads, posts, and campaign shares'
  },
  whatsapp: {
    label: 'WhatsApp',
    color: '#25D366',
    barColor: 'bg-[#25D366]',
    textColor: 'text-[#25D366]',
    bgColor: 'bg-emerald-50',
    icon: MessageCircle,
    description: 'Direct messaging and click-to-chat campaigns'
  },
  google: {
    label: 'Google Ads / Search',
    color: '#4285F4',
    barColor: 'bg-[#4285F4]',
    textColor: 'text-[#4285F4]',
    bgColor: 'bg-sky-50',
    icon: Search,
    description: 'Google Ads CPC and organic search results'
  },
  referral: {
    label: 'Referral',
    color: '#F59E0B',
    barColor: 'bg-amber-500',
    textColor: 'text-amber-600',
    bgColor: 'bg-amber-50',
    icon: Users,
    description: 'Partner clinics, physician referrals, and word-of-mouth'
  },
  direct: {
    label: 'Direct Navigation',
    color: '#64748B',
    barColor: 'bg-slate-500',
    textColor: 'text-slate-600',
    bgColor: 'bg-slate-100',
    icon: Compass,
    description: 'Untagged direct URL visits and bookmarks'
  },
  other: {
    label: 'Other Channels',
    color: '#94A3B8',
    barColor: 'bg-slate-400',
    textColor: 'text-slate-500',
    bgColor: 'bg-slate-100',
    icon: HelpCircle,
    description: 'Custom offline campaigns or unclassified traffic'
  }
};

const ENTRY_POINT_CONFIGS: Record<string, { label: string; icon: React.ElementType; color: string; bgColor: string; description: string }> = {
  booking_modal: {
    label: 'Booking Modal',
    icon: Calendar,
    color: 'text-savelix-purple',
    bgColor: 'bg-savelix-lavender/50',
    description: 'Quick appointment modal from header or hero CTA'
  },
  contact_page: {
    label: 'Contact Page',
    icon: FileText,
    color: 'text-blue-600',
    bgColor: 'bg-blue-50',
    description: 'Comprehensive consultation inquiry form on /contact'
  },
  website_form: {
    label: 'Website Inline Form',
    icon: Layers,
    color: 'text-teal-600',
    bgColor: 'bg-teal-50',
    description: 'Embedded inline consultation form within pages'
  },
  other: {
    label: 'Other / API Intake',
    icon: Compass,
    color: 'text-slate-600',
    bgColor: 'bg-slate-100',
    description: 'External API integration or manual intake'
  }
};

const DATE_RANGES = [
  { label: 'All Time', value: undefined },
  { label: 'Last 30 Days', value: 30 },
  { label: 'Last 14 Days', value: 14 },
  { label: 'Last 7 Days', value: 7 },
] as const;

export const OverviewPage: React.FC = () => {
  const { user } = useAuth();
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedDays, setSelectedDays] = useState<number | undefined>(undefined);
  const [reloadTrigger, setReloadTrigger] = useState(0);

  const handleRetry = () => {
    setIsLoading(true);
    setReloadTrigger((prev) => prev + 1);
  };

  const handleSelectDays = (days: number | undefined) => {
    setIsLoading(true);
    setSelectedDays(days);
  };

  useEffect(() => {
    let isCancelled = false;

    leadService
      .fetchDashboardMetrics(selectedDays !== undefined ? { days: selectedDays } : undefined)
      .then((data) => {
        if (!isCancelled) {
          setMetrics(data);
          setError(null);
        }
      })
      .catch((err) => {
        if (!isCancelled) {
          console.error('Failed to load dashboard metrics', err);
          const isPreview = typeof import.meta !== 'undefined' && import.meta.env?.VITE_PREVIEW_MODE === 'true';
          setError(
            isPreview
              ? 'Static Preview: Backend API and PostgreSQL database are not connected on GitHub Pages.'
              : 'Unable to load live dashboard metrics from the API. Please ensure the backend service is reachable.'
          );
        }
      })
      .finally(() => {
        if (!isCancelled) {
          setIsLoading(false);
        }
      });

    return () => {
      isCancelled = true;
    };
  }, [selectedDays, reloadTrigger]);

  const pipelineCards = [
    {
      title: 'New Ingestion',
      value: metrics ? String(metrics.pipeline.new_count) : isLoading ? '...' : '0',
      label: 'Awaiting Coordinator Triage',
      icon: UserPlus,
      color: 'text-savelix-purple bg-savelix-lavender/60',
      badge: 'Immediate Action',
      badgeClass: 'bg-purple-100 text-purple-800',
      to: '/crm/leads?status=new'
    },
    {
      title: 'Scheduled Follow-ups',
      value: metrics ? String(metrics.pipeline.follow_up_count) : isLoading ? '...' : '0',
      label: 'Pending Patient Callback',
      icon: Clock,
      color: 'text-amber-600 bg-amber-50',
      badge: 'In Progress',
      badgeClass: 'bg-amber-100 text-amber-800',
      to: '/crm/leads?status=follow_up'
    },
    {
      title: 'Converted Patients',
      value: metrics ? String(metrics.pipeline.converted_count) : isLoading ? '...' : '0',
      label: 'Confirmed Appointments',
      icon: CheckCircle2,
      color: 'text-emerald-600 bg-emerald-50',
      badge: 'Converted',
      badgeClass: 'bg-emerald-100 text-emerald-800',
      to: '/crm/leads?status=converted'
    },
    {
      title: 'Rejected / Ineligible',
      value: metrics ? String(metrics.pipeline.rejected_count) : isLoading ? '...' : '0',
      label: 'Disqualified / Unreachable',
      icon: XCircle,
      color: 'text-rose-600 bg-rose-50',
      badge: 'Archived',
      badgeClass: 'bg-rose-100 text-rose-800',
      to: '/crm/leads?status=rejected'
    }
  ];

  const totalPeriodLeads = metrics?.total_in_period ?? metrics?.pipeline.total_active_leads ?? 0;

  return (
    <div className="space-y-6">
      {/* Welcome Hero Banner */}
      <div className="bg-gradient-to-r from-savelix-plum to-savelix-purple-hover rounded-2xl p-6 sm:p-8 text-white shadow-md relative overflow-hidden">
        <div className="relative z-10 max-w-2xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/15 backdrop-blur-xs text-xs font-medium text-white mb-3">
            <span>SAVELIX Healthcare CRM</span>
            <span>•</span>
            <span>Canonical Single Source of Truth</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
            Welcome, {user?.full_name || 'Clinical Coordinator'}
          </h1>
          <p className="mt-2 text-sm text-savelix-lavender/90 leading-relaxed">
            Centralized intake and clinical triage console. Manage inbound website inquiries, review attribution channels, and monitor patient conversion pipelines securely.
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <Link to="/crm/leads">
              <Button
                variant="outline"
                size="md"
                className="bg-white text-savelix-plum hover:bg-slate-100 border-transparent font-semibold"
                rightIcon={<ArrowRight className="w-4 h-4" />}
              >
                Access Leads Queue
              </Button>
            </Link>
            <div className="flex items-center gap-2 text-xs text-white/80 bg-black/20 px-3 py-2 rounded-lg">
              <span>Signed in as:</span>
              <span className="font-semibold">{user?.email}</span>
              {user && <RoleBadge role={user.role} />}
            </div>
          </div>
        </div>
      </div>

      {/* Error Alert Banner */}
      {error && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl p-4 flex items-center justify-between gap-3 text-sm">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-5 h-5 text-rose-600 flex-shrink-0" />
            <span>{error}</span>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={handleRetry}
            className="border-rose-300 text-rose-700 hover:bg-rose-100 flex-shrink-0"
            leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
          >
            Retry
          </Button>
        </div>
      )}

      {/* Core Lead Pipeline Summary Cards (New, Follow Up, Converted, Rejected) */}
      <div>
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-base font-bold text-slate-900">Patient Pipeline Overview</h3>
            <p className="text-xs text-slate-500">Live counts from authoritative PostgreSQL database</p>
          </div>
          <span className="text-xs font-medium text-slate-500 bg-slate-100 px-3 py-1 rounded-full">
            Total Active Leads: {metrics ? metrics.pipeline.total_active_leads : '...'}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {pipelineCards.map((card) => {
            const Icon = card.icon;
            return (
              <Link key={card.title} to={card.to} className="group block focus:outline-none">
                <Card className="hover:border-savelix-purple/50 hover:shadow-md transition-all duration-150 h-full">
                  <div className="flex items-center justify-between">
                    <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${card.color}`}>
                      <Icon className="w-5 h-5" />
                    </div>
                    <span className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${card.badgeClass}`}>
                      {card.badge}
                    </span>
                  </div>
                  <div className="mt-4">
                    <h4 className="text-sm font-semibold text-slate-700 group-hover:text-savelix-plum transition-colors">
                      {card.title}
                    </h4>
                    <div className="mt-1 flex items-baseline gap-2">
                      <span className="text-2xl font-extrabold text-slate-900">{card.value}</span>
                      <span className="text-xs text-slate-400">leads</span>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">{card.label}</p>
                  </div>
                </Card>
              </Link>
            );
          })}
        </div>
      </div>

      {/* Lead Sources & Acquisition Channels Section */}
      <Card className="border border-slate-200/80 shadow-sm">
        {/* Header with Title and Date Range Filters */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-slate-100">
          <div>
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-savelix-lavender/60 flex items-center justify-center text-savelix-purple">
                <BarChart3 className="w-4 h-4" />
              </div>
              <h3 className="text-base font-bold text-slate-900">Lead Sources & Entry Point Attribution</h3>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Multi-channel acquisition tracking and conversion entry point distribution from PostgreSQL.
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg">
              <Filter className="w-3.5 h-3.5 text-slate-400 ml-1.5 mr-0.5" />
              {DATE_RANGES.map((range) => {
                const isActive = selectedDays === range.value;
                return (
                  <button
                    key={range.label}
                    onClick={() => handleSelectDays(range.value)}
                    className={`px-3 py-1 text-xs font-semibold rounded-md transition-all ${
                      isActive
                        ? 'bg-white text-savelix-plum shadow-xs'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                    }`}
                  >
                    {range.label}
                  </button>
                );
              })}
            </div>

            <span className="text-xs font-medium text-savelix-plum bg-savelix-lavender/40 px-3 py-1.5 rounded-lg border border-savelix-purple/20">
              Period Volume: <strong>{totalPeriodLeads}</strong> leads
            </span>
          </div>
        </div>

        {/* Breakdown Grid: Sources (Left) and Entry Points (Right) */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 mt-6">
          {/* Column 1: Acquisition Sources */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-1.5">
                <span className="text-sm font-bold text-slate-800">Acquisition Source</span>
                <span className="text-[11px] text-slate-400 font-normal">(Where traffic came from)</span>
              </div>
              <span className="text-xs text-slate-500">Distribution</span>
            </div>

            {isLoading ? (
              <div className="py-12 text-center text-xs text-slate-400">
                <RefreshCw className="w-5 h-5 animate-spin mx-auto text-savelix-purple/60 mb-2" />
                Loading acquisition source attribution...
              </div>
            ) : metrics && metrics.source_breakdown.length > 0 ? (
              <div className="space-y-3.5">
                {metrics.source_breakdown.map((item) => {
                  const config = SOURCE_CONFIGS[item.source] || {
                    label: item.source.replace(/_/g, ' '),
                    color: '#94A3B8',
                    barColor: 'bg-slate-400',
                    textColor: 'text-slate-600',
                    bgColor: 'bg-slate-100',
                    icon: HelpCircle,
                    description: 'Attributed acquisition channel'
                  };
                  const Icon = config.icon;
                  const pct = item.percentage ?? Math.round((item.count / (totalPeriodLeads || 1)) * 100);

                  return (
                    <div
                      key={item.source}
                      className="group p-2.5 rounded-xl border border-slate-100 hover:border-slate-200 hover:bg-slate-50/60 transition-all"
                      title={`${config.label}: ${item.count} leads (${pct}%) — ${config.description}`}
                    >
                      <div className="flex items-center justify-between text-xs mb-1.5">
                        <div className="flex items-center gap-2">
                          <div className={`w-6 h-6 rounded-md flex items-center justify-center ${config.bgColor} ${config.textColor}`}>
                            <Icon className="w-3.5 h-3.5" />
                          </div>
                          <div>
                            <span className="font-bold text-slate-800 capitalize">{config.label}</span>
                            <span className="text-[10px] text-slate-400 ml-1.5 hidden sm:inline">
                              • {config.description}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-extrabold text-slate-900 font-mono">{item.count}</span>
                          <span className="text-[11px] text-slate-500 font-medium bg-slate-100 px-2 py-0.5 rounded-md">
                            {pct}%
                          </span>
                        </div>
                      </div>
                      <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${config.barColor}`}
                          style={{ width: `${Math.max(4, pct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="py-10 text-center text-xs text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-200">
                No acquisition source records recorded for this period.
              </div>
            )}
          </div>

          {/* Column 2: Entry Points */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-1.5">
                <span className="text-sm font-bold text-slate-800">Entry Point Touchpoint</span>
                <span className="text-[11px] text-slate-400 font-normal">(Where form was submitted)</span>
              </div>
              <span className="text-xs text-slate-500">Distribution</span>
            </div>

            {isLoading ? (
              <div className="py-12 text-center text-xs text-slate-400">
                <RefreshCw className="w-5 h-5 animate-spin mx-auto text-savelix-purple/60 mb-2" />
                Loading entry point breakdown...
              </div>
            ) : metrics && metrics.entry_point_breakdown && metrics.entry_point_breakdown.length > 0 ? (
              <div className="space-y-3.5">
                {metrics.entry_point_breakdown.map((item) => {
                  const config = ENTRY_POINT_CONFIGS[item.entry_point] || {
                    label: item.entry_point.replace(/_/g, ' '),
                    icon: Layers,
                    color: 'text-slate-600',
                    bgColor: 'bg-slate-100',
                    description: 'Inbound entry touchpoint'
                  };
                  const Icon = config.icon;
                  const pct = item.percentage ?? Math.round((item.count / (totalPeriodLeads || 1)) * 100);

                  return (
                    <div
                      key={item.entry_point}
                      className="group p-2.5 rounded-xl border border-slate-100 hover:border-slate-200 hover:bg-slate-50/60 transition-all"
                      title={`${config.label}: ${item.count} submissions (${pct}%) — ${config.description}`}
                    >
                      <div className="flex items-center justify-between text-xs mb-1.5">
                        <div className="flex items-center gap-2">
                          <div className={`w-6 h-6 rounded-md flex items-center justify-center ${config.bgColor} ${config.color}`}>
                            <Icon className="w-3.5 h-3.5" />
                          </div>
                          <div>
                            <span className="font-bold text-slate-800 capitalize">{config.label}</span>
                            <span className="text-[10px] text-slate-400 ml-1.5 hidden sm:inline">
                              • {config.description}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-extrabold text-slate-900 font-mono">{item.count}</span>
                          <span className="text-[11px] text-slate-500 font-medium bg-slate-100 px-2 py-0.5 rounded-md">
                            {pct}%
                          </span>
                        </div>
                      </div>
                      <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                        <div
                          className="h-full rounded-full bg-savelix-purple transition-all duration-300"
                          style={{ width: `${Math.max(4, pct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}

                {/* Explanatory callout on Entry Point vs Lead Source separation */}
                <div className="mt-4 p-3 rounded-xl bg-slate-50 border border-slate-200/70 text-xs text-slate-600 flex items-start gap-2.5">
                  <Info className="w-4 h-4 text-savelix-purple flex-shrink-0 mt-0.5" />
                  <p className="leading-relaxed">
                    <strong>Attribution Separation:</strong> Acquisition Source tracks marketing origin (e.g. Instagram ad, Google CPC, or direct visit). Entry Point records the specific clinical conversion funnel on the website.
                  </p>
                </div>
              </div>
            ) : (
              <div className="py-10 text-center text-xs text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-200">
                No entry point records recorded for this period.
              </div>
            )}
          </div>
        </div>

        {/* 7-Day Trend Footer */}
        {metrics && metrics.recent_trend.length > 0 && (
          <div className="mt-8 pt-5 border-t border-slate-100">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                <TrendingUp className="w-4 h-4 text-emerald-600" />
                <span>Recent 7-Day Intake Volume Trend</span>
              </div>
              <span className="text-[11px] text-slate-400">Daily submissions over last 7 days</span>
            </div>
            <div className="flex items-end gap-2 h-16 pt-2">
              {metrics.recent_trend.map((point) => (
                <div key={point.date} className="flex-1 flex flex-col items-center gap-1 group">
                  <div
                    className="w-full bg-savelix-lavender rounded-t group-hover:bg-savelix-purple transition-colors cursor-pointer"
                    style={{ height: `${Math.max(8, point.count * 12)}px` }}
                    title={`${point.date}: ${point.count} leads`}
                  />
                  <span className="text-[10px] text-slate-400 font-mono">
                    {point.date.slice(5)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </Card>

      {/* Two Column Grid: Coordinator Actions & Data Protection */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2">
          <Card>
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">Coordinator Quick Actions</h3>
                <p className="text-xs text-slate-500">Fast access to key patient queues and platform tools</p>
              </div>
              <Link to="/crm/leads" className="text-xs text-savelix-plum hover:underline font-medium flex items-center gap-1">
                View All Leads <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Link
                to="/crm/leads?status=new"
                className="flex items-center justify-between p-3 rounded-lg bg-slate-50 hover:bg-savelix-lavender/40 border border-slate-200 hover:border-savelix-purple/30 transition-colors group"
              >
                <div className="flex items-center gap-2.5">
                  <UserPlus className="w-4 h-4 text-savelix-purple" />
                  <div>
                    <span className="text-sm font-semibold text-slate-800 block">New Leads Queue</span>
                    <span className="text-[11px] text-slate-500">Triage incoming inquiries</span>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-savelix-plum transition-colors" />
              </Link>

              <Link
                to="/crm/leads?status=follow_up"
                className="flex items-center justify-between p-3 rounded-lg bg-slate-50 hover:bg-savelix-lavender/40 border border-slate-200 hover:border-savelix-purple/30 transition-colors group"
              >
                <div className="flex items-center gap-2.5">
                  <Clock className="w-4 h-4 text-amber-600" />
                  <div>
                    <span className="text-sm font-semibold text-slate-800 block">Follow-Up Schedule</span>
                    <span className="text-[11px] text-slate-500">Contact scheduled callbacks</span>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-savelix-plum transition-colors" />
              </Link>

              <Link
                to="/crm/analytics"
                className="flex items-center justify-between p-3 rounded-lg bg-slate-50 hover:bg-savelix-lavender/40 border border-slate-200 hover:border-savelix-purple/30 transition-colors group"
              >
                <div className="flex items-center gap-2.5">
                  <BarChart3 className="w-4 h-4 text-savelix-plum" />
                  <div>
                    <span className="text-sm font-semibold text-slate-800 block">Analytics Hub</span>
                    <span className="text-[11px] text-slate-500">Detailed conversion rates</span>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-savelix-plum transition-colors" />
              </Link>

              <Link
                to="/crm/settings"
                className="flex items-center justify-between p-3 rounded-lg bg-slate-50 hover:bg-savelix-lavender/40 border border-slate-200 hover:border-savelix-purple/30 transition-colors group"
              >
                <div className="flex items-center gap-2.5">
                  <ShieldCheck className="w-4 h-4 text-slate-600" />
                  <div>
                    <span className="text-sm font-semibold text-slate-800 block">Security & Sessions</span>
                    <span className="text-[11px] text-slate-500">Audit logs & session policy</span>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-savelix-plum transition-colors" />
              </Link>
            </div>
          </Card>
        </div>

        <div>
          <Card variant="muted" className="p-5 h-full flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-2 mb-2">
                <ShieldCheck className="w-5 h-5 text-savelix-purple flex-shrink-0" />
                <h4 className="text-sm font-bold text-savelix-plum">Data Protection & Privacy</h4>
              </div>
              <p className="text-xs text-savelix-plum/90 leading-relaxed mb-4">
                All clinical records, phone number queries, and lead status updates are cryptographically hashed and logged to immutable audit logs.
              </p>
              <div className="space-y-2 text-xs text-slate-600 bg-white/60 p-3 rounded-lg border border-slate-200/60">
                <div className="flex items-center justify-between">
                  <span>Single-Query Metrics:</span>
                  <span className="font-semibold text-emerald-700">Active (CTE)</span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Audit Logging:</span>
                  <span className="font-semibold text-emerald-700">Enforced</span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Attribution Schema:</span>
                  <span className="font-semibold text-savelix-plum">Migration 003 Applied</span>
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-200/60 text-[11px] text-slate-500">
              SAVELIX System v2.0 • Canonical Infrastructure
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
};
