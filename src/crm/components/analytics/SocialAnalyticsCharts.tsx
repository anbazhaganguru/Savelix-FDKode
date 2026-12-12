import React, { useState } from 'react';
import { Card } from '../ui/Card.js';
import type { InstagramAnalyticsReport, YouTubeAnalyticsReport } from '../../types/analytics.js';

function formatNumber(n: number): string {
  return n.toLocaleString('en-IN');
}

function formatShortDate(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monthIdx = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  if (monthIdx < 0 || monthIdx > 11 || Number.isNaN(day)) return isoDate;
  return `${months[monthIdx]} ${day}`;
}

/**
 * Instagram visual charts built strictly from persisted report snapshot_totals and posts.
 * Never derives synthetic metrics or fills missing dates.
 */
export const InstagramAnalyticsCharts: React.FC<{ report: InstagramAnalyticsReport }> = ({ report }) => {
  const [hoveredPostKey, setHoveredPostKey] = useState<string | null>(null);
  const totals = report.snapshot_totals;

  if (!report.has_data || !totals) {
    return null;
  }

  const maxPostMetric = Math.max(
    ...report.posts.flatMap((p) => [p.views, p.reach]),
    1
  );

  const engagementItems = [
    { label: 'Likes', value: totals.likes, barClass: 'bg-rose-500' },
    { label: 'Shares', value: totals.shares, barClass: 'bg-fuchsia-500' },
    { label: 'Comments', value: totals.comments, barClass: 'bg-violet-500' },
    { label: 'Saves', value: totals.saves, barClass: 'bg-amber-500' },
    { label: 'Follows', value: totals.follows, barClass: 'bg-emerald-500' }
  ];
  const maxEngagement = Math.max(...engagementItems.map((i) => i.value), 1);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      {/* Chart 1: Views vs Reach across reported posts */}
      <Card variant="elevated" className="border-slate-200/90">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3.5 border-b border-slate-100">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-900">
              Views &amp; Reach Comparison
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {report.selected_snapshot_date
                ? `Lifetime totals per post as of ${report.selected_snapshot_date}`
                : 'Reported posts across selected snapshot dates'}
            </p>
          </div>
          <div className="flex items-center gap-3 text-[11px] font-semibold text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-pink-500" /> Views
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-savelix-purple" /> Reach
            </span>
          </div>
        </div>

        <div className="mt-4 space-y-3.5">
          {report.posts.slice(0, 8).map((post) => {
            const key = `${post.snapshot_date}-${post.post_id}`;
            const viewsPct = post.views > 0 ? Math.max(4, Math.round((post.views / maxPostMetric) * 100)) : 0;
            const reachPct = post.reach > 0 ? Math.max(4, Math.round((post.reach / maxPostMetric) * 100)) : 0;
            const isHovered = hoveredPostKey === key;

            return (
              <div
                key={key}
                onMouseEnter={() => setHoveredPostKey(key)}
                onMouseLeave={() => setHoveredPostKey(null)}
                className={`p-3 rounded-xl border transition-colors ${
                  isHovered ? 'border-pink-200 bg-pink-50/30' : 'border-slate-100 bg-slate-50/40'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs mb-2">
                  <span className="font-semibold text-slate-800 truncate max-w-[210px] sm:max-w-[260px]">
                    {post.post_type || 'Post'} · {post.publish_time ? post.publish_time.slice(0, 10) : post.snapshot_date}
                  </span>
                  <span className="text-[11px] font-mono text-slate-500">
                    Views {formatNumber(post.views)} · Reach {formatNumber(post.reach)} · Likes {formatNumber(post.likes)}
                  </span>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center gap-2">
                    <span className="w-11 text-[11px] text-slate-500 font-medium">Views</span>
                    <div className="flex-1 h-2.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-pink-500 rounded-full transition-all duration-300"
                        style={{ width: `${viewsPct}%` }}
                      />
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-11 text-[11px] text-slate-500 font-medium">Reach</span>
                    <div className="flex-1 h-2.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-savelix-purple rounded-full transition-all duration-300"
                        style={{ width: `${reachPct}%` }}
                      />
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      {/* Chart 2: Engagement breakdown (actual reported counts, keeping 0s explicit) */}
      <Card variant="elevated" className="border-slate-200/90">
        <div className="flex items-center justify-between gap-2 pb-3.5 border-b border-slate-100">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-900">
              Audience Interactions Breakdown
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Actual reported engagement counts across {formatNumber(totals.post_count)} post(s)
            </p>
          </div>
          <span className="text-[11px] font-medium text-slate-400 whitespace-nowrap">
            {report.selected_snapshot_date || 'Selected Range'}
          </span>
        </div>

        <div className="mt-4 space-y-3.5">
          {engagementItems.map((item) => {
            const widthPct = item.value > 0 ? Math.max(5, Math.round((item.value / maxEngagement) * 100)) : 0;
            return (
              <div key={item.label} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700">{item.label}</span>
                  <span className="font-mono font-bold text-slate-900">{formatNumber(item.value)}</span>
                </div>
                <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden p-0.5">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${item.barClass}`}
                    style={{ width: `${widthPct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>

        <p className="mt-5 pt-3 border-t border-slate-100 text-[11px] text-slate-500">
          Instagram exports provide cumulative lifetime metrics per post snapshot rather than daily activity logs.
        </p>
      </Card>
    </div>
  );
};

/**
 * YouTube visual charts built strictly from daily_views and conditional video records.
 * Preserves actual 0-view days cleanly and never invents missing days or fake trends.
 */
export const YouTubeAnalyticsCharts: React.FC<{ report: YouTubeAnalyticsReport }> = ({ report }) => {
  const [hoveredDayIdx, setHoveredDayIdx] = useState<number | null>(null);

  if (!report.has_data || report.daily_views.length === 0) {
    return null;
  }

  const days = report.daily_views;
  const maxViews = Math.max(...days.map((d) => d.views), 0);
  const yCeiling = maxViews > 0 ? maxViews : 10;

  // Responsive SVG coordinate canvas
  const svgWidth = 720;
  const svgHeight = 220;
  const padLeft = 40;
  const padRight = 16;
  const padTop = 18;
  const padBottom = 34;
  const plotW = svgWidth - padLeft - padRight;
  const plotH = svgHeight - padTop - padBottom;

  const slotW = plotW / days.length;
  const barW = Math.max(4, Math.min(24, slotW * 0.64));

  const yTicks = maxViews > 0 ? [0, Math.round(maxViews / 2), maxViews] : [0, 5, 10];
  const labelStep = Math.max(1, Math.ceil(days.length / 6));
  const hoveredDay = hoveredDayIdx !== null ? days[hoveredDayIdx] : null;

  return (
    <div className="space-y-6">
      <Card variant="elevated" className="border-slate-200/90">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3.5 border-b border-slate-100">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-900">
              Daily Channel Views Trend
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Showing {days.length} reported day(s) ({days[0].date} to {days[days.length - 1].date})
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
              <span className="w-2.5 h-2.5 rounded-xs bg-rose-500" /> Daily Views
            </span>
            {hoveredDay && (
              <span className="px-2.5 py-1 rounded-lg bg-slate-900 text-white text-[11px] font-mono">
                {hoveredDay.date}: {formatNumber(hoveredDay.views)} views
              </span>
            )}
          </div>
        </div>

        <div className="mt-4 w-full">
          <svg
            viewBox={`0 0 ${svgWidth} ${svgHeight}`}
            className="w-full h-auto overflow-visible select-none"
            role="img"
            aria-label="YouTube Daily Channel Views Chart"
          >
            {/* Horizontal grid lines & Y labels */}
            {yTicks.map((tick) => {
              const y = padTop + plotH - (tick / yCeiling) * plotH;
              return (
                <g key={tick}>
                  <line
                    x1={padLeft}
                    y1={y}
                    x2={svgWidth - padRight}
                    y2={y}
                    stroke={tick === 0 ? '#CBD5E1' : '#F1F5F9'}
                    strokeWidth={tick === 0 ? 1.5 : 1}
                  />
                  <text
                    x={padLeft - 8}
                    y={y + 4}
                    textAnchor="end"
                    className="fill-slate-400 text-[10px] font-mono"
                  >
                    {formatNumber(tick)}
                  </text>
                </g>
              );
            })}

            {/* Bars for each actual reported date */}
            {days.map((day, idx) => {
              const centerX = padLeft + idx * slotW + slotW / 2;
              const barH = day.views > 0 ? Math.max(4, (day.views / yCeiling) * plotH) : 3;
              const y = padTop + plotH - barH;
              const isHovered = hoveredDayIdx === idx;
              const showLabel = idx % labelStep === 0 || idx === days.length - 1;

              return (
                <g
                  key={day.date}
                  onMouseEnter={() => setHoveredDayIdx(idx)}
                  onMouseLeave={() => setHoveredDayIdx(null)}
                  className="cursor-pointer"
                >
                  {/* Transparent hover hit target */}
                  <rect
                    x={padLeft + idx * slotW}
                    y={padTop}
                    width={slotW}
                    height={plotH + 10}
                    fill="transparent"
                  />
                  <rect
                    x={centerX - barW / 2}
                    y={y}
                    width={barW}
                    height={barH}
                    rx={Math.min(4, barW / 2)}
                    className={
                      day.views > 0
                        ? isHovered
                          ? 'fill-rose-600'
                          : 'fill-rose-500'
                        : isHovered
                        ? 'fill-slate-400'
                        : 'fill-slate-200'
                    }
                  />
                  {showLabel && (
                    <text
                      x={centerX}
                      y={svgHeight - 10}
                      textAnchor="middle"
                      className="fill-slate-500 text-[10px] font-mono"
                    >
                      {formatShortDate(day.date)}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        </div>

        {maxViews === 0 && (
          <p className="mt-2 text-[11px] text-slate-500 bg-slate-50 border border-slate-200/70 rounded-xl px-3 py-2">
            All {days.length} reported days in this period recorded <strong>0 views</strong>. Zero values are preserved accurately without synthetic trend lines.
          </p>
        )}
      </Card>

      {/* Conditional Video Views & Watch Time chart (rendered only when actual video rows exist) */}
      {report.videos.length > 0 && (
        <Card variant="elevated" className="border-slate-200/90">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3.5 border-b border-slate-100">
            <div>
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                Top Videos by Views &amp; Watch Time
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Individual video totals reported inside your imported export
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] font-semibold text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-rose-500" /> Views
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-amber-500" /> Watch Hours
              </span>
            </div>
          </div>

          <div className="mt-4 space-y-3">
            {(() => {
              const topVideos = report.videos.slice(0, 8);
              const maxVideoViews = Math.max(...topVideos.map((v) => v.views), 1);
              const maxWatchHrs = Math.max(...topVideos.map((v) => v.watch_time_hours), 1);

              return topVideos.map((video) => {
                const viewsPct = video.views > 0 ? Math.max(4, Math.round((video.views / maxVideoViews) * 100)) : 0;
                const watchPct =
                  video.watch_time_hours > 0 ? Math.max(4, Math.round((video.watch_time_hours / maxWatchHrs) * 100)) : 0;

                return (
                  <div
                    key={`${video.reporting_period_start}-${video.video_id}`}
                    className="p-3 rounded-xl border border-slate-100 bg-slate-50/40"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs mb-2">
                      <span className="font-semibold text-slate-800 truncate max-w-[260px]">
                        {video.video_title || video.video_id}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500">
                        {formatNumber(video.views)} views · {video.watch_time_hours} hrs · {formatNumber(video.subscribers)} subs
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2">
                        <span className="w-16 text-[11px] text-slate-500">Views</span>
                        <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                          <div className="h-full bg-rose-500 rounded-full" style={{ width: `${viewsPct}%` }} />
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="w-16 text-[11px] text-slate-500">Watch Hrs</span>
                        <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                          <div className="h-full bg-amber-500 rounded-full" style={{ width: `${watchPct}%` }} />
                        </div>
                      </div>
                    </div>
                  </div>
                );
              });
            })()}
          </div>
        </Card>
      )}
    </div>
  );
};
