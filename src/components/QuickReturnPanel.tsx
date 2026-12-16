import React, { useState } from 'react';
import { AlertCircle, ArrowRight, Clock, DoorOpen, Loader2, Trash2, X } from 'lucide-react';
import {
  clearRecentRooms,
  forgetRecentRoom,
  loadRecentRooms,
  RecentRoom,
  recentRoomUrl,
  stashAdminHandoff,
} from '../utils/recentRooms';
import { saveTeacherSession } from '../utils/teacherSession';

/** 짧은 방 코드 입력값을 보기 좋게 정리 (예: 7k3qm9xd → 7K3Q-M9XD) */
function formatRoomCodeInput(raw: string): string {
  const s = raw.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 8);
  return s.length > 4 ? `${s.slice(0, 4)}-${s.slice(4)}` : s;
}

function formatWhen(ts: number): string {
  const d = new Date(ts);
  const mm = String(d.getMonth() + 1);
  const dd = String(d.getDate());
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${mm}/${dd} ${hh}:${mi}`;
}

/**
 * 첫 화면(잠금화면) 아래에 보이는 '링크 없이 다시 들어가기' 영역
 * ① 이 PC에서 최근 연 방 목록  ② 방 코드 + 인증번호(담임) / 관리자 비밀번호(관리자)
 */
export const QuickReturnPanel: React.FC = () => {
  const [recent, setRecent] = useState<RecentRoom[]>(() => loadRecentRooms());
  const [role, setRole] = useState<'teacher' | 'admin'>('teacher');
  const [roomCode, setRoomCode] = useState('');
  const [secret, setSecret] = useState('');
  const [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const codeReady = roomCode.replace(/-/g, '').length === 8;
  const secretReady = role === 'teacher' ? /^\d{6}$/.test(secret) : secret.length >= 8;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!codeReady || !secretReady || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/workspace?action=code-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          role === 'teacher'
            ? { roomCode, role, authCode: secret }
            : { roomCode, role, password: secret }
        ),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || typeof data?.roomId !== 'string') {
        setError(
          typeof data?.error === 'string'
            ? data.error
            : '접속하지 못했습니다. 방 코드와 번호를 다시 확인해 주세요.'
        );
        return;
      }
      if (role === 'teacher' && data.teacherToken && data.homeroomId) {
        saveTeacherSession({
          roomId: data.roomId,
          token: data.teacherToken,
          homeroomId: data.homeroomId,
          remember,
        });
      } else if (role === 'admin' && data.adminToken) {
        stashAdminHandoff(data.roomId, data.adminToken);
      }
      setSecret('');
      window.location.assign(recentRoomUrl({ roomId: data.roomId, role }));
    } catch {
      setError('서버와 통신하지 못했습니다. 잠시 후 다시 시도해 주세요.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-labelledby="quick-return-title"
      className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden"
    >
      <div className="px-5 py-3.5 bg-emerald-50 border-b border-emerald-100">
        <h2 id="quick-return-title" className="text-sm font-bold text-emerald-950 flex items-center gap-1.5">
          <DoorOpen className="w-4 h-4" aria-hidden="true" />
          링크 없이 작업하던 방으로 다시 들어가기
        </h2>
        <p className="text-[11px] text-emerald-900/80 mt-0.5">
          담임교사도 여기서 들어갈 수 있어요. 학생 자료는 이 목록에 저장되지 않습니다.
        </p>
      </div>

      {recent.length > 0 && (
        <div className="px-5 pt-4 space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold text-slate-700 flex items-center gap-1">
              <Clock className="w-3.5 h-3.5" aria-hidden="true" />이 PC에서 최근 연 방
            </h3>
            <button
              type="button"
              onClick={() => {
                clearRecentRooms();
                setRecent([]);
              }}
              className="text-[11px] text-slate-500 hover:text-rose-700 inline-flex items-center gap-1"
            >
              <Trash2 className="w-3 h-3" aria-hidden="true" />
              목록 모두 지우기
            </button>
          </div>
          <ul className="space-y-1.5" aria-label="최근 연 방 목록">
            {recent.map((r) => (
              <li
                key={`${r.role}:${r.roomId}`}
                className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
              >
                <a
                  href={recentRoomUrl(r)}
                  className="flex-1 min-w-0 group"
                  aria-label={`${r.schoolName} ${r.gradeLabel} ${r.role === 'admin' ? '메인 관리자' : '담임'}로 다시 열기`}
                >
                  <p className="text-xs font-bold text-slate-900 truncate group-hover:text-indigo-700">
                    {r.schoolName || '학교 이름 없음'} · {r.gradeLabel}
                  </p>
                  <p className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-2">
                    <span
                      className={`font-bold ${r.role === 'admin' ? 'text-amber-700' : 'text-indigo-700'}`}
                    >
                      {r.role === 'admin' ? '메인 관리자' : r.classLabel || '담임'}
                    </span>
                    {r.roomCode && <span className="font-mono">방 코드 {r.roomCode}</span>}
                    <span>{formatWhen(r.lastOpenedAt)}</span>
                  </p>
                </a>
                <a
                  href={recentRoomUrl(r)}
                  className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg"
                >
                  열기
                  <ArrowRight className="w-3 h-3" aria-hidden="true" />
                </a>
                <button
                  type="button"
                  onClick={() => {
                    forgetRecentRoom(r.roomId, r.role);
                    setRecent(loadRecentRooms());
                  }}
                  aria-label="목록에서 지우기"
                  className="shrink-0 p-1 text-slate-400 hover:text-rose-600"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <form onSubmit={handleSubmit} className="px-5 py-4 space-y-3">
        <h3 className="text-xs font-bold text-slate-700">방 코드로 들어가기</h3>
        <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100 text-xs font-bold">
          {(['teacher', 'admin'] as const).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => {
                setRole(r);
                setSecret('');
                setError(null);
              }}
              className={`py-1.5 rounded-md ${role === r ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-500'}`}
            >
              {r === 'teacher' ? '담임교사' : '메인 관리자'}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="block text-[11px] font-semibold text-slate-600 mb-1">방 코드 (8자리)</span>
            <input
              type="text"
              inputMode="text"
              autoComplete="off"
              spellCheck={false}
              value={roomCode}
              onChange={(e) => {
                setRoomCode(formatRoomCodeInput(e.target.value));
                setError(null);
              }}
              placeholder="예: 7K3Q-M9XD"
              className="w-full px-3 py-2 text-sm font-mono tracking-wider bg-slate-50 border border-slate-300 rounded-lg focus:bg-white focus:border-indigo-600"
            />
          </label>
          <label className="block">
            <span className="block text-[11px] font-semibold text-slate-600 mb-1">
              {role === 'teacher' ? '6자리 인증번호' : '관리자 비밀번호'}
            </span>
            <input
              type="password"
              inputMode={role === 'teacher' ? 'numeric' : 'text'}
              autoComplete={role === 'teacher' ? 'one-time-code' : 'current-password'}
              value={secret}
              maxLength={role === 'teacher' ? 6 : 64}
              onChange={(e) => {
                setSecret(role === 'teacher' ? e.target.value.replace(/\D/g, '') : e.target.value);
                setError(null);
              }}
              placeholder={role === 'teacher' ? '숫자 6자리' : '방 만들 때 정한 비밀번호'}
              className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg focus:bg-white focus:border-indigo-600"
            />
          </label>
        </div>
        {role === 'teacher' && (
          <label className="flex items-center gap-2 text-[11px] text-slate-600">
            <input
              type="checkbox"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
            />
            이 PC에서 로그인 유지 (개인 PC에서만 선택하세요)
          </label>
        )}
        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-xs font-medium text-rose-700"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}
        <button
          type="submit"
          disabled={!codeReady || !secretReady || busy}
          className="w-full inline-flex items-center justify-center gap-2 py-2.5 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-xl"
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <DoorOpen className="w-4 h-4" aria-hidden="true" />}
          {role === 'teacher' ? '담임교사로 들어가기' : '메인 관리자로 들어가기'}
        </button>
        <p className="text-[10px] text-slate-500 leading-relaxed">
          방 코드는 메인 관리자 화면의 &lsquo;1. 학교·담임 설정 → 담임교사 공동작업 접속 링크&rsquo; 옆에 있어요.
          번호를 여러 번 틀리면 기존 규칙대로 잠시 잠깁니다.
        </p>
      </form>
    </section>
  );
};
