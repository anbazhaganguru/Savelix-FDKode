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
}
  from 'lucide-react';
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
          text: 'Meta App credentials (META_APP_ID / META_APP_SECRET) are not configured in the server environment. Please configure them in services/api/.env to proceed with OAuth authorization.',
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
    if (!window.confirm('Are you sure you want to disconnect Meta (Instagram & Facebook)? Stored credentials will be purged.')) {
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
    'instagram_basic',
    'instagram_manage_insights',
    'pages_show_list',
    'pages_read_engagement',
    'read_insights'
  ];

  const plannedMetrics = [
    { name: 'Instagram Reach & Profile Views', desc: 'Unique Instagram accounts reached through clinical wellness posts and stories' },
    { name: 'Direct Message Inquiry Conversions', desc: 'Patients initiated through Instagram direct messaging' },
    { name: 'Bio Link & Story CTA Click-Throughs', desc: 'Inbound referral traffic tagged with utm_source=instagram' },
    { name: 'Facebook Page Post Engagements', desc: 'Patient community interactions and discussion reactions on Facebook Page posts' }
  ];

  return (
    <div className="space-y-6">
      {/* Navigation Header */}
      <div>
        <div className="flex items-center gap-2 mb-1">
          <Link
            to="/crm/analytics"
            className="text-xs text-savelix-plum hover:underline inline-flex items-center gap-1 font-medium"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Analytics Hub
          </Link>
        </div>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
              <Share2 className="w-5 h-5 text-pink-600" />
              Instagram & Facebook Social Analytics (Meta Graph API)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Official Meta Graph API v21.0 integration for Instagram Professional & Facebook Page insights.
            </p>
          </div>

          <div className="flex items-center gap-2">
            {isConnected ? (
              <Badge variant="success">Connected & Active</Badge>
            ) : isDegraded ? (
              <Badge variant="warning">Rate Limited / Degraded</Badge>
            ) : isError ? (
              <Badge variant="danger">Token Expired / Error</Badge>
            ) : (
              <Badge variant="warning">Pending Authorization</Badge>
            )}

            <Button
              variant="outline"
              size="sm"
              onClick={loadStatus}
              isLoading={isLoading}
              leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
            >
              Refresh
            </Button>
          </div>
        </div>
      </div>

      {/* Action Message Alert */}
      {actionMessage && (
        <div
          className={`rounded-xl p-4 text-xs flex items-start gap-3 ${actionMessage.type === 'success'
              ? 'bg-emerald-50 border border-emerald-200 text-emerald-900'
              : actionMessage.type === 'error'
                ? 'bg-rose-50 border border-rose-200 text-rose-900'
                : 'bg-blue-50 border border-blue-200 text-blue-900'
            }`}
        >
          {actionMessage.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0 mt-0.5" />
          )}
          <span>{actionMessage.text}</span>
        </div>
      )}

      {/* Zero Synthetic Data Notice */}
      <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start gap-3">
        <ShieldAlert className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />
        <div className="text-xs text-amber-900 leading-relaxed">
          <p className="font-bold">Zero Mock Data Policy (AGENTS.md Section 4)</p>
          <p className="mt-0.5 text-amber-800">
            In compliance with healthcare communication standards, no synthetic follower counts or mock engagement charts will be displayed until authorized Meta Business Manager permissions and system user access tokens are bound.
          </p>
        </div>
      </div>

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          {/* Connection Actions Card */}
          <Card>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-savelix-purple" />
                  Meta Authorization & Account Connection
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Official OAuth 2.0 authorization dialog for Instagram Business & Facebook Pages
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
                    >
                      Sync Now
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleDisconnect}
                      className="text-rose-600 hover:bg-rose-50 border-rose-200"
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
                  >
                    Connect with Meta
                  </Button>
                )}
              </div>
            </div>

            <div className="mt-4 space-y-4 text-xs leading-relaxed text-slate-600">
              <p>
                To enable Instagram and Facebook metrics, the clinic Instagram account must be an <strong className="text-slate-800">Instagram Professional (Business or Creator)</strong> account connected to the official SAVELIX Meta Business Facebook Page.
              </p>

              <div>
                <span className="font-semibold text-slate-800 block mb-1">Required Meta App Permissions:</span>
                <div className="space-y-1.5 font-mono text-[11px]">
                  {metaPermissions.map((perm) => (
                    <div key={perm} className="bg-slate-100 px-2.5 py-1.5 rounded border border-slate-200 text-slate-700">
                      {perm}
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <span className="font-semibold text-slate-800 block mb-1">Required Server Environment Variables (services/api/.env):</span>
                <pre className="bg-slate-900 text-slate-100 p-3 rounded-lg overflow-x-auto text-[11px] font-mono leading-relaxed">
                  {`META_APP_ID="<your-meta-app-id>"
META_APP_SECRET="<your-meta-app-secret>"
INSTAGRAM_BUSINESS_ACCOUNT_ID="<instagram-professional-account-id>"
FACEBOOK_PAGE_ID="<facebook-page-id>"`}
                </pre>
              </div>

              <div className="pt-2 border-t border-slate-100">
                <span className="font-semibold text-slate-800 block mb-2">OAuth Authorization Protocol:</span>
                <ol className="list-decimal list-inside space-y-1 text-slate-600 pl-1">
                  <li>In Meta for Developers, create a Business App titled <code className="bg-slate-100 px-1 py-0.5 rounded">SAVELIX CRM</code>.</li>
                  <li>In Meta Business Settings, link the Instagram Professional Account with the SAVELIX Facebook Page.</li>
                  <li>Click <strong className="text-slate-800">Connect with Meta</strong> to launch the official authorization dialog.</li>
                  <li>Upon approval, the backend securely exchanges the code for a 60-day long-lived access token, encrypted at rest via AES-256-GCM.</li>
                </ol>
              </div>
            </div>
          </Card>

          {/* Planned Telemetry Metrics */}
          <Card>
            <h3 className="text-sm font-bold text-slate-900 pb-3 border-b border-slate-100">
              Target Telemetry Schema (Live Data View)
            </h3>
            <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
              {plannedMetrics.map((item) => (
                <div key={item.name} className="p-3 rounded-lg bg-slate-50 border border-slate-100">
                  <span className="text-xs font-semibold text-slate-900 block">{item.name}</span>
                  <span className="text-[11px] text-slate-500 mt-0.5 block leading-relaxed">{item.desc}</span>
                </div>
              ))}
            </div>
          </Card>
        </div>

        {/* Integration Summary Sidebar */}
        <div className="space-y-4">
          <Card>
            <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider mb-3">Connection Details</h4>
            <div className="space-y-3 text-xs">
              <div>
                <span className="text-slate-400 block text-[11px]">Sync Health</span>
                <span className="font-semibold text-slate-800 block mt-0.5">
                  {sourceData?.sync_status || 'NOT_CONFIGURED'}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block text-[11px]">API Provider</span>
                <span className="font-medium text-slate-800">Meta Graph API v21.0</span>
              </div>
              <div>
                <span className="text-slate-400 block text-[11px]">Last Successful Sync</span>
                <span className="font-mono text-[11px] text-slate-600">
                  {sourceData?.last_successful_sync_at
                    ? new Date(sourceData.last_successful_sync_at).toLocaleString('en-IN')
                    : 'Not synced yet'}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block text-[11px]">Attribution Tracking</span>
                <span className="font-mono text-[11px] text-slate-600">utm_source=instagram / facebook</span>
              </div>
            </div>
          </Card>

          <Card variant="muted" className="p-4">
            <div className="flex items-start gap-2.5">
              <Info className="w-4 h-4 text-savelix-purple flex-shrink-0 mt-0.5" />
              <p className="text-xs text-savelix-plum leading-relaxed">
                Patient leads referred from Instagram bio links, Facebook posts, or Meta Ads campaigns are actively captured via UTM parameter tracking into the central PostgreSQL database.
              </p>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
};
