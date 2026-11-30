import React, { useState } from 'react';
import { Lock, LogOut } from 'lucide-react';
import { CopyrightNotice } from './TigerT';

interface TeacherLockOverlayProps {
  classLabel: string;
  expectedCode: string;
  onUnlock: () => void;
  onLogout: () => void;
}

/** 담임 화면 자동 잠금: 로그인은 유지한 채 자기 반 6자리 번호로 바로 해제 */
export const TeacherLockOverlay: React.FC<TeacherLockOverlayProps> = ({
  classLabel,
  expectedCode,
  onUnlock,
  onLogout,
}) => {
  const [code, setCode] = useState('');
  const [fails, setFails] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (/^\d{6}$/.test(expectedCode) && code === expectedCode) {
      onUnlock();
      return;
    }
    const next = fails + 1;
    setFails(next);
    setCode('');
    if (next >= 5) {
      onLogout();
      return;
    }
    setError(`인증번호가 일치하지 않습니다. (${next}/5, 5회 틀리면 로그아웃됩니다)`);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="teacher-lock-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-md p-4"
    >
      <form onSubmit={submit} className="w-full max-w-sm bg-white rounded-2xl shadow-2xl p-6 space-y-4">
        <div className="space-y-1 text-center">
          <Lock className="w-6 h-6 mx-auto text-indigo-600" aria-hidden="true" />
          <h2 id="teacher-lock-title" className="text-base font-bold text-slate-900">
            {classLabel} 화면이 잠겼습니다
          </h2>
          <p className="text-xs text-slate-500">
            한동안 사용하지 않아 학생 정보 보호를 위해 잠갔습니다. 6자리 인증번호를 입력하면 바로 이어집니다.
          </p>
        </div>
        <input
          type="password"
          inputMode="numeric"
          autoComplete="off"
          maxLength={6}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
          aria-label="6자리 인증번호"
          placeholder="••••••"
          autoFocus
          className="w-full px-3 py-3 text-center text-xl tracking-[0.5em] font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
        {error && (
          <p role="alert" className="text-xs font-semibold text-rose-700 text-center">
            {error}
          </p>
        )}
        <button
          type="submit"
          className="w-full py-2.5 text-sm font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg"
        >
          잠금 해제
        </button>
        <button
          type="button"
          onClick={onLogout}
          className="w-full inline-flex items-center justify-center gap-1.5 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900"
        >
          <LogOut className="w-3.5 h-3.5" aria-hidden="true" /> 로그아웃
        </button>
        <CopyrightNotice />
      </form>
    </div>
  );
};
