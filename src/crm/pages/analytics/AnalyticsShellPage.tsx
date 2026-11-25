import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Globe, Video, Share2, Info, ArrowRight, RefreshCw } from 'lucide-react';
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
      subtitle: 'First-Party Consultation Telemetry & Leads',
      icon: Globe,
      color: 'bg-emerald-50 text-emerald-600',
      to: '/crm/analytics/website',
      status: 'Synchronized',
      statusVariant: 'success' as const,
      description: 'Authoritative lead volume, conversion ratios, and clinical service demand breakdown directly from PostgreSQL.',
      badgeText: 'Active Data',
      actionText: 'View Website Telemetry'
    },
    {
      id: 'youtube',
      name: 'YouTube Analytics',
      subtitle: 'Clinical Video Outreach & Channel Growth',
      icon: Video,
      color: 'bg-rose-50 text-rose-600',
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
      subtitle: 'Social Media Engagement & Meta Graph API',
      icon: Share2,
      color: 'bg-pink-50 text-pink-600',
      to: '/crm/analytics/instagram',
      status: metaInfo.statusLabel,
      statusVariant: metaInfo.variant,
      description: 'Instagram Professional account reach, profile visits, bio link referrals, and Facebook Page post engagement.',
      badgeText: metaInfo.text,
      actionText: metaSource?.sync_status === 'HEALTHY' ? 'View Social Analytics' : 'Connect / Inspect Specs'
    }
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Multi-Channel Analytics Hub</h2>
          <p className="text-xs text-slate-500 mt-1">
            Unified marketing telemetry, conversion intelligence, and platform channel reporting.
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={loadOverview}
          isLoading={isLoading}
          leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
        >
          Refresh Status
        </Button>
      </div>

      {/* Engineering Policy Banner */}
      <div className="bg-savelix-lilac border border-savelix-lavender rounded-xl p-4 flex items-start gap-3">
        <Info className="w-5 h-5 text-savelix-purple flex-shrink-0 mt-0.5" />
        <div className="text-xs text-savelix-plum leading-relaxed">
          <p className="font-semibold text-slate-900">Data Integrity Standard (AGENTS.md Section 4)</p>
          <p className="mt-0.5 text-slate-600">
            Every displayed metric must strictly identify its authoritative source, reporting period, and sync timestamp. No synthetic or estimated values will be presented as live metrics prior to authorized official API integration.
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
              className="relative flex flex-col justify-between overflow-hidden transition-all hover:border-savelix-purple/40 hover:shadow-sm"
            >
              {/* Card Body */}
              <div>
                <div className="flex items-start justify-between">
                  <div className={`w-11 h-11 rounded-xl flex items-center justify-center ${ch.color}`}>
                    <Icon className="w-5 h-5" />
                  </div>
                  <Badge variant={ch.statusVariant}>{ch.badgeText}</Badge>
                </div>

                <div className="mt-4">
                  <h3 className="text-base font-bold text-slate-900">{ch.name}</h3>
                  <p className="text-xs font-medium text-slate-400 mt-0.5">{ch.subtitle}</p>
                  <p className="text-xs text-slate-600 mt-3 leading-relaxed">
                    {ch.description}
                  </p>
                </div>
              </div>

              {/* Card Footer / Action */}
              <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between">
                <span className="text-[11px] text-slate-400 font-mono">
                  {ch.status}
                </span>

                <Link to={ch.to}>
                  <Button
                    variant="primary"
                    size="sm"
                    className="text-xs"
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
