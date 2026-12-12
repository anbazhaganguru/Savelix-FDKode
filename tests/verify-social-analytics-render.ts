import assert from 'node:assert/strict';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { Video } from 'lucide-react';
import { AuthProvider } from '../src/crm/context/AuthContext.js';
import { EmptyState } from '../src/crm/components/ui/EmptyState.js';
import { AnalyticsShellPage } from '../src/crm/pages/analytics/AnalyticsShellPage.js';
import { InstagramAnalyticsPage } from '../src/crm/pages/analytics/InstagramAnalyticsPage.js';
import { YouTubeAnalyticsPage } from '../src/crm/pages/analytics/YouTubeAnalyticsPage.js';
import { WebsiteAnalyticsPage } from '../src/crm/pages/analytics/WebsiteAnalyticsPage.js';
import { PlatformAppIcon } from '../src/crm/components/analytics/PlatformAppIcon.js';
import { InstagramAnalyticsCharts, YouTubeAnalyticsCharts } from '../src/crm/components/analytics/SocialAnalyticsCharts.js';

function renderWithProviders(element: React.ReactElement): string {
  return renderToString(
    React.createElement(
      MemoryRouter,
      null,
      React.createElement(AuthProvider, null, element)
    )
  );
}

console.log('--- SAVELIX Social Analytics Initial Render Regression Tests ---');

// 1. EmptyState renders cleanly both with explicit icon and without icon prop
const emptyWithIconHtml = renderWithProviders(
  React.createElement(EmptyState, {
    icon: Video,
    title: 'Explicit Icon Empty State',
    description: 'Explicit icon test description'
  })
);
assert.ok(emptyWithIconHtml.includes('Explicit Icon Empty State'));
assert.ok(emptyWithIconHtml.includes('<svg'));

const emptyFallbackHtml = renderWithProviders(
  React.createElement(EmptyState, {
    title: 'Fallback Icon Empty State',
    description: 'Fallback icon test description'
  })
);
assert.ok(emptyFallbackHtml.includes('Fallback Icon Empty State'));
assert.ok(emptyFallbackHtml.includes('<svg'));
console.log('  ✓ 1. EmptyState renders cleanly with explicit icon and with fallback when icon is omitted');

// 2. AnalyticsShellPage initial render
const hubHtml = renderWithProviders(React.createElement(AnalyticsShellPage));
assert.ok(hubHtml.includes('SAVELIX Website Analytics'));
assert.ok(hubHtml.includes('YouTube Analytics'));
assert.ok(hubHtml.includes('Instagram Analytics'));
console.log('  ✓ 2. AnalyticsShellPage initial render succeeds');

// 3. YouTubeAnalyticsPage initial render (previously crashed with invalid EmptyState element type)
const ytHtml = renderWithProviders(React.createElement(YouTubeAnalyticsPage));
assert.ok(ytHtml.includes('No YouTube Analytics for Selected Period'));
assert.ok(ytHtml.includes('<svg'));
console.log('  ✓ 3. YouTubeAnalyticsPage initial render succeeds with EmptyState icon');

// 4. InstagramAnalyticsPage initial render (previously crashed with invalid EmptyState element type)
const igHtml = renderWithProviders(React.createElement(InstagramAnalyticsPage));
assert.ok(igHtml.includes('No Instagram Snapshot Data for Selected Period'));
assert.ok(igHtml.includes('<svg'));
console.log('  ✓ 4. InstagramAnalyticsPage initial render succeeds with EmptyState icon');

// 5. WebsiteAnalyticsPage initial render remains intact
const webHtml = renderWithProviders(React.createElement(WebsiteAnalyticsPage));
assert.ok(webHtml.includes('Website Performance'));
assert.ok(webHtml.includes('Website Visitor Insights'));
assert.ok(!webHtml.includes('VITE_GA4_MEASUREMENT_ID'));
console.log('  ✓ 5. WebsiteAnalyticsPage initial render and admin-friendly wording remain intact');

// 6. PlatformAppIcon & Populated Social Analytics Charts render cleanly
for (const platform of ['instagram', 'facebook', 'youtube', 'website'] as const) {
  const iconHtml = renderToString(React.createElement(PlatformAppIcon, { platform }));
  assert.ok(iconHtml.includes('<svg'));
}

const igChartHtml = renderToString(
  React.createElement(InstagramAnalyticsCharts, {
    report: {
      platform: 'instagram',
      account_id: '17841470976576240',
      account_username: 'manasu_mukkiyam',
      has_data: true,
      selected_snapshot_date: '2026-12-13',
      selected_range: null,
      available_snapshot_dates: ['2026-12-13'],
      available_range: { min_date: '2026-12-13', max_date: '2026-12-13' },
      snapshot_totals: {
        views: 1558,
        reach: 1314,
        likes: 23,
        shares: 0,
        follows: 0,
        comments: 0,
        saves: 0,
        post_count: 1
      },
      posts: [
        {
          post_id: '18012537113990908',
          account_id: '17841470976576240',
          account_username: 'manasu_mukkiyam',
          account_name: 'Dr.Jaya_Psychologist',
          description: 'Test reel',
          duration_sec: 49,
          publish_time: '2026-11-30 09:24',
          permalink: 'https://www.instagram.com/reel/DgX7im0OaKW/',
          post_type: 'IG reel',
          snapshot_date: '2026-12-13',
          views: 1558,
          reach: 1314,
          likes: 23,
          shares: 0,
          follows: 0,
          comments: 0,
          saves: 0
        }
      ],
      import_history: []
    }
  })
);
assert.ok(igChartHtml.includes('Views &amp; Reach Comparison'));
assert.ok(igChartHtml.includes('1,558'));

const ytChartHtml = renderToString(
  React.createElement(YouTubeAnalyticsCharts, {
    report: {
      platform: 'youtube',
      has_data: true,
      selected_range: { start_date: '2026-11-14', end_date: '2026-12-11' },
      available_range: { min_date: '2026-11-14', max_date: '2026-12-12' },
      daily_views: [
        { date: '2026-11-14', views: 0 },
        { date: '2026-12-11', views: 0 }
      ],
      daily_summary: { total_views: 0, day_count: 2, zero_view_days: 2 },
      period_totals: [],
      videos: [],
      import_history: []
    }
  })
);
assert.ok(ytChartHtml.includes('Daily Channel Views Trend'));
assert.ok(ytChartHtml.includes('0 views'));
assert.ok(!ytChartHtml.includes('Top Videos by Views'));
console.log('  ✓ 6. PlatformAppIcon and populated Instagram/YouTube charts render cleanly');

console.log('ALL 6 SOCIAL ANALYTICS INITIAL RENDER CHECKS PASSED');
