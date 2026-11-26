import React, { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  EyeOff,
  FileLock2,
  KeyRound,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { HomeroomClass, SchoolConfig, Student } from '../types/classAssignment';
import {
  checkBackupPasswordRules,
  encryptWorkspaceBackup,
  triggerEncryptedFileDownload,
} from '../utils/cryptoBackup';

interface FinalizeAssignmentModalProps {
  isOpen: boolean;
  config: SchoolConfig;
  homerooms: HomeroomClass[];
  students: Student[];
  hasActiveRoom: boolean;
  onClose: () => void;
  onPurgeAllData: () => Promise<void>;
  onKeepTemporary24h: () => Promise<void>;
}

type FinalizeStep = 0 | 1 | 2 | 3 | 4;

export const FinalizeAssignmentModal: React.FC<FinalizeAssignmentModalProps> = ({
  isOpen,
  config,
  homerooms,
  students,
  hasActiveRoom,
  onClose,
  onPurgeAllData,
  onKeepTemporary24h,
}) => {
  const [step, setStep] = useState<FinalizeStep>(0);
  const [skippedBackup, setSkippedBackup] = useState(false);
  const [noBackupConfirmed, setNoBackupConfirmed] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isEncrypting, setIsEncrypting] = useState(false);
  const [isProcessingChoice, setIsProcessingChoice] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [downloadedFile, setDownloadedFile] = useState<{
    fileName: string;
    serialized: string;
    exportedAt: string;
  } | null>(null);

  const [dataDecision, setDataDecision] = useState<'deleted' | 'kept24h' | null>(null);
  const [privacyChecked, setPrivacyChecked] = useState(false);

  if (!isOpen) return null;

  const rules = checkBackupPasswordRules(password);
  const passwordsMatch = password.length > 0 && password === confirmPassword;
  const canEncrypt = rules.isValid && passwordsMatch && !isEncrypting;

  const resetAndClose = () => {
    setStep(0);
    setSkippedBackup(false);
    setNoBackupConfirmed(false);
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setErrorMsg(null);
    setDownloadedFile(null);
    setDataDecision(null);
    setPrivacyChecked(false);
    onClose();
  };

  const handleEncryptAndDownload = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!rules.isValid) {
      setErrorMsg(
        '메인 관리자 비밀번호는 영문, 숫자, 특수문자를 모두 포함하여 8자 이상이어야 합니다.'
      );
      return;
    }
    if (!passwordsMatch) {
      setErrorMsg('비밀번호와 비밀번호 확인이 일치하지 않습니다.');
      return;
    }

    setIsEncrypting(true);
    try {
      const result = await encryptWorkspaceBackup(
        { config, homerooms, students },
        password
      );
      triggerEncryptedFileDownload(result.serialized, result.fileName);
      setDownloadedFile({
        fileName: result.fileName,
        serialized: result.serialized,
        exportedAt: result.envelope.metadata.exportedAt,
      });
      // Immediately wipe plaintext password from component state after key derivation
      setPassword('');
      setConfirmPassword('');
      setStep(2);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : '암호화 백업 파일 생성 중 오류가 발생했습니다.'
      );
    } finally {
      setIsEncrypting(false);
    }
  };

  const handleSelectPurge = async () => {
    setIsProcessingChoice(true);
    setErrorMsg(null);
    try {
      await onPurgeAllData();
      setDataDecision('deleted');
      setStep(4);
    } catch (err) {
      setErrorMsg(
        err instanceof Error && err.message
          ? err.message
          : '데이터 삭제 처리 중 오류가 발생했습니다. 다시 시도해 주세요.'
      );
    } finally {
      setIsProcessingChoice(false);
    }
  };

  const handleSelectKeep24h = async () => {
    setIsProcessingChoice(true);
    setErrorMsg(null);
    try {
      await onKeepTemporary24h();
      setDataDecision('kept24h');
      setStep(4);
    } catch {
      setErrorMsg('임시 보관 설정 중 오류가 발생했습니다. 다시 시도해 주세요.');
    } finally {
      setIsProcessingChoice(false);
    }
  };

  const stepLabels = [
    { num: 0, title: '1. 백업 여부' },
    { num: 1, title: '2. 백업 저장' },
    { num: 3, title: '3. 데이터 처리' },
    { num: 4, title: '4. 보안 주의사항' },
  ];

  // Step 4 is a mandatory privacy confirmation popup that cannot be dismissed without clicking Confirm
  const canCancelModal = step < 4;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="finalize-modal-title"
      className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="bg-white border border-slate-200 rounded-2xl max-w-xl w-full shadow-2xl overflow-hidden">
        {/* Top Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
              <FileLock2 className="w-4 h-4 text-sky-200" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 id="finalize-modal-title" className="text-base font-bold truncate">
                반편성 종료 및 메인 관리자 암호화 저장
              </h2>
              <p className="text-[11px] text-slate-300 truncate">
                {config.schoolName} · {config.gradeLabel} · 학생 {students.length}명
              </p>
            </div>
          </div>

          {canCancelModal && (
            <button
              type="button"
              onClick={resetAndClose}
              aria-label="반편성 종료 모달 닫기"
              className="p-1.5 text-slate-300 hover:text-white hover:bg-white/10 rounded-lg transition-colors"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* 4-Step Progress Indicator */}
        <div className="grid grid-cols-4 border-b border-slate-200 bg-slate-50 text-[11px] font-bold">
          {stepLabels.map((item) => {
            const isActive =
              step === item.num || (item.num === 1 && step === 2);
            const isDone =
              item.num === 1 ? step > 2 && !skippedBackup : step > item.num;
            return (
              <div
                key={item.num}
                className={`py-2.5 px-2 text-center border-b-2 transition-colors ${
                  isActive
                    ? 'border-indigo-600 text-indigo-700 bg-white'
                    : isDone
                    ? 'border-emerald-500 text-emerald-700'
                    : 'border-transparent text-slate-400'
                }`}
              >
                {item.title}
              </div>
            );
          })}
        </div>

        {/* Step Body */}
        <div className="p-6 space-y-5">
          {/* STEP 0: 백업 파일 보관 여부 */}
          {step === 0 && (
            <div className="space-y-4">
              <div className="space-y-1">
                <h3 className="text-base font-bold text-slate-900">
                  데이터를 지우기 전에 백업 파일을 보관하시겠어요?
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  백업 파일은 비밀번호로 암호화되어 이 PC에 내려받아지며, 나중에 [백업 복원]으로 다시 불러올 수 있습니다.
                  백업 없이 삭제하면 학생 명단·평가·반편성 결과를 <strong>되돌릴 수 없습니다.</strong>
                  {' '}(엑셀 반편성표가 필요하면 먼저 [엑셀 내보내기]를 해 두세요.)
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <button
                  type="button"
                  onClick={() => {
                    setSkippedBackup(false);
                    setStep(1);
                  }}
                  className="text-left p-4 rounded-xl border-2 border-indigo-300 bg-indigo-50/70 hover:bg-indigo-100/70 transition-colors space-y-1.5"
                >
                  <span className="inline-flex items-center gap-1.5 text-sm font-bold text-indigo-950">
                    <KeyRound className="w-4 h-4 text-indigo-600" aria-hidden="true" />
                    예, 암호화 백업을 보관합니다
                  </span>
                  <p className="text-xs text-indigo-900/80 leading-relaxed">
                    백업 비밀번호를 정하고 파일을 내려받은 뒤 삭제 단계로 넘어갑니다.
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSkippedBackup(true);
                    setNoBackupConfirmed(false);
                    setStep(3);
                  }}
                  className="text-left p-4 rounded-xl border-2 border-slate-200 bg-slate-50 hover:border-rose-300 hover:bg-rose-50/50 transition-colors space-y-1.5"
                >
                  <span className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-900">
                    <Trash2 className="w-4 h-4 text-rose-600" aria-hidden="true" />
                    아니요, 백업 없이 진행합니다
                  </span>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    백업 파일을 만들지 않고 바로 데이터 처리 단계로 이동합니다.
                  </p>
                </button>
              </div>
            </div>
          )}

          {/* STEP 1: Main Admin Encryption Password */}
          {step === 1 && (
            <form onSubmit={handleEncryptAndDownload} className="space-y-4">
              <div className="rounded-xl bg-indigo-50/70 border border-indigo-200 p-4 space-y-1">
                <p className="text-xs font-bold text-indigo-950 flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-indigo-600" aria-hidden="true" />
                  1단계: 로컬 암호화 백업 전용 비밀번호 설정
                </p>
                <p className="text-xs text-indigo-900/80 leading-relaxed">
                  모든 학생 정보와 반편성 결과를 브라우저 내부에서 <strong>PBKDF2 + AES-256-GCM</strong>으로 강력 암호화해 PC에 저장합니다. 추후 복원 시 이 비밀번호가 반드시 필요합니다.
                </p>
              </div>

              <div className="space-y-3">
                <div>
                  <label
                    htmlFor="backup-pw"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    메인 관리자 전용 비밀번호 (영문 + 숫자 + 특수문자 8자 이상)
                  </label>
                  <div className="relative">
                    <input
                      id="backup-pw"
                      type={showPassword ? 'text' : 'password'}
                      autoFocus
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        setErrorMsg(null);
                      }}
                      placeholder="예: School2026!@"
                      className="w-full pl-3.5 pr-10 py-2.5 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:bg-white focus:border-indigo-600"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? '비밀번호 숨기기' : '비밀번호 보기'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <Eye className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="backup-pw-confirm"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    비밀번호 확인
                  </label>
                  <input
                    id="backup-pw-confirm"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      setErrorMsg(null);
                    }}
                    placeholder="비밀번호를 한 번 더 입력하세요"
                    className="w-full px-3.5 py-2.5 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:bg-white focus:border-indigo-600"
                  />
                </div>

                {/* Live Password Rule Checklist */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1">
                  {[
                    { ok: rules.minLength, text: '8자 이상' },
                    { ok: rules.hasLetter, text: '영문자 포함' },
                    { ok: rules.hasNumber, text: '숫자 포함' },
                    { ok: rules.hasSpecial, text: '특수문자 포함' },
                    { ok: passwordsMatch, text: '비밀번호 일치' },
                  ].map((item) => (
                    <div
                      key={item.text}
                      className={`flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1.5 rounded-md border ${
                        item.ok
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                          : 'bg-slate-50 text-slate-500 border-slate-200'
                      }`}
                    >
                      <Check
                        className={`w-3.5 h-3.5 ${
                          item.ok ? 'text-emerald-600' : 'text-slate-300'
                        }`}
                        aria-hidden="true"
                      />
                      {item.text}
                    </div>
                  ))}
                </div>
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="flex items-start gap-2 px-3 py-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={resetAndClose}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
                >
                  취소
                </button>
                <button
                  type="submit"
                  disabled={!canEncrypt}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-45 rounded-lg transition-colors"
                >
                  {isEncrypting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      AES-256-GCM 암호화 중...
                    </>
                  ) : (
                    <>
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      암호화 파일 생성 및 다운로드
                    </>
                  )}
                </button>
              </div>
            </form>
          )}

          {/* STEP 2: Encrypted Backup Auto-Downloaded Confirmation */}
          {step === 2 && downloadedFile && (
            <div className="space-y-4">
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 space-y-2">
                <div className="flex items-center gap-2 text-emerald-900 font-bold text-sm">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" aria-hidden="true" />
                  2단계 완료: 암호화 백업 파일이 PC에 자동 다운로드되었습니다.
                </div>
                <p className="text-xs text-emerald-800/90 leading-relaxed">
                  브라우저 내장 Web Crypto API(PBKDF2-SHA256 310,000회 + AES-256-GCM)로 암호화되어 평문 학생 정보가 노출되지 않습니다.
                </p>
              </div>

              <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-slate-500">
                    저장된 암호화 파일명
                  </span>
                  <span className="px-2 py-0.5 text-[10px] font-bold bg-indigo-100 text-indigo-800 rounded">
                    AES-256-GCM 암호화됨
                  </span>
                </div>
                <p className="text-xs font-mono font-bold text-slate-900 break-all bg-white border border-slate-200 rounded-lg px-3 py-2">
                  {downloadedFile.fileName}
                </p>
                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-[11px] text-slate-500">
                    다운로드가 시작되지 않았나요?
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      triggerEncryptedFileDownload(
                        downloadedFile.serialized,
                        downloadedFile.fileName
                      )
                    }
                    className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-700 hover:text-indigo-900 underline"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    암호화 파일 다시 다운로드
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setStep(3)}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors"
                >
                  다음 단계: 기존 작업 데이터 처리 선택
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          {/* STEP 3: Existing Data Handling Choice */}
          {step === 3 && (
            <div className="space-y-4">
              <div className="space-y-1">
                <h3 className="text-base font-bold text-slate-900">
                  기존에 작업한 데이터를 삭제할까요? 보관할까요?
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {skippedBackup
                    ? '백업 파일 없이 진행합니다.'
                    : '암호화 백업 파일이 저장되었습니다.'}{' '}
                  학생 개인정보 보호를 위해 이 브라우저{hasActiveRoom ? ' 및 공동작업 서버' : ''}에 남아있는 작업 데이터 처리 방식을 선택해 주세요.
                </p>
              </div>

              {skippedBackup && (
                <label className="flex items-start gap-2.5 p-3 rounded-lg bg-rose-50 border border-rose-200 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={noBackupConfirmed}
                    onChange={(e) => setNoBackupConfirmed(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-rose-300 text-rose-600 focus:ring-rose-500"
                  />
                  <span className="text-xs font-semibold text-rose-900 leading-snug">
                    백업 없이 삭제하면 학생 자료와 반편성 결과를 복구할 수 없다는 것을 확인했습니다.
                  </span>
                </label>
              )}

              {errorMsg && (
                <div
                  role="alert"
                  className="flex items-start gap-2 px-3 py-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <button
                  type="button"
                  disabled={isProcessingChoice || (skippedBackup && !noBackupConfirmed)}
                  onClick={handleSelectPurge}
                  className="text-left p-4 rounded-xl border-2 border-rose-300 bg-rose-50/70 hover:bg-rose-100/70 transition-colors space-y-2 disabled:opacity-50"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-sm font-bold text-rose-900">
                      <Trash2 className="w-4 h-4 text-rose-600" aria-hidden="true" />
                      즉시 완전 삭제
                    </span>
                    <span className="px-2 py-0.5 text-[10px] font-bold bg-rose-600 text-white rounded-full">
                      보안 권장
                    </span>
                  </div>
                  <p className="text-xs text-rose-900/85 leading-relaxed">
                    {hasActiveRoom ? '서버 공동작업 방(Supabase)과 ' : ''}이 브라우저에 남은 이 프로그램의 모든 데이터(저장소·캐시·쿠키·잠금 비밀번호 포함)를 즉시 영구 삭제하고 처음 상태로 돌아갑니다.
                  </p>
                </button>

                <button
                  type="button"
                  disabled={isProcessingChoice}
                  onClick={handleSelectKeep24h}
                  className="text-left p-4 rounded-xl border-2 border-slate-200 bg-slate-50 hover:border-indigo-300 hover:bg-indigo-50/50 transition-colors space-y-2 disabled:opacity-50"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-900">
                      <Clock className="w-4 h-4 text-indigo-600" aria-hidden="true" />
                      임시 보관
                    </span>
                    <span className="px-2 py-0.5 text-[10px] font-bold bg-amber-100 text-amber-800 rounded-full">
                      24시간 후 자동 파기
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    추가 검토를 위해 현재 작업 데이터를 임시 유지하되, <strong>24시간이 지나면 자동으로 영구 파기</strong>되도록 설정합니다.
                  </p>
                </button>
              </div>

              {isProcessingChoice && (
                <div className="flex items-center justify-center gap-2 text-xs text-indigo-700 py-1">
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  데이터 처리 중...
                </div>
              )}
            </div>
          )}

          {/* STEP 4: Mandatory Student Privacy Warning Popup */}
          {step === 4 && (
            <div className="space-y-4">
              {dataDecision === 'deleted' ? (
                <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs font-semibold text-emerald-900 flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
                  브라우저 및 서버의 모든 학생 작업 데이터가 즉시 영구 삭제되었습니다.
                </div>
              ) : (
                <div className="rounded-lg bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs font-semibold text-amber-900 flex items-center gap-2">
                  <Clock className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
                  임시 보관이 설정되었습니다. 작업 데이터는 24시간 후 자동으로 영구 파기됩니다.
                </div>
              )}

              <div className="rounded-xl bg-rose-50/80 border-2 border-rose-300 p-5 space-y-3">
                <div className="flex items-center gap-2 text-rose-900">
                  <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0" aria-hidden="true" />
                  <h3 className="text-sm font-bold">
                    학생 개인정보 보호 주의사항 (필수 확인)
                  </h3>
                </div>

                <ol className="space-y-2.5 text-xs text-rose-950 leading-relaxed">
                  <li className="flex items-start gap-2">
                    <AlertTriangle
                      className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <span>
                      <strong>①</strong> 다운로드한 암호화 파일 및 엑셀 파일은 학급 공용 PC나 개인 클라우드에 방치하지 말고 <strong>업무용 저장매체에 보관</strong>할 것
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <AlertTriangle
                      className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <span>
                      <strong>②</strong> 반편성 완료 및 나이스(NEIS) 입력 후에는 <strong>반드시 영구 삭제</strong>할 것
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <AlertTriangle
                      className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <span>
                      <strong>③</strong> 메인 관리자 비밀번호 분실 시 암호화 파일은 <strong>복구할 수 없으므로 별도 안전 보관</strong>할 것
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <AlertTriangle
                      className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <span>
                      <strong>④</strong> 웹 프로그램은 PC의 <strong>다운로드 폴더에 저장된 엑셀·백업 파일을 직접 지울 수 없습니다.</strong> 필요 없어진 파일은 직접 삭제하고 휴지통도 비울 것
                    </span>
                  </li>
                </ol>
              </div>

              <label className="flex items-start gap-2.5 p-3 rounded-lg bg-slate-50 border border-slate-200 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={privacyChecked}
                  onChange={(e) => setPrivacyChecked(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <span className="text-xs font-semibold text-slate-800 leading-snug">
                  위 학생 개인정보 보호 주의사항 4가지를 모두 숙지하였으며, 보안 수칙에 따라 파일과 비밀번호를 안전하게 관리하겠습니다.
                </span>
              </label>

              <button
                type="button"
                disabled={!privacyChecked}
                onClick={resetAndClose}
                className="w-full py-3 px-4 text-sm font-bold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-40 rounded-xl transition-colors"
              >
                확인 완료 및 종료
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
