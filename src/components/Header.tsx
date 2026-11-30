import React from 'react';
import { COPYRIGHT_TEXT, OWNER, TigerIcon } from './TigerT';
import {
  Download,
  Eye,
  EyeOff,
  FileLock2,
  Lock,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { AutoLockMinutes, ViewKey } from '../types/classAssignment';

interface HeaderProps {
  activeView: ViewKey;
  isMainAdminUser: boolean;
  isTeacherPreview: boolean;
  authenticatedHomeroomLabel: string | null;
  autoLockMinutes: AutoLockMinutes;
  maskStudentNames: boolean;
  onToggleMaskStudentNames: () => void;
  onSelectView: (view: ViewKey) => void;
  onExportExcel: () => void;
  onOpenFinalizeModal: () => void;
  onLockNow: () => void;
  onExitTeacherPreview: () => void;
  onTeacherLogout?: () => void;
}

const NAV_ITEMS: Array<{ key: ViewKey; step: number; label: string }> = [
  { key: 'setup', step: 1, label: '1. 학교·담임 설정' },
  { key: 'login', step: 2, label: '2. 담임 인증' },
  { key: 'eval', step: 3, label: '3. 담임 평가·순위' },
  { key: 'grade', step: 4, label: '4. 학년 전체 편성' },
];

export const Header: React.FC<HeaderProps> = ({
  activeView,
  isMainAdminUser,
  isTeacherPreview,
  authenticatedHomeroomLabel,
  autoLockMinutes,
  maskStudentNames,
  onToggleMaskStudentNames,
  onSelectView,
  onExportExcel,
  onOpenFinalizeModal,
  onLockNow,
  onExitTeacherPreview,
  onTeacherLogout,
}) => {
  const activeIndex = Math.max(
    0,
    NAV_ITEMS.findIndex((item) => item.key === activeView)
  );
  const progressPercent = ((activeIndex + 1) / NAV_ITEMS.length) * 100;

  return (
    <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
      <div className="max-w-[1920px] mx-auto px-4 lg:px-8 h-16 flex items-center justify-between gap-3">
        {/* Zone 1: Single-line Brand Wordmark + Role Badge */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onSelectView(isMainAdminUser ? 'setup' : 'login')}
            className="text-base font-bold tracking-tight text-slate-900 hover:text-indigo-700 transition-colors whitespace-nowrap shrink-0"
          >
            스마트 반편성
          </button>
          <span
            className="hidden sm:inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 whitespace-nowrap"
            title={`만든 사람 ${OWNER} · ${COPYRIGHT_TEXT}`}
          >
            <TigerIcon size={22} />
            {OWNER}
          </span>
          {isMainAdminUser ? (
            <span className="hidden 2xl:inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold text-indigo-800 bg-indigo-50 border border-indigo-200 rounded-md whitespace-nowrap">
              <ShieldCheck className="w-3 h-3" aria-hidden="true" />
              메인 관리자
            </span>
          ) : (
            <span className="hidden 2xl:inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md whitespace-nowrap">
              <UserCheck className="w-3 h-3" aria-hidden="true" />
              {authenticatedHomeroomLabel
                ? `${authenticatedHomeroomLabel} 접속`
                : '담임교사 모드'}
            </span>
          )}
        </div>

        {/* Zone 2: 4 Single-line Navigation Links + Neon Progress Bar directly underneath */}
        <div className="flex flex-col justify-center min-w-0">
          <nav
            aria-label="반편성 단계 이동"
            className="grid grid-cols-4 gap-2 sm:gap-4 items-center"
          >
            {NAV_ITEMS.map((item, idx) => {
              const isActive = activeView === item.key;
              const isCompleted = idx < activeIndex;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => onSelectView(item.key)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`py-1.5 text-center text-xs sm:text-sm whitespace-nowrap shrink-0 transition-colors ${
                    isActive
                      ? 'text-indigo-700 font-bold'
                      : isCompleted
                      ? 'text-slate-800 font-semibold hover:text-indigo-700'
                      : 'text-slate-500 font-medium hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Neon Step Progress Bar directly beneath 1, 2, 3, 4 titles */}
          <div
            role="progressbar"
            aria-label="반편성 진행 단계"
            aria-valuemin={1}
            aria-valuemax={NAV_ITEMS.length}
            aria-valuenow={activeIndex + 1}
            className="relative w-full h-1.5 mt-1 rounded-full bg-slate-200/90 overflow-visible"
          >
            <div
              className="h-full rounded-full bg-gradient-to-r from-indigo-500 via-sky-400 to-cyan-300 shadow-[0_0_10px_rgba(56,189,248,0.9),0_0_20px_rgba(99,102,241,0.65)] transition-all duration-300 ease-out"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </div>

        {/* Zone 3: Security & Action Controls */}
        <div className="flex items-center gap-1.5 shrink-0">
          {isTeacherPreview && (
            <button
              type="button"
              onClick={onExitTeacherPreview}
              className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-bold text-amber-900 bg-amber-100 hover:bg-amber-200 border border-amber-300 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
              관리자 복귀
            </button>
          )}

          {/* Privacy Real-Name Masking Toggle */}
          <button
            type="button"
            aria-pressed={maskStudentNames}
            onClick={onToggleMaskStudentNames}
            title={
              maskStudentNames
                ? '실명 가리기 해제 (학생 이름 전체 표시)'
                : '실명 가리기 켜기 (학생 이름을 김*수 형태로 보호)'
            }
            className={`inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
              maskStudentNames
                ? 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            {maskStudentNames ? (
              <>
                <Eye className="w-3.5 h-3.5 text-amber-700" aria-hidden="true" />
                실명 가림 ON
              </>
            ) : (
              <>
                <EyeOff className="w-3.5 h-3.5 text-slate-600" aria-hidden="true" />
                실명 가리기
              </>
            )}
          </button>

          {onTeacherLogout && (
            <button
              type="button"
              onClick={onTeacherLogout}
              title="로그아웃 (이 PC에 남은 로그인 유지 정보도 삭제)"
              className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Lock className="w-3.5 h-3.5 text-slate-700" aria-hidden="true" />
              로그아웃
            </button>
          )}
          {isMainAdminUser && (
            <>
              <button
                type="button"
                onClick={onLockNow}
                title={`지금 화면 잠금 (미사용 ${autoLockMinutes}분 후 자동 잠금)`}
                className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Lock className="w-3.5 h-3.5 text-slate-700" aria-hidden="true" />
                잠금 ({autoLockMinutes}분)
              </button>
              <button
                type="button"
                onClick={onOpenFinalizeModal}
                title="반편성 종료: 메인 관리자 암호화 백업 저장 및 데이터 파기"
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <FileLock2 className="w-3.5 h-3.5" aria-hidden="true" />
                반편성 종료
              </button>
            </>
          )}
          {isMainAdminUser && (
          <button
            type="button"
            onClick={onExportExcel}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            엑셀 출력
          </button>
          )}
        </div>
      </div>
    </header>
  );
};
