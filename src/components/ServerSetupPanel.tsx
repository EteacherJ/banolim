import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, ExternalLink, Loader2, RefreshCw, XCircle } from 'lucide-react';

interface SetupItem {
  key: string;
  label: string;
  ok: boolean;
  hint?: string;
}

export interface ServerSetupStatus {
  ready: boolean;
  mode: 'production' | 'local-dev';
  items: SetupItem[];
}

interface ServerSetupPanelProps {
  onStatusChange: (ready: boolean | null) => void;
}

/** 공동작업 링크를 만들기 전에 서버(Vercel·Supabase) 설정이 끝났는지 점검해 보여주는 패널 */
export const ServerSetupPanel: React.FC<ServerSetupPanelProps> = ({ onStatusChange }) => {
  const [status, setStatus] = useState<ServerSetupStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  const check = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    try {
      const res = await fetch('/api/health', { cache: 'no-store' });
      const data = (await res.json()) as { setup?: ServerSetupStatus };
      if (!res.ok || !data.setup) throw new Error('bad');
      setStatus(data.setup);
      onStatusChange(data.setup.ready);
    } catch {
      setFailed(true);
      onStatusChange(null);
    } finally {
      setLoading(false);
    }
  }, [onStatusChange]);

  useEffect(() => {
    void check();
  }, [check]);

  if (status?.ready) return null;

  return (
    <div className="rounded-xl border-2 border-amber-300 bg-amber-50 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-bold text-amber-950">
            담임 접속 링크를 만들기 전에 서버 설정이 필요합니다
          </p>
          <p className="text-xs text-amber-900/80 mt-0.5">
            아래 항목이 모두 ✅ 가 되면 링크를 만들 수 있습니다. (한 번만 설정하면 됩니다)
          </p>
        </div>
        <button
          type="button"
          onClick={() => void check()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-amber-950 bg-white border border-amber-300 rounded-lg hover:bg-amber-100 disabled:opacity-50"
        >
          {loading ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          )}
          설정 다시 확인
        </button>
      </div>

      {failed && (
        <p className="text-xs font-semibold text-rose-700">
          서버 상태를 확인하지 못했습니다. 잠시 후 [설정 다시 확인]을 눌러 주세요.
        </p>
      )}

      {status && (
        <ul className="space-y-1.5">
          {status.items.map((item) => (
            <li key={item.key} className="flex items-start gap-2 text-xs">
              {item.ok ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
              ) : (
                <XCircle className="w-4 h-4 text-rose-600 shrink-0" aria-hidden="true" />
              )}
              <span>
                <span className="font-bold text-slate-900">{item.label}</span>
                {!item.ok && item.hint && <span className="block text-rose-800 mt-0.5">{item.hint}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}

      <ol className="text-[11px] text-slate-700 bg-white border border-amber-200 rounded-lg px-3.5 py-2.5 space-y-1 list-decimal list-inside leading-relaxed">
        <li>
          Supabase 새 프로젝트(서울 리전) → <b>SQL Editor</b>에 GitHub 저장소의 <code>supabase/schema.sql</code> 내용을 붙여넣고 Run
        </li>
        <li>
          Supabase <b>Project Settings → API Keys</b>에서 Project URL과 <b>secret 키</b>(sb_secret_…) 복사
        </li>
        <li>
          암호화 키 만들기: 맥 <b>터미널</b>에서{' '}
          <code className="bg-slate-100 px-1 rounded">openssl rand -base64 32</code> 실행 → 나온 44자 값 복사
        </li>
        <li>
          Vercel 프로젝트 <b>Settings → Environment Variables</b>에 <code>SUPABASE_URL</code>,{' '}
          <code>SUPABASE_SECRET_KEY</code>, <code>DATA_ENCRYPTION_KEY</code> 등록 (Production 체크)
        </li>
        <li>
          <b>Deployments → 최신 배포 ⋯ → Redeploy</b> (환경 변수는 다시 배포해야 적용됩니다) → 이 화면에서 [설정 다시 확인]
        </li>
      </ol>
      <a
        href="https://supabase.com/dashboard/projects"
        target="_blank"
        rel="noreferrer noopener"
        className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-700 underline"
      >
        Supabase 대시보드 열기 <ExternalLink className="w-3 h-3" aria-hidden="true" />
      </a>
    </div>
  );
};
