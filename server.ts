import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import http from 'http';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { CONFIG } from './server/config.ts';
import { initializeDatabase } from './server/db/index.ts';
import { wsHub } from './server/realtime/wsHub.ts';
import { apiRouter } from './server/routes/api.ts';
import { startBackgroundWorkers, stopBackgroundWorkers } from './server/services/outboxWorker.ts';

async function bootstrap() {
  await initializeDatabase();

  const app = express();
  app.set('trust proxy', 1);

  // Security headers tuned for iframe preview compatibility
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
      frameguard: false,
    })
  );
  app.use(express.json({ limit: '256kb' }));

  // Mount REST API
  app.use('/api', apiRouter);

  const server = http.createServer(app);
  wsHub.attach(server);
  startBackgroundWorkers();

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(CONFIG.PORT, '0.0.0.0', () => {
    console.log(`[ReserveBridge] Server listening on http://localhost:${CONFIG.PORT}`);
  });

  const shutdown = () => {
    stopBackgroundWorkers();
    server.close(() => process.exit(0));
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

bootstrap().catch((err) => {
  console.error('[ReserveBridge] Fatal boot error:', err);
  process.exit(1);
});
