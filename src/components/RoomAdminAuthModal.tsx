import React, { useEffect, useState } from 'react';
import { KeyRound, Loader2, ShieldCheck, X } from 'lucide-react';
import { ADMIN_PASSWORD_RULE_TEXT, checkAdminPasswordRule } from '../utils/lockAuth';

export type RoomAdminAuthMode = 'create' | 'reconnect';

interface RoomAdminAuthModalProps {
  isOpen: boolean;
  mode: RoomAdminAuthMode;
  defaultRoomCode: string;
  isBusy: boolean;
  errorMessage: string | null;
  onSubmit: (input: { password: string; roomCode: string }) => void;
  onClose: () => void;
}

/** 링크 전체를 붙여넣어도 방 코드만 추출 */
export function extractRoomCode(input: string): string {
  const trimmed = input.trim();
  try {
    const url = new URL(trimmed);
    return url.searchParams.get('room')?.trim() || '';
  } catch {
    return trimmed;
  }
}

export const RoomAdminAuthModal: React.FC<RoomAdminAuthModalProps> = ({
  isOpen,
  mode,
  defaultRoomCode,
  isBusy,
  errorMessage,
  onSubmit,
  onClose,
}) => {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [roomCode, setRoomCode] = useState(defaultRoomCode);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setPassword('');
      setConfirm('');
      setRoomCode(defaultRoomCode);
      setLocalError(null);
    }
  }, [defaultRoomCode, isOpen, mode]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    if (mode === 'create') {
      const rule = checkAdminPasswordRule(password);
      if (rule) return setLocalError(rule);
      if (password !== confirm) return setLocalError('비밀번호 확인이 일치하지 않습니다.');
      onSubmit({ password, roomCode: '' });
      return;
    }
    const code = extractRoomCode(roomCode);
    if (!code) return setLocalError('공동작업 방 코드 또는 접속 링크를 입력해 주세요.');
    if (!password) return setLocalError('관리자 비밀번호를 입력해 주세요.');
    onSubmit({ password, roomCode: code });
  };

  const shownError = localError || errorMessage;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="room-admin-auth-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden"
      >
        <div className="px-6 py-4 bg-indigo-950 text-white flex items-start justify-between gap-3">
          <div>
            <h2 id="room-admin-auth-title" className="text-base font-bold flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-sky-300" aria-hidden="true" />
              {mode === 'create' ? '공동작업 방 관리자 비밀번호 설정' : '공동작업 방 다시 연결'}
            </h2>
            <p className="text-xs text-indigo-200 mt-1 leading-relaxed">
              {mode === 'create'
                ? '이 비밀번호로 새로고침하거나 다른 PC에서도 메인 관리자로 다시 들어올 수 있습니다.'
                : '방 코드(또는 담임 접속 링크)와 방을 만들 때 정한 관리자 비밀번호를 입력해 주세요.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isBusy}
            aria-label="닫기"
            className="p-1 rounded-lg hover:bg-white/10"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="px-6 py-5 space-y-3.5 text-sm">
          {mode === 'reconnect' && (
            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-700">방 코드 또는 접속 링크</span>
              <input
                type="text"
                value={roomCode}
                onChange={(e) => setRoomCode(e.target.value)}
                autoComplete="off"
                spellCheck={false}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                placeholder="SC... 또는 https://...?room=SC..."
              />
            </label>
          )}
          <label className="block space-y-1">
            <span className="text-xs font-bold text-slate-700">
              관리자 비밀번호{mode === 'create' ? ` (${ADMIN_PASSWORD_RULE_TEXT})` : ''}
            </span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === 'create' ? 'new-password' : 'current-password'}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </label>
          {mode === 'create' && (
            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-700">비밀번호 확인</span>
              <input
                type="password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                autoComplete="new-password"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </label>
          )}

          {mode === 'create' && (
            <ul className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 space-y-1 list-disc list-inside">
              <li>서버에는 비밀번호 원문이 아닌 해시값만 저장되며, 잊어버리면 복구할 수 없습니다.</li>
              <li>학생 데이터는 서버에서 암호화되어 보관되고, 마지막 수정 후 14일이 지나면 자동 삭제됩니다.</li>
              <li>담임교사에게는 접속 링크와 각 반 6자리 인증번호만 전달하세요.</li>
              <li className="font-semibold text-rose-700">방을 만든 뒤 생성된 접속 링크(담임용·관리자용)를 반드시 메모장 등 별도 장소에 보관하세요. 같은 링크로 접속해야 같은 작업 방에 들어갈 수 있습니다.</li>
            </ul>
          )}

          {shownError && (
            <p role="alert" className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
              {shownError}
            </p>
          )}
        </div>

        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={isBusy}
            className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100"
          >
            취소
          </button>
          <button
            type="submit"
            disabled={isBusy}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 rounded-lg"
          >
            {isBusy ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            {mode === 'create' ? '방 만들기' : '다시 연결'}
          </button>
        </div>
      </form>
    </div>
  );
};
