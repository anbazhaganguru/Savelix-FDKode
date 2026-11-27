import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  Share2,
  ArrowLeft,
  ShieldAlert,
  KeyRound,
  Info,
  RefreshCw,
  ExternalLink,
  Unlink,
  CheckCircle2,
  AlertCircle
} from 'lucide-react';
import { Card } from '../../components/ui/Card.js';
import { Badge } from '../../components/ui/Badge.js';
import { Button } from '../../components/ui/Button.js';
import { leadService } from '../../services/leadService.js';
import type { AnalyticsSourceItem } from '../../types/analytics.js';

export const InstagramAnalyticsPage: React.FC = () => {
  const [sourceData, setSourceData] = useState<AnalyticsSourceItem | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [actionMessage, setActionMessage] = useState<{ text: string; type: 'success' | 'error' | 'info' } | null>(null);

  const loadStatus = () => {
    setIsLoading(true);
    leadService
      .fetchAnalyticsOverview()
      .then((overview) => {
        const metaSource = overview.sources.find((s) => s.source_type === 'meta_organic');
        setSourceData(metaSource || null);
      })
      .catch((err) => {
        console.error('Failed to load Meta analytics status', err);
      })
      .finally(() => {
        setIsLoading(false);
      });
  };

  useEffect(() => {
    loadStatus();
  }, []);

  const handleConnect = async () => {
    setActionMessage(null);
    try {
      const res = await leadService.getOAuthUrl('meta');
      if (res.url) {
        window.location.href = res.url;
      } else {
        setActionMessage({
          text: 'Meta App credentials (META_APP_ID / META_APP_SECRET) are not configured in the server environment. Please contact the clinic administrator to configure OAuth authorization.',
          type: 'info'
        });
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to initiate Meta OAuth authorization.';
      setActionMessage({ text: msg, type: 'error' });
    }
  };

  const handleSync = async () => {
    setIsSyncing(true);
    setActionMessage(null);
    try {
      const res = await leadService.syncAnalyticsSource('meta_organic');
      if (res.success) {
        setActionMessage({ text: res.message, type: 'success' });
      } else {
        setActionMessage({ text: res.message, type: 'info' });
      }
      loadStatus();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Synchronization failed.';
      setActionMessage({ text: msg, type: 'error' });
    } finally {
      setIsSyncing(false);
    }
  };

  const handleDisconnect = async () => {
    if (!window.confirm('Are you sure you want to disconnect Meta / Instagram? Stored tokens will be revoked.')) {
      return;
    }
    setActionMessage(null);
    try {
      await leadService.disconnectAnalyticsSource('meta_organic');
      setActionMessage({ text: 'Meta account successfully disconnected.', type: 'success' });
      loadStatus();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to disconnect account.';
      setActionMessage({ text: msg, type: 'error' });
    }
  };

  const isConnected = sourceData?.sync_status === 'HEALTHY' && sourceData?.is_enabled;
  const isError = sourceData?.sync_status === 'ERROR';
  const isDegraded = sourceData?.sync_status === 'DEGRADED';

  const metaPermissions = [
    'pages_show_list',
    'pages_read_engagement',
    'instagram_basic',
    'instagram_manage_insights'
  ];

  const plannedMetrics = [
    { name: 'Professional Profile Impressions', desc: 'Total accounts reached across Instagram feed posts, reels, and clinical carousels' },
    { name: 'Profile Visits & Bio Link Clicks', desc: 'Inbound traffic redirected to the SAVELIX website consultation intake portal' },
    { name: 'Story & Post Engagement Rate', desc: 'Likes, saves, comments, and shares measuring patient mental health awareness engagement' },
    { name: 'Direct Message (DM) Lead Inflow', desc: 'Direct patient inquiries initiated through Instagram Direct messaging' }
  ];

  return (
    <div className="space-y-6 sm:space-y-8 animate-fadeIn">
      {/* Navigation Header */}
      <div>
        <div className="flex items-center gap-2 mb-1.5">
          <Link
            to="/crm/analytics"
            className="text-xs text-savelix-purple hover:text-savelix-plum inline-flex items-center gap-1 font-bold transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Analytics Hub
          </Link>
        </div>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 flex items-center gap-2.5 tracking-tight">
              <div className="w-8 h-8 rounded-xl bg-pink-50 text-pink-600 flex items-center justify-center">
                <Share2 className="w-4 h-4" />
              </div>
              Instagram & Facebook Analytics
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 mt-1">
              Official Meta integration for Instagram Professional accounts and Facebook Pages.
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            {isConnected ? (
              <Badge variant="success" dot>Connected & Active</Badge>
            ) : isDegraded ? (
              <Badge variant="warning" dot>Token Near Expiry / Degraded</Badge>
            ) : isError ? (
              <Badge variant="danger" dot>Token Expired / Error</Badge>
            ) : (
              <Badge variant="warning" dot>Pending Authorization</Badge>
            )}

            <Button
              variant="outline"
              size="sm"
              onClick={loadStatus}
              isLoading={isLoading}
              leftIcon={<RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />}
              className="text-xs font-semibold rounded-xl"
            >
              Refresh
            </Button>
          </div>
        </div>
      </div>

      {/* Action Message Alert */}
      {actionMessage && (
        <div
          className={`rounded-2xl p-4 text-xs sm:text-sm flex items-start gap-3 shadow-2xs ${
            actionMessage.type === 'success'
              ? 'bg-emerald-50 border border-emerald-200 text-emerald-900'
              : actionMessage.type === 'error'
              ? 'bg-rose-50 border border-rose-200 text-rose-900'
              : 'bg-blue-50 border border-blue-200 text-blue-900'
          }`}
        >
          {actionMessage.type === 'success' ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-600 flex-shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-5 h-5 text-rose-600 flex-shrink-0 mt-0.5" />
          )}
          <span className="leading-relaxed font-medium">{actionMessage.text}</span>
        </div>
      )}

      {/* Strict Anti-Synthetic Data Notice */}
      <div className="bg-amber-50/90 border border-amber-200/80 rounded-2xl p-4 sm:p-5 flex items-start gap-3.5 shadow-2xs">
        <ShieldAlert className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />
        <div className="text-xs sm:text-sm text-amber-900 leading-relaxed">
          <p className="font-bold">Authoritative Data Standard</p>
          <p className="mt-1 text-amber-800 text-xs leading-relaxed">
            Per SAVELIX verified data policy, no estimated, synthetic, or placeholder social reach statistics will be displayed as live metrics until the official Meta Graph API OAuth token exchange is completed.
          </p>
        </div>
      </div>

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <Card variant="elevated" className="border-slate-200/90">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
              <div>
                <h3 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-savelix-purple" />
                  Meta Business App & Graph API Setup
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Official OAuth 2.0 flow with Meta for Developers
                </p>
              </div>

              <div className="flex items-center gap-2">
                {isConnected ? (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleSync}
                      isLoading={isSyncing}
                      leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
                      className="font-semibold"
                    >
                      Sync Now
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleDisconnect}
                      className="text-rose-600 hover:bg-rose-50 border-rose-200 font-semibold"
                      leftIcon={<Unlink className="w-3.5 h-3.5" />}
                    >
                      Disconnect
                    </Button>
                  </>
                ) : (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={handleConnect}
                    rightIcon={<ExternalLink className="w-3.5 h-3.5" />}
                    className="font-bold shadow-xs"
                  >
                    Connect with Meta
                  </Button>
                )}
              </div>
            </div>

            <div className="mt-4 space-y-4 text-xs leading-relaxed text-slate-600">
              <p>
                To enable Instagram and Facebook insights, link the SAVELIX clinic Meta Business Manager account through the Meta Graph API authorization flow.
              </p>

              <div>
                <span className="font-bold text-slate-800 block mb-1.5">Required Meta Permissions:</span>
                <div className="space-y-1.5 font-mono text-[11px]">
                  {metaPermissions.map((perm) => (
                    <div key={perm} className="bg-slate-50 px-3 py-2 rounded-xl border border-slate-200 text-slate-700">
                      {perm}
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <span className="font-bold text-slate-800 block mb-1.5">Required Server Environment Configuration:</span>
                <pre className="bg-slate-900 text-slate-100 p-4 rounded-xl overflow-x-auto text-[11px] font-mono leading-relaxed border border-slate-800">
{`META_APP_ID="<your-meta-app-id>"
META_APP_SECRET="<your-meta-app-secret>"
META_PAGE_ID="<your-facebook-page-id>"
INSTAGRAM_ACCOUNT_ID="<your-instagram-business-account-id>"`}
                </pre>
              </div>

              <div className="pt-2 border-t border-slate-100">
                <span className="font-bold text-slate-800 block mb-2">Meta Developer Configuration Steps:</span>
                <ol className="list-decimal list-inside space-y-1.5 text-slate-600 pl-1">
                  <li>In <strong className="text-slate-800">developers.facebook.com</strong>, create a Business App with <strong className="text-slate-800">Instagram Graph API</strong> and <strong className="text-slate-800">Facebook Login for Business</strong>.</li>
                  <li>Ensure the SAVELIX Instagram account is a Professional Account linked to the official SAVELIX Facebook Page.</li>
                  <li>Add OAuth redirect URI: <code className="bg-slate-100 px-1.5 py-0.5 rounded font-mono text-[11px]">https://crm.savelixclinic.com/api/v1/crm/analytics/oauth/meta/callback</code>.</li>
                  <li>Click <strong className="text-slate-900">Connect with Meta</strong> to complete token exchange and store the 60-day long-lived token.</li>
                </ol>
              </div>
            </div>
          </Card>

          {/* Planned Telemetry Metrics */}
          <Card variant="elevated" className="border-slate-200/90">
            <h3 className="text-sm sm:text-base font-bold text-slate-900 pb-3.5 border-b border-slate-100">
              Target Telemetry Schema (Live Data View)
            </h3>
            <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {plannedMetrics.map((item) => (
                <div key={item.name} className="p-3.5 rounded-xl bg-slate-50/80 border border-slate-200/70 shadow-2xs">
                  <span className="text-xs font-bold text-slate-900 block">{item.name}</span>
                  <span className="text-[11px] text-slate-500 mt-1 block leading-relaxed">{item.desc}</span>
                </div>
              ))}
            </div>
          </Card>
        </div>

        {/* Integration Summary Sidebar */}
        <div className="space-y-4">
          <Card variant="elevated" className="border-slate-200/90">
            <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider mb-3.5">Connection Details</h4>
            <div className="space-y-3.5 text-xs">
              <div>
                <span className="text-slate-400 block text-[11px] font-medium">Sync Health</span>
                <span className="font-bold text-slate-900 block mt-0.5 font-mono">
                  {sourceData?.sync_status || 'NOT_CONFIGURED'}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block text-[11px] font-medium">API Provider</span>
                <span className="font-semibold text-slate-800">Meta Graph API v21.0</span>
              </div>
              <div>
                <span className="text-slate-400 block text-[11px] font-medium">Last Successful Sync</span>
                <span className="font-mono text-[11px] text-slate-600 block mt-0.5">
                  {sourceData?.last_successful_sync_at
                    ? new Date(sourceData.last_successful_sync_at).toLocaleString('en-IN')
                    : 'Not synced yet'}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block text-[11px] font-medium">Attribution Tracking</span>
                <span className="font-mono text-[11px] text-slate-700 bg-slate-100 px-2 py-0.5 rounded inline-block mt-0.5">
                  utm_source=instagram
                </span>
              </div>
            </div>
          </Card>

          <Card variant="muted" className="p-4 border-savelix-border/70">
            <div className="flex items-start gap-2.5">
              <Info className="w-4 h-4 text-savelix-purple flex-shrink-0 mt-0.5" />
              <p className="text-xs text-savelix-plum leading-relaxed">
                Consultation inquiries originating from Instagram bio links, stories, or Facebook Page posts are automatically classified by source and stored with encrypted clinical notes in PostgreSQL.
              </p>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
};

export default InstagramAnalyticsPage;
