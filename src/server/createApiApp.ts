import express, { type Express, type Request, type Response } from 'express';
import {
  personalizeLeadOutreach,
  suggestInboxReplies,
  classifyInboundReply,
} from './aiService.ts';
import { getGmailProfile, sendGmailMessage, listGmailMessages } from './gmailService.ts';

const IS_VERCEL = Boolean(process.env.VERCEL);
const EXTERNAL_WA_URL = (process.env.WHATSAPP_SERVICE_URL || '').replace(/\/+$/, '');

async function getWhatsappManager() {
  const mod = await import('./whatsappService.ts');
  return mod.whatsappManager;
}

async function proxyToExternalWhatsapp(req: Request, res: Response): Promise<void> {
  const targetUrl = `${EXTERNAL_WA_URL}${req.originalUrl}`;
  const method = req.method.toUpperCase();
  const hasBody = method !== 'GET' && method !== 'HEAD';

  const upstream = await fetch(targetUrl, {
    method,
    headers: {
      'Content-Type': 'application/json',
    },
    body: hasBody ? JSON.stringify(req.body ?? {}) : undefined,
  });

  const text = await upstream.text();
  res.status(upstream.status);
  try {
    res.json(JSON.parse(text));
  } catch {
    res.send(text);
  }
}

export function createApiApp(): Express {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  // --- Health ---
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      runtime: IS_VERCEL ? 'vercel-serverless' : 'node-server',
      whatsappSupported: !IS_VERCEL || Boolean(EXTERNAL_WA_URL),
      timestamp: new Date().toISOString(),
    });
  });

  // --- WhatsApp Multi-Device Routes ---
  const handleUnsupportedWhatsapp = (_req: Request, res: Response) => {
    res.status(501).json({
      error:
        'WhatsApp multi-device WebSockets require a persistent Node server or WHATSAPP_SERVICE_URL configured in Vercel environment variables. Gmail outreach, CSV leads, and Gemini AI run natively on Vercel.',
    });
  };

  app.get('/api/whatsapp/sessions', async (req, res) => {
    if (EXTERNAL_WA_URL) {
      await proxyToExternalWhatsapp(req, res).catch((err) =>
        res.status(502).json({ error: err instanceof Error ? err.message : 'WhatsApp proxy error' })
      );
      return;
    }
    if (IS_VERCEL) {
      res.json({ sessions: [], unsupportedOnServerless: true });
      return;
    }
    const mgr = await getWhatsappManager();
    res.json({ sessions: mgr.listSessions() });
  });

  app.post('/api/whatsapp/sessions/start', async (req, res) => {
    if (EXTERNAL_WA_URL) {
      await proxyToExternalWhatsapp(req, res).catch((err) =>
        res.status(502).json({ error: err instanceof Error ? err.message : 'WhatsApp proxy error' })
      );
      return;
    }
    if (IS_VERCEL) {
      handleUnsupportedWhatsapp(req, res);
      return;
    }
    try {
      const { sessionId } = req.body as { sessionId?: string };
      const id = sessionId || `wa_${Date.now()}`;
      const mgr = await getWhatsappManager();
      const snapshot = await mgr.startSession(id);
      res.json({ session: snapshot });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to start WhatsApp session' });
    }
  });

  app.get('/api/whatsapp/sessions/:sessionId', async (req, res) => {
    if (EXTERNAL_WA_URL) {
      await proxyToExternalWhatsapp(req, res).catch((err) =>
        res.status(502).json({ error: err instanceof Error ? err.message : 'WhatsApp proxy error' })
      );
      return;
    }
    if (IS_VERCEL) {
      handleUnsupportedWhatsapp(req, res);
      return;
    }
    const mgr = await getWhatsappManager();
    const snap = mgr.getSessionSnapshot(req.params.sessionId);
    if (!snap) {
      res.status(404).json({ error: 'Session not found' });
      return;
    }
    res.json({ session: snap });
  });

  app.post('/api/whatsapp/send', async (req, res) => {
    if (EXTERNAL_WA_URL) {
      await proxyToExternalWhatsapp(req, res).catch((err) =>
        res.status(502).json({ error: err instanceof Error ? err.message : 'WhatsApp proxy error' })
      );
      return;
    }
    if (IS_VERCEL) {
      handleUnsupportedWhatsapp(req, res);
      return;
    }
    try {
      const { sessionId, toPhoneE164, text } = req.body as {
        sessionId: string;
        toPhoneE164: string;
        text: string;
      };
      if (!sessionId || !toPhoneE164 || !text) {
        res.status(400).json({ error: 'sessionId, toPhoneE164, and text are required.' });
        return;
      }
      const mgr = await getWhatsappManager();
      const result = await mgr.sendMessage({ sessionId, toPhoneE164, text });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'WhatsApp send failed' });
    }
  });

  app.post('/api/whatsapp/sessions/:sessionId/logout', async (req, res) => {
    if (EXTERNAL_WA_URL) {
      await proxyToExternalWhatsapp(req, res).catch((err) =>
        res.status(502).json({ error: err instanceof Error ? err.message : 'WhatsApp proxy error' })
      );
      return;
    }
    if (IS_VERCEL) {
      res.json({ ok: true });
      return;
    }
    try {
      const mgr = await getWhatsappManager();
      await mgr.logoutSession(req.params.sessionId);
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Logout failed' });
    }
  });

  // --- Gmail API Routes (Bearer Access Token from Client OAuth) ---
  app.get('/api/gmail/profile', async (req, res) => {
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Missing Bearer OAuth token' });
      return;
    }
    try {
      const profile = await getGmailProfile(authHeader.slice(7));
      res.json(profile);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gmail profile error' });
    }
  });

  app.get('/api/gmail/inbox', async (req, res) => {
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Missing Bearer OAuth token' });
      return;
    }
    try {
      const maxResults = Number(req.query.maxResults || 20);
      const messages = await listGmailMessages(authHeader.slice(7), maxResults);
      res.json({ messages });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gmail inbox sync error' });
    }
  });

  app.post('/api/gmail/send', async (req, res) => {
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Missing Bearer OAuth token' });
      return;
    }
    try {
      const { fromEmail, toEmail, subject, body, threadId, inReplyTo } = req.body as {
        fromEmail: string;
        toEmail: string;
        subject: string;
        body: string;
        threadId?: string;
        inReplyTo?: string;
      };
      if (!fromEmail || !toEmail || !body) {
        res.status(400).json({ error: 'fromEmail, toEmail, and body are required.' });
        return;
      }
      const result = await sendGmailMessage({
        accessToken: authHeader.slice(7),
        fromEmail,
        toEmail,
        subject: subject || 'Following up',
        body,
        threadId,
        inReplyTo,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gmail send error' });
    }
  });

  // --- Server-Side Gemini AI Routes ---
  app.post('/api/ai/personalize', async (req, res) => {
    try {
      const { lead, missionPrompt, preferredChannel } = req.body;
      if (!lead?.businessName || !missionPrompt) {
        res.status(400).json({ error: 'lead.businessName and missionPrompt are required.' });
        return;
      }
      const result = await personalizeLeadOutreach({ lead, missionPrompt, preferredChannel });
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'AI personalization error' });
    }
  });

  app.post('/api/ai/suggest-replies', async (req, res) => {
    try {
      const { leadName, leadCategory, leadCity, channel, messages } = req.body;
      if (!leadName || !Array.isArray(messages)) {
        res.status(400).json({ error: 'leadName and messages array are required.' });
        return;
      }
      const replies = await suggestInboxReplies({ leadName, leadCategory, leadCity, channel, messages });
      res.json({ replies });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'AI reply suggestion error' });
    }
  });

  app.post('/api/ai/classify-reply', async (req, res) => {
    try {
      const { messageBody, businessName } = req.body;
      if (!messageBody || !businessName) {
        res.status(400).json({ error: 'messageBody and businessName are required.' });
        return;
      }
      const classification = await classifyInboundReply({ messageBody, businessName });
      res.json(classification);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'AI classification error' });
    }
  });

  return app;
}
