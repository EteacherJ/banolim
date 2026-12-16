import React, { useState } from 'react';
import { CopyrightNotice } from './TigerT';
import { QuickReturnPanel } from './QuickReturnPanel';
import {
  AlertCircle,
  ArrowRight,
  Clock,
  KeyRound,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import { AutoLockMinutes } from '../types/classAssignment';
import {
  ADMIN_PASSWORD_RULE_TEXT,
  isUsingDefaultAdminPassword,
  unlockWithPassword,
  updateAdminPassword,
} from '../utils/lockAuth';

interface LockScreenProps {
  schoolName: string;
  gradeLabel: string;
  mainAdminLabel: string;
  autoLockMinutes: AutoLockMinutes;
  lockReason: 'initial' | 'timeout' | 'manual';
  onUnlocked: (
    passwordUpdated: boolean,
    vaultKey: CryptoKey,
    previousVaultKey?: CryptoKey | null
  ) => void;
}

export const LockScreen: React.FC<LockScreenProps> = ({
  schoolName,
  gradeLabel,
  mainAdminLabel,
  autoLockMinutes,
  lockReason,
  onUnlocked,
}) => {
  const isDefaultPw = isUsingDefaultAdminPassword();
  const [mode, setMode] = useState<'unlock' | 'setup'>('unlock');
  const [passwordInput, setPasswordInput] = useState('');
  const [currentPassword, setCurrentPassword] = useState(isDefaultPw ? '0000' : '');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const result = await unlockWithPassword(passwordInput);
      if (!result.ok) {
        setErrorMsg(
          isDefaultPw
            ? '비밀번호가 일치하지 않습니다. 초기 비밀번호는 0000 입니다.'
            : '비밀번호가 일치하지 않습니다. 설정하신 개인 비밀번호를 입력해 주세요.'
        );
        return;
      }
      if (!result.vaultKey) {
        // 초기 비밀번호(0000)로는 학생 데이터를 저장할 수 없으므로 개인 비밀번호 설정으로 이동
        setCurrentPassword(passwordInput.trim());
        setPasswordInput('');
        setMode('setup');
        setErrorMsg(
          '처음 사용하시는군요. 학생 정보 보호를 위해 개인 비밀번호를 먼저 설정해 주세요. 이 비밀번호로 이 PC에 저장되는 반편성 자료가 암호화됩니다.'
        );
        return;
      }
      setPasswordInput('');
      onUnlocked(false, result.vaultKey);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSetupPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const result = await updateAdminPassword(
        currentPassword,
        newPassword,
        confirmPassword
      );
      if (!result.ok) {
        setErrorMsg(result.error || '비밀번호 설정에 실패했습니다.');
        return;
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      if (result.vaultKey) onUnlocked(true, result.vaultKey, result.previousVaultKey ?? null);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="lock-screen-title"
      className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/85 backdrop-blur-md p-4"
    >
      <div className="min-h-full flex flex-col items-center justify-center gap-4 py-2">
      <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden">
        {/* Top Banner */}
        <div className="px-6 py-5 bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 text-white space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/15 text-[11px] font-bold text-sky-200">
              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
              메인 관리자 잠금화면
            </span>
            <span className="inline-flex items-center gap-1 text-[11px] text-slate-300 tabular-nums">
              <Clock className="w-3 h-3" aria-hidden="true" />
              자동 잠금 {autoLockMinutes}분
            </span>
          </div>
          <div>
            <h1 id="lock-screen-title" className="text-lg font-bold tracking-tight">
              초등 반올림 · 관리자 잠금
            </h1>
            <p className="text-xs text-slate-300 mt-0.5">
              {schoolName} · {gradeLabel} ({mainAdminLabel})
            </p>
          </div>
        </div>

        {/* Mode Switch Tabs */}
        <div className="grid grid-cols-2 border-b border-slate-200 bg-slate-50 text-xs font-bold">
          <button
            type="button"
            onClick={() => {
              setMode('unlock');
              setErrorMsg(null);
            }}
            className={`py-3 inline-flex items-center justify-center gap-1.5 transition-colors border-b-2 ${
              mode === 'unlock'
                ? 'border-indigo-600 text-indigo-700 bg-white'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Lock className="w-3.5 h-3.5" aria-hidden="true" />
            잠금 해제
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('setup');
              setErrorMsg(null);
              if (isDefaultPw && !currentPassword) {
                setCurrentPassword('0000');
              }
            }}
            className={`py-3 inline-flex items-center justify-center gap-1.5 transition-colors border-b-2 ${
              mode === 'setup'
                ? 'border-indigo-600 text-indigo-700 bg-white'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
            개인 비밀번호 설정
          </button>
        </div>

        <div className="p-6 space-y-4">
          {lockReason === 'timeout' && (
            <div className="rounded-lg bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900">
              {autoLockMinutes}분 동안 활동이 없어 학생 정보 보호를 위해 화면이 자동 잠금되었습니다.
            </div>
          )}

          {isDefaultPw && mode === 'unlock' && (
            <div className="rounded-lg bg-indigo-50 border border-indigo-200 px-3.5 py-2.5 text-xs text-indigo-900 space-y-1">
              <p className="font-bold">초기 비밀번호 안내: 0000</p>
              <p className="text-indigo-800/90 leading-relaxed">
                처음 실행 시 <code className="font-mono font-bold bg-white px-1.5 py-0.5 rounded border border-indigo-200">0000</code>으로 잠금을 해제하거나, 상단의{' '}
                <button
                  type="button"
                  onClick={() => {
                    setMode('setup');
                    setCurrentPassword('0000');
                    setErrorMsg(null);
                  }}
                  className="font-bold underline text-indigo-700 hover:text-indigo-950"
                >
                  개인 비밀번호 설정
                </button>
                에서 바로 본인만의 비밀번호로 변경할 수 있습니다.
              </p>
            </div>
          )}

          {mode === 'unlock' ? (
            <form onSubmit={handleUnlockSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="admin-lock-password"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  관리자 비밀번호 입력
                </label>
                <input
                  id="admin-lock-password"
                  type="password"
                  autoFocus
                  autoComplete="current-password"
                  value={passwordInput}
                  onChange={(e) => {
                    setPasswordInput(e.target.value);
                    setErrorMsg(null);
                  }}
                  placeholder={isDefaultPw ? '초기 비밀번호 0000 입력' : '개인 비밀번호 입력'}
                  className="w-full px-4 py-3 text-center text-lg font-mono font-bold tracking-[0.25em] bg-slate-50 border border-slate-300 rounded-xl text-slate-900 focus:bg-white focus:border-indigo-600 transition-colors"
                />
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="flex items-start gap-2 px-3 py-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs font-medium text-rose-700"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || !passwordInput.trim()}
                className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 rounded-xl transition-colors"
              >
                잠금 해제하고 시작하기
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>

              {isDefaultPw && (
                <button
                  type="button"
                  onClick={() => {
                    setMode('setup');
                    setCurrentPassword('0000');
                    setErrorMsg(null);
                  }}
                  className="w-full py-2.5 px-4 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-xl transition-colors"
                >
                  잠금화면에서 바로 개인 비밀번호 설정하기
                </button>
              )}
            </form>
          ) : (
            <form onSubmit={handleSetupPasswordSubmit} className="space-y-3.5">
              <div>
                <label
                  htmlFor="current-admin-pw"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  현재 비밀번호 {isDefaultPw ? '(초기값: 0000)' : ''}
                </label>
                <input
                  id="current-admin-pw"
                  type="password"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => {
                    setCurrentPassword(e.target.value);
                    setErrorMsg(null);
                  }}
                  placeholder={isDefaultPw ? '0000' : '현재 비밀번호 입력'}
                  className="w-full px-3.5 py-2.5 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:bg-white focus:border-indigo-600"
                />
              </div>

              <div>
                <label
                  htmlFor="new-admin-pw"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  새 개인 비밀번호 ({ADMIN_PASSWORD_RULE_TEXT})
                </label>
                <input
                  id="new-admin-pw"
                  type="password"
                  autoFocus
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => {
                    setNewPassword(e.target.value);
                    setErrorMsg(null);
                  }}
                  placeholder="본인만 아는 개인 비밀번호 입력"
                  className="w-full px-3.5 py-2.5 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:bg-white focus:border-indigo-600"
                />
              </div>

              <div>
                <label
                  htmlFor="confirm-admin-pw"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  새 개인 비밀번호 확인
                </label>
                <input
                  id="confirm-admin-pw"
                  type="password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    setErrorMsg(null);
                  }}
                  placeholder="새 비밀번호 한 번 더 입력"
                  className="w-full px-3.5 py-2.5 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:bg-white focus:border-indigo-600"
                />
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="flex items-start gap-2 px-3 py-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs font-medium text-rose-700"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || !newPassword.trim() || !confirmPassword.trim()}
                className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 rounded-xl transition-colors"
              >
                개인 비밀번호 저장 및 잠금 해제
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </form>
          )}
          <CopyrightNotice className="pt-4 mt-2 border-t border-slate-100" />
        </div>
      </div>
      {lockReason === 'initial' && <QuickReturnPanel />}
      </div>
    </div>
  );
};
