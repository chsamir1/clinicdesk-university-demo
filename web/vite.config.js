import fs from 'node:fs';
import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

/**
 * Writes Netlify's _redirects and the sitemap at build time from environment
 * values, so no address is written in source (Section 6.6, rules 1 and 2).
 *   API_ORIGIN      Render address, for the /api/* forwarding rule (M-R20)
 *   VITE_SITE_URL   public site address for sitemap.xml
 */
function deployFiles(env) {
  return {
    name: 'clinicdesk-deploy-files',
    apply: 'build',
    closeBundle() {
      const out = path.resolve('dist');
      const api = (process.env.API_ORIGIN || env.API_ORIGIN || '').replace(/\/$/, '');
      const lines = [];
      if (api) lines.push(`/api/*  ${api}/api/:splat  200!`);
      lines.push('/*  /index.html  200');
      fs.writeFileSync(path.join(out, '_redirects'), `${lines.join('\n')}\n`);
      const site = (env.VITE_SITE_URL || '').replace(/\/$/, '');
      const pages = ['/', '/doctors', '/book', '/my-bookings', '/contact', '/privacy', '/terms', '/status'];
      const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pages
        .map((p) => `  <url><loc>${site}${p}</loc></url>`)
        .join('\n')}\n</urlset>\n`;
      fs.writeFileSync(path.join(out, 'sitemap.xml'), sitemap);
      fs.writeFileSync(path.join(out, 'robots.txt'), `User-agent: *\nDisallow: /admin\nDisallow: /doctor\nDisallow: /staff\nAllow: /\n${site ? `Sitemap: ${site}/sitemap.xml\n` : ''}`);
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [react(), deployFiles(env)],
    server: {
      port: 5173,
      // The dev server forwards /api to the API address read from the ignored .env file.
      proxy: env.VITE_API_URL ? { '/api': { target: env.VITE_API_URL, changeOrigin: true } } : undefined,
    },
    preview: {
      port: 4173,
      proxy: env.VITE_API_URL ? { '/api': { target: env.VITE_API_URL, changeOrigin: true } } : undefined,
    },
    build: {
      target: 'es2020',
      sourcemap: false,
      reportCompressedSize: true,
      chunkSizeWarningLimit: 400,
    },
  };
});
