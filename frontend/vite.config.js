import { execFileSync } from 'node:child_process';
import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import autoprefixer from 'autoprefixer';
import { sentryVitePlugin } from '@sentry/vite-plugin';

function resolveRevision() {
  const commit = [process.env.RENDER_GIT_COMMIT, process.env.VERCEL_GIT_COMMIT_SHA,
    process.env.COMMIT_REF, process.env.GITHUB_SHA].find(value => /^[a-f0-9]{40}$/i.test(value || ''));
  if (commit) return commit;
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

const revision = resolveRevision();
const buildId = process.env.VITE_APP_BUILD_ID || revision || String(Date.now());

// Sourcemap upload needs a write-scoped auth token, which only exists in CI or
// on a release machine — never in a normal `npm run dev`/`npm run build`. When
// any of the three are absent the plugin is left out entirely, so a local build
// behaves exactly as it did before Sentry was introduced.
const sentryUploadEnabled = Boolean(
  process.env.SENTRY_AUTH_TOKEN && process.env.SENTRY_ORG && process.env.SENTRY_PROJECT
);

export default defineConfig({
  base: '/',
  cacheDir: 'node_modules/.vite-tailwind4',
  define: {
    __HDMARKET_BUILD_ID__: JSON.stringify(buildId)
  },
  plugins: [
    {
      name: 'release-metadata',
      apply: 'build',
      transformIndexHtml() {
        return [{ tag: 'meta', attrs: { name: 'hdmarket-revision', content: revision || 'unknown' }, injectTo: 'head' }];
      }
    },
    {
      name: 'local-development-manifest',
      apply: 'serve',
      transformIndexHtml(html) {
        return html.replace(/<link rel="manifest"[^>]*>/, '<link rel="manifest" href="/manifest.webmanifest" />');
      }
    },
    tailwindcss(),
    ...(sentryUploadEnabled
      ? [
          sentryVitePlugin({
            org: process.env.SENTRY_ORG,
            project: process.env.SENTRY_PROJECT,
            authToken: process.env.SENTRY_AUTH_TOKEN,
            // Must match the `release` reported by src/utils/errorTracking.js,
            // otherwise Sentry can't match an event to these sourcemaps.
            release: { name: buildId },
            sourcemaps: {
              // Delete the .map files after upload so minified sourcemaps are
              // never served publicly from dist/.
              filesToDeleteAfterUpload: ['./dist/**/*.map']
            }
          })
        ]
      : [])
  ],
  esbuild: {
    drop: ['console', 'debugger']
  },
  css: {
    postcss: {
      plugins: [autoprefixer()]
    }
  },
  build: {
    // Only emitted for release builds, where the plugin above uploads and then
    // deletes them. Left off locally to keep dist/ small and build times down.
    sourcemap: sentryUploadEnabled,
    chunkSizeWarningLimit: 1600,
    rollupOptions: {
      output: {
        manualChunks(id) {
          // The lazy-route loader is also needed at startup. Keep it out of optional PDF bundles.
          if (id === '\0vite/preload-helper.js') return 'route-loader';
          if (!id.includes('node_modules')) return undefined;
          if (id.includes('exceljs')) return 'vendor-exceljs';
          if (id.includes('xlsx')) return 'vendor-xlsx';
          if (id.includes('jspdf') || id.includes('html2canvas')) return 'vendor-pdf';
          if (id.includes('recharts') || id.includes('d3-')) return 'vendor-charts';
          if (id.includes('framer-motion') || id.includes('/motion/')) return 'vendor-motion';
          if (id.includes('@tanstack/react-query')) return 'vendor-query';
          if (id.includes('socket.io-client')) return 'vendor-socket';
          if (id.includes('firebase')) return 'vendor-firebase';
          // Heavy optional libraries — only loaded when their feature opens.
          if (id.includes('@huggingface') || id.includes('transformers') || id.includes('onnxruntime')) return 'vendor-ml';
          if (id.includes('heic2any')) return 'vendor-heic';
          if (id.includes('hls.js') || id.includes('/hls/')) return 'vendor-video';
          if (id.includes('react') || id.includes('react-dom') || id.includes('react-router-dom')) {
            return 'vendor-react';
          }
          return undefined;
        }
      }
    }
  }
});
