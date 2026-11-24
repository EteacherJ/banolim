import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileCode2,
  FolderGit2,
  Loader2,
  ShieldCheck,
  Terminal,
  X,
} from 'lucide-react';

type PackageCategory = 'config' | 'frontend' | 'server' | 'docs';

interface PackagedFileMeta {
  path: string;
  size: number;
  category: PackageCategory;
}

interface GitHubPackageManifest {
  archiveFileName: string;
  rootFolderName: string;
  totalFiles: number;
  totalRawBytes: number;
  generatedAt: string;
  securityChecks: {
    envExcluded: boolean;
    noSecretsDetected: boolean;
    vercelReady: boolean;
    ciReady: boolean;
  };
  files: PackagedFileMeta[];
}

interface GitHubExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNotify: (message: string) => void;
}

const CATEGORY_LABELS: Record<PackageCategory, string> = {
  config: '설정 · 배포',
  docs: '문서 · GitHub CI',
  server: '서버 · API 프록시',
  frontend: '프론트엔드 앱',
};

const CATEGORY_ORDER: PackageCategory[] = ['config', 'docs', 'server', 'frontend'];

const GIT_COMMANDS = `git init
git add .
git commit -m "feat: 스마트 반편성 웹앱 초기 업로드"
git branch -M main
git remote add origin https://github.com/<본인_아이디>/<저장소_이름>.git
git push -u origin main`;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

export const GitHubExportModal: React.FC<GitHubExportModalProps> = ({
  isOpen,
  onClose,
  onNotify,
}) => {
  const [manifest, setManifest] = useState<GitHubPackageManifest | null>(null);
  const [loadingManifest, setLoadingManifest] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeCategory, setActiveCategory] = useState<'all' | PackageCategory>('all');
  const [copiedGit, setCopiedGit] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    const loadManifest = async () => {
      setLoadingManifest(true);
      setErrorMsg(null);
      try {
        const res = await fetch('/api/github-package/manifest', {
          method: 'GET',
          cache: 'no-store',
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          throw new Error(
            typeof data?.error === 'string'
              ? data.error
              : '패키지 파일 목록을 불러올 수 없습니다.'
          );
        }
        const data = (await res.json()) as { manifest?: GitHubPackageManifest };
        if (!cancelled && data.manifest) {
          setManifest(data.manifest);
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof Error
              ? err.message
              : '현재 환경에서는 패키지 목록을 조회할 수 없습니다.'
          );
        }
      } finally {
        if (!cancelled) {
          setLoadingManifest(false);
        }
      }
    };

    loadManifest();
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const categoryCounts = useMemo(() => {
    const counts: Record<PackageCategory, number> = {
      config: 0,
      docs: 0,
      server: 0,
      frontend: 0,
    };
    if (!manifest) return counts;
    for (const file of manifest.files) {
      counts[file.category] = (counts[file.category] ?? 0) + 1;
    }
    return counts;
  }, [manifest]);

  const filteredFiles = useMemo(() => {
    if (!manifest) return [];
    if (activeCategory === 'all') return manifest.files;
    return manifest.files.filter((f) => f.category === activeCategory);
  }, [manifest, activeCategory]);

  const handleDownloadZip = async () => {
    setDownloading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/github-package/download', {
        method: 'GET',
        cache: 'no-store',
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(
          typeof data?.error === 'string'
            ? data.error
            : 'ZIP 파일 생성에 실패했습니다. 잠시 후 다시 시도해 주세요.'
        );
      }

      const blob = await res.blob();
      const fileName =
        manifest?.archiveFileName || 'smart-class-assignment-github.zip';
      const url = window.URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = fileName;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => window.URL.revokeObjectURL(url), 1000);

      onNotify(`GitHub 배포용 프로젝트 파일(${fileName})을 다운로드했습니다.`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : '다운로드 중 오류가 발생했습니다. 다시 시도해 주세요.'
      );
    } finally {
      setDownloading(false);
    }
  };

  const handleCopyGitCommands = async () => {
    try {
      await navigator.clipboard.writeText(GIT_COMMANDS);
      setCopiedGit(true);
      onNotify('GitHub 업로드 명령어를 클립보드에 복사했습니다.');
      window.setTimeout(() => setCopiedGit(false), 2000);
    } catch {
      onNotify('명령어를 직접 드래그해 복사해 주세요.');
    }
  };

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="github-export-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-[2px] p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[90vh] flex flex-col bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 bg-slate-50/70">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
              <FolderGit2 className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2
                id="github-export-modal-title"
                className="text-base font-bold text-slate-900 truncate"
              >
                GitHub · Vercel 웹앱 배포 패키지 다운로드
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                GitHub 저장소에 바로 올리고 Vercel로 배포할 수 있도록 정리된 전체 소스 ZIP 파일입니다.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {/* Primary Download CTA Card */}
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-slate-900 font-mono">
                  {manifest?.archiveFileName || 'smart-class-assignment-github.zip'}
                </span>
                {manifest && (
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-white text-indigo-700 border border-indigo-200">
                    총 {manifest.totalFiles}개 파일 · {formatBytes(manifest.totalRawBytes)}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-600">
                압축 해제 시 <code className="font-mono text-indigo-800">smart-class-assignment/</code> 폴더로 깔끔하게 풀리며 README, CI, Vercel 설정이 모두 포함되어 있습니다.
              </p>
            </div>

            <button
              type="button"
              onClick={handleDownloadZip}
              disabled={downloading || loadingManifest}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-400 rounded-xl shadow-sm transition-colors whitespace-nowrap shrink-0"
            >
              {downloading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  ZIP 생성 중...
                </>
              ) : (
                <>
                  <Download className="w-4 h-4" aria-hidden="true" />
                  GitHub용 ZIP 다운로드
                </>
              )}
            </button>
          </div>

          {errorMsg && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
              {errorMsg}
            </div>
          )}

          {/* Security & Readiness Verification Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="flex items-start gap-2.5 p-3 rounded-xl border border-emerald-200 bg-emerald-50/50">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <div className="text-xs">
                <p className="font-semibold text-slate-900">.env 및 개인 API 키 자동 제외</p>
                <p className="text-slate-600 mt-0.5">
                  실제 비밀키 파일은 패키징에서 제외되며 <code className="font-mono">.env.example</code>만 포함됩니다.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-2.5 p-3 rounded-xl border border-emerald-200 bg-emerald-50/50">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <div className="text-xs">
                <p className="font-semibold text-slate-900">Vercel · GitHub Actions 즉시 배포 구성</p>
                <p className="text-slate-600 mt-0.5">
                  <code className="font-mono">vercel.json</code>, 서버리스 API, 자동 빌드 검사 CI가 포함되어 있습니다.
                </p>
              </div>
            </div>
          </div>

          {/* Included File Inventory */}
          <div className="rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                <FileCode2 className="w-4 h-4 text-indigo-600" />
                포함된 파일 목록
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setActiveCategory('all')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                    activeCategory === 'all'
                      ? 'bg-slate-900 text-white'
                      : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  전체 ({manifest?.totalFiles ?? 0})
                </button>
                {CATEGORY_ORDER.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setActiveCategory(cat)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                      activeCategory === cat
                        ? 'bg-indigo-600 text-white'
                        : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {CATEGORY_LABELS[cat]} ({categoryCounts[cat]})
                  </button>
                ))}
              </div>
            </div>

            <div className="max-h-52 overflow-y-auto divide-y divide-slate-100 bg-white">
              {loadingManifest ? (
                <div className="py-8 flex items-center justify-center gap-2 text-xs text-slate-500">
                  <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
                  GitHub 패키지 구성을 점검하는 중...
                </div>
              ) : filteredFiles.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-400">
                  표시할 파일이 없습니다.
                </div>
              ) : (
                filteredFiles.map((file) => (
                  <div
                    key={file.path}
                    className="px-4 py-2 flex items-center justify-between gap-3 text-xs hover:bg-slate-50/80"
                  >
                    <span className="font-mono text-slate-800 truncate">{file.path}</span>
                    <span className="text-[11px] text-slate-400 font-mono shrink-0">
                      {formatBytes(file.size)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* 3-Step GitHub & Vercel Quick Guide */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                <Terminal className="w-4 h-4 text-slate-700" />
                다운로드 후 GitHub 업로드 & Vercel 배포 순서
              </div>
              <button
                type="button"
                onClick={handleCopyGitCommands}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 transition-colors"
              >
                {copiedGit ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    복사됨
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Git 명령어 복사
                  </>
                )}
              </button>
            </div>

            <ol className="text-xs text-slate-700 space-y-1.5 list-decimal list-inside">
              <li>
                다운로드한 <code className="font-mono text-slate-900">smart-class-assignment-github.zip</code> 압축을 풀고 폴더 안에서 아래 명령어로 GitHub에 푸시합니다.
              </li>
              <li>
                Vercel에서 해당 GitHub 저장소를 <strong>Import</strong>합니다 (<code className="font-mono">npm run build</code> · <code className="font-mono">dist</code> 자동 인식).
              </li>
              <li>
                Vercel <strong>Project Settings → Environment Variables</strong>에 서버 전용 <code className="font-mono font-semibold text-indigo-700">GEMINI_API_KEY</code>를 등록 후 배포합니다.
              </li>
            </ol>

            <pre className="p-3 rounded-lg bg-slate-900 text-slate-100 text-[11px] font-mono overflow-x-auto leading-relaxed">
              {GIT_COMMANDS}
            </pre>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50/70 flex items-center justify-between gap-3">
          <span className="text-[11px] text-slate-500">
            * node_modules, dist, .env, 임시 이미지 파일은 자동으로 제외됩니다.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg transition-colors"
          >
            닫기
          </button>
        </div>
      </div>
    </div>
  );
};
