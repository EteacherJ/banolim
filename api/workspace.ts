import type { IncomingMessage, ServerResponse } from 'http';
import { handleWorkspaceRequest, resolveClientIp } from '../server/httpHandlers.js';

interface VercelRequest extends IncomingMessage {
  body?: unknown;
  query?: Record<string, string | string[] | undefined>;
  headers: Record<string, string | string[] | undefined>;
}

interface VercelResponse extends ServerResponse {
  status: (code: number) => VercelResponse;
  json: (payload: unknown) => void;
}

function flattenQuery(
  query: Record<string, string | string[] | undefined> | undefined
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(query ?? {})) {
    const val = Array.isArray(v) ? v[0] : v;
    if (typeof val === 'string') out[k] = val.slice(0, 200);
  }
  return out;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  const result = await handleWorkspaceRequest({
    method: req.method || 'GET',
    query: flattenQuery(req.query),
    headers: req.headers,
    body: req.body,
    clientIp: resolveClientIp(req.headers, 'vercel-client'),
  });
  res.status(result.status).json(result.body);
}
