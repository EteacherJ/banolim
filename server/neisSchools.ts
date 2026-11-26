import type { NeisSchoolInfo } from '../src/types/classAssignment';

export interface SchoolSearchResult {
  schools: NeisSchoolInfo[];
  source: 'neis' | 'fallback';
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

const NEIS_SCHOOL_INFO_ENDPOINT = 'https://open.neis.go.kr/hub/schoolInfo';

/**
 * 내장 학교 목록은 사용하지 않습니다 (검증되지 않은 학교코드로 '학교 인증'되는 것을 방지).
 * 학교 검색은 항상 교육부 나이스(NEIS) 공식 API 결과만 사용합니다.
 */
const FALLBACK_ELEMENTARY_SCHOOLS: NeisSchoolInfo[] = [];

interface RawNeisSchoolRow {
  SD_SCHUL_CODE?: string;
  ATPT_OFCDC_SC_CODE?: string;
  ATPT_OFCDC_SC_NM?: string;
  SCHUL_NM?: string;
  SCHUL_KND_SC_NM?: string;
  ORG_RDNMA?: string;
  ORG_RDNDA?: string;
}

function searchFallbackSchools(query: string): NeisSchoolInfo[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) {
    return FALLBACK_ELEMENTARY_SCHOOLS.slice(0, 12);
  }
  return FALLBACK_ELEMENTARY_SCHOOLS.filter((school) => {
    return (
      school.schoolName.toLowerCase().includes(normalized) ||
      school.eduOfficeName.toLowerCase().includes(normalized) ||
      school.roadAddress.toLowerCase().includes(normalized) ||
      school.schoolCode.includes(normalized)
    );
  }).slice(0, 20);
}

export async function searchElementarySchools(
  rawQuery: unknown
): Promise<SchoolSearchResult> {
  const query = typeof rawQuery === 'string' ? rawQuery.trim() : '';
  if (query.length > 40) {
    throw new NeisSchoolError('검색어는 40자 이하로 입력해 주세요.', 400);
  }

  // Strictly read optional NEIS API key from server environment
  const apiKey = (process.env.NEIS_API_KEY || '').trim();
  const hasApiKey = apiKey.length > 0;

  // Empty query returns quick curated sample list without hitting external API
  if (!query) {
    return {
      schools: searchFallbackSchools(''),
      source: 'fallback',
      hasApiKey,
      notice: hasApiKey
        ? '학교명을 입력해 전국 교육부(NEIS) 등록 초등학교를 검색하세요.'
        : '학교명을 입력하면 나이스(NEIS) 공개 검색으로 초등학교를 조회합니다. (API 키 미설정 시 검색 결과 최대 5건)',
    };
  }

  // Build URL safely with URLSearchParams against fixed official NEIS endpoint (no SSRF)
  const url = new URL(NEIS_SCHOOL_INFO_ENDPOINT);
  url.searchParams.set('Type', 'json');
  url.searchParams.set('pIndex', '1');
  url.searchParams.set('pSize', hasApiKey ? '20' : '5');
  url.searchParams.set('SCHUL_KND_SC_NM', '초등학교');
  url.searchParams.set('SCHUL_NM', query);
  if (hasApiKey) {
    url.searchParams.set('KEY', apiKey);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4500);

  try {
    const response = await fetch(url.toString(), {
      method: 'GET',
      headers: {
        Accept: 'application/json',
      },
      signal: controller.signal,
    });

    if (response.ok) {
      const json = (await response.json()) as {
        schoolInfo?: Array<{ head?: unknown; row?: RawNeisSchoolRow[] }>;
        RESULT?: { CODE?: string; MESSAGE?: string };
      };

      const rows =
        json.schoolInfo?.find((part) => Array.isArray(part.row))?.row ?? [];

      const elementaryOnly: NeisSchoolInfo[] = rows
        .filter(
          (row) =>
            row &&
            typeof row.SD_SCHUL_CODE === 'string' &&
            typeof row.SCHUL_NM === 'string' &&
            (row.SCHUL_KND_SC_NM === '초등학교' ||
              row.SCHUL_NM.includes('초등학교'))
        )
        .map((row) => ({
          schoolCode: String(row.SD_SCHUL_CODE || '').trim(),
          eduOfficeCode: String(row.ATPT_OFCDC_SC_CODE || '').trim(),
          eduOfficeName: String(row.ATPT_OFCDC_SC_NM || '').trim(),
          schoolName: String(row.SCHUL_NM || '').trim(),
          roadAddress: [row.ORG_RDNMA, row.ORG_RDNDA]
            .filter((part) => typeof part === 'string' && part.trim().length > 0)
            .join(' ')
            .trim(),
        }));

      if (elementaryOnly.length > 0) {
        return {
          schools: elementaryOnly,
          source: 'neis',
          hasApiKey,
        };
      }

      // If NEIS returned INFO-200 (no data), check fallback directory in case user is testing with sample schools
      const fallbackMatches = searchFallbackSchools(query);
      if (fallbackMatches.length > 0) {
        return {
          schools: fallbackMatches,
          source: 'fallback',
          hasApiKey,
          notice: '내장 초등학교 검색 목록에서 일치하는 학교를 표시했습니다.',
        };
      }

      return {
        schools: [],
        source: 'neis',
        hasApiKey,
      };
    }
  } catch {
    // Network timeout or external NEIS endpoint unavailable -> graceful fallback
  } finally {
    clearTimeout(timeout);
  }

  const fallbackMatches = searchFallbackSchools(query);
  return {
    schools: fallbackMatches,
    source: 'fallback',
    hasApiKey,
    notice: '나이스(NEIS) 서버에 연결하지 못했습니다. 잠시 후 다시 검색해 주세요.',
  };
}
