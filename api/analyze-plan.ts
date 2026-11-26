import type { IncomingMessage, ServerResponse } from 'http';
import {
  analyzeClassAssignmentPlan,
  checkRateLimit,
  PlanAnalyzerError,
} from '../server/planAnalyzer.js';

interface VercelRequest extends IncomingMessage {
  body?: unknown;
  headers: Record<string, string | string[] | undefined>;
}

interface VercelResponse extends ServerResponse {
  status: (code: number) => VercelResponse;
  json: (payload: unknown) => void;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ error: '허용되지 않은 요청 방식입니다.' });
    return;
  }

  const forwardedFor = req.headers['x-forwarded-for'];
  const clientIp = Array.isArray(forwardedFor)
    ? forwardedFor[0]
    : typeof forwardedFor === 'string'
    ? forwardedFor.split(',')[0].trim()
    : 'vercel-client';

  if (!checkRateLimit(clientIp)) {
    res.status(429).json({
      error: '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.',
    });
    return;
  }

  try {
    const payload =
      typeof req.body === 'string' ? JSON.parse(req.body) : req.body ?? {};
    const result = await analyzeClassAssignmentPlan(payload);
    res.status(200).json({ plan: result });
  } catch (err) {
    if (err instanceof PlanAnalyzerError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    const message =
      err instanceof Error ? err.message : '계획 분석 중 서버 오류가 발생했습니다.';
    const sanitized = message.replace(/AIza[0-9A-Za-z\-_]{20,}/g, '[REDACTED]');
    res.status(500).json({
      error: `반편성 계획 분석에 실패했습니다: ${sanitized}`,
    });
  }
}
