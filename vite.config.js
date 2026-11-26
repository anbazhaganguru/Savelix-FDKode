import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Dynamically resolves the base path:
 * 1. Explicit VITE_BASE_PATH if supplied (e.g. custom domain or specific path)
 * 2. In GitHub Actions, derive /<repo-name>/ from GITHUB_REPOSITORY (unless root user page *.github.io)
 * 3. Default to '/' for standard local development
 */
const getBase = () => {
  if (process.env.VITE_BASE_PATH) {
    const customBase = process.env.VITE_BASE_PATH.trim();
    if (customBase === '') return '/';
    return customBase.endsWith('/') ? customBase : `${customBase}/`;
  }
  if (process.env.GITHUB_REPOSITORY) {
    const repoParts = process.env.GITHUB_REPOSITORY.split('/');
    const repoName = repoParts[1];
    if (repoName && !repoName.endsWith('.github.io')) {
      return `/${repoName}/`;
    }
  }
  return '/';
};

// https://vite.dev/config/
export default defineConfig(({ mode, command }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const isProduction = mode === 'production';
  const isPreview = mode === 'preview' || env.VITE_PREVIEW_MODE === 'true' || process.env.VITE_PREVIEW_MODE === 'true';
  const apiBaseUrl = (env.VITE_API_BASE_URL || process.env.VITE_API_BASE_URL || '').trim();

  // Handle preview builds (e.g. GitHub Pages static showcase without live backend API)
  if (isPreview) {
    console.log('\n[PREVIEW BUILD] Building static preview mode for GitHub Pages.');
    console.log('[PREVIEW BUILD] Note: Live backend API and PostgreSQL database are NOT connected in preview mode.\n');
  } else if (isProduction && command === 'build') {
    // Enforce mandatory and valid VITE_API_BASE_URL for production builds
    if (!apiBaseUrl) {
      throw new Error(
        '\n[FATAL CONFIGURATION ERROR] VITE_API_BASE_URL is missing for production build.\n' +
        'Production builds require an explicitly configured backend API URL and cannot default to localhost.\n' +
        'Please configure VITE_API_BASE_URL in your build environment (e.g. GitHub Repository Settings -> Secrets and variables -> Actions -> Variables -> VITE_API_BASE_URL).\n'
      );
    }

    try {
      const parsed = new URL(apiBaseUrl);
      const hostname = parsed.hostname.toLowerCase();
      if (['localhost', '127.0.0.1', '0.0.0.0', '::1'].includes(hostname)) {
        throw new Error(
          `\n[FATAL CONFIGURATION ERROR] VITE_API_BASE_URL cannot point to localhost/loopback in production (${apiBaseUrl}).\n` +
          'Please specify a valid public HTTPS API endpoint (e.g. https://<your-api-domain>/api/v1).\n'
        );
      }
      if (!['http:', 'https:'].includes(parsed.protocol)) {
        throw new Error(
          `\n[FATAL CONFIGURATION ERROR] VITE_API_BASE_URL must use http or https protocol (${apiBaseUrl}).\n`
        );
      }
    } catch (urlErr) {
      if (urlErr.message.includes('[FATAL CONFIGURATION ERROR]')) {
        throw urlErr;
      }
      throw new Error(
        `\n[FATAL CONFIGURATION ERROR] VITE_API_BASE_URL is not a valid URL: "${apiBaseUrl}".\n` +
        'Expected a valid URL such as "https://<your-api-domain>/api/v1".\n'
      );
    }
  }

  return {
    base: getBase(),
    define: {
      'import.meta.env.VITE_PREVIEW_MODE': JSON.stringify(isPreview ? 'true' : 'false')
    },
    server: {
      proxy: {
        '/api': {
          target: 'http://localhost:4000',
          changeOrigin: true,
          secure: false,
        },
      },
    },
    plugins: [
      react(),
      // SPA Fallback: generates dist/404.html from dist/index.html on build for GitHub Pages route refresh
      {
        name: 'copy-404-for-github-pages',
        closeBundle() {
          const distDir = path.resolve(__dirname, 'dist');
          const indexHtml = path.join(distDir, 'index.html');
          const notFoundHtml = path.join(distDir, '404.html');
          if (fs.existsSync(indexHtml)) {
            fs.copyFileSync(indexHtml, notFoundHtml);
          }
        },
      },
    ],
  };
});
