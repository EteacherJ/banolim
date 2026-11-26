import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  Eye,
  EyeOff,
  FileLock2,
  FolderUp,
  KeyRound,
  Loader2,
  LockOpen,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  decryptWorkspaceBackup,
  EncryptedBackupEnvelope,
  WorkspaceBackupData,
} from '../utils/cryptoBackup';

interface RestoreBackupModalProps {
  isOpen: boolean;
  onClose: () => void;
  onRestored: (data: WorkspaceBackupData, exportedAt: string) => void;
}

export const RestoreBackupModal: React.FC<RestoreBackupModalProps> = ({
  isOpen,
  onClose,
  onRestored,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFileName, setSelectedFileName] = useState<string | null>(null);
  const [rawFileText, setRawFileText] = useState<string | null>(null);
  const [previewMeta, setPreviewMeta] = useState<
    EncryptedBackupEnvelope['metadata'] | null
  >(null);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isDecrypting, setIsDecrypting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const resetAndClose = () => {
    setSelectedFileName(null);
    setRawFileText(null);
    setPreviewMeta(null);
    setPassword('');
    setShowPassword(false);
    setErrorMsg(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    onClose();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorMsg(null);
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.name.toLowerCase().endsWith('.smartclass')) {
      setErrorMsg('암호화 백업 파일(.smartclass)만 불러올 수 있습니다.');
      e.target.value = '';
      return;
    }

    if (file.size > 15 * 1024 * 1024) {
      setErrorMsg('백업 파일 크기가 15MB를 초과하여 불러올 수 없습니다.');
      e.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      try {
        const parsed = JSON.parse(text) as Partial<EncryptedBackupEnvelope>;
        if (parsed.format !== 'SMARTCLASS_ENCRYPTED_BACKUP_V1') {
          setErrorMsg('유효한 스마트 반편성 암호화 백업(.smartclass) 파일이 아닙니다.');
          return;
        }
        setSelectedFileName(file.name);
        setRawFileText(text);
        setPreviewMeta(parsed.metadata ?? null);
      } catch {
        setErrorMsg('파일 형식을 읽을 수 없습니다. 손상된 파일인지 확인해 주세요.');
      }
    };
    reader.onerror = () => {
      setErrorMsg('파일을 읽는 중 오류가 발생했습니다.');
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleDecryptSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rawFileText) {
      setErrorMsg('먼저 암호화 백업 파일(.smartclass)을 선택해 주세요.');
      return;
    }
    if (!password) {
      setErrorMsg('반편성 종료 시 설정한 메인 관리자 비밀번호를 입력해 주세요.');
      return;
    }

    setIsDecrypting(true);
    setErrorMsg(null);
    try {
      const result = await decryptWorkspaceBackup(rawFileText, password);
      if (!result.ok) {
        setErrorMsg(result.error);
        return;
      }
      setPassword('');
      onRestored(result.data, result.exportedAt);
      resetAndClose();
    } finally {
      setIsDecrypting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="restore-backup-title"
      className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full shadow-2xl overflow-hidden">
        <div className="px-6 py-4 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
              <FileLock2 className="w-4 h-4 text-sky-200" aria-hidden="true" />
            </div>
            <div>
              <h2 id="restore-backup-title" className="text-base font-bold">
                암호화 백업 파일(.smartclass) 불러오기
              </h2>
              <p className="text-[11px] text-slate-300">
                메인 관리자 전용 · AES-256-GCM 복호화 복원
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            aria-label="복원 모달 닫기"
            className="p-1.5 text-slate-300 hover:text-white hover:bg-white/10 rounded-lg transition-colors"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleDecryptSubmit} className="p-6 space-y-4">
          <div className="rounded-lg bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-xs text-slate-600 leading-relaxed flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              반편성 종료 시 다운로드한 <code className="font-mono font-bold text-slate-800">.smartclass</code> 파일을 선택하고 설정했던 <strong>메인 관리자 비밀번호</strong>를 정확히 입력해야 복원됩니다.
            </span>
          </div>

          {/* File Picker */}
          <div className="space-y-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".smartclass"
              onChange={handleFileChange}
              className="hidden"
              aria-label="암호화 백업 파일(.smartclass) 선택"
            />
            {selectedFileName ? (
              <div className="p-3.5 rounded-xl bg-indigo-50/70 border border-indigo-200 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-mono font-bold text-indigo-950 truncate">
                    {selectedFileName}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedFileName(null);
                      setRawFileText(null);
                      setPreviewMeta(null);
                      setErrorMsg(null);
                      if (fileInputRef.current) fileInputRef.current.value = '';
                    }}
                    className="text-xs font-semibold text-indigo-700 hover:text-rose-700 shrink-0"
                  >
                    파일 변경
                  </button>
                </div>
                {previewMeta && (
                  <p className="text-[11px] text-indigo-800/90">
                    {previewMeta.schoolName}
                    {previewMeta.gradeLabel ? ` · ${previewMeta.gradeLabel}` : ''}
                    {previewMeta.schoolCode ? ` (코드 ${previewMeta.schoolCode})` : ''}
                  </p>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full py-6 px-4 border-2 border-dashed border-slate-300 hover:border-indigo-400 hover:bg-indigo-50/40 rounded-xl flex flex-col items-center justify-center gap-2 transition-colors"
              >
                <FolderUp className="w-6 h-6 text-indigo-500" aria-hidden="true" />
                <span className="text-xs font-bold text-slate-800">
                  클릭하여 .smartclass 암호화 백업 파일 선택
                </span>
                <span className="text-[11px] text-slate-500">
                  브라우저 내부에서만 복호화되며 비밀번호가 서버로 전송되지 않습니다
                </span>
              </button>
            )}
          </div>

          {/* Decryption Password Input */}
          <div>
            <label
              htmlFor="restore-backup-password"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
            >
              메인 관리자 암호화 비밀번호
            </label>
            <div className="relative">
              <KeyRound
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                id="restore-backup-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setErrorMsg(null);
                }}
                placeholder="반편성 종료 시 설정한 비밀번호 입력"
                className="w-full pl-9 pr-10 py-2.5 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:bg-white focus:border-indigo-600"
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

          {errorMsg && (
            <div
              role="alert"
              className="flex items-start gap-2 px-3.5 py-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700"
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
              disabled={isDecrypting || !rawFileText || !password}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-45 rounded-lg transition-colors"
            >
              {isDecrypting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  복호화 검증 중...
                </>
              ) : (
                <>
                  <LockOpen className="w-3.5 h-3.5" aria-hidden="true" />
                  복호화하여 작업 복원
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
