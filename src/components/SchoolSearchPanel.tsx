import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Loader2,
  MapPin,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { NeisSchoolInfo, SchoolConfig } from '../types/classAssignment';
import { buildNeisSchoolUrl, parseNeisSchoolResponse } from '../utils/neisParse';

/** 서버가 나이스에 닿지 못할 때(해외 서버 차단 등) 사용자 브라우저에서 직접 조회 */
async function searchNeisFromBrowser(query: string): Promise<NeisSchoolInfo[] | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(buildNeisSchoolUrl(query), {
      signal: controller.signal,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
    if (!res.ok) return null;
    const parsed = parseNeisSchoolResponse(await res.json());
    if (parsed.resultCode.startsWith('ERROR')) return null;
    return parsed.schools;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

interface SchoolSearchResponse {
  schools?: NeisSchoolInfo[];
  source?: 'neis' | 'unavailable';
  hasApiKey?: boolean;
  notice?: string;
  error?: string;
}

interface SchoolSearchPanelProps {
  config: SchoolConfig;
  canEdit: boolean;
  compact?: boolean;
  onSelectSchool: (school: NeisSchoolInfo) => void;
}

export const SchoolSearchPanel: React.FC<SchoolSearchPanelProps> = ({
  config,
  canEdit,
  compact = false,
  onSelectSchool,
}) => {
  const isVerified = Boolean(config.schoolVerified && config.schoolCode);
  const [isSearchingOpen, setIsSearchingOpen] = useState(!isVerified && canEdit);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<NeisSchoolInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sourceInfo, setSourceInfo] = useState<{
    source: 'neis' | 'unavailable';
    notice?: string;
  } | null>(null);
  const [hasSearched, setHasSearched] = useState(false);
  const [lastQuery, setLastQuery] = useState('');
  const [showManual, setShowManual] = useState(false);
  const [manualName, setManualName] = useState('');
  const [manualCode, setManualCode] = useState('');
  const [manualError, setManualError] = useState<string | null>(null);

  const runSearch = useCallback(async (searchText: string) => {
    const q = searchText.trim();
    setLoading(true);
    setErrorMsg(null);
    try {
      let data: SchoolSearchResponse = {};
      let serverOk = false;
      try {
        const res = await fetch(`/api/schools?q=${encodeURIComponent(q)}`, { cache: 'no-store' });
        data = (await res.json().catch(() => ({}))) as SchoolSearchResponse;
        if (!res.ok) {
          if (res.status === 400 || res.status === 429) {
            setErrorMsg(data.error || '초등학교 검색에 실패했습니다.');
            setResults([]);
            return;
          }
        } else {
          serverOk = data.source !== 'unavailable';
        }
      } catch {
        serverOk = false;
      }

      if (serverOk || !q) {
        setResults(Array.isArray(data.schools) ? data.schools : []);
        setSourceInfo({ source: 'neis', notice: data.notice });
      } else {
        // 서버 → 나이스 연결 실패 시 브라우저에서 직접 조회
        const direct = await searchNeisFromBrowser(q);
        if (direct) {
          setResults(direct);
          setSourceInfo({
            source: 'neis',
            notice:
              direct.length >= 5
                ? '나이스에서 직접 조회했습니다. (최대 5건 – 없으면 학교명을 더 자세히 입력하세요)'
                : '나이스에서 직접 조회했습니다.',
          });
        } else {
          setResults([]);
          setSourceInfo({
            source: 'unavailable',
            notice:
              '지금은 나이스(NEIS) 학교 검색에 연결할 수 없습니다. 아래 [학교 직접 입력]으로 진행할 수 있습니다.',
          });
          setShowManual(true);
        }
      }
      setHasSearched(true);
      setLastQuery(q);
    } finally {
      setLoading(false);
    }
  }, []);

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setManualError(null);
    const name = manualName.trim();
    const code = manualCode.trim().toUpperCase();
    if (name.length < 2 || name.length > 30) {
      setManualError('학교명을 2~30자로 입력해 주세요.');
      return;
    }
    if (code && !/^[A-Z0-9]{7,10}$/.test(code)) {
      setManualError('학교 코드는 영문·숫자 7~10자리입니다. 모르면 비워 두세요.');
      return;
    }
    const randomPart = Array.from(window.crypto.getRandomValues(new Uint8Array(4)))
      .map((b) => (b % 10).toString())
      .join('');
    onSelectSchool({
      schoolCode: code || `M${Date.now().toString().slice(-4)}${randomPart}`,
      eduOfficeCode: '',
      eduOfficeName: code ? '직접 입력' : '직접 입력(코드 없음)',
      schoolName: name,
      roadAddress: '',
    });
    setShowManual(false);
    setIsSearchingOpen(false);
  };

  useEffect(() => {
    if (isSearchingOpen && !hasSearched && canEdit) {
      runSearch('');
    }
  }, [canEdit, hasSearched, isSearchingOpen, runSearch]);

  useEffect(() => {
    if (!isVerified && canEdit) {
      setIsSearchingOpen(true);
    }
  }, [canEdit, isVerified]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    runSearch(query);
  };

  const handlePickSchool = (school: NeisSchoolInfo) => {
    onSelectSchool(school);
    setIsSearchingOpen(false);
    setErrorMsg(null);
  };

  return (
    <div
      className={`rounded-xl border transition-colors ${
        isVerified
          ? 'bg-emerald-50/45 border-emerald-200'
          : 'bg-amber-50/55 border-amber-300'
      } ${compact ? 'p-4 space-y-3' : 'p-5 space-y-4'}`}
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold rounded-md border ${
                isVerified
                  ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                  : 'bg-amber-100 text-amber-900 border-amber-300'
              }`}
            >
              {isVerified ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  {config.eduOfficeName?.startsWith('직접 입력')
                    ? '학교 설정 완료 (직접 입력)'
                    : '교육부(NEIS) 학교 인증 완료'}
                </>
              ) : (
                <>
                  <Building2 className="w-3.5 h-3.5" aria-hidden="true" />
                  필수: 교육부(NEIS) 초등학교 검색 및 인증
                </>
              )}
            </span>
            {isVerified && config.schoolCode && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-mono font-semibold text-indigo-800 bg-indigo-50 border border-indigo-200 rounded-md tabular-nums">
                <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                {config.eduOfficeName === '직접 입력(코드 없음)'
                  ? `자동 생성 코드 ${config.schoolCode}`
                  : `행정표준코드 ${config.schoolCode}`}{' '}
                · 학교별 데이터 격리
              </span>
            )}
          </div>

          {isVerified ? (
            <div className="pt-0.5 space-y-0.5">
              <p className="text-sm font-bold text-slate-900">
                {config.eduOfficeName ? `${config.eduOfficeName} · ` : ''}
                {config.schoolName}
              </p>
              {config.schoolRoadAddress && (
                <p className="text-xs text-slate-600 flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                  <span>{config.schoolRoadAddress}</span>
                </p>
              )}
            </div>
          ) : (
            <p className="text-xs text-amber-950/90 leading-relaxed">
              대한민국 교육부(NEIS)에 등록된 초등학교를 검색·선택하면 학교 고유 행정표준코드(SD_SCHUL_CODE)가 워크스페이스에 결합되어 타 학교와 데이터가 완전히 격리됩니다.
            </p>
          )}
        </div>

        {canEdit && isVerified && (
          <button
            type="button"
            onClick={() => setIsSearchingOpen((prev) => !prev)}
            className="px-3 py-1.5 text-xs font-semibold text-indigo-700 bg-white border border-indigo-200 hover:bg-indigo-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            {isSearchingOpen ? '검색 닫기' : '다른 초등학교 변경'}
          </button>
        )}
      </div>

      {/* Search Form & Results */}
      {canEdit && isSearchingOpen && (
        <div className="space-y-3 pt-2 border-t border-slate-200/80">
          <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="초등학교명 입력 (예: 행복, 한빛, 중앙...)"
                aria-label="NEIS 등록 초등학교명 검색"
                className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:border-indigo-500"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {loading ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  검색 중...
                </>
              ) : (
                <>
                  <Search className="w-3.5 h-3.5" aria-hidden="true" />
                  초등학교 검색
                </>
              )}
            </button>
          </form>

          {errorMsg && (
            <div
              role="alert"
              className="flex items-start gap-2 px-3 py-2 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-700"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
          )}

          {sourceInfo?.notice && (
            <p className="text-[11px] text-slate-500 leading-snug">
              {sourceInfo.notice}
            </p>
          )}

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            {loading ? (
              <div className="py-6 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-indigo-600" aria-hidden="true" />
                교육부(NEIS) 초등학교 정보를 조회하는 중...
              </div>
            ) : results.length === 0 ? (
              <div className="py-6 px-4 text-center text-xs text-slate-500">
                {lastQuery
                  ? '검색 조건에 일치하는 초등학교가 없습니다. 학교명 일부(예: 행복, 한빛, 중앙)로 다시 검색해 주세요.'
                  : '학교명을 입력하고 [초등학교 검색]을 눌러 주세요.'}
              </div>
            ) : (
              <div className="max-h-56 overflow-y-auto divide-y divide-slate-100">
                {results.map((school) => {
                  const isCurrent = config.schoolCode === school.schoolCode;
                  return (
                    <button
                      key={`${school.eduOfficeCode}-${school.schoolCode}`}
                      type="button"
                      onClick={() => handlePickSchool(school)}
                      className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-3 transition-colors ${
                        isCurrent
                          ? 'bg-emerald-50/70'
                          : 'hover:bg-indigo-50/60'
                      }`}
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[11px] font-semibold text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded">
                            {school.eduOfficeName || '교육청'}
                          </span>
                          <span className="text-sm font-bold text-slate-900">
                            {school.schoolName}
                          </span>
                          <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                            코드 {school.schoolCode}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 truncate">
                          {school.roadAddress || '도로명주소 정보 없음'}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 px-2.5 py-1 text-xs font-semibold rounded-md ${
                          isCurrent
                            ? 'bg-emerald-600 text-white'
                            : 'bg-indigo-600 text-white'
                        }`}
                      >
                        {isCurrent ? '인증됨' : '선택·인증'}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {!showManual ? (
            <button
              type="button"
              onClick={() => setShowManual(true)}
              className="text-[11px] font-semibold text-slate-500 underline hover:text-indigo-700"
            >
              검색이 안 되나요? 학교 직접 입력
            </button>
          ) : (
            <form
              onSubmit={handleManualSubmit}
              className="rounded-lg border border-slate-200 bg-white p-3 space-y-2"
            >
              <p className="text-xs font-bold text-slate-800">학교 직접 입력</p>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={manualName}
                  onChange={(e) => setManualName(e.target.value)}
                  placeholder="학교명 (예: ○○초등학교)"
                  aria-label="학교명 직접 입력"
                  className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <input
                  type="text"
                  value={manualCode}
                  onChange={(e) => setManualCode(e.target.value)}
                  placeholder="학교 코드 7자리 (선택)"
                  aria-label="학교 행정표준코드 (선택)"
                  className="sm:w-48 px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-bold text-white bg-slate-800 hover:bg-slate-900 rounded-lg whitespace-nowrap"
                >
                  이 학교로 설정
                </button>
              </div>
              <p className="text-[11px] text-slate-500 leading-snug">
                학교 코드는 학교알리미 또는 나이스에서 확인할 수 있으며, 몰라도 진행할 수 있습니다. 공동작업 방은 무작위 코드로 분리되므로 보안에는 영향이 없습니다.
              </p>
              {manualError && (
                <p role="alert" className="text-xs font-semibold text-rose-700">
                  {manualError}
                </p>
              )}
            </form>
          )}
        </div>
      )}
    </div>
  );
};
