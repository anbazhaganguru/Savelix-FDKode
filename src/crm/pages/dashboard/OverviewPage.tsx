import React, { useState, useEffect, useCallback } from 'react';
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
  RefreshCw
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.js';
import { Card } from '../../components/ui/Card.js';
import { Button } from '../../components/ui/Button.js';
import { RoleBadge } from '../../components/ui/Badge.js';
import { leadService, type DashboardMetrics } from '../../services/leadService.js';

export const OverviewPage: React.FC = () => {
  const { user } = useAuth();
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadMetrics = useCallback(() => {
    setIsLoading(true);
    setError(null);

    // Optimized Single-Query KPI Endpoint replacing 4 separate round-trips
    leadService
      .fetchDashboardMetrics()
      .then((data) => {
        setMetrics(data);
      })
      .catch((err) => {
        console.error('Failed to load dashboard metrics', err);
        setError('Unable to load live dashboard metrics from the API. Please ensure the backend service is reachable.');
      })
      .finally(() => {
        setIsLoading(false);
      });
  }, []);

  useEffect(() => {
    loadMetrics();
  }, [loadMetrics]);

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
            onClick={loadMetrics}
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

      {/* Two Column Grid: Acquisition Sources & Coordinator Quick Actions */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Acquisition Source Attribution */}
        <div className="lg:col-span-2">
          <Card className="h-full">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div>
                <h3 className="text-base font-bold text-slate-900">Lead Source & Campaign Attribution</h3>
                <p className="text-xs text-slate-500 mt-0.5">Authoritative inbound channels from public website & ad campaigns</p>
              </div>
              <Link to="/crm/analytics" className="text-xs text-savelix-plum hover:underline font-medium flex items-center gap-1">
                View Full Analytics <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>

            <div className="mt-4">
              {metrics && metrics.source_breakdown.length > 0 ? (
                <div className="space-y-3">
                  {metrics.source_breakdown.map((item) => {
                    const total = metrics.pipeline.total_active_leads || 1;
                    const pct = Math.round((item.count / total) * 100);
                    return (
                      <div key={item.source} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-slate-700 capitalize">
                            {item.source.replace(/_/g, ' ')}
                          </span>
                          <span className="text-slate-500 font-mono">
                            {item.count} leads ({pct}%)
                          </span>
                        </div>
                        <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                          <div
                            className="bg-savelix-purple h-full rounded-full transition-all duration-300"
                            style={{ width: `${Math.max(5, pct)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="py-8 text-center text-xs text-slate-400">
                  {isLoading ? 'Loading channel attribution...' : 'No acquisition records found yet.'}
                </div>
              )}
            </div>

            {/* 7-Day Trend Footer */}
            {metrics && metrics.recent_trend.length > 0 && (
              <div className="mt-6 pt-4 border-t border-slate-100">
                <div className="flex items-center gap-2 mb-2 text-xs font-semibold text-slate-700">
                  <TrendingUp className="w-4 h-4 text-emerald-600" />
                  <span>Recent 7-Day Intake Pattern</span>
                </div>
                <div className="flex items-end gap-2 h-16 pt-2">
                  {metrics.recent_trend.map((point) => (
                    <div key={point.date} className="flex-1 flex flex-col items-center gap-1">
                      <div
                        className="w-full bg-savelix-lavender rounded-t hover:bg-savelix-purple transition-colors"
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
        </div>

        {/* Coordinator Quick Action Links */}
        <div className="space-y-4">
          <Card>
            <h3 className="text-base font-bold text-slate-900 mb-2">Coordinator Actions</h3>
            <p className="text-xs text-slate-500 mb-4 leading-relaxed">
              Direct shortcuts to operational sections of the SAVELIX CRM platform.
            </p>
            <div className="space-y-2.5">
              <Link
                to="/crm/leads?status=new"
                className="flex items-center justify-between p-3 rounded-lg bg-slate-50 hover:bg-savelix-lavender/40 border border-slate-200 hover:border-savelix-purple/30 transition-colors group"
              >
                <div className="flex items-center gap-2.5">
                  <UserPlus className="w-4 h-4 text-savelix-purple" />
                  <span className="text-sm font-semibold text-slate-800">New Leads Queue</span>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-savelix-plum transition-colors" />
              </Link>

              <Link
                to="/crm/leads?status=follow_up"
                className="flex items-center justify-between p-3 rounded-lg bg-slate-50 hover:bg-savelix-lavender/40 border border-slate-200 hover:border-savelix-purple/30 transition-colors group"
              >
                <div className="flex items-center gap-2.5">
                  <Clock className="w-4 h-4 text-amber-600" />
                  <span className="text-sm font-semibold text-slate-800">Follow-Up Schedule</span>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-savelix-plum transition-colors" />
              </Link>

              <Link
                to="/crm/analytics"
                className="flex items-center justify-between p-3 rounded-lg bg-slate-50 hover:bg-savelix-lavender/40 border border-slate-200 hover:border-savelix-purple/30 transition-colors group"
              >
                <div className="flex items-center gap-2.5">
                  <BarChart3 className="w-4 h-4 text-savelix-plum" />
                  <span className="text-sm font-semibold text-slate-800">Analytics Hub</span>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-savelix-plum transition-colors" />
              </Link>

              <Link
                to="/crm/settings"
                className="flex items-center justify-between p-3 rounded-lg bg-slate-50 hover:bg-savelix-lavender/40 border border-slate-200 hover:border-savelix-purple/30 transition-colors group"
              >
                <div className="flex items-center gap-2.5">
                  <ShieldCheck className="w-4 h-4 text-slate-600" />
                  <span className="text-sm font-semibold text-slate-800">Security & Sessions</span>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-savelix-plum transition-colors" />
              </Link>
            </div>
          </Card>

          <Card variant="muted" className="p-4">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="w-5 h-5 text-savelix-purple flex-shrink-0 mt-0.5" />
              <div className="text-xs text-savelix-plum leading-relaxed">
                <strong>Data Protection:</strong> All clinical records and lead phone lookups are audited in compliance with healthcare data protection principles.
              </div>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
};
