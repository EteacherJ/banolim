import type { IncomingMessage, ServerResponse } from 'http';
import { checkRateLimit } from '../server/planAnalyzer';
import {
  authenticateTeacherInRoom,
  createWorkspaceRoom,
  extractBearerToken,
  getWorkspaceRoom,
  updateWorkspaceRoom,
  WorkspaceStoreError,
} from '../server/workspaceStore';

interface VercelRequest extends IncomingMessage {
  body?: unknown;
  query?: Record<string, string | string[] | undefined>;
  headers: Record<string, string | string[] | undefined>;
}

interface VercelResponse extends ServerResponse {
  status: (code: number) => VercelResponse;
  json: (payload: unknown) => void;
}

function getQueryParam(
  query: Record<string, string | string[] | undefined> | undefined,
  key: string
): string {
  const val = query?.[key];
  if (Array.isArray(val)) return val[0] ?? '';
  return typeof val === 'string' ? val : '';
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  const forwardedFor = req.headers['x-forwarded-for'];
  const clientIp = Array.isArray(forwardedFor)
    ? forwardedFor[0]
    : typeof forwardedFor === 'string'
    ? forwardedFor.split(',')[0].trim()
    : 'vercel-client';

  if (!checkRateLimit(`ws:${clientIp}`)) {
    res.status(429).json({
      error: '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.',
    });
    return;
  }

  const roomId = getQueryParam(req.query, 'roomId');
  const action = getQueryParam(req.query, 'action');
  const bearerToken = extractBearerToken(req.headers.authorization);

  try {
    const payload =
      typeof req.body === 'string' && req.body.trim()
        ? JSON.parse(req.body)
        : req.body ?? {};

    if (req.method === 'POST' && !roomId) {
      const created = createWorkspaceRoom(payload);
      res.status(201).json(created);
      return;
    }

    if (req.method === 'GET' && roomId) {
      const result = getWorkspaceRoom(roomId, bearerToken);
      res.status(200).json(result);
      return;
    }

    if (req.method === 'POST' && roomId && action === 'auth') {
      const authCode = (payload as { authCode?: unknown }).authCode;
      const result = authenticateTeacherInRoom(roomId, authCode);
      res.status(200).json(result);
      return;
    }

    if (req.method === 'PUT' && roomId) {
      const result = updateWorkspaceRoom(roomId, bearerToken, payload);
      res.status(200).json(result);
      return;
    }

    res.status(405).json({ error: '허용되지 않은 요청 방식입니다.' });
  } catch (err) {
    if (err instanceof WorkspaceStoreError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: '공동작업 방 처리 중 서버 오류가 발생했습니다.' });
  }
}
