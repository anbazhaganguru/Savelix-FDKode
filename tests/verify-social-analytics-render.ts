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
assert.ok(webHtml.includes('SAVELIX Website Telemetry'));
console.log('  ✓ 5. WebsiteAnalyticsPage initial render remains intact');

console.log('ALL 5 SOCIAL ANALYTICS INITIAL RENDER CHECKS PASSED');
