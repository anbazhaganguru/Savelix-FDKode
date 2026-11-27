import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  Video,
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

export const YouTubeAnalyticsPage: React.FC = () => {
  const [sourceData, setSourceData] = useState<AnalyticsSourceItem | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [actionMessage, setActionMessage] = useState<{ text: string; type: 'success' | 'error' | 'info' } | null>(null);

  const loadStatus = () => {
    setIsLoading(true);
    leadService
      .fetchAnalyticsOverview()
      .then((overview) => {
        const ytSource = overview.sources.find((s) => s.source_type === 'youtube');
        setSourceData(ytSource || null);
      })
      .catch((err) => {
        console.error('Failed to load YouTube analytics status', err);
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
      const res = await leadService.getOAuthUrl('google');
      if (res.url) {
        window.location.href = res.url;
      } else {
        setActionMessage({
          text: 'Google OAuth credentials (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET) are not configured in the server environment. Please contact the clinic administrator to configure OAuth authorization.',
          type: 'info'
        });
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to initiate Google OAuth authorization.';
      setActionMessage({ text: msg, type: 'error' });
    }
  };

  const handleSync = async () => {
    setIsSyncing(true);
    setActionMessage(null);
    try {
      const res = await leadService.syncAnalyticsSource('youtube');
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
    if (!window.confirm('Are you sure you want to disconnect YouTube? Stored credentials will be purged.')) {
      return;
    }
    setActionMessage(null);
    try {
      await leadService.disconnectAnalyticsSource('youtube');
      setActionMessage({ text: 'YouTube channel successfully disconnected.', type: 'success' });
      loadStatus();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to disconnect channel.';
      setActionMessage({ text: msg, type: 'error' });
    }
  };

  const isConnected = sourceData?.sync_status === 'HEALTHY' && sourceData?.is_enabled;
  const isError = sourceData?.sync_status === 'ERROR';
  const isDegraded = sourceData?.sync_status === 'DEGRADED';

  const oauthScopes = [
    'https://www.googleapis.com/auth/youtube.readonly',
    'https://www.googleapis.com/auth/yt-analytics.readonly'
  ];

  const plannedMetrics = [
    { name: 'Clinical Video Impressions & Views', desc: 'Direct views across educational psychiatric and psychological explainers' },
    { name: 'Audience Watch Time & Retention', desc: 'Average view duration indicating patient informational engagement' },
    { name: 'Channel Subscriber Growth', desc: 'Net clinical community subscriber inflow' },
    { name: 'Website Consultation Referral Clicks', desc: 'Traffic driven to savelixclinic.com from YouTube video descriptions and pinned comments' }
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
              <div className="w-8 h-8 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center">
                <Video className="w-4 h-4" />
              </div>
              YouTube Clinical Content Analytics
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 mt-1">
              Clinical outreach analytics and patient engagement telemetry for YouTube channel.
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            {isConnected ? (
              <Badge variant="success" dot>Connected & Active</Badge>
            ) : isDegraded ? (
              <Badge variant="warning" dot>Quota Reached / Degraded</Badge>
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
            Per SAVELIX verified data policy, no estimated, synthetic, or placeholder viewer statistics will be displayed as live metrics until the official Google Cloud OAuth2 credential exchange is verified and active.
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
                  Google Cloud OAuth 2.0 Authorization
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Official Google OAuth 2.0 authorization for YouTube Data & Analytics API access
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
                    Connect with Google
                  </Button>
                )}
              </div>
            </div>

            <div className="mt-4 space-y-4 text-xs leading-relaxed text-slate-600">
              <p>
                To enable YouTube metrics, the SAVELIX clinic YouTube channel owner must authorize the application via Google Cloud Console OAuth 2.0.
              </p>

              <div>
                <span className="font-bold text-slate-800 block mb-1.5">Required Google API Scopes:</span>
                <div className="space-y-1.5 font-mono text-[11px]">
                  {oauthScopes.map((scope) => (
                    <div key={scope} className="bg-slate-50 px-3 py-2 rounded-xl border border-slate-200 text-slate-700">
                      {scope}
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <span className="font-bold text-slate-800 block mb-1.5">Required Server Environment Configuration:</span>
                <pre className="bg-slate-900 text-slate-100 p-4 rounded-xl overflow-x-auto text-[11px] font-mono leading-relaxed border border-slate-800">
{`GOOGLE_CLIENT_ID="<your-google-oauth-client-id>.apps.googleusercontent.com"
GOOGLE_CLIENT_SECRET="<your-google-oauth-client-secret>"
YOUTUBE_CHANNEL_ID="<your-youtube-channel-id>"`}
                </pre>
              </div>

              <div className="pt-2 border-t border-slate-100">
                <span className="font-bold text-slate-800 block mb-2">OAuth Authorization Protocol:</span>
                <ol className="list-decimal list-inside space-y-1.5 text-slate-600 pl-1">
                  <li>In Google Cloud Console, enable <strong className="text-slate-800">YouTube Data API v3</strong> and <strong className="text-slate-800">YouTube Analytics API</strong>.</li>
                  <li>Configure OAuth Consent Screen and create Web Application credentials.</li>
                  <li>Add authorized redirect URI: <code className="bg-slate-100 px-1.5 py-0.5 rounded font-mono text-[11px]">https://crm.savelixclinic.com/api/v1/crm/analytics/oauth/google/callback</code>.</li>
                  <li>Click <strong className="text-slate-900">Connect with Google</strong> to grant read-only analytics access.</li>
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
                <span className="font-semibold text-slate-800">Google APIs (YouTube v3)</span>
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
                  utm_source=youtube
                </span>
              </div>
            </div>
          </Card>

          <Card variant="muted" className="p-4 border-savelix-border/70">
            <div className="flex items-start gap-2.5">
              <Info className="w-4 h-4 text-savelix-purple flex-shrink-0 mt-0.5" />
              <p className="text-xs text-savelix-plum leading-relaxed">
                Consultation inquiries initiated by patients viewing clinical videos or clicking pinned YouTube links are automatically tagged and tracked via the central PostgreSQL leads engine.
              </p>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
};

export default YouTubeAnalyticsPage;
