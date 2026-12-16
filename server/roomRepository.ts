/**
 * 공동작업 방 저장소
 * - 운영(Vercel): Supabase(Postgres) – 서버 전용 키로만 접근, 테이블은 RLS로 외부 접근 전면 차단
 * - 로컬 개발: SUPABASE 환경변수가 없을 때만 프로세스 메모리 사용 (디스크에 학생 데이터 기록 안 함)
 */

export interface RoomRow {
  room_id: string;
  school_code: string;
  admin_pw_hash: string;
  payload_enc: string;
  version: number;
  homeroom_revs: Record<string, number>;
  auth_fail_count: number;
  auth_fail_total: number;
  auth_locked_until: string | null;
  admin_fail_count: number;
  admin_locked_until: string | null;
  created_at: string;
  updated_at: string;
  expires_at: string;
  hard_expiry: boolean;
}

export type AuthKind = 'teacher' | 'admin';
export type BeginAuthResult = 'ok' | 'locked' | 'hard_locked' | 'not_found';

export interface RoomRepository {
  readonly kind: 'supabase' | 'memory';
  insert(row: RoomRow): Promise<void>;
  get(roomId: string): Promise<RoomRow | null>;
  /** version이 일치할 때만 갱신 (동시 편집 충돌 방지). 성공 여부 반환 */
  updateIfVersion(roomId: string, version: number, patch: Partial<RoomRow>): Promise<boolean>;
  patch(roomId: string, patch: Partial<RoomRow>): Promise<void>;
  delete(roomId: string): Promise<void>;
  /** 원자적으로 잠금 확인 + 실패 횟수 선(先)증가 (무차별 대입 방지) */
  beginAuth(roomId: string, kind: AuthKind): Promise<BeginAuthResult>;
  /** 인증 성공 시 선증가분 되돌리기 */
  authSuccess(roomId: string, kind: AuthKind): Promise<void>;
  purgeExpired(): Promise<void>;
  /** 만료되지 않은 방 id 목록 (짧은 방 코드로 방을 찾을 때만 사용, 학생 데이터는 읽지 않음) */
  listActiveRoomIds(): Promise<string[]>;
}

export class RepositoryError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 503) {
    super(message);
    this.statusCode = statusCode;
  }
}

export const TEACHER_SOFT_LOCK_EVERY = 5; // 연속 5회 실패마다 잠금
export const TEACHER_HARD_LOCK_TOTAL = 30; // 누적 30회 실패 시 관리자 재발급 전까지 차단
export const ADMIN_SOFT_LOCK_EVERY = 5;

function lockMinutes(failCount: number, every: number): number | null {
  if (failCount === 0 || failCount % every !== 0) return null;
  return Math.min(60, 5 * (failCount / every));
}

// ---------------------------------------------------------------------------
// Supabase (PostgREST) 구현 – 별도 SDK 없이 fetch 사용
// ---------------------------------------------------------------------------
class SupabaseRoomRepository implements RoomRepository {
  readonly kind = 'supabase' as const;
  private readonly baseUrl: string;
  private readonly key: string;

  constructor(url: string, key: string) {
    this.baseUrl = url.replace(/\/+$/, '');
    this.key = key;
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    const h: Record<string, string> = {
      apikey: this.key,
      'Content-Type': 'application/json',
      ...extra,
    };
    // 구형 service_role 키(JWT)는 Authorization 헤더도 필요, 신형 sb_secret_ 키는 apikey만 사용
    if (!this.key.startsWith('sb_')) {
      h.Authorization = `Bearer ${this.key}`;
    }
    return h;
  }

  private async request(path: string, init: RequestInit): Promise<Response> {
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}${path}`, { ...init, cache: 'no-store' });
    } catch {
      throw new RepositoryError('데이터베이스에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.');
    }
    if (!res.ok) {
      // DB 오류 원문(테이블 구조 등)은 사용자에게 노출하지 않음
      const detail = await res.text().catch(() => '');
      console.error('[supabase]', res.status, detail.slice(0, 300));
      if (res.status === 401 || res.status === 403) {
        throw new RepositoryError(
          'Supabase가 서버 키를 거부했습니다. Vercel 환경 변수 SUPABASE_SECRET_KEY에 secret(service_role) 키를 넣었는지 확인해 주세요.'
        );
      }
      if (res.status === 404 || /PGRST205|PGRST202|42P01|42883/.test(detail)) {
        throw new RepositoryError(
          'Supabase에 반편성 테이블이 아직 없습니다. Supabase > SQL Editor에서 supabase/schema.sql을 실행해 주세요.'
        );
      }
      throw new RepositoryError('데이터베이스 처리 중 오류가 발생했습니다.');
    }
    return res;
  }

  private roomFilter(roomId: string): string {
    return `room_id=eq.${encodeURIComponent(roomId)}`;
  }

  async listActiveRoomIds(): Promise<string[]> {
    const now = encodeURIComponent(new Date().toISOString());
    const res = await this.request(
      `/rest/v1/class_rooms?select=room_id&expires_at=gt.${now}&limit=5000`,
      { method: 'GET', headers: this.headers() }
    );
    const rows = (await res.json()) as Array<{ room_id: string }>;
    return rows.map((r) => r.room_id);
  }

  async insert(row: RoomRow): Promise<void> {
    await this.request('/rest/v1/class_rooms', {
      method: 'POST',
      headers: this.headers({ Prefer: 'return=minimal' }),
      body: JSON.stringify(row),
    });
  }

  async get(roomId: string): Promise<RoomRow | null> {
    const res = await this.request(`/rest/v1/class_rooms?${this.roomFilter(roomId)}&select=*`, {
      method: 'GET',
      headers: this.headers(),
    });
    const rows = (await res.json()) as RoomRow[];
    return rows[0] ?? null;
  }

  async updateIfVersion(roomId: string, version: number, patch: Partial<RoomRow>): Promise<boolean> {
    const res = await this.request(
      `/rest/v1/class_rooms?${this.roomFilter(roomId)}&version=eq.${version}`,
      {
        method: 'PATCH',
        headers: this.headers({ Prefer: 'return=representation' }),
        body: JSON.stringify(patch),
      }
    );
    const rows = (await res.json()) as RoomRow[];
    return rows.length === 1;
  }

  async patch(roomId: string, patch: Partial<RoomRow>): Promise<void> {
    await this.request(`/rest/v1/class_rooms?${this.roomFilter(roomId)}`, {
      method: 'PATCH',
      headers: this.headers({ Prefer: 'return=minimal' }),
      body: JSON.stringify(patch),
    });
  }

  async delete(roomId: string): Promise<void> {
    await this.request(`/rest/v1/class_rooms?${this.roomFilter(roomId)}`, {
      method: 'DELETE',
      headers: this.headers({ Prefer: 'return=minimal' }),
    });
  }

  async beginAuth(roomId: string, kind: AuthKind): Promise<BeginAuthResult> {
    const res = await this.request('/rest/v1/rpc/class_rooms_begin_auth', {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({ p_room_id: roomId, p_kind: kind }),
    });
    const result = (await res.json()) as unknown;
    const value = typeof result === 'string' ? result : Array.isArray(result) ? result[0] : null;
    if (value === 'ok' || value === 'locked' || value === 'hard_locked' || value === 'not_found') {
      return value;
    }
    return 'locked';
  }

  async authSuccess(roomId: string, kind: AuthKind): Promise<void> {
    await this.request('/rest/v1/rpc/class_rooms_auth_success', {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({ p_room_id: roomId, p_kind: kind }),
    });
  }

  async purgeExpired(): Promise<void> {
    const nowIso = encodeURIComponent(new Date().toISOString());
    await this.request(`/rest/v1/class_rooms?expires_at=lt.${nowIso}`, {
      method: 'DELETE',
      headers: this.headers({ Prefer: 'return=minimal' }),
    });
  }
}

// ---------------------------------------------------------------------------
// 로컬 개발용 메모리 구현 (Supabase와 동일한 잠금 규칙)
// ---------------------------------------------------------------------------
class MemoryRoomRepository implements RoomRepository {
  readonly kind = 'memory' as const;
  private rows = new Map<string, RoomRow>();

  async listActiveRoomIds(): Promise<string[]> {
    const now = Date.now();
    return [...this.rows.values()]
      .filter((r) => Date.parse(r.expires_at) > now)
      .map((r) => r.room_id);
  }

  async insert(row: RoomRow): Promise<void> {
    if (this.rows.has(row.room_id)) throw new RepositoryError('이미 존재하는 방입니다.', 409);
    this.rows.set(row.room_id, structuredClone(row));
  }

  async get(roomId: string): Promise<RoomRow | null> {
    const r = this.rows.get(roomId);
    return r ? structuredClone(r) : null;
  }

  async updateIfVersion(roomId: string, version: number, patch: Partial<RoomRow>): Promise<boolean> {
    const r = this.rows.get(roomId);
    if (!r || r.version !== version) return false;
    this.rows.set(roomId, { ...r, ...structuredClone(patch) });
    return true;
  }

  async patch(roomId: string, patch: Partial<RoomRow>): Promise<void> {
    const r = this.rows.get(roomId);
    if (r) this.rows.set(roomId, { ...r, ...structuredClone(patch) });
  }

  async delete(roomId: string): Promise<void> {
    this.rows.delete(roomId);
  }

  async beginAuth(roomId: string, kind: AuthKind): Promise<BeginAuthResult> {
    const r = this.rows.get(roomId);
    if (!r) return 'not_found';
    const now = Date.now();
    if (kind === 'teacher') {
      if (r.auth_fail_total >= TEACHER_HARD_LOCK_TOTAL) return 'hard_locked';
      if (r.auth_locked_until && Date.parse(r.auth_locked_until) > now) return 'locked';
      r.auth_fail_count += 1;
      r.auth_fail_total += 1;
      const mins = lockMinutes(r.auth_fail_count, TEACHER_SOFT_LOCK_EVERY);
      if (mins) r.auth_locked_until = new Date(now + mins * 60000).toISOString();
    } else {
      if (r.admin_locked_until && Date.parse(r.admin_locked_until) > now) return 'locked';
      r.admin_fail_count += 1;
      const mins = lockMinutes(r.admin_fail_count, ADMIN_SOFT_LOCK_EVERY);
      if (mins) r.admin_locked_until = new Date(now + mins * 60000).toISOString();
    }
    return 'ok';
  }

  async authSuccess(roomId: string, kind: AuthKind): Promise<void> {
    const r = this.rows.get(roomId);
    if (!r) return;
    if (kind === 'teacher') {
      r.auth_fail_count = 0;
      r.auth_fail_total = Math.max(0, r.auth_fail_total - 1);
      r.auth_locked_until = null;
    } else {
      r.admin_fail_count = 0;
      r.admin_locked_until = null;
    }
  }

  async purgeExpired(): Promise<void> {
    const now = Date.now();
    for (const [id, r] of this.rows.entries()) {
      if (Date.parse(r.expires_at) <= now) this.rows.delete(id);
    }
  }
}

let repo: RoomRepository | null = null;

export function getRoomRepository(): RoomRepository {
  if (repo) return repo;
  const url = process.env.SUPABASE_URL?.trim() || '';
  const key =
    (process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '')
      .trim()
      .replace(/^['"]|['"]$/g, '')
      .trim();
  if (url && key) {
    if (!/^https:\/\//.test(url)) {
      throw new RepositoryError('SUPABASE_URL은 https:// 로 시작해야 합니다.');
    }
    repo = new SupabaseRoomRepository(url, key);
    return repo;
  }
  if (process.env.NODE_ENV === 'production' || process.env.VERCEL) {
    throw new RepositoryError(
      '서버에 Supabase 연결 정보(SUPABASE_URL, SUPABASE_SECRET_KEY)가 설정되지 않아 공동작업 기능을 사용할 수 없습니다.'
    );
  }
  console.warn('[저장소] Supabase 미설정 – 로컬 개발용 메모리 저장소를 사용합니다 (서버 재시작 시 사라짐).');
  repo = new MemoryRoomRepository();
  return repo;
}

/** 테스트 전용 */
export function __setRoomRepositoryForTest(next: RoomRepository | null): void {
  repo = next;
}
