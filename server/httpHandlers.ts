import { checkRateLimit } from './planAnalyzer.js';
import {
  adminLoginToRoom,
  authenticateTeacherInRoom,
  codeLoginToRoom,
  createWorkspaceRoom,
  deleteWorkspaceRoom,
  extractBearerToken,
  getWorkspaceRoom,
  setWorkspaceTemporaryRetention,
  updateWorkspaceRoom,
  WorkspaceStoreError,
} from './workspaceStore.js';
import { SecurityConfigError } from './securityCore.js';

/** Vercel 함수와 로컬 Express 서버가 함께 쓰는 공통 요청 처리기 */
export interface SimpleRequest {
  method: string;
  query: Record<string, string>;
  headers: Record<string, string | string[] | undefined>;
  body: unknown;
  clientIp: string;
}

export interface SimpleResponse {
  status: number;
  body: unknown;
}

export function resolveClientIp(
  headers: Record<string, string | string[] | undefined>,
  fallback = 'unknown'
): string {
  const fwd = headers['x-forwarded-for'];
  const first = Array.isArray(fwd) ? fwd[0] : typeof fwd === 'string' ? fwd.split(',')[0] : '';
  return first?.trim() || fallback;
}

export function parseJsonBody(raw: unknown): unknown {
  if (typeof raw === 'string') {
    if (!raw.trim()) return {};
    try {
      return JSON.parse(raw);
    } catch {
      throw new WorkspaceStoreError('요청 데이터 형식이 올바르지 않습니다.', 400);
    }
  }
  return raw ?? {};
}

/** 같은 출처(origin)에서 온 상태 변경 요청만 허용 (CSRF 방지 보조) */
function isCrossSiteWrite(req: SimpleRequest): boolean {
  if (req.method === 'GET') return false;
  const site = req.headers['sec-fetch-site'];
  const v = Array.isArray(site) ? site[0] : site;
  return v === 'cross-site';
}

export async function handleWorkspaceRequest(req: SimpleRequest): Promise<SimpleResponse> {
  const roomId = req.query.roomId || '';
  const action = req.query.action || '';

  // 로그인 시도는 별도로 더 엄격한 IP 제한 (DB 잠금과 이중 방어)
  const bucket = action === 'auth' || action === 'admin-login' || action === 'code-login' ? 'ws-auth' : `ws-${req.method}`;
  if (!checkRateLimit(`${bucket}:${req.clientIp}`, bucket === 'ws-auth' ? 10 : 40)) {
    return { status: 429, body: { error: '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.' } };
  }
  if (isCrossSiteWrite(req)) {
    return { status: 403, body: { error: '허용되지 않은 요청 출처입니다.' } };
  }

  const bearer = extractBearerToken(req.headers.authorization);

  try {
    const payload = parseJsonBody(req.body);

    if (req.method === 'POST' && !roomId && action === 'code-login') {
      return { status: 200, body: await codeLoginToRoom(payload) };
    }
    if (req.method === 'POST' && !roomId) {
      return { status: 201, body: await createWorkspaceRoom(payload) };
    }
    if (req.method === 'GET' && roomId) {
      return { status: 200, body: await getWorkspaceRoom(roomId, bearer) };
    }
    if (req.method === 'POST' && roomId && action === 'auth') {
      const authCode = (payload as { authCode?: unknown }).authCode;
      return { status: 200, body: await authenticateTeacherInRoom(roomId, authCode) };
    }
    if (req.method === 'POST' && roomId && action === 'admin-login') {
      const pw = (payload as { password?: unknown }).password;
      return { status: 200, body: await adminLoginToRoom(roomId, pw) };
    }
    if (req.method === 'POST' && roomId && action === 'retain24h') {
      return { status: 200, body: await setWorkspaceTemporaryRetention(roomId, bearer, 24) };
    }
    if (req.method === 'PUT' && roomId) {
      return { status: 200, body: await updateWorkspaceRoom(roomId, bearer, payload) };
    }
    if (req.method === 'DELETE' && roomId) {
      return { status: 200, body: await deleteWorkspaceRoom(roomId, bearer) };
    }
    return { status: 405, body: { error: '허용되지 않은 요청 방식입니다.' } };
  } catch (err) {
    if (err instanceof WorkspaceStoreError || err instanceof SecurityConfigError) {
      return { status: err.statusCode, body: { error: err.message } };
    }
    console.error('[workspace] unexpected error', err instanceof Error ? err.message : err);
    return { status: 500, body: { error: '공동작업 처리 중 서버 오류가 발생했습니다.' } };
  }
}

/**
 * 브라우저에 남은 이 사이트의 모든 로컬 데이터(localStorage, sessionStorage, IndexedDB,
 * 캐시, 쿠키)를 브라우저가 직접 삭제하도록 지시하는 헤더
 */
export const CLEAR_SITE_DATA_HEADER = '"cache", "cookies", "storage"';
