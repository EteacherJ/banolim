/**
 * 담임교사 로그인 유지
 * - 기본: 이 브라우저 탭(sessionStorage)에만 보관 → 새로고침해도 유지, 탭을 닫으면 삭제
 * - "이 PC에서 로그인 유지" 선택 시: localStorage에 보관 (토큰 만료 시각까지, 최대 8시간)
 * 토큰 자체에는 학생 정보가 없고, 서버가 매 요청마다 서명·만료·인증번호 재발급 여부를 다시 확인합니다.
 */

const KEY = 'smart_class_teacher_session_v1';

export interface StoredTeacherSession {
  roomId: string;
  token: string;
  homeroomId: string;
  remember: boolean;
}

function tokenExpiry(token: string): number {
  try {
    const body = token.split('.')[1] ?? '';
    const json = JSON.parse(atob(body.replace(/-/g, '+').replace(/_/g, '/'))) as { x?: number };
    return typeof json.x === 'number' ? json.x : 0;
  } catch {
    return 0;
  }
}

export function saveTeacherSession(session: StoredTeacherSession): void {
  const value = JSON.stringify({
    roomId: session.roomId,
    token: session.token,
    homeroomId: session.homeroomId,
    remember: session.remember,
  });
  try {
    window.sessionStorage.setItem(KEY, value);
    if (session.remember) window.localStorage.setItem(KEY, value);
    else window.localStorage.removeItem(KEY);
  } catch {
    // 저장소 접근 불가 시 무시 (매번 로그인)
  }
}

export function loadTeacherSession(roomId: string): StoredTeacherSession | null {
  const read = (storage: Storage): StoredTeacherSession | null => {
    try {
      const raw = storage.getItem(KEY);
      if (!raw) return null;
      const s = JSON.parse(raw) as StoredTeacherSession;
      if (!s || s.roomId !== roomId || typeof s.token !== 'string') return null;
      if (tokenExpiry(s.token) <= Date.now()) {
        storage.removeItem(KEY);
        return null;
      }
      return s;
    } catch {
      return null;
    }
  };
  return read(window.sessionStorage) ?? read(window.localStorage);
}

export function clearTeacherSession(): void {
  try {
    window.sessionStorage.removeItem(KEY);
    window.localStorage.removeItem(KEY);
  } catch {
    // 무시
  }
}
