import type { NeisSchoolInfo } from '../types/classAssignment';

/** 나이스(NEIS) 학교기본정보 API 주소 (서버·브라우저 공용) */
export const NEIS_SCHOOL_INFO_ENDPOINT = 'https://open.neis.go.kr/hub/schoolInfo';

interface RawNeisSchoolRow {
  SD_SCHUL_CODE?: unknown;
  ATPT_OFCDC_SC_CODE?: unknown;
  ATPT_OFCDC_SC_NM?: unknown;
  SCHUL_NM?: unknown;
  SCHUL_KND_SC_NM?: unknown;
  ORG_RDNMA?: unknown;
  ORG_RDNDA?: unknown;
}

export interface NeisParseResult {
  schools: NeisSchoolInfo[];
  /** INFO-000 정상, INFO-200 결과 없음, ERROR-xxx 오류 */
  resultCode: string;
  resultMessage: string;
}

export function buildNeisSchoolUrl(query: string, apiKey?: string): string {
  const url = new URL(NEIS_SCHOOL_INFO_ENDPOINT);
  url.searchParams.set('Type', 'json');
  url.searchParams.set('pIndex', '1');
  url.searchParams.set('pSize', apiKey ? '30' : '5');
  url.searchParams.set('SCHUL_KND_SC_NM', '초등학교');
  url.searchParams.set('SCHUL_NM', query);
  if (apiKey) url.searchParams.set('KEY', apiKey);
  return url.toString();
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/** 나이스 응답(JSON)을 해석. 정상·결과없음·오류를 구분해서 돌려줌 */
export function parseNeisSchoolResponse(json: unknown): NeisParseResult {
  const body = (json ?? {}) as {
    schoolInfo?: Array<{
      head?: Array<{ RESULT?: { CODE?: string; MESSAGE?: string } }>;
      row?: RawNeisSchoolRow[];
    }>;
    RESULT?: { CODE?: string; MESSAGE?: string };
  };

  if (!Array.isArray(body.schoolInfo)) {
    return {
      schools: [],
      resultCode: str(body.RESULT?.CODE) || 'ERROR-UNKNOWN',
      resultMessage: str(body.RESULT?.MESSAGE),
    };
  }

  const headResult = body.schoolInfo
    .flatMap((part) => (Array.isArray(part.head) ? part.head : []))
    .find((h) => h && h.RESULT)?.RESULT;
  const rows = body.schoolInfo.find((part) => Array.isArray(part.row))?.row ?? [];

  const schools: NeisSchoolInfo[] = rows
    .filter(
      (row) =>
        row &&
        str(row.SD_SCHUL_CODE) &&
        str(row.SCHUL_NM) &&
        (str(row.SCHUL_KND_SC_NM) === '초등학교' || str(row.SCHUL_NM).includes('초등학교'))
    )
    .map((row) => ({
      schoolCode: str(row.SD_SCHUL_CODE),
      eduOfficeCode: str(row.ATPT_OFCDC_SC_CODE),
      eduOfficeName: str(row.ATPT_OFCDC_SC_NM),
      schoolName: str(row.SCHUL_NM),
      roadAddress: [str(row.ORG_RDNMA), str(row.ORG_RDNDA)].filter(Boolean).join(' '),
    }));

  return {
    schools,
    resultCode: str(headResult?.CODE) || 'INFO-000',
    resultMessage: str(headResult?.MESSAGE),
  };
}
