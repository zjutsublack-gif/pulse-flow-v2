import http from 'http';
import path from 'path';
import express from 'express';
import dotenv from 'dotenv';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import { createApiApp } from './src/server/createApiApp.ts';
import { whatsappManager } from './src/server/whatsappService.ts';

dotenv.config();

async function bootstrap() {
  const app = createApiApp();
  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  // Handle WebSocket upgrade exclusively for /ws/whatsapp so Vite HMR doesn't conflict
  server.on('upgrade', (req, socket, head) => {
    const pathname = new URL(req.url || '/', 'http://localhost').pathname;
    if (pathname === '/ws/whatsapp') {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    }
  });

  wss.on('connection', (ws: WebSocket) => {
    // Send current session snapshots on connect
    for (const snap of whatsappManager.listSessions()) {
      ws.send(JSON.stringify({ type: 'session_update', session: snap }));
    }
    const unsubscribe = whatsappManager.subscribe((event) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(event));
      }
    });
    ws.on('close', () => {
      unsubscribe();
    });
  });

  // Restore persisted WhatsApp auth sessions cleanly in background
  void whatsappManager.restorePersistedSessions();

  // --- Vite Middleware in Dev / Static dist in Production ---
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

  const port = Number(process.env.PORT || 3000);
  server.listen(port, '0.0.0.0', () => {
    console.log(`PulseFlow AI listening on http://0.0.0.0:${port}`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
