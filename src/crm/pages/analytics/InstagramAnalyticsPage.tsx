import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  Share2,
  ArrowLeft,
  Upload,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  Calendar,
  FileSpreadsheet,
  Info
} from 'lucide-react';
import { Card } from '../../components/ui/Card.js';
import { Badge } from '../../components/ui/Badge.js';
import { Button } from '../../components/ui/Button.js';
import { EmptyState } from '../../components/ui/EmptyState.js';
import { leadService } from '../../services/leadService.js';
import { useAuth } from '../../context/AuthContext.js';
import type { InstagramAnalyticsReport } from '../../types/analytics.js';

export const InstagramAnalyticsPage: React.FC = () => {
  const { user } = useAuth();
  const canUpload = user?.role === 'super_admin' || user?.role === 'admin';

  const [report, setReport] = useState<InstagramAnalyticsReport | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedSnapshotDate, setSelectedSnapshotDate] = useState<string>('');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadSnapshotDate, setUploadSnapshotDate] = useState<string>(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  });
  const [replaceExisting, setReplaceExisting] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; type: 'success' | 'error' | 'info'; warnings?: string[] } | null>(null);

  const loadReport = useCallback(
    (filters?: { snapshotDate?: string; startDate?: string; endDate?: string }) => {
      setIsLoading(true);
      leadService
        .fetchSocialAnalyticsReport<InstagramAnalyticsReport>('instagram', filters)
        .then((data) => {
          setReport(data);
          if (!filters && data.selected_snapshot_date) {
            setSelectedSnapshotDate(data.selected_snapshot_date);
          }
        })
        .catch((err: unknown) => {
          const msg = err instanceof Error ? err.message : 'Failed to load Instagram analytics report.';
          setFeedback({ text: msg, type: 'error' });
        })
        .finally(() => {
          setIsLoading(false);
        });
    },
    []
  );

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const handleSnapshotSelect = (dateVal: string) => {
    setSelectedSnapshotDate(dateVal);
    setStartDate('');
    setEndDate('');
    loadReport(dateVal ? { snapshotDate: dateVal } : undefined);
  };

  const handleApplyRange = (e: React.FormEvent) => {
    e.preventDefault();
    if (!startDate && !endDate) return;
    setSelectedSnapshotDate('');
    loadReport({
      startDate: startDate || undefined,
      endDate: endDate || undefined
    });
  };

  const handleResetFilters = () => {
    setStartDate('');
    setEndDate('');
    setSelectedSnapshotDate('');
    loadReport();
  };

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      setFeedback({ text: 'Please select an Instagram .csv export file first.', type: 'error' });
      return;
    }

    setIsUploading(true);
    setFeedback(null);
    try {
      const res = await leadService.importSocialAnalyticsCsv('instagram', selectedFile, {
        mode: replaceExisting ? 'replace' : 'standard',
        snapshotDate: uploadSnapshotDate || undefined
      });
      setFeedback({
        text: `Imported ${res.rows_imported} post(s) (${res.records_upserted} metric records) for snapshot date ${res.snapshot_date}. Ignored ${res.rows_ignored} row(s) from other accounts.`,
        type: 'success',
        warnings: res.warnings
      });
      setSelectedFile(null);
      setReplaceExisting(false);
      if (res.snapshot_date) {
        setSelectedSnapshotDate(res.snapshot_date);
        setStartDate('');
        setEndDate('');
        loadReport({ snapshotDate: res.snapshot_date });
      } else {
        loadReport();
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to import Instagram CSV.';
      setFeedback({ text: msg, type: 'error' });
    } finally {
      setIsUploading(false);
    }
  };

  const totals = report?.snapshot_totals;

  return (
    <div className="space-y-6 sm:space-y-8 animate-fadeIn">
      {/* Header */}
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
              Instagram Analytics (@manasu_mukkiyam)
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 mt-1">
              CSV post-level lifetime snapshots for Account ID <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">17841470976576240</code>. Facebook remains on hold.
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            <Badge variant={report?.has_data ? 'success' : 'warning'} dot>
              {report?.has_data ? 'CSV Data Persisted' : 'No Data Imported'}
            </Badge>
            <Button
              variant="outline"
              size="sm"
              onClick={handleResetFilters}
              isLoading={isLoading}
              leftIcon={<RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />}
              className="text-xs font-semibold rounded-xl"
            >
              Refresh
            </Button>
          </div>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`rounded-2xl p-4 text-xs sm:text-sm flex items-start gap-3 shadow-2xs ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border border-emerald-200 text-emerald-900'
              : feedback.type === 'error'
              ? 'bg-rose-50 border border-rose-200 text-rose-900'
              : 'bg-blue-50 border border-blue-200 text-blue-900'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-600 flex-shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-5 h-5 text-rose-600 flex-shrink-0 mt-0.5" />
          )}
          <div className="space-y-1">
            <p className="leading-relaxed font-medium">{feedback.text}</p>
            {feedback.warnings && feedback.warnings.length > 0 && (
              <ul className="list-disc list-inside text-xs opacity-90">
                {feedback.warnings.map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* CSV Upload Card */}
      <Card variant="elevated" className="border-slate-200/90">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2">
              <Upload className="w-4 h-4 text-savelix-purple" />
              Import Instagram Analytics CSV
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Accepts Meta Business Suite CSV exports. Automatically filters to <code className="font-mono">manasu_mukkiyam</code> (<code className="font-mono">17841470976576240</code>) and ignores other accounts.
            </p>
          </div>
        </div>

        {canUpload ? (
          <form onSubmit={handleUpload} className="mt-4 grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Instagram Export (.csv)
              </label>
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                className="block w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-3.5 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-savelix-lavender/70 file:text-savelix-plum hover:file:bg-savelix-lavender"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Snapshot Date (Import Date)
              </label>
              <input
                type="date"
                value={uploadSnapshotDate}
                onChange={(e) => setUploadSnapshotDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-savelix-purple/30"
              />
            </div>

            <div>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                isLoading={isUploading}
                disabled={!selectedFile || isUploading}
                leftIcon={<Upload className="w-3.5 h-3.5" />}
                className="w-full font-bold"
              >
                {isUploading ? 'Importing...' : 'Upload & Import'}
              </Button>
            </div>

            <div className="md:col-span-4 flex flex-wrap items-center justify-between gap-2 pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={replaceExisting}
                  onChange={(e) => setReplaceExisting(e.target.checked)}
                  className="rounded border-slate-300 text-savelix-purple focus:ring-savelix-purple"
                />
                <span>Replace existing snapshot for this exact snapshot date (corrected CSV re-import)</span>
              </label>
              <span className="text-[11px] text-slate-400">
                Metrics represent cumulative lifetime post totals as of the snapshot date, never daily activity.
              </span>
            </div>
          </form>
        ) : (
          <div className="mt-4 flex items-center gap-2 text-xs text-slate-600 bg-slate-50 p-3 rounded-xl border border-slate-200">
            <Info className="w-4 h-4 text-slate-500 flex-shrink-0" />
            <span>CSV upload is restricted to Administrator roles (`super_admin` or `admin`). You can inspect persisted historical snapshots below.</span>
          </div>
        )}
      </Card>

      {/* Snapshot & Date Range Filters */}
      <Card variant="elevated" className="border-slate-200/90">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="flex-1">
            <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-savelix-purple" />
              Select Historical Snapshot Date
            </label>
            <select
              value={selectedSnapshotDate}
              onChange={(e) => handleSnapshotSelect(e.target.value)}
              className="w-full sm:w-72 rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-savelix-purple/30"
            >
              <option value="">Latest Available Snapshot</option>
              {(report?.available_snapshot_dates || []).map((d) => (
                <option key={d} value={d}>
                  Snapshot: {d} (Post-Level Lifetime)
                </option>
              ))}
            </select>
          </div>

          <form onSubmit={handleApplyRange} className="flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Snapshot From</label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs text-slate-800"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Snapshot To</label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs text-slate-800"
              />
            </div>
            <Button type="submit" variant="secondary" size="sm" className="text-xs font-semibold">
              Filter Range
            </Button>
            {(startDate || endDate || selectedSnapshotDate) && (
              <Button type="button" variant="outline" size="sm" onClick={handleResetFilters} className="text-xs">
                Reset
              </Button>
            )}
          </form>
        </div>

        <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center gap-4 text-[11px] text-slate-500">
          <span>
            <strong>Stored Snapshot History:</strong>{' '}
            {report?.available_range?.min_date && report?.available_range?.max_date
              ? `${report.available_range.min_date} to ${report.available_range.max_date} (${report.available_snapshot_dates.length} snapshot date(s))`
              : 'None'}
          </span>
          {report?.selected_snapshot_date && (
            <span>
              <strong>Viewing Snapshot:</strong> {report.selected_snapshot_date} (Lifetime Post Totals)
            </span>
          )}
          {report?.selected_range && (
            <span>
              <strong>Viewing Snapshot Range:</strong> {report.selected_range.start_date} to {report.selected_range.end_date}
            </span>
          )}
        </div>
      </Card>

      {/* Snapshot Summary Cards & Post Table */}
      {!report?.has_data || !totals ? (
        <EmptyState
          icon={Share2}
          title="No Instagram Snapshot Data for Selected Period"
          description="No imported records exist in PostgreSQL for the selected snapshot date or range. Upload an Instagram CSV export or choose an available snapshot date."
        />
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3.5">
            {[
              { label: 'Lifetime Views', value: totals.views },
              { label: 'Lifetime Reach', value: totals.reach },
              { label: 'Lifetime Likes', value: totals.likes },
              { label: 'Lifetime Shares', value: totals.shares },
              { label: 'Lifetime Follows', value: totals.follows },
              { label: 'Lifetime Comments', value: totals.comments },
              { label: 'Lifetime Saves', value: totals.saves }
            ].map((metric) => (
              <Card key={metric.label} variant="elevated" className="p-4 border-slate-200/90">
                <span className="text-[11px] font-semibold text-slate-500 block">{metric.label}</span>
                <span className="text-xl font-extrabold text-slate-900 mt-1 block font-mono">
                  {metric.value.toLocaleString('en-IN')}
                </span>
              </Card>
            ))}
          </div>

          <Card variant="elevated" className="border-slate-200/90">
            <div className="flex items-center justify-between pb-3.5 border-b border-slate-100">
              <div>
                <h3 className="text-sm sm:text-base font-bold text-slate-900">
                  Post-Level Lifetime Snapshot Records ({report.posts.length})
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Account: <span className="font-mono">{report.account_username}</span> ({report.account_id})
                </p>
              </div>
            </div>

            <div className="mt-4 overflow-x-auto">
              <table className="min-w-full text-xs text-left">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                    <th className="py-2 pr-4">Snapshot</th>
                    <th className="py-2 pr-4">Post ID</th>
                    <th className="py-2 pr-4">Type</th>
                    <th className="py-2 pr-4">Publish Time</th>
                    <th className="py-2 pr-4 text-right">Dur (s)</th>
                    <th className="py-2 pr-4 text-right">Views</th>
                    <th className="py-2 pr-4 text-right">Reach</th>
                    <th className="py-2 pr-4 text-right">Likes</th>
                    <th className="py-2 pr-4 text-right">Shares</th>
                    <th className="py-2 pr-4 text-right">Follows</th>
                    <th className="py-2 pr-4 text-right">Comments</th>
                    <th className="py-2 pr-4 text-right">Saves</th>
                    <th className="py-2">Link</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.posts.map((post) => (
                    <tr key={`${post.snapshot_date}-${post.post_id}`} className="hover:bg-slate-50/70">
                      <td className="py-2.5 pr-4 font-mono text-slate-700 whitespace-nowrap">{post.snapshot_date}</td>
                      <td className="py-2.5 pr-4 font-mono text-slate-800 whitespace-nowrap">{post.post_id}</td>
                      <td className="py-2.5 pr-4 whitespace-nowrap">{post.post_type}</td>
                      <td className="py-2.5 pr-4 font-mono text-slate-600 whitespace-nowrap">{post.publish_time}</td>
                      <td className="py-2.5 pr-4 text-right font-mono">{post.duration_sec}</td>
                      <td className="py-2.5 pr-4 text-right font-mono font-bold text-slate-900">{post.views}</td>
                      <td className="py-2.5 pr-4 text-right font-mono">{post.reach}</td>
                      <td className="py-2.5 pr-4 text-right font-mono">{post.likes}</td>
                      <td className="py-2.5 pr-4 text-right font-mono">{post.shares}</td>
                      <td className="py-2.5 pr-4 text-right font-mono">{post.follows}</td>
                      <td className="py-2.5 pr-4 text-right font-mono">{post.comments}</td>
                      <td className="py-2.5 pr-4 text-right font-mono">{post.saves}</td>
                      <td className="py-2.5">
                        {post.permalink ? (
                          <a
                            href={post.permalink}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-savelix-purple hover:underline font-semibold"
                          >
                            View <ExternalLink className="w-3 h-3" />
                          </a>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}

      {/* Import History */}
      <Card variant="elevated" className="border-slate-200/90">
        <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2 pb-3 border-b border-slate-100">
          <FileSpreadsheet className="w-4 h-4 text-savelix-purple" />
          Instagram CSV Import History
        </h3>
        {!report?.import_history?.length ? (
          <p className="text-xs text-slate-500 mt-3">No CSV imports recorded yet.</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="min-w-full text-xs text-left">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                  <th className="py-2 pr-4">Imported At</th>
                  <th className="py-2 pr-4">File Name</th>
                  <th className="py-2 pr-4">Mode</th>
                  <th className="py-2 pr-4">Snapshot Date</th>
                  <th className="py-2 pr-4 text-right">Imported</th>
                  <th className="py-2 pr-4 text-right">Ignored</th>
                  <th className="py-2 text-right">Records</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.import_history.map((imp) => (
                  <tr key={imp.id}>
                    <td className="py-2 pr-4 font-mono text-slate-600 whitespace-nowrap">
                      {new Date(imp.created_at).toLocaleString('en-IN')}
                    </td>
                    <td className="py-2 pr-4 font-medium text-slate-800">{imp.file_name}</td>
                    <td className="py-2 pr-4 font-mono">{imp.import_mode}</td>
                    <td className="py-2 pr-4 font-mono">{imp.snapshot_date || '—'}</td>
                    <td className="py-2 pr-4 text-right font-mono">{imp.rows_imported}</td>
                    <td className="py-2 pr-4 text-right font-mono">{imp.rows_ignored}</td>
                    <td className="py-2 text-right font-mono">{imp.records_upserted}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
};

export default InstagramAnalyticsPage;
