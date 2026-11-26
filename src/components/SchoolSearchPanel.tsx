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

interface SchoolSearchResponse {
  schools?: NeisSchoolInfo[];
  source?: 'neis' | 'fallback';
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
    source: 'neis' | 'fallback';
    notice?: string;
  } | null>(null);
  const [hasSearched, setHasSearched] = useState(false);
  const [lastQuery, setLastQuery] = useState('');

  const runSearch = useCallback(async (searchText: string) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(
        `/api/schools?q=${encodeURIComponent(searchText.trim())}`,
        { cache: 'no-store' }
      );
      const data = (await res.json()) as SchoolSearchResponse;
      if (!res.ok) {
        setErrorMsg(data.error || '초등학교 검색에 실패했습니다.');
        setResults([]);
        return;
      }
      setResults(Array.isArray(data.schools) ? data.schools : []);
      setSourceInfo({
        source: data.source === 'neis' ? 'neis' : 'fallback',
        notice: data.notice,
      });
      setHasSearched(true);
      setLastQuery(searchText.trim());
    } catch {
      setErrorMsg('학교 검색 서버와 통신하는 중 네트워크 오류가 발생했습니다.');
      setResults([]);
    } finally {
      setLoading(false);
    }
  }, []);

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
                  교육부(NEIS) 학교 인증 완료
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
                행정표준코드 {config.schoolCode} · 학교별 데이터 격리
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
        </div>
      )}
    </div>
  );
};
