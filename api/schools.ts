import type { IncomingMessage, ServerResponse } from 'http';
import { checkRateLimit } from '../server/planAnalyzer.js';
import { NeisSchoolError, searchElementarySchools } from '../server/neisSchools.js';

interface VercelRequest extends IncomingMessage {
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

  if (req.method !== 'GET') {
    res.status(405).json({ error: '허용되지 않은 요청 방식입니다.' });
    return;
  }

  const forwardedFor = req.headers['x-forwarded-for'];
  const clientIp = Array.isArray(forwardedFor)
    ? forwardedFor[0]
    : typeof forwardedFor === 'string'
    ? forwardedFor.split(',')[0].trim()
    : 'vercel-client';

  if (!checkRateLimit(`schools:${clientIp}`)) {
    res.status(429).json({
      error: '검색 요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.',
    });
    return;
  }

  const q = getQueryParam(req.query, 'q');

  try {
    const result = await searchElementarySchools(q);
    res.status(200).json(result);
  } catch (err) {
    if (err instanceof NeisSchoolError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    res.status(500).json({
      error: '초등학교 검색 중 서버 오류가 발생했습니다.',
    });
  }
}
