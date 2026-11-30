import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';

const SEEN_KEY = 'ban-olim:intro-seen';

/** 이번 브라우저 세션에서 인트로를 보여줄지 결정 (세션당 1회, 동작 줄이기 설정 시 생략) */
export function shouldShowIntro(): boolean {
  try {
    if (typeof window === 'undefined') return false;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return false;
    return window.sessionStorage.getItem(SEEN_KEY) !== '1';
  } catch {
    return false;
  }
}

function markSeen() {
  try {
    window.sessionStorage.setItem(SEEN_KEY, '1');
  } catch {
    /* 저장소를 쓸 수 없는 환경은 무시 */
  }
}

/** 초등 반올림 인트로 영상 (건너뛰기 가능, 끝나면 자동으로 사라짐) */
export const IntroSplash: React.FC<{ onDone: () => void }> = ({ onDone }) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [leaving, setLeaving] = useState(false);
  const [muted, setMuted] = useState(true);

  const finish = useCallback(() => {
    if (leaving) return;
    markSeen();
    setLeaving(true);
    window.setTimeout(onDone, 450);
  }, [leaving, onDone]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.play().catch(() => finish()); // 재생이 막히면 바로 본 화면으로
    const safety = window.setTimeout(finish, 12000); // 영상 로드 실패 대비
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') finish();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(safety);
      window.removeEventListener('keydown', onKey);
    };
  }, [finish]);

  const toggleSound = () => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = !v.muted;
    setMuted(v.muted);
  };

  return (
    <div
      role="dialog"
      aria-label="초등 반올림 인트로"
      className={`fixed inset-0 z-[100] flex items-center justify-center bg-[#E9E8E6] transition-opacity duration-500 ${
        leaving ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      <video
        ref={videoRef}
        src="/intro.mp4"
        poster="/intro-poster.jpg"
        muted
        playsInline
        preload="auto"
        onEnded={() => window.setTimeout(finish, 600)}
        onError={finish}
        className="w-full h-full object-contain"
      />
      <div className="absolute bottom-6 right-6 flex items-center gap-2">
        <button
          type="button"
          onClick={toggleSound}
          aria-label={muted ? '소리 켜기' : '소리 끄기'}
          className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-white/85 text-slate-700 shadow hover:bg-white"
        >
          {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
        </button>
        <button
          type="button"
          onClick={finish}
          autoFocus
          className="px-4 h-10 rounded-full bg-white/85 text-slate-800 text-sm font-semibold shadow hover:bg-white"
        >
          건너뛰기
        </button>
      </div>
    </div>
  );
};
