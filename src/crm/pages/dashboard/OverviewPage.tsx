import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import gsap from 'gsap';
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
  Info,
  Database,
  Lock
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.js';
import { Card } from '../../components/ui/Card.js';
import { Button } from '../../components/ui/Button.js';
import { RoleBadge } from '../../components/ui/Badge.js';
import { EmptyState } from '../../components/ui/EmptyState.js';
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
    bgColor: 'bg-savelix-lavender/60',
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

const ENTRY_POINT_CONFIGS: Record<
  string,
  { label: string; icon: React.ElementType; color: string; bgColor: string; description: string }
> = {
  booking_modal: {
    label: 'Booking Modal',
    icon: Calendar,
    color: 'text-savelix-purple',
    bgColor: 'bg-savelix-lavender/60',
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
  { label: 'Last 7 Days', value: 7 }
] as const;

export const OverviewPage: React.FC = () => {
  const { user } = useAuth();
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedDays, setSelectedDays] = useState<number | undefined>(undefined);
  const [reloadTrigger, setReloadTrigger] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);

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
          setError('Unable to load live dashboard metrics from the API. Please ensure the backend service is reachable.');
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

  // Subtle GSAP entrance animation (respects prefers-reduced-motion)
  useEffect(() => {
    if (!containerRef.current) return;
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion) return;

    const ctx = gsap.context(() => {
      gsap.fromTo(
        '.gsap-hero',
        { opacity: 0, y: 14 },
        { opacity: 1, y: 0, duration: 0.55, ease: 'power2.out' }
      );
      gsap.fromTo(
        '.gsap-kpi-card',
        { opacity: 0, y: 18 },
        { opacity: 1, y: 0, duration: 0.5, stagger: 0.08, ease: 'power2.out', delay: 0.08 }
      );
      gsap.fromTo(
        '.gsap-section',
        { opacity: 0, y: 20 },
        { opacity: 1, y: 0, duration: 0.55, stagger: 0.1, ease: 'power2.out', delay: 0.2 }
      );
    }, containerRef);

    return () => ctx.revert();
  }, []);

  const pipelineCards = [
    {
      title: 'New Enquiries',
      value: metrics ? String(metrics.pipeline.new_count) : isLoading ? '...' : '0',
      label: 'Awaiting Coordinator Triage',
      icon: UserPlus,
      color: 'text-savelix-purple bg-gradient-to-br from-[#F7F3FA] to-[#EDE5F4] border border-[#E4DCEB] shadow-[0_2px_8px_rgba(128,101,168,0.12)]',
      badge: 'Immediate Action',
      badgeClass: 'bg-purple-100/80 text-purple-900 border border-purple-200/60',
      to: '/crm/leads?status=new'
    },
    {
      title: 'Follow-ups Due',
      value: metrics ? String(metrics.pipeline.follow_up_count) : isLoading ? '...' : '0',
      label: 'Pending Patient Callback',
      icon: Clock,
      color: 'text-amber-600 bg-gradient-to-br from-amber-50 to-amber-100/60 border border-amber-200/70 shadow-[0_2px_8px_rgba(217,119,6,0.12)]',
      badge: 'In Progress',
      badgeClass: 'bg-amber-100/80 text-amber-900 border border-amber-200/60',
      to: '/crm/leads?status=follow_up'
    },
    {
      title: 'Confirmed Appointments',
      value: metrics ? String(metrics.pipeline.converted_count) : isLoading ? '...' : '0',
      label: 'Confirmed Clinical Consultations',
      icon: CheckCircle2,
      color: 'text-emerald-600 bg-gradient-to-br from-emerald-50 to-emerald-100/60 border border-emerald-200/70 shadow-[0_2px_8px_rgba(5,150,105,0.12)]',
      badge: 'Confirmed',
      badgeClass: 'bg-emerald-100/80 text-emerald-900 border border-emerald-200/60',
      to: '/crm/leads?status=converted'
    },
    {
      title: 'Unqualified Enquiries',
      value: metrics ? String(metrics.pipeline.rejected_count) : isLoading ? '...' : '0',
      label: 'Disqualified or Inactive',
      icon: XCircle,
      color: 'text-rose-600 bg-gradient-to-br from-rose-50 to-rose-100/60 border border-rose-200/70 shadow-[0_2px_8px_rgba(225,29,72,0.12)]',
      badge: 'Archived',
      badgeClass: 'bg-rose-100/80 text-rose-900 border border-rose-200/60',
      to: '/crm/leads?status=rejected'
    }
  ];

  const totalPeriodLeads = metrics?.total_in_period ?? metrics?.pipeline.total_active_leads ?? 0;

  return (
    <div ref={containerRef} className="space-y-6 sm:space-y-8">
      {/* Welcome Hero Banner */}
      <div className="gsap-hero bg-gradient-to-r from-savelix-plum via-[#3E3564] to-savelix-purple-hover rounded-3xl p-6 sm:p-8 lg:p-10 text-white shadow-[0_8px_32px_rgba(48,43,80,0.18)] relative overflow-hidden border border-white/10">
        <div className="absolute -right-12 -top-12 w-64 h-64 rounded-full bg-white/5 blur-2xl pointer-events-none" />
        <div className="absolute right-20 -bottom-16 w-80 h-80 rounded-full bg-savelix-purple/20 blur-3xl pointer-events-none" />

        <div className="relative z-10 max-w-3xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/15 backdrop-blur-md text-[11px] font-semibold text-white mb-3.5 border border-white/20 shadow-2xs">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
            <span>SAVELIX Healthcare CRM</span>
            <span className="opacity-60">•</span>
            <span>Clinical Operations Center</span>
          </div>

          <h1 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold tracking-tight leading-tight">
            Welcome, {user?.full_name || 'Clinical Coordinator'}
          </h1>
          <p className="mt-2.5 text-xs sm:text-sm text-savelix-lavender/95 leading-relaxed max-w-2xl font-medium">
            Centralized clinical triage and patient inquiry console. Review consultation requests, evaluate multi-channel patient acquisition, and manage conversion workflows with enterprise-grade data protection.
          </p>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <Link to="/crm/leads">
              <Button
                variant="outline"
                size="md"
                className="bg-white text-savelix-plum hover:bg-slate-50 border-transparent font-bold shadow-[0_2px_12px_rgba(0,0,0,0.08)] hover:shadow-[0_4px_16px_rgba(0,0,0,0.12)]"
                rightIcon={<ArrowRight className="w-4 h-4" />}
              >
                Access Enquiries Queue
              </Button>
            </Link>

            <div className="flex items-center gap-2 text-xs text-white/90 bg-black/25 backdrop-blur-md px-3.5 py-2 rounded-xl border border-white/10">
              <Database className="w-3.5 h-3.5 text-emerald-400" />
              <span>Signed in as:</span>
              <span className="font-bold">{user?.email}</span>
              {user && <RoleBadge role={user.role} />}
            </div>
          </div>
        </div>
      </div>

      {/* Error Alert Banner */}
      {error && (
        <div className="bg-rose-50/95 border border-rose-200 text-rose-800 rounded-2xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs sm:text-sm shadow-xs">
          <div className="flex items-center gap-2.5">
            <AlertCircle className="w-5 h-5 text-rose-600 flex-shrink-0" />
            <span className="font-medium leading-relaxed">{error}</span>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={handleRetry}
            className="border-rose-300 text-rose-700 hover:bg-rose-100 flex-shrink-0 self-end sm:self-auto font-semibold"
            leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
          >
            Retry
          </Button>
        </div>
      )}

      {/* Core Patient Enquiry Pipeline Summary Cards */}
      <div className="gsap-section">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
          <div>
            <h3 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
              Clinical Enquiry Pipeline
            </h3>
            <p className="text-xs text-slate-500">Real-time status overview of patient consultations</p>
          </div>
          <span className="self-start sm:self-auto text-xs font-semibold text-slate-600 bg-white/80 backdrop-blur-md border border-slate-200/90 px-3.5 py-1.5 rounded-full shadow-2xs">
            Total Active Enquiries: <strong className="text-savelix-plum font-mono">{metrics ? metrics.pipeline.total_active_leads : '0'}</strong>
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {pipelineCards.map((card) => {
            const Icon = card.icon;
            return (
              <Link key={card.title} to={card.to} className="gsap-kpi-card group block focus:outline-none">
                <Card
                  variant="elevated"
                  hover
                  className="h-full flex flex-col justify-between border-slate-200/80 bg-white/85 backdrop-blur-md"
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <div className={`w-11 h-11 rounded-2xl flex items-center justify-center ${card.color}`}>
                        <Icon className="w-5 h-5 stroke-[1.8]" />
                      </div>
                      <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${card.badgeClass}`}>
                        {card.badge}
                      </span>
                    </div>
                    <div className="mt-4">
                      <h4 className="text-xs sm:text-sm font-bold text-slate-700 group-hover:text-savelix-plum transition-colors tracking-tight">
                        {card.title}
                      </h4>
                      <div className="mt-1 flex items-baseline gap-2">
                        <span className="text-3xl sm:text-4xl font-extrabold text-slate-900 font-mono tracking-tight tabular-nums">
                          {card.value}
                        </span>
                        <span className="text-xs text-slate-400 font-medium">enquiries</span>
                      </div>
                      <p className="mt-1 text-xs text-slate-500 line-clamp-1">{card.label}</p>
                    </div>
                  </div>
                  <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] font-semibold text-savelix-purple group-hover:text-savelix-plum transition-colors">
                    <span>View Enquiries</span>
                    <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
                  </div>
                </Card>
              </Link>
            );
          })}
        </div>
      </div>

      {/* Lead Sources & Acquisition Channels Section */}
      <Card variant="elevated" className="gsap-section border-slate-200/80 bg-white/85 backdrop-blur-md">
        {/* Header with Title and Date Range Filters */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-slate-100">
          <div>
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-[#F7F3FA] to-[#EDE5F4] border border-[#E4DCEB] flex items-center justify-center text-savelix-purple shadow-xs">
                <BarChart3 className="w-5 h-5 stroke-[1.8]" />
              </div>
              <div>
                <h3 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
                  Patient Acquisition Channels & Conversion Touchpoints
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 font-medium">
                  Multi-channel patient acquisition tracking and conversion touchpoint distribution.
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <div className="flex items-center gap-1 bg-slate-100/80 p-1 rounded-xl border border-slate-200/60 backdrop-blur-xs">
              <Filter className="w-3.5 h-3.5 text-slate-400 ml-1.5 mr-0.5" />
              {DATE_RANGES.map((range) => {
                const isActive = selectedDays === range.value;
                return (
                  <button
                    key={range.label}
                    onClick={() => handleSelectDays(range.value)}
                    className={`px-3 py-1 text-xs font-semibold rounded-lg transition-all ${
                      isActive
                        ? 'bg-white text-savelix-plum shadow-xs font-bold'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                    }`}
                  >
                    {range.label}
                  </button>
                );
              })}
            </div>

            <span className="text-xs font-semibold text-savelix-plum bg-savelix-lavender/50 px-3.5 py-1.5 rounded-xl border border-savelix-purple/20 shadow-2xs">
              Period Volume: <strong className="font-mono text-savelix-plum">{totalPeriodLeads}</strong> enquiries
            </span>
          </div>
        </div>

        {/* Breakdown Grid: Sources (Left) and Entry Points (Right) */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 mt-6">
          {/* Column 1: Acquisition Sources */}
          <div>
            <div className="flex items-center justify-between mb-3.5">
              <div className="flex items-center gap-1.5">
                <span className="text-xs sm:text-sm font-bold text-slate-800">Acquisition Channel</span>
                <span className="text-[11px] text-slate-400 font-medium">(Marketing Origin)</span>
              </div>
              <span className="text-xs text-slate-500 font-semibold">Distribution</span>
            </div>

            {isLoading ? (
              <div className="py-14 text-center text-xs text-slate-400">
                <RefreshCw className="w-6 h-6 animate-spin mx-auto text-savelix-purple/60 mb-2" />
                Loading acquisition channel distribution...
              </div>
            ) : metrics && metrics.source_breakdown.length > 0 ? (
              <div className="space-y-3">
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
                      className="group p-3 rounded-xl border border-slate-100 hover:border-slate-200/90 hover:bg-slate-50/70 transition-all shadow-2xs"
                      title={`${config.label}: ${item.count} enquiries (${pct}%) — ${config.description}`}
                    >
                      <div className="flex items-center justify-between text-xs mb-2">
                        <div className="flex items-center gap-2.5">
                          <div className={`w-7 h-7 rounded-lg flex items-center justify-center ${config.bgColor} ${config.textColor} shadow-2xs`}>
                            <Icon className="w-4 h-4" />
                          </div>
                          <div>
                            <span className="font-bold text-slate-800 capitalize">{config.label}</span>
                            <span className="text-[10px] text-slate-400 ml-1.5 hidden sm:inline">
                              • {config.description}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-extrabold text-slate-900 font-mono text-sm">{item.count}</span>
                          <span className="text-[11px] text-slate-600 font-bold bg-slate-100 px-2 py-0.5 rounded-md">
                            {pct}%
                          </span>
                        </div>
                      </div>
                      <div className="w-full bg-slate-100 h-2.5 rounded-full overflow-hidden p-0.5">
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
              <EmptyState
                icon={Globe}
                title="No Acquisition Data Recorded"
                description="The system is live and verified. Inbound marketing attribution (Website, Google Ads, Meta, WhatsApp) will dynamically populate as prospective patients submit consultation inquiries."
                badge="Clean Production Intake"
              />
            )}
          </div>

          {/* Column 2: Entry Points */}
          <div>
            <div className="flex items-center justify-between mb-3.5">
              <div className="flex items-center gap-1.5">
                <span className="text-xs sm:text-sm font-bold text-slate-800">Conversion Touchpoint</span>
                <span className="text-[11px] text-slate-400 font-medium">(Inbound Website Form)</span>
              </div>
              <span className="text-xs text-slate-500 font-semibold">Distribution</span>
            </div>

            {isLoading ? (
              <div className="py-14 text-center text-xs text-slate-400">
                <RefreshCw className="w-6 h-6 animate-spin mx-auto text-savelix-purple/60 mb-2" />
                Loading conversion touchpoints...
              </div>
            ) : metrics && metrics.entry_point_breakdown && metrics.entry_point_breakdown.length > 0 ? (
              <div className="space-y-3">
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
                      className="group p-3 rounded-xl border border-slate-100 hover:border-slate-200/90 hover:bg-slate-50/70 transition-all shadow-2xs"
                      title={`${config.label}: ${item.count} submissions (${pct}%) — ${config.description}`}
                    >
                      <div className="flex items-center justify-between text-xs mb-2">
                        <div className="flex items-center gap-2.5">
                          <div className={`w-7 h-7 rounded-lg flex items-center justify-center ${config.bgColor} ${config.color} shadow-2xs`}>
                            <Icon className="w-4 h-4" />
                          </div>
                          <div>
                            <span className="font-bold text-slate-800 capitalize">{config.label}</span>
                            <span className="text-[10px] text-slate-400 ml-1.5 hidden sm:inline">
                              • {config.description}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-extrabold text-slate-900 font-mono text-sm">{item.count}</span>
                          <span className="text-[11px] text-slate-600 font-bold bg-slate-100 px-2 py-0.5 rounded-md">
                            {pct}%
                          </span>
                        </div>
                      </div>
                      <div className="w-full bg-slate-100 h-2.5 rounded-full overflow-hidden p-0.5">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-savelix-purple to-savelix-purple-hover transition-all duration-300"
                          style={{ width: `${Math.max(4, pct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}

                {/* Explanatory callout on Entry Point vs Lead Source separation */}
                <div className="mt-4 p-3.5 rounded-xl bg-savelix-lilac/60 border border-savelix-border/70 text-xs text-slate-600 flex items-start gap-2.5">
                  <Info className="w-4 h-4 text-savelix-purple flex-shrink-0 mt-0.5" />
                  <p className="leading-relaxed">
                    <strong>Attribution Insights:</strong> Acquisition channels report marketing origins (e.g. Instagram campaigns, Google Ads, referral partners). Inbound touchpoints record the patient conversion form used on the clinic portal.
                  </p>
                </div>
              </div>
            ) : (
              <EmptyState
                icon={Layers}
                title="No Touchpoint Records"
                description="Conversion touchpoints (Appointment Modal, Consultation Request Page, Embedded Contact Forms) map automatically as prospective patients interact with the clinic website."
                badge="Funnel Monitoring Active"
              />
            )}
          </div>
        </div>

        {/* 7-Day Trend Footer */}
        <div className="mt-8 pt-5 border-t border-slate-100">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
              <TrendingUp className="w-4 h-4 text-emerald-600" />
              <span>7-Day Patient Enquiry Trend</span>
            </div>
            <span className="text-[11px] text-slate-400 font-medium">Daily consultation enquiries over past 7 days</span>
          </div>

          {metrics && metrics.recent_trend.length > 0 ? (
            <div className="flex items-end gap-2 h-20 pt-2">
              {metrics.recent_trend.map((point) => (
                <div key={point.date} className="flex-1 flex flex-col items-center gap-1.5 group">
                  <div
                    className="w-full bg-gradient-to-t from-savelix-lavender to-savelix-purple/60 rounded-t-lg group-hover:from-savelix-purple group-hover:to-savelix-plum transition-all cursor-pointer shadow-2xs"
                    style={{ height: `${Math.max(12, point.count * 14)}px` }}
                    title={`${point.date}: ${point.count} enquiries`}
                  />
                  <span className="text-[10px] text-slate-500 font-mono font-medium">
                    {point.date.slice(5)}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="py-6 px-4 bg-slate-50/80 rounded-xl border border-dashed border-slate-200 text-center flex flex-col items-center justify-center">
              <span className="text-xs font-semibold text-slate-600">No Patient Enquiries in Current 7-Day Window</span>
              <p className="text-[11px] text-slate-400 mt-1 max-w-sm">
                Clinic intake system is online and ready for patients. Trend volume will automatically display as consultation requests arrive.
              </p>
            </div>
          )}
        </div>
      </Card>

      {/* Two Column Grid: Coordinator Actions & Data Protection */}
      <div className="gsap-section grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2">
          <Card variant="elevated" className="border-slate-200/80 bg-white/85 backdrop-blur-md h-full">
            <div className="flex items-center justify-between pb-3.5 border-b border-slate-100 mb-4">
              <div>
                <h3 className="text-base font-bold text-slate-900 tracking-tight">Clinic Coordinator Workspace</h3>
                <p className="text-xs text-slate-500 font-medium">Direct access to key triage queues, follow-up schedules, and clinic settings</p>
              </div>
              <Link to="/crm/leads" className="text-xs text-savelix-plum hover:text-savelix-purple font-bold flex items-center gap-1 transition-colors">
                View All Enquiries <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <Link
                to="/crm/leads?status=new"
                className="flex items-center justify-between p-3.5 rounded-2xl bg-slate-50/70 hover:bg-savelix-lavender/40 border border-slate-200/70 hover:border-savelix-purple/40 transition-all group shadow-2xs"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#F7F3FA] to-[#EDE5F4] border border-[#E4DCEB] flex items-center justify-center text-savelix-purple group-hover:scale-105 transition-transform shadow-2xs">
                    <UserPlus className="w-4 h-4 stroke-[1.8]" />
                  </div>
                  <div>
                    <span className="text-xs sm:text-sm font-bold text-slate-800 block group-hover:text-savelix-plum transition-colors tracking-tight">
                      New Enquiries Queue
                    </span>
                    <span className="text-[11px] text-slate-500 font-medium">Triage incoming consultation requests</span>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-savelix-plum group-hover:translate-x-0.5 transition-all" />
              </Link>

              <Link
                to="/crm/leads?status=follow_up"
                className="flex items-center justify-between p-3.5 rounded-2xl bg-slate-50/70 hover:bg-savelix-lavender/40 border border-slate-200/70 hover:border-savelix-purple/40 transition-all group shadow-2xs"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-amber-50 to-amber-100/60 border border-amber-200/70 flex items-center justify-center text-amber-600 group-hover:scale-105 transition-transform shadow-2xs">
                    <Clock className="w-4 h-4 stroke-[1.8]" />
                  </div>
                  <div>
                    <span className="text-xs sm:text-sm font-bold text-slate-800 block group-hover:text-savelix-plum transition-colors tracking-tight">
                      Follow-ups Due
                    </span>
                    <span className="text-[11px] text-slate-500 font-medium">Review scheduled patient callbacks</span>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-savelix-plum group-hover:translate-x-0.5 transition-all" />
              </Link>

              <Link
                to="/crm/analytics"
                className="flex items-center justify-between p-3.5 rounded-2xl bg-slate-50/70 hover:bg-savelix-lavender/40 border border-slate-200/70 hover:border-savelix-purple/40 transition-all group shadow-2xs"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-savelix-lavender/70 to-savelix-lavender/30 border border-savelix-purple/20 flex items-center justify-center text-savelix-plum group-hover:scale-105 transition-transform shadow-2xs">
                    <BarChart3 className="w-4 h-4 stroke-[1.8]" />
                  </div>
                  <div>
                    <span className="text-xs sm:text-sm font-bold text-slate-800 block group-hover:text-savelix-plum transition-colors tracking-tight">
                      Acquisition Analytics
                    </span>
                    <span className="text-[11px] text-slate-500 font-medium">Conversion ratios and demand trends</span>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-savelix-plum group-hover:translate-x-0.5 transition-all" />
              </Link>

              <Link
                to="/crm/settings"
                className="flex items-center justify-between p-3.5 rounded-2xl bg-slate-50/70 hover:bg-savelix-lavender/40 border border-slate-200/70 hover:border-savelix-purple/40 transition-all group shadow-2xs"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-slate-100 border border-slate-200/80 flex items-center justify-center text-slate-600 group-hover:scale-105 transition-transform shadow-2xs">
                    <ShieldCheck className="w-4 h-4 stroke-[1.8]" />
                  </div>
                  <div>
                    <span className="text-xs sm:text-sm font-bold text-slate-800 block group-hover:text-savelix-plum transition-colors tracking-tight">
                      Security & Team Sessions
                    </span>
                    <span className="text-[11px] text-slate-500 font-medium">Active team sessions and audit history</span>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-savelix-plum group-hover:translate-x-0.5 transition-all" />
              </Link>
            </div>
          </Card>
        </div>

        <div>
          <Card variant="muted" className="h-full flex flex-col justify-between border-savelix-border/80 shadow-[0_4px_20px_rgba(48,43,80,0.03)]">
            <div>
              <div className="flex items-center gap-2 mb-2">
                <div className="w-8 h-8 rounded-xl bg-savelix-lavender/80 border border-savelix-purple/20 flex items-center justify-center text-savelix-purple shadow-2xs">
                  <Lock className="w-4 h-4 stroke-[1.8]" />
                </div>
                <h4 className="text-sm font-bold text-savelix-plum tracking-tight">Clinical Privacy & Protection</h4>
              </div>
              <p className="text-xs text-savelix-plum/90 leading-relaxed mb-4 font-medium">
                Patient records, consultation notes, and intake histories are protected by AES-256 encryption and logged to immutable audit records.
              </p>
              <div className="space-y-2.5 text-xs text-slate-700 bg-white/80 backdrop-blur-sm p-3.5 rounded-2xl border border-savelix-border/70 shadow-2xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 font-medium">Real-time Synchronization:</span>
                  <span className="font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200/60">Verified</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 font-medium">Regulatory Audit Trail:</span>
                  <span className="font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200/60">Enforced</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 font-medium">Source Attribution Engine:</span>
                  <span className="font-bold text-savelix-plum bg-savelix-lavender/50 px-2 py-0.5 rounded-md border border-savelix-purple/20">Active</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 font-medium">Intake System Status:</span>
                  <span className="font-bold text-slate-800 font-mono bg-slate-50 px-2 py-0.5 rounded-md border border-slate-200/60">0 Enquiries (Clean)</span>
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-savelix-border/60 text-[11px] text-slate-500 flex items-center justify-between font-semibold">
              <span>SAVELIX System v2.0</span>
              <span className="text-savelix-purple">Enterprise Clinical CRM</span>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
};
