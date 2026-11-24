import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  KeyRound,
  Loader2,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import { HomeroomClass, SchoolConfig, Student } from '../types/classAssignment';

interface LoginViewProps {
  config: SchoolConfig;
  homerooms: HomeroomClass[];
  students: Student[];
  prefillClassId: string | null;
  isMainAdminUser: boolean;
  isConnectedRoom: boolean;
  onAuthenticateWithCode: (
    authCode: string
  ) => Promise<{ ok: boolean; error?: string }>;
}

export const LoginView: React.FC<LoginViewProps> = ({
  config,
  homerooms,
  students,
  prefillClassId,
  isMainAdminUser,
  isConnectedRoom,
  onAuthenticateWithCode,
}) => {
  const [selectedClassId, setSelectedClassId] = useState<string>(
    prefillClassId || homerooms[0]?.id || ''
  );
  const [codeInput, setCodeInput] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (prefillClassId && homerooms.some((h) => h.id === prefillClassId)) {
      setSelectedClassId(prefillClassId);
      setCodeInput('');
      setErrorMsg(null);
    }
  }, [prefillClassId, homerooms]);

  const handleCodeChange = (raw: string) => {
    const digitsOnly = raw.replace(/\D/g, '').slice(0, 6);
    setCodeInput(digitsOnly);
    setErrorMsg(null);

    if (digitsOnly.length === 6 && isMainAdminUser) {
      const matched = homerooms.find((h) => h.authCode === digitsOnly);
      if (matched) {
        setSelectedClassId(matched.id);
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (codeInput.length !== 6) {
      setErrorMsg('6자리 숫자 인증번호를 모두 입력해 주세요.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    try {
      const result = await onAuthenticateWithCode(codeInput);
      if (!result.ok) {
        setErrorMsg(
          result.error ||
            '일치하는 인증번호가 없습니다. 부여받은 6자리 번호를 다시 확인해 주세요.'
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleFillDemoCode = (hr: HomeroomClass) => {
    if (!isMainAdminUser) return;
    setSelectedClassId(hr.id);
    setCodeInput(hr.authCode);
    setErrorMsg(null);
  };

  const matchedPreview =
    isMainAdminUser && codeInput.length === 6
      ? homerooms.find((h) => h.authCode === codeInput)
      : null;

  return (
    <main className="flex-1 max-w-[1360px] w-full mx-auto px-6 lg:px-8 py-10 flex items-start md:items-center justify-center">
      <div
        className={
          isMainAdminUser
            ? 'w-full grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch'
            : 'w-full max-w-xl mx-auto'
        }
      >
        {/* Authentication Form: Main Admin sees 7 cols alongside directory; Teachers see ONLY this card (Item 3) */}
        <section
          className={`${
            isMainAdminUser ? 'lg:col-span-7' : 'w-full shadow-sm'
          } bg-white border border-slate-200 rounded-xl p-8 flex flex-col justify-between space-y-6`}
        >
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-medium text-slate-500">
                {config.schoolName} · {config.gradeLabel}
              </p>
              {isConnectedRoom && !isMainAdminUser && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-full">
                  공동작업 링크 접속됨
                </span>
              )}
            </div>
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-indigo-50 text-indigo-700 flex items-center justify-center shrink-0">
                <Lock className="w-4 h-4" aria-hidden="true" />
              </div>
              <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                담임교사 6자리 인증 로그인
              </h1>
            </div>
            <p className="text-sm text-slate-600 leading-relaxed">
              메인 관리자에게 부여받은 6자리 인증번호를 입력하면 담당 학급이 자동 인식되어 학생 명단 입력 및 평가·순위 화면으로 이동합니다.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5">
            {isMainAdminUser && (
              <div>
                <label
                  htmlFor="login-class-select"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  담당 학급 선택 (인증번호 입력 시 자동 전환)
                </label>
                <select
                  id="login-class-select"
                  value={selectedClassId}
                  onChange={(e) => {
                    setSelectedClassId(e.target.value);
                    setErrorMsg(null);
                  }}
                  className="w-full px-3.5 py-2.5 text-sm font-medium bg-white border border-slate-300 rounded-lg text-slate-900 focus:border-indigo-500"
                >
                  {homerooms.map((hr) => (
                    <option key={hr.id} value={hr.id}>
                      {hr.classNumber}반 · {hr.teacherName || '담임 미지정'} 선생님
                      {config.mainAdminHomeroomId === hr.id ? ' [메인 관리자]' : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="auth-pin-input"
                  className="block text-xs font-semibold text-slate-700"
                >
                  6자리 인증번호
                </label>
                {matchedPreview && (
                  <span className="text-xs font-semibold text-emerald-700">
                    {matchedPreview.classNumber}반 ({matchedPreview.teacherName} 선생님) 확인됨
                  </span>
                )}
              </div>
              <input
                id="auth-pin-input"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                autoFocus
                maxLength={6}
                value={codeInput}
                onChange={(e) => handleCodeChange(e.target.value)}
                placeholder="000000"
                className="w-full text-center text-3xl font-mono font-bold tracking-[0.4em] py-3.5 bg-slate-50 border border-slate-300 rounded-xl text-slate-900 placeholder:text-slate-300 focus:bg-white focus:border-indigo-600 tabular-nums transition-colors"
              />
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="flex items-start gap-2 px-3.5 py-2.5 bg-rose-50 border border-rose-200 rounded-lg text-xs font-medium text-rose-700"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{errorMsg}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || codeInput.length !== 6}
              className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 rounded-lg transition-colors"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  인증 확인 중...
                </>
              ) : (
                <>
                  인증하고 내 반 평가 시작하기
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </>
              )}
            </button>
          </form>
        </section>

        {/* Right: Homeroom Directory & Quick Fill Helper — ONLY visible to Main Admin (Item 3) */}
        {isMainAdminUser && (
          <aside className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between space-y-4">
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-slate-900">
                  학급별 입력 현황 및 빠른 선택
                </h2>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold text-indigo-800 bg-indigo-50 border border-indigo-200 rounded">
                  <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                  메인 관리자 전용
                </span>
              </div>
              <p className="text-xs text-slate-500">
                메인 관리자 점검 시 아래 학급을 클릭하면 해당 반 인증번호가 입력란에 자동 채워집니다. (일반 담임교사에게는 왼쪽 로그인 창만 표시됩니다.)
              </p>
            </div>

            <div className="divide-y divide-slate-200 border-y border-slate-200 flex-1 overflow-y-auto max-h-[340px]">
              {homerooms.map((hr) => {
                const count = students.filter((s) => s.homeroomId === hr.id).length;
                const isSelected = selectedClassId === hr.id;
                const isMainAdmin = config.mainAdminHomeroomId === hr.id;
                return (
                  <button
                    key={hr.id}
                    type="button"
                    onClick={() => handleFillDemoCode(hr)}
                    className={`w-full py-3 px-2.5 flex items-center justify-between text-left transition-colors ${
                      isSelected
                        ? 'bg-indigo-50/80'
                        : isMainAdmin
                        ? 'bg-indigo-50/40 hover:bg-indigo-50/70'
                        : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <p className="text-sm font-semibold text-slate-900 truncate">
                          {hr.classNumber}반 · {hr.teacherName || '미지정'}
                        </p>
                        {isMainAdmin && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-bold text-indigo-800 bg-indigo-100 border border-indigo-300 rounded">
                            <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                            메인 관리자
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                        학생 {count}명 ·{' '}
                        <span
                          className={
                            hr.status === 'submitted'
                              ? 'text-emerald-700 font-medium'
                              : hr.status === 'in_progress'
                              ? 'text-amber-700 font-medium'
                              : 'text-slate-500'
                          }
                        >
                          {hr.status === 'submitted'
                            ? '반영 완료'
                            : hr.status === 'in_progress'
                            ? '입력 중'
                            : '미입력'}
                        </span>
                      </p>
                    </div>
                    <div className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-indigo-700 tabular-nums shrink-0">
                      <KeyRound className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                      {hr.authCode}
                    </div>
                  </button>
                );
              })}
            </div>

            <p className="text-xs text-slate-500 leading-relaxed">
              인증번호 및 담임교사 공동작업 접속 링크는{' '}
              <strong className="font-semibold text-slate-700">1. 학교·담임 설정</strong> 탭에서 관리할 수 있습니다.
            </p>
          </aside>
        )}
      </div>
    </main>
  );
};
