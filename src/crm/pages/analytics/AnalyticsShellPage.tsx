import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, RefreshCw, ShieldCheck } from 'lucide-react';
import { Card } from '../../components/ui/Card.js';
import { Badge } from '../../components/ui/Badge.js';
import { Button } from '../../components/ui/Button.js';
import { PlatformAppIcon, type AnalyticsPlatformIconType } from '../../components/analytics/PlatformAppIcon.js';
import { leadService } from '../../services/leadService.js';
import type { AnalyticsSourceItem } from '../../types/analytics.js';

export const AnalyticsShellPage: React.FC = () => {
  const [sources, setSources] = useState<Record<string, AnalyticsSourceItem>>({});
  const [isLoading, setIsLoading] = useState(true);

  const loadOverview = () => {
    setIsLoading(true);
    leadService
      .fetchAnalyticsOverview()
      .then((overview) => {
        const map: Record<string, AnalyticsSourceItem> = {};
        for (const s of overview.sources) {
          map[s.source_type] = s;
        }
        setSources(map);
      })
      .catch((err) => {
        console.error('Failed to load analytics overview', err);
      })
      .finally(() => {
        setIsLoading(false);
      });
  };

  useEffect(() => {
    loadOverview();
  }, []);

  const igSource = sources['instagram'];
  const ytSource = sources['youtube'];

  const getCsvSourceBadge = (source?: AnalyticsSourceItem) => {
    if (!source || source.sync_status === 'NOT_CONFIGURED') {
      return { text: 'Awaiting Report', variant: 'warning' as const, statusLabel: 'No Reports Uploaded' };
    }
    if (source.sync_status === 'HEALTHY') {
      return { text: 'Active', variant: 'success' as const, statusLabel: 'Report Saved' };
    }
    if (source.sync_status === 'DEGRADED') {
      return { text: 'Partial Report', variant: 'warning' as const, statusLabel: 'Partially Saved' };
    }
    return { text: 'Needs Attention', variant: 'danger' as const, statusLabel: 'Action Required' };
  };

  const igInfo = getCsvSourceBadge(igSource);
  const ytInfo = getCsvSourceBadge(ytSource);

  const channels: Array<{
    id: string;
    platform: AnalyticsPlatformIconType;
    name: string;
    subtitle: string;
    to: string | null;
    status: string;
    statusVariant: 'success' | 'warning' | 'danger';
    description: string;
    badgeText: string;
    actionText: string;
    onHold: boolean;
    highlights?: Array<{ label: string; value: string }>;
  }> = [
    {
      id: 'website',
      platform: 'website',
      name: 'SAVELIX Website Analytics',
      subtitle: 'Consultation Enquiries & Sources',
      to: '/crm/analytics/website',
      status: 'Live Clinic Data',
      statusVariant: 'success',
      description: 'Real consultation enquiries, service interest, conversion rates, and enquiry sources from clinic records.',
      badgeText: 'Active Data',
      actionText: 'View Performance',
      onHold: false
    },
    {
      id: 'youtube',
      platform: 'youtube',
      name: 'YouTube Analytics',
      subtitle: 'Channel & Video Performance',
      to: '/crm/analytics/youtube',
      status: ytInfo.statusLabel,
      statusVariant: ytInfo.variant,
      description: 'Daily channel views, reporting period summaries, and video metrics from YouTube Studio reports.',
      badgeText: ytInfo.text,
      actionText: ytSource?.sync_status === 'HEALTHY' ? 'View Insights' : 'Upload Report',
      onHold: false,
      highlights:
        ytSource?.metrics_summary && typeof ytSource.metrics_summary.views === 'number'
          ? [{ label: 'Reported Views', value: ytSource.metrics_summary.views.toLocaleString('en-IN') }]
          : undefined
    },
    {
      id: 'instagram',
      platform: 'instagram',
      name: 'Instagram Analytics',
      subtitle: '@savelixhospital1826 Insights',
      to: '/crm/analytics/instagram',
      status: igInfo.statusLabel,
      statusVariant: igInfo.variant,
      description: 'Post-level lifetime views, reach, likes, shares, follows, comments, and saves from uploaded reports.',
      badgeText: igInfo.text,
      actionText: igSource?.sync_status === 'HEALTHY' ? 'View Insights' : 'Upload Report',
      onHold: false,
      highlights:
        igSource?.metrics_summary && typeof igSource.metrics_summary.views === 'number'
          ? [
              { label: 'Views', value: igSource.metrics_summary.views.toLocaleString('en-IN') },
              { label: 'Likes', value: (igSource.metrics_summary.likes ?? 0).toLocaleString('en-IN') }
            ]
          : undefined
    },
    {
      id: 'facebook',
      platform: 'facebook',
      name: 'Facebook Analytics',
      subtitle: 'Page Insights',
      to: null,
      status: 'On Hold',
      statusVariant: 'warning',
      description: 'Facebook Page insights will be enabled once your Facebook report export is ready for review.',
      badgeText: 'On Hold',
      actionText: 'Awaiting Report',
      onHold: true
    }
  ];

  return (
    <div className="space-y-6 sm:space-y-8 animate-fadeIn">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
            Clinic Analytics Hub
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Monitor consultation enquiries and social outreach across your clinic website and media channels.
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={loadOverview}
          isLoading={isLoading}
          leftIcon={<RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />}
          className="text-xs font-semibold rounded-xl w-full sm:w-auto justify-center min-h-[40px]"
        >
          Refresh Status
        </Button>
      </div>

      {/* Verified Reporting Notice */}
      <div className="bg-gradient-to-r from-savelix-lilac/90 to-savelix-lavender/40 border border-savelix-border/80 rounded-2xl p-4 sm:p-5 flex items-start gap-3.5 shadow-2xs">
        <div className="w-9 h-9 rounded-xl bg-savelix-lavender flex items-center justify-center text-savelix-purple flex-shrink-0 mt-0.5">
          <ShieldCheck className="w-4 h-4" />
        </div>
        <div className="text-xs sm:text-sm text-savelix-plum leading-relaxed">
          <p className="font-bold text-slate-900">Only Verified Data Is Shown</p>
          <p className="mt-1 text-slate-600 text-xs leading-relaxed">
            Every figure reflects saved clinic records or uploaded channel reports with their exact reporting dates. No estimated or placeholder numbers are shown.
          </p>
        </div>
      </div>

      {/* Channel Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5 sm:gap-6">
        {channels.map((ch) => (
          <Card
            key={ch.id}
            variant="elevated"
            hover={!ch.onHold}
            className="relative flex flex-col justify-between overflow-hidden border-slate-200/90"
          >
            <div>
              <div className="flex items-start justify-between gap-2">
                <PlatformAppIcon platform={ch.platform} size="md" />
                <Badge variant={ch.statusVariant} dot>{ch.badgeText}</Badge>
              </div>

              <div className="mt-4">
                <h3 className="text-base font-bold text-slate-900 tracking-tight">{ch.name}</h3>
                <p className="text-xs font-semibold text-slate-500 mt-0.5">{ch.subtitle}</p>
                <p className="text-xs text-slate-600 mt-3 leading-relaxed">
                  {ch.description}
                </p>
              </div>

              {ch.highlights && ch.highlights.length > 0 && (
                <div className="mt-4 flex flex-wrap gap-2">
                  {ch.highlights.map((item) => (
                    <div
                      key={item.label}
                      className="px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200/80 text-xs"
                    >
                      <span className="text-slate-500 font-medium">{item.label}: </span>
                      <span className="font-mono font-bold text-slate-900">{item.value}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="mt-6 pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-slate-500 font-medium">
                {ch.status}
              </span>

              {ch.to ? (
                <Link to={ch.to} className="inline-flex">
                  <Button
                    variant="primary"
                    size="sm"
                    className="text-xs font-bold min-h-[38px]"
                    rightIcon={<ArrowRight className="w-3.5 h-3.5" />}
                  >
                    {ch.actionText}
                  </Button>
                </Link>
              ) : (
                <Button variant="outline" size="sm" disabled className="text-xs font-semibold min-h-[38px]">
                  {ch.actionText}
                </Button>
              )}
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
};

export default AnalyticsShellPage;
