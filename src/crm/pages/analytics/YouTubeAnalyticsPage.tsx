import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  Video,
  ArrowLeft,
  Upload,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Calendar,
  FileArchive,
  Info
} from 'lucide-react';
import { Card } from '../../components/ui/Card.js';
import { Badge } from '../../components/ui/Badge.js';
import { Button } from '../../components/ui/Button.js';
import { EmptyState } from '../../components/ui/EmptyState.js';
import { leadService } from '../../services/leadService.js';
import { useAuth } from '../../context/AuthContext.js';
import type { YouTubeAnalyticsReport } from '../../types/analytics.js';

export const YouTubeAnalyticsPage: React.FC = () => {
  const { user } = useAuth();
  const canUpload = user?.role === 'super_admin' || user?.role === 'admin';

  const [report, setReport] = useState<YouTubeAnalyticsReport | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [singleDay, setSingleDay] = useState<string>('');

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [replaceExisting, setReplaceExisting] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; type: 'success' | 'error' | 'info'; warnings?: string[] } | null>(null);

  const loadReport = useCallback((filters?: { startDate?: string; endDate?: string }) => {
    setIsLoading(true);
    leadService
      .fetchSocialAnalyticsReport<YouTubeAnalyticsReport>('youtube', filters)
      .then((data) => {
        setReport(data);
      })
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : 'Failed to load YouTube analytics report.';
        setFeedback({ text: msg, type: 'error' });
      })
      .finally(() => {
        setIsLoading(false);
      });
  }, []);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const handleApplyRange = (e: React.FormEvent) => {
    e.preventDefault();
    setSingleDay('');
    loadReport({
      startDate: startDate || undefined,
      endDate: endDate || undefined
    });
  };

  const handleSingleDaySelect = (dateVal: string) => {
    setSingleDay(dateVal);
    if (dateVal) {
      setStartDate(dateVal);
      setEndDate(dateVal);
      loadReport({ startDate: dateVal, endDate: dateVal });
    }
  };

  const handleShowAll = () => {
    setSingleDay('');
    setStartDate('');
    setEndDate('');
    loadReport();
  };

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      setFeedback({ text: 'Please select a YouTube Studio .zip archive or Totals.csv file first.', type: 'error' });
      return;
    }

    setIsUploading(true);
    setFeedback(null);
    try {
      const res = await leadService.importSocialAnalyticsCsv('youtube', selectedFile, {
        mode: replaceExisting ? 'replace' : 'standard'
      });
      setFeedback({
        text: `Imported ${res.rows_imported} row(s) (${res.records_upserted} metric records). Export period: ${res.reporting_period_start || '—'} to ${res.reporting_period_end || '—'}.`,
        type: 'success',
        warnings: res.warnings
      });
      setSelectedFile(null);
      setReplaceExisting(false);
      setSingleDay('');
      setStartDate('');
      setEndDate('');
      loadReport();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to import YouTube export.';
      setFeedback({ text: msg, type: 'error' });
    } finally {
      setIsUploading(false);
    }
  };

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
              <div className="w-8 h-8 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center">
                <Video className="w-4 h-4" />
              </div>
              YouTube Clinical Content Analytics
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 mt-1">
              YouTube Studio ZIP/CSV exports persisted in PostgreSQL (`Totals.csv`, `Table data.csv`, `Chart data.csv`).
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            <Badge variant={report?.has_data ? 'success' : 'warning'} dot>
              {report?.has_data ? 'CSV Data Persisted' : 'No Data Imported'}
            </Badge>
            <Button
              variant="outline"
              size="sm"
              onClick={handleShowAll}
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

      {/* Upload Card */}
      <Card variant="elevated" className="border-slate-200/90">
        <div className="pb-4 border-b border-slate-100">
          <h3 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2">
            <Upload className="w-4 h-4 text-savelix-purple" />
            Import YouTube Studio Export (.zip or Totals.csv)
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Supports YouTube Studio ZIP exports containing <code className="font-mono">Totals.csv</code>, <code className="font-mono">Table data.csv</code>, and <code className="font-mono">Chart data.csv</code>. Zero-view days are preserved as 0.
          </p>
        </div>

        {canUpload ? (
          <form onSubmit={handleUpload} className="mt-4 grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
            <div className="md:col-span-3">
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                YouTube Export File (.zip or .csv)
              </label>
              <input
                type="file"
                accept=".zip,.csv,application/zip,text/csv"
                onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                className="block w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-3.5 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-savelix-lavender/70 file:text-savelix-plum hover:file:bg-savelix-lavender"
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
                <span>Replace overlapping CSV-imported dates/totals (corrected export)</span>
              </label>
              <span className="text-[11px] text-slate-400">
                Missing dates outside Totals.csv are never generated automatically.
              </span>
            </div>
          </form>
        ) : (
          <div className="mt-4 flex items-center gap-2 text-xs text-slate-600 bg-slate-50 p-3 rounded-xl border border-slate-200">
            <Info className="w-4 h-4 text-slate-500 flex-shrink-0" />
            <span>CSV/ZIP upload is restricted to Administrator roles (`super_admin` or `admin`). You can inspect persisted historical data below.</span>
          </div>
        )}
      </Card>

      {/* Historical Date & Date-Range Filters */}
      <Card variant="elevated" className="border-slate-200/90">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-savelix-purple" />
              Single Day Filter
            </label>
            <input
              type="date"
              value={singleDay}
              onChange={(e) => handleSingleDaySelect(e.target.value)}
              className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs text-slate-800"
            />
          </div>

          <form onSubmit={handleApplyRange} className="flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Start Date</label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs text-slate-800"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">End Date</label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs text-slate-800"
              />
            </div>
            <Button type="submit" variant="secondary" size="sm" className="text-xs font-semibold">
              Apply Range
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={handleShowAll} className="text-xs">
              All Available History
            </Button>
          </form>
        </div>

        <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center gap-4 text-[11px] text-slate-500">
          <span>
            <strong>Stored History Range:</strong>{' '}
            {report?.available_range?.min_date && report?.available_range?.max_date
              ? `${report.available_range.min_date} to ${report.available_range.max_date}`
              : 'None'}
          </span>
          {report?.selected_range?.start_date && report?.selected_range?.end_date && (
            <span>
              <strong>Selected Filter:</strong> {report.selected_range.start_date} to {report.selected_range.end_date}
            </span>
          )}
        </div>
      </Card>

      {/* Main Data Views */}
      {!report?.has_data ? (
        <EmptyState
          icon={Video}
          title="No YouTube Analytics for Selected Period"
          description="No imported YouTube records exist in PostgreSQL for the requested date or range. Upload a YouTube Studio ZIP export or select a date within your stored history."
        />
      ) : (
        <>
          {/* Daily Summary Cards */}
          {report.daily_summary && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <Card variant="elevated" className="p-4 border-slate-200/90">
                <span className="text-[11px] font-semibold text-slate-500 block">Daily Views (Selected Range)</span>
                <span className="text-2xl font-extrabold text-slate-900 mt-1 block font-mono">
                  {report.daily_summary.total_views.toLocaleString('en-IN')}
                </span>
              </Card>
              <Card variant="elevated" className="p-4 border-slate-200/90">
                <span className="text-[11px] font-semibold text-slate-500 block">Days With Stored Records</span>
                <span className="text-2xl font-extrabold text-slate-900 mt-1 block font-mono">
                  {report.daily_summary.day_count}
                </span>
              </Card>
              <Card variant="elevated" className="p-4 border-slate-200/90">
                <span className="text-[11px] font-semibold text-slate-500 block">Zero-View Days (Actual 0s)</span>
                <span className="text-2xl font-extrabold text-slate-900 mt-1 block font-mono">
                  {report.daily_summary.zero_view_days}
                </span>
              </Card>
            </div>
          )}

          {/* Period Totals from Table data.csv */}
          {report.period_totals.length > 0 && (
            <Card variant="elevated" className="border-slate-200/90">
              <h3 className="text-sm sm:text-base font-bold text-slate-900 pb-3 border-b border-slate-100">
                Export Period Aggregate Totals (`Table data.csv`)
              </h3>
              <div className="mt-4 overflow-x-auto">
                <table className="min-w-full text-xs text-left">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                      <th className="py-2 pr-4">Export Period</th>
                      <th className="py-2 pr-4 text-right">Views</th>
                      <th className="py-2 pr-4 text-right">Watch Time (hrs)</th>
                      <th className="py-2 pr-4 text-right">Subscribers</th>
                      <th className="py-2 pr-4 text-right">Thumbnail Impressions</th>
                      <th className="py-2 text-right">Thumbnail CTR (%)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {report.period_totals.map((pt) => (
                      <tr key={`${pt.reporting_period_start}-${pt.reporting_period_end}`}>
                        <td className="py-2.5 pr-4 font-mono text-slate-700">
                          {pt.reporting_period_start} to {pt.reporting_period_end}
                        </td>
                        <td className="py-2.5 pr-4 text-right font-mono font-bold">{pt.views}</td>
                        <td className="py-2.5 pr-4 text-right font-mono">{pt.watch_time_hours}</td>
                        <td className="py-2.5 pr-4 text-right font-mono">{pt.subscribers}</td>
                        <td className="py-2.5 pr-4 text-right font-mono">{pt.thumbnail_impressions}</td>
                        <td className="py-2.5 text-right font-mono">{pt.thumbnail_ctr_pct}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          {/* Daily Views Breakdown from Totals.csv */}
          <Card variant="elevated" className="border-slate-200/90">
            <h3 className="text-sm sm:text-base font-bold text-slate-900 pb-3 border-b border-slate-100">
              Daily Views Breakdown (`Totals.csv`)
            </h3>
            {report.daily_views.length === 0 ? (
              <p className="text-xs text-slate-500 mt-3">No daily rows stored for the selected date range.</p>
            ) : (
              <div className="mt-4 overflow-x-auto max-h-96">
                <table className="min-w-full text-xs text-left">
                  <thead className="sticky top-0 bg-white">
                    <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                      <th className="py-2 pr-4">Date</th>
                      <th className="py-2 text-right">Views</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {report.daily_views.map((day) => (
                      <tr key={day.date} className="hover:bg-slate-50/70">
                        <td className="py-2 pr-4 font-mono text-slate-700">{day.date}</td>
                        <td className="py-2 text-right font-mono font-bold text-slate-900">{day.views}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          {/* Conditional Video-Level Breakdown */}
          <Card variant="elevated" className="border-slate-200/90">
            <h3 className="text-sm sm:text-base font-bold text-slate-900 pb-3 border-b border-slate-100">
              Video-Level Metrics (`Table data.csv` / `Chart data.csv`)
            </h3>
            {report.videos.length === 0 ? (
              <p className="text-xs text-slate-500 mt-3">
                No individual video-level rows were present in the imported YouTube exports for this period.
              </p>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="min-w-full text-xs text-left">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                      <th className="py-2 pr-4">Video ID</th>
                      <th className="py-2 pr-4">Title</th>
                      <th className="py-2 pr-4">Published</th>
                      <th className="py-2 pr-4 text-right">Views</th>
                      <th className="py-2 pr-4 text-right">Watch Hrs</th>
                      <th className="py-2 pr-4 text-right">Subscribers</th>
                      <th className="py-2 text-right">CTR (%)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {report.videos.map((v) => (
                      <tr key={`${v.reporting_period_start}-${v.video_id}`}>
                        <td className="py-2 pr-4 font-mono text-slate-700">{v.video_id}</td>
                        <td className="py-2 pr-4 font-medium text-slate-900">{v.video_title || '—'}</td>
                        <td className="py-2 pr-4 font-mono text-slate-600">{v.video_publish_time || '—'}</td>
                        <td className="py-2 pr-4 text-right font-mono font-bold">{v.views}</td>
                        <td className="py-2 pr-4 text-right font-mono">{v.watch_time_hours}</td>
                        <td className="py-2 pr-4 text-right font-mono">{v.subscribers}</td>
                        <td className="py-2 text-right font-mono">{v.thumbnail_ctr_pct}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}

      {/* Import History */}
      <Card variant="elevated" className="border-slate-200/90">
        <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2 pb-3 border-b border-slate-100">
          <FileArchive className="w-4 h-4 text-savelix-purple" />
          YouTube Export Import History
        </h3>
        {!report?.import_history?.length ? (
          <p className="text-xs text-slate-500 mt-3">No YouTube exports imported yet.</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="min-w-full text-xs text-left">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                  <th className="py-2 pr-4">Imported At</th>
                  <th className="py-2 pr-4">File Name</th>
                  <th className="py-2 pr-4">Mode</th>
                  <th className="py-2 pr-4">Export Window</th>
                  <th className="py-2 pr-4">Daily Data Range</th>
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
                    <td className="py-2 pr-4 font-mono whitespace-nowrap">
                      {imp.reporting_period_start && imp.reporting_period_end
                        ? `${imp.reporting_period_start} to ${imp.reporting_period_end}`
                        : '—'}
                    </td>
                    <td className="py-2 pr-4 font-mono whitespace-nowrap">
                      {imp.daily_data_start && imp.daily_data_end
                        ? `${imp.daily_data_start} to ${imp.daily_data_end}`
                        : '—'}
                    </td>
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

export default YouTubeAnalyticsPage;
