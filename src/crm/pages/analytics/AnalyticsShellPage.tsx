import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Globe, Video, Share2, ArrowRight, RefreshCw, ShieldCheck } from 'lucide-react';
import { Card } from '../../components/ui/Card.js';
import { Badge } from '../../components/ui/Badge.js';
import { Button } from '../../components/ui/Button.js';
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

  const metaSource = sources['meta_organic'];
  const ytSource = sources['youtube'];

  const getSourceBadge = (source?: AnalyticsSourceItem) => {
    if (!source || source.sync_status === 'NOT_CONFIGURED') {
      return { text: 'Not Connected', variant: 'warning' as const, statusLabel: 'Pending Authorization' };
    }
    if (source.sync_status === 'HEALTHY') {
      return { text: 'Connected & Active', variant: 'success' as const, statusLabel: 'Synchronized' };
    }
    if (source.sync_status === 'DEGRADED') {
      return { text: 'Rate Limited', variant: 'warning' as const, statusLabel: 'Degraded' };
    }
    return { text: 'Error / Expired', variant: 'danger' as const, statusLabel: 'Action Required' };
  };

  const metaInfo = getSourceBadge(metaSource);
  const ytInfo = getSourceBadge(ytSource);

  const channels = [
    {
      id: 'website',
      name: 'SAVELIX Website Analytics',
      subtitle: 'Inbound Patient Consultation Telemetry',
      icon: Globe,
      color: 'bg-emerald-50 text-emerald-600 border border-emerald-200/80',
      to: '/crm/analytics/website',
      status: 'Synchronized',
      statusVariant: 'success' as const,
      description: 'Authoritative lead volume, conversion ratios, and clinical service demand breakdown directly from PostgreSQL.',
      badgeText: 'Active Data',
      actionText: 'View Consultation Analytics'
    },
    {
      id: 'youtube',
      name: 'YouTube Analytics',
      subtitle: 'Clinical Video Outreach & Channel Growth',
      icon: Video,
      color: 'bg-rose-50 text-rose-600 border border-rose-200/80',
      to: '/crm/analytics/youtube',
      status: ytInfo.statusLabel,
      statusVariant: ytInfo.variant,
      description: 'Video watch time, viewer retention, and clinical consultation referrals via Google Cloud YouTube APIs.',
      badgeText: ytInfo.text,
      actionText: ytSource?.sync_status === 'HEALTHY' ? 'View Channel Analytics' : 'Connect / Inspect Specs'
    },
    {
      id: 'instagram',
      name: 'Instagram & Facebook Analytics',
      subtitle: 'Social Patient Outreach & Community Engagement',
      icon: Share2,
      color: 'bg-pink-50 text-pink-600 border border-pink-200/80',
      to: '/crm/analytics/instagram',
      status: metaInfo.statusLabel,
      statusVariant: metaInfo.variant,
      description: 'Instagram Professional account reach, profile visits, bio link referrals, and Facebook Page post engagement.',
      badgeText: metaInfo.text,
      actionText: metaSource?.sync_status === 'HEALTHY' ? 'View Social Analytics' : 'Connect / Inspect Specs'
    }
  ];

  return (
    <div className="space-y-6 sm:space-y-8 animate-fadeIn">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
            Multi-Channel Analytics Hub
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Unified marketing telemetry, conversion intelligence, and platform channel reporting.
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={loadOverview}
          isLoading={isLoading}
          leftIcon={<RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />}
          className="text-xs font-semibold rounded-xl"
        >
          Refresh Status
        </Button>
      </div>

      {/* Engineering Policy Banner */}
      <div className="bg-gradient-to-r from-savelix-lilac/90 to-savelix-lavender/40 border border-savelix-border/80 rounded-2xl p-4 sm:p-5 flex items-start gap-3.5 shadow-2xs">
        <div className="w-8 h-8 rounded-xl bg-savelix-lavender flex items-center justify-center text-savelix-purple flex-shrink-0 mt-0.5">
          <ShieldCheck className="w-4 h-4" />
        </div>
        <div className="text-xs sm:text-sm text-savelix-plum leading-relaxed">
          <p className="font-bold text-slate-900">Authoritative Data Integrity Standard</p>
          <p className="mt-1 text-slate-600 text-xs leading-relaxed">
            Every displayed metric strictly identifies its authoritative source, reporting period, and sync timestamp. No synthetic or estimated values will be presented as live metrics prior to authorized official API integration.
          </p>
        </div>
      </div>

      {/* Exactly 3 Channel Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {channels.map((ch) => {
          const Icon = ch.icon;

          return (
            <Card
              key={ch.id}
              variant="elevated"
              hover
              className="relative flex flex-col justify-between overflow-hidden border-slate-200/90"
            >
              {/* Card Body */}
              <div>
                <div className="flex items-start justify-between">
                  <div className={`w-12 h-12 rounded-2xl flex items-center justify-center ${ch.color} shadow-2xs`}>
                    <Icon className="w-5 h-5" />
                  </div>
                  <Badge variant={ch.statusVariant} dot>{ch.badgeText}</Badge>
                </div>

                <div className="mt-4">
                  <h3 className="text-base font-bold text-slate-900 tracking-tight">{ch.name}</h3>
                  <p className="text-xs font-semibold text-slate-400 mt-0.5">{ch.subtitle}</p>
                  <p className="text-xs text-slate-600 mt-3 leading-relaxed">
                    {ch.description}
                  </p>
                </div>
              </div>

              {/* Card Footer / Action */}
              <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between">
                <span className="text-[11px] text-slate-400 font-mono font-medium">
                  {ch.status}
                </span>

                <Link to={ch.to}>
                  <Button
                    variant="primary"
                    size="sm"
                    className="text-xs font-bold"
                    rightIcon={<ArrowRight className="w-3.5 h-3.5" />}
                  >
                    {ch.actionText}
                  </Button>
                </Link>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
};

export default AnalyticsShellPage;
