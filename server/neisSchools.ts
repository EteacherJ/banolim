import type { NeisSchoolInfo } from '../src/types/classAssignment';
import { buildNeisSchoolUrl, parseNeisSchoolResponse } from '../src/utils/neisParse.js';

export interface SchoolSearchResult {
  schools: NeisSchoolInfo[];
  /** neis: 정상 조회 / unavailable: 서버에서 나이스에 연결 실패 (브라우저 직접 조회로 재시도) */
  source: 'neis' | 'unavailable';
  hasApiKey: boolean;
  notice?: string;
}

export class NeisSchoolError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

const NEIS_TIMEOUT_MS = 6000;

async function callNeis(query: string, apiKey?: string) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), NEIS_TIMEOUT_MS);
  try {
    const res = await fetch(buildNeisSchoolUrl(query, apiKey), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`NEIS HTTP ${res.status}`);
    const text = await res.text();
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error('NEIS 응답이 JSON이 아님');
    }
    return parseNeisSchoolResponse(json);
  } finally {
    clearTimeout(timer);
  }
}

export async function searchElementarySchools(rawQuery: unknown): Promise<SchoolSearchResult> {
  const query = typeof rawQuery === 'string' ? rawQuery.trim() : '';
  if (query.length > 40) {
    throw new NeisSchoolError('검색어는 40자 이하로 입력해 주세요.', 400);
  }
  const apiKey = (process.env.NEIS_API_KEY || '').trim();
  const hasApiKey = apiKey.length > 0;

  if (!query) {
    return {
      schools: [],
      source: 'neis',
      hasApiKey,
      notice: hasApiKey
        ? '학교명을 입력해 전국 초등학교를 검색하세요.'
        : '학교명을 입력하면 나이스(NEIS) 공개 검색으로 조회합니다. (API 키 미설정 시 결과 최대 5건 – 학교명을 자세히 입력하세요)',
    };
  }

  try {
    let result = await callNeis(query, hasApiKey ? apiKey : undefined);
    // 인증키 오류(만료·오타 등)면 키 없이 한 번 더 조회
    if (hasApiKey && result.resultCode.startsWith('ERROR')) {
      console.warn('[neis] key error', result.resultCode);
      result = await callNeis(query);
    }
    if (result.resultCode.startsWith('ERROR') && result.schools.length === 0) {
      return {
        schools: [],
        source: 'unavailable',
        hasApiKey,
        notice: `나이스 응답 오류(${result.resultCode})로 검색하지 못했습니다.`,
      };
    }
    return {
      schools: result.schools,
      source: 'neis',
      hasApiKey,
      notice:
        !hasApiKey && result.schools.length >= 5
          ? '결과가 최대 5건까지만 표시됩니다. 찾는 학교가 없으면 학교명을 더 자세히 입력하세요.'
          : undefined,
    };
  } catch (err) {
    console.warn('[neis] unreachable', err instanceof Error ? err.message : err);
    return {
      schools: [],
      source: 'unavailable',
      hasApiKey,
      notice: '서버에서 나이스(NEIS)에 연결하지 못했습니다.',
    };
  }
}
