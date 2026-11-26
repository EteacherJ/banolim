import type { IncomingMessage, ServerResponse } from 'http';
import { CLEAR_SITE_DATA_HEADER } from '../server/httpHandlers.js';

interface VercelResponse extends ServerResponse {
  status: (code: number) => VercelResponse;
  json: (payload: unknown) => void;
}

/**
 * 프로그램 데이터 완전 삭제: 브라우저가 이 사이트의 localStorage·sessionStorage·
 * IndexedDB·캐시·쿠키를 스스로 지우도록 Clear-Site-Data 헤더를 보냅니다.
 */
export default function handler(req: IncomingMessage, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ error: '허용되지 않은 요청 방식입니다.' });
    return;
  }
  res.setHeader('Clear-Site-Data', CLEAR_SITE_DATA_HEADER);
  res.status(200).json({ wiped: true });
}
