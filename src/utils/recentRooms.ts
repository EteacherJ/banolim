/**
 * 이 PC에서 최근 연 공동작업 방 목록 (링크 없이 다시 들어가기)
 * - 학교 이름·학년·역할·방 코드·마지막 접속 시각만 저장합니다. 학생 자료는 저장하지 않습니다.
 * - 다시 들어갈 때도 담임은 6자리 인증번호, 관리자는 관리자 비밀번호가 꼭 필요합니다.
 * - '반편성 종료(전체 파기)' 때 브라우저 저장소가 통째로 지워지면서 함께 사라집니다.
 */

const KEY = 'banolim_recent_rooms_v1';
const MAX_ITEMS = 6;
const MAX_AGE_MS = 1000 * 60 * 60 * 24 * 30; // 30일 지나면 목록에서 자동 제거

export type RecentRoomRole = 'admin' | 'teacher';

export interface RecentRoom {
  roomId: string;
  role: RecentRoomRole;
  roomCode: string | null;
  schoolName: string;
  gradeLabel: string;
  classLabel: string;
  lastOpenedAt: number;
}

const ROOM_ID_RE = /^[A-Za-z0-9_-]{8,48}$/;

function clean(s: unknown, max: number): string {
  return typeof s === 'string' ? s.slice(0, max) : '';
}

export function loadRecentRooms(): RecentRoom[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return [];
    const list = JSON.parse(raw) as unknown;
    if (!Array.isArray(list)) return [];
    const now = Date.now();
    return list
      .filter(
        (r): r is RecentRoom =>
          Boolean(r) &&
          typeof r.roomId === 'string' &&
          ROOM_ID_RE.test(r.roomId) &&
          (r.role === 'admin' || r.role === 'teacher') &&
          typeof r.lastOpenedAt === 'number' &&
          now - r.lastOpenedAt < MAX_AGE_MS
      )
      .map((r) => ({
        roomId: r.roomId,
        role: r.role,
        roomCode: typeof r.roomCode === 'string' ? r.roomCode.slice(0, 12) : null,
        schoolName: clean(r.schoolName, 60),
        gradeLabel: clean(r.gradeLabel, 30),
        classLabel: clean(r.classLabel, 30),
        lastOpenedAt: r.lastOpenedAt,
      }))
      .sort((a, b) => b.lastOpenedAt - a.lastOpenedAt)
      .slice(0, MAX_ITEMS);
  } catch {
    return [];
  }
}

function save(list: RecentRoom[]): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX_ITEMS)));
  } catch {
    // 저장소를 쓸 수 없으면 목록 없이 동작
  }
}

export function rememberRecentRoom(entry: Omit<RecentRoom, 'lastOpenedAt'>): void {
  if (!ROOM_ID_RE.test(entry.roomId)) return;
  const prev = loadRecentRooms().find((r) => r.roomId === entry.roomId && r.role === entry.role);
  const next: RecentRoom = {
    ...entry,
    roomCode: entry.roomCode ?? prev?.roomCode ?? null,
    schoolName: clean(entry.schoolName, 60),
    gradeLabel: clean(entry.gradeLabel, 30),
    classLabel: clean(entry.classLabel, 30),
    lastOpenedAt: Date.now(),
  };
  const others = loadRecentRooms().filter(
    (r) => !(r.roomId === entry.roomId && r.role === entry.role)
  );
  save([next, ...others]);
}

export function forgetRecentRoom(roomId: string, role: RecentRoomRole): void {
  save(loadRecentRooms().filter((r) => !(r.roomId === roomId && r.role === role)));
}

export function clearRecentRooms(): void {
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    // 무시
  }
}

export function recentRoomUrl(room: Pick<RecentRoom, 'roomId' | 'role'>): string {
  const q = new URLSearchParams({ room: room.roomId });
  if (room.role === 'admin') q.set('role', 'admin');
  return `${window.location.origin}/?${q.toString()}`;
}

// ---------------------------------------------------------------------------
// 방 코드로 관리자 로그인한 직후, 새로 연 화면에 관리자 세션을 한 번만 넘겨주기 위한 임시 보관
// (이 탭의 sessionStorage에만, 1분 안에 한 번 읽으면 바로 삭제)
// ---------------------------------------------------------------------------
const HANDOFF_KEY = 'banolim_admin_handoff_v1';

export function stashAdminHandoff(roomId: string, adminToken: string): void {
  try {
    window.sessionStorage.setItem(
      HANDOFF_KEY,
      JSON.stringify({ roomId, adminToken, exp: Date.now() + 60_000 })
    );
  } catch {
    // 무시 (비밀번호를 한 번 더 입력하게 됨)
  }
}

export function takeAdminHandoff(roomId: string): string | null {
  try {
    const raw = window.sessionStorage.getItem(HANDOFF_KEY);
    window.sessionStorage.removeItem(HANDOFF_KEY);
    if (!raw) return null;
    const h = JSON.parse(raw) as { roomId?: string; adminToken?: string; exp?: number };
    if (h.roomId !== roomId || typeof h.adminToken !== 'string') return null;
    if (typeof h.exp !== 'number' || h.exp < Date.now()) return null;
    return h.adminToken;
  } catch {
    return null;
  }
}
