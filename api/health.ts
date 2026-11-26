import type { IncomingMessage, ServerResponse } from 'http';
import { getSetupStatus } from '../server/setupStatus.js';
import { checkRateLimit } from '../server/planAnalyzer.js';
import { resolveClientIp } from '../server/httpHandlers.js';

interface VercelRequest extends IncomingMessage {
  headers: Record<string, string | string[] | undefined>;
}

interface VercelResponse extends ServerResponse {
  status: (code: number) => VercelResponse;
  json: (payload: unknown) => void;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (!checkRateLimit(`health:${resolveClientIp(req.headers, 'vercel-client')}`, 20)) {
    res.status(429).json({ ok: false, error: '요청이 너무 많습니다.' });
    return;
  }
  res.status(200).json({ ok: true, setup: await getSetupStatus() });
}
