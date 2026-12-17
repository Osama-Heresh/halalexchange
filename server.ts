import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { isPostgresConfigured } from './src/db/index.ts';
import { getServerConfig } from './src/server/config/env.ts';
import { attachCorrelationId } from './src/server/middleware/auth.ts';
import { createApiV1Router } from './src/server/routes/apiV1.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const config = getServerConfig();
  const app = express();
  app.set('trust proxy', 1);

  app.use(express.json({ limit: '256kb' }));
  app.use(attachCorrelationId);

  // Mount separated v1 API boundaries (no Phase 0 role-preview middleware)
  app.use('/api/v1', createApiV1Router());

  // SEO Crawl & Sitemap Endpoints
  app.get('/robots.txt', (req, res) => {
    const appUrl = (process.env['APP_URL'] && process.env['APP_URL'] !== 'MY_APP_URL'
      ? process.env['APP_URL']
      : `${req.protocol}://${req.get('host') ?? 'localhost:3000'}`
    ).replace(/\/+$/, '');

    res.type('text/plain').send(
      [
        'User-agent: *',
        'Allow: /',
        'Disallow: /api/',
        'Disallow: /portal/',
        `Sitemap: ${appUrl}/sitemap.xml`,
      ].join('\n'),
    );
  });

  app.get('/sitemap.xml', (req, res) => {
    const appUrl = (process.env['APP_URL'] && process.env['APP_URL'] !== 'MY_APP_URL'
      ? process.env['APP_URL']
      : `${req.protocol}://${req.get('host') ?? 'localhost:3000'}`
    ).replace(/\/+$/, '');

    const publicPaths = [
      '/',
      '/about',
      '/how-it-works',
      '/sharia-certification',
      '/listing-requirements',
      '/governance',
      '/security',
      '/faq',
      '/contact',
      '/certificates',
      '/legal/terms',
      '/legal/privacy',
      '/legal/risk-disclosure',
      '/legal/cookies',
    ];

    const urlEntries = publicPaths
      .map((p) => {
        const loc = `${appUrl}${p}`;
        return [
          '  <url>',
          `    <loc>${loc}</loc>`,
          `    <xhtml:link rel="alternate" hreflang="en" href="${loc}?lang=en" />`,
          `    <xhtml:link rel="alternate" hreflang="ar" href="${loc}?lang=ar" />`,
          `    <xhtml:link rel="alternate" hreflang="x-default" href="${loc}" />`,
          '  </url>',
        ].join('\n');
      })
      .join('\n');

    const xml = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
      urlEntries,
      '</urlset>',
    ].join('\n');

    res.type('application/xml').send(xml);
  });

  if (config.nodeEnv !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(config.port, '0.0.0.0', () => {
    console.log(
      `Halal Exchange Phase 1 server listening on port ${config.port} [mode=${config.executionMode}, pgConfigured=${isPostgresConfigured()}, redisConfigured=${config.redisConfigured}, objectStorageConfigured=${config.objectStorageConfigured}]`,
    );
  });
}

startServer().catch((error) => {
  console.error('Failed to start Halal Exchange server:', error);
  process.exit(1);
});
