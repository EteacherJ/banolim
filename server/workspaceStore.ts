import type { HomeroomClass, SchoolConfig, Student } from '../src/types/classAssignment';
import {
  ADMIN_TOKEN_TTL_MS,
  assertSecurityReady,
  codeFingerprint,
  decryptPayload,
  encryptPayload,
  hashAdminPassword,
  randomRoomSuffix,
  safeEqual,
  sha256Hex,
  signSession,
  TEACHER_TOKEN_TTL_MS,
  validateAdminPasswordStrength,
  verifyAdminPasswordHash,
  verifySession,
  type SessionClaims,
  normalizeRoomCode,
  roomCodeFor,
} from './securityCore.js';
import {
  getRoomRepository,
  RepositoryError,
  TEACHER_HARD_LOCK_TOTAL,
  type RoomRow,
} from './roomRepository.js';

export interface WorkspacePayload {
  config: SchoolConfig;
  homerooms: HomeroomClass[];
  students: Student[];
}

export interface AuthLockStatus {
  failTotal: number;
  hardLocked: boolean;
  lockedUntil: string | null;
}

export class WorkspaceStoreError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

const ROOM_ID_REGEX = /^SC[A-Za-z0-9]{4,16}_[A-Za-z0-9_-]{16,32}$|^SCLOCAL_[A-Za-z0-9_-]{16,32}$/;
const SCHOOL_CODE_REGEX = /^[A-Za-z0-9]{4,16}$/;
const ROOM_TTL_MS = 1000 * 60 * 60 * 24 * 14; // 마지막 수정 후 14일 뒤 자동 파기
const MAX_STUDENTS = 1200;
const MAX_CLASS_STUDENTS = 120;
const MAX_PAYLOAD_CHARS = 3_000_000; // Vercel 요청 한도(4.5MB) 이내
const CAS_RETRIES = 4;

// ---------------------------------------------------------------------------
// 공통 유틸
// ---------------------------------------------------------------------------
function wrapError(err: unknown): never {
  if (err instanceof WorkspaceStoreError) throw err;
  if (err instanceof RepositoryError) throw new WorkspaceStoreError(err.message, err.statusCode);
  const e = err as { statusCode?: number; message?: string };
  if (e && typeof e.statusCode === 'number' && typeof e.message === 'string') {
    throw new WorkspaceStoreError(e.message, e.statusCode);
  }
  throw err;
}

function nowIso(): string {
  return new Date().toISOString();
}

function slidingExpiry(): string {
  return new Date(Date.now() + ROOM_TTL_MS).toISOString();
}

function assertRoomId(roomId: string): void {
  if (!ROOM_ID_REGEX.test(roomId)) {
    throw new WorkspaceStoreError('유효하지 않은 공동작업 방 코드입니다.', 400);
  }
}

function isExpired(row: RoomRow): boolean {
  return Date.parse(row.expires_at) <= Date.now();
}

async function loadRoom(roomId: string): Promise<RoomRow> {
  assertRoomId(roomId);
  const repo = getRoomRepository();
  if (Math.random() < 0.1) {
    // 접속이 있을 때마다 가끔씩 만료된 다른 방도 정리 (pg_cron 없이도 자동 파기 보장)
    await repo.purgeExpired().catch(() => undefined);
  }
  const row = await repo.get(roomId);
  if (!row || isExpired(row)) {
    if (row) await repo.delete(roomId).catch(() => undefined);
    throw new WorkspaceStoreError(
      '해당 공동작업 링크를 찾을 수 없거나 파기·만료되었습니다. 메인 관리자에게 새 접속 링크를 요청해 주세요.',
      404
    );
  }
  return row;
}

function readWorkspace(row: RoomRow): WorkspacePayload {
  try {
    return decryptPayload<WorkspacePayload>(row.room_id, row.payload_enc);
  } catch {
    throw new WorkspaceStoreError(
      '저장된 데이터를 복호화하지 못했습니다. 서버의 DATA_ENCRYPTION_KEY가 변경되었는지 확인해 주세요.',
      500
    );
  }
}

function lockStatus(row: RoomRow): AuthLockStatus {
  return {
    failTotal: row.auth_fail_total,
    hardLocked: row.auth_fail_total >= TEACHER_HARD_LOCK_TOTAL,
    lockedUntil:
      row.auth_locked_until && Date.parse(row.auth_locked_until) > Date.now()
        ? row.auth_locked_until
        : null,
  };
}

export function extractBearerToken(authHeader: string | string[] | undefined): string | null {
  const raw = Array.isArray(authHeader) ? authHeader[0] : authHeader;
  if (!raw || typeof raw !== 'string' || raw.length > 2048) return null;
  const match = raw.match(/^Bearer\s+(v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/);
  return match ? match[1] : null;
}

// ---------------------------------------------------------------------------
// 입력 검증·정제 (허용된 필드만 저장)
// ---------------------------------------------------------------------------
function str(v: unknown, max: number): string {
  return typeof v === 'string' ? v.slice(0, max) : '';
}
function bool(v: unknown): boolean {
  return v === true;
}
function score(v: unknown): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : 3;
  return Math.min(5, Math.max(0, n));
}

const RELATION_TYPES = new Set(['violence_sep', 'conflict_sep', 'twin_same', 'twin_sep']);

function sanitizeStudent(raw: unknown): Student | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Record<string, unknown>;
  const id = str(s.id, 80);
  const homeroomId = str(s.homeroomId, 40);
  if (!id || !homeroomId) return null;
  const traits = (s.traits ?? {}) as Record<string, unknown>;
  const academic = (s.academicTraits ?? {}) as Record<string, unknown>;
  const relations = Array.isArray(s.relations) ? s.relations : [];
  const assigned = s.assignedClassNumber;
  const adj = s.scoreAdjustment;
  return {
    id,
    homeroomId,
    number: typeof s.number === 'number' && Number.isFinite(s.number) ? Math.max(0, Math.floor(s.number)) : 0,
    name: str(s.name, 40),
    gender: s.gender === 'F' ? 'F' : 'M',
    learning: score(s.learning),
    behavior: score(s.behavior),
    social: score(s.social),
    traits: {
      specialClass: bool(traits.specialClass),
      adhd: bool(traits.adhd),
      violence: bool(traits.violence),
    },
    academicTraits: {
      basicLearning: bool(academic.basicLearning),
      dyslexia: bool(academic.dyslexia),
      underachiever: bool(academic.underachiever),
    },
    transferPlanned: bool(s.transferPlanned),
    relations: relations
      .slice(0, 30)
      .filter((r): r is Record<string, unknown> => Boolean(r) && typeof r === 'object')
      .filter((r) => RELATION_TYPES.has(String(r.type)))
      .map((r) => ({
        id: str(r.id, 80),
        type: r.type as Student['relations'][number]['type'],
        targetName: str(r.targetName, 40),
        targetStudentId: typeof r.targetStudentId === 'string' ? str(r.targetStudentId, 80) : undefined,
      })),
    note: str(s.note, 1000),
    assignedClassNumber:
      typeof assigned === 'number' && Number.isInteger(assigned) && assigned >= 1 && assigned <= 12
        ? assigned
        : null,
    tieOrder: typeof s.tieOrder === 'number' && Number.isFinite(s.tieOrder) ? s.tieOrder : undefined,
    scoreAdjustment:
      adj && typeof adj === 'object' && JSON.stringify(adj).length < 2000
        ? (adj as Student['scoreAdjustment'])
        : null,
  };
}

function sanitizeHomerooms(raw: unknown): HomeroomClass[] {
  if (!Array.isArray(raw) || raw.length < 2 || raw.length > 12) {
    throw new WorkspaceStoreError('학급 수는 2~12개 범위여야 합니다.', 400);
  }
  const seenIds = new Set<string>();
  const seenCodes = new Set<string>();
  return raw.map((item) => {
    const h = (item ?? {}) as Record<string, unknown>;
    const id = str(h.id, 40);
    const authCode = str(h.authCode, 6);
    if (!id || seenIds.has(id)) throw new WorkspaceStoreError('학급 ID가 올바르지 않습니다.', 400);
    if (!/^\d{6}$/.test(authCode) || seenCodes.has(authCode)) {
      throw new WorkspaceStoreError('각 학급의 인증번호는 서로 다른 6자리 숫자여야 합니다.', 400);
    }
    seenIds.add(id);
    seenCodes.add(authCode);
    const status =
      h.status === 'submitted' || h.status === 'in_progress' || h.status === 'pending'
        ? h.status
        : 'pending';
    return {
      id,
      classNumber:
        typeof h.classNumber === 'number' && Number.isInteger(h.classNumber) ? h.classNumber : 0,
      teacherName: str(h.teacherName, 30),
      authCode,
      status,
      submittedAt: typeof h.submittedAt === 'string' ? str(h.submittedAt, 40) : undefined,
    };
  });
}

function sanitizeWorkspace(input: unknown): WorkspacePayload {
  if (!input || typeof input !== 'object') {
    throw new WorkspaceStoreError('유효한 작업공간 데이터가 필요합니다.', 400);
  }
  const c = input as Partial<WorkspacePayload>;
  if (!c.config || typeof c.config !== 'object' || !Array.isArray(c.students)) {
    throw new WorkspaceStoreError('학교 설정, 학급 목록, 학생 명단 형식이 올바르지 않습니다.', 400);
  }
  if (c.students.length > MAX_STUDENTS) {
    throw new WorkspaceStoreError(`학생 수는 최대 ${MAX_STUDENTS}명까지 지원합니다.`, 400);
  }
  const homerooms = sanitizeHomerooms(c.homerooms);
  const validHomeroomIds = new Set(homerooms.map((h) => h.id));
  const seen = new Set<string>();
  const students = c.students
    .map(sanitizeStudent)
    .filter((s): s is Student => Boolean(s))
    .filter((s) => validHomeroomIds.has(s.homeroomId))
    .filter((s) => (seen.has(s.id) ? false : (seen.add(s.id), true)));
  const config = c.config as SchoolConfig;
  if (JSON.stringify(config).length > 200_000) {
    throw new WorkspaceStoreError('학교 설정 데이터가 너무 큽니다.', 400);
  }
  return { config, homerooms, students };
}

function assertPayloadSize(ws: WorkspacePayload): void {
  if (JSON.stringify(ws).length > MAX_PAYLOAD_CHARS) {
    throw new WorkspaceStoreError('저장할 데이터가 너무 큽니다.', 413);
  }
}

// ---------------------------------------------------------------------------
// 역할별 데이터 범위 제한
// ---------------------------------------------------------------------------
function maskHomerooms(homerooms: HomeroomClass[], ownHomeroomId: string | null): HomeroomClass[] {
  return homerooms.map((hr) => ({
    ...hr,
    authCode: ownHomeroomId && hr.id === ownHomeroomId ? hr.authCode : '',
  }));
}

/** 다른 반 학생은 '분리/쌍생아 조건 대상 검색'에 필요한 최소 정보만 제공 (점수·특성·메모 제외) */
function peerStub(s: Student): Student {
  return {
    id: s.id,
    homeroomId: s.homeroomId,
    number: s.number,
    name: s.name,
    gender: s.gender,
    learning: 0,
    behavior: 0,
    social: 0,
    traits: { specialClass: false, adhd: false, violence: false },
    academicTraits: { basicLearning: false, dyslexia: false, underachiever: false },
    transferPlanned: false,
    relations: [],
    note: '',
    assignedClassNumber: null,
    scoreAdjustment: null,
  };
}

function teacherView(ws: WorkspacePayload, homeroomId: string): WorkspacePayload {
  return {
    config: ws.config,
    homerooms: maskHomerooms(ws.homerooms, homeroomId),
    students: ws.students.map((s) => (s.homeroomId === homeroomId ? s : peerStub(s))),
  };
}

function guestView(ws: WorkspacePayload): WorkspacePayload {
  return {
    config: ws.config,
    homerooms: maskHomerooms(ws.homerooms, null),
    students: [],
  };
}

// ---------------------------------------------------------------------------
// 세션 검증
// ---------------------------------------------------------------------------
function adminPwFingerprint(row: RoomRow): string {
  return sha256Hex(row.admin_pw_hash).slice(0, 16);
}

function resolveSession(
  row: RoomRow,
  ws: WorkspacePayload,
  token: string | null
): { role: 'admin' } | { role: 'teacher'; homeroomId: string } | null {
  const claims: SessionClaims | null = verifySession(token);
  if (!claims || claims.r !== row.room_id) return null;
  if (claims.k === 'a') {
    if (!claims.p || !safeEqual(claims.p, adminPwFingerprint(row))) return null;
    return { role: 'admin' };
  }
  if (claims.k === 't' && claims.h && claims.c) {
    const hr = ws.homerooms.find((h) => h.id === claims.h);
    // 인증번호가 재발급되면 기존 담임 세션은 즉시 무효
    if (!hr || !safeEqual(codeFingerprint(row.room_id, hr.authCode), claims.c)) return null;
    return { role: 'teacher', homeroomId: hr.id };
  }
  return null;
}

function issueAdminToken(row: RoomRow): string {
  return signSession({
    r: row.room_id,
    k: 'a',
    p: adminPwFingerprint(row),
    x: Date.now() + ADMIN_TOKEN_TTL_MS,
  });
}

// ---------------------------------------------------------------------------
// 공개 API
// ---------------------------------------------------------------------------
export async function createWorkspaceRoom(input: unknown): Promise<{
  roomId: string;
  roomCode: string;
  schoolCode: string;
  adminToken: string;
  version: number;
  updatedAt: string;
}> {
  try {
    assertSecurityReady();
    const body = (input ?? {}) as {
      workspace?: unknown;
      adminPassword?: unknown;
      replaceRoomId?: unknown;
      replaceToken?: unknown;
    };
    const adminPassword = validateAdminPasswordStrength(body.adminPassword);
    const workspace = sanitizeWorkspace(body.workspace);
    assertPayloadSize(workspace);

    const repo = getRoomRepository();
    await repo.purgeExpired().catch(() => undefined);

    // 기존 방을 교체하는 경우: 이전 방(학생 데이터 포함)을 먼저 삭제해 서버에 고아 데이터가 남지 않게 함
    if (typeof body.replaceRoomId === 'string' && typeof body.replaceToken === 'string') {
      try {
        await deleteWorkspaceRoom(body.replaceRoomId, body.replaceToken);
      } catch {
        // 이미 삭제·만료된 경우 무시
      }
    }

    const rawSchoolCode =
      typeof workspace.config.schoolCode === 'string' ? workspace.config.schoolCode.trim() : '';
    const schoolCode = SCHOOL_CODE_REGEX.test(rawSchoolCode) ? rawSchoolCode : 'LOCAL';
    const roomId = `SC${schoolCode}_${randomRoomSuffix()}`;
    const ts = nowIso();
    const homeroomRevs: Record<string, number> = {};
    workspace.homerooms.forEach((h) => {
      homeroomRevs[h.id] = 1;
    });

    const row: RoomRow = {
      room_id: roomId,
      school_code: schoolCode,
      admin_pw_hash: hashAdminPassword(adminPassword),
      payload_enc: encryptPayload(roomId, workspace),
      version: 1,
      homeroom_revs: homeroomRevs,
      auth_fail_count: 0,
      auth_fail_total: 0,
      auth_locked_until: null,
      admin_fail_count: 0,
      admin_locked_until: null,
      created_at: ts,
      updated_at: ts,
      expires_at: slidingExpiry(),
      hard_expiry: false,
    };
    await repo.insert(row);

    return {
      roomId,
      roomCode: roomCodeFor(roomId),
      schoolCode,
      adminToken: issueAdminToken(row),
      version: 1,
      updatedAt: ts,
    };
  } catch (err) {
    wrapError(err);
  }
}

export async function adminLoginToRoom(
  roomId: string,
  passwordRaw: unknown
): Promise<{
  roomCode: string;
  adminToken: string;
  version: number;
  updatedAt: string;
  workspace: WorkspacePayload;
  authLock: AuthLockStatus;
}> {
  try {
    assertRoomId(roomId);
    const password = typeof passwordRaw === 'string' ? passwordRaw : '';
    if (!password || password.length > 64) {
      throw new WorkspaceStoreError('관리자 비밀번호를 입력해 주세요.', 400);
    }
    const repo = getRoomRepository();
    const gate = await repo.beginAuth(roomId, 'admin');
    if (gate === 'not_found') await loadRoom(roomId); // 404 메시지 통일
    if (gate === 'locked') {
      throw new WorkspaceStoreError(
        '비밀번호 오류가 반복되어 잠시 잠겼습니다. 몇 분 후 다시 시도해 주세요.',
        429
      );
    }
    const row = await loadRoom(roomId);
    if (!verifyAdminPasswordHash(password, row.admin_pw_hash)) {
      throw new WorkspaceStoreError('관리자 비밀번호가 일치하지 않습니다.', 401);
    }
    await repo.authSuccess(roomId, 'admin');
    return {
      roomCode: roomCodeFor(row.room_id),
      adminToken: issueAdminToken(row),
      version: row.version,
      updatedAt: row.updated_at,
      workspace: readWorkspace(row),
      authLock: lockStatus(row),
    };
  } catch (err) {
    wrapError(err);
  }
}

export async function getWorkspaceRoom(
  roomId: string,
  bearerToken: string | null
): Promise<{
  roomId: string;
  roomCode?: string;
  role: 'admin' | 'teacher' | 'guest';
  authenticatedHomeroomId: string | null;
  version: number;
  updatedAt: string;
  expiresAt: string;
  workspace: WorkspacePayload;
  authLock?: AuthLockStatus;
}> {
  try {
    const row = await loadRoom(roomId);
    const ws = readWorkspace(row);
    const session = resolveSession(row, ws, bearerToken);
    const base = {
      roomId: row.room_id,
      version: row.version,
      updatedAt: row.updated_at,
      expiresAt: row.expires_at,
    };
    if (session?.role === 'admin') {
      return {
        ...base,
        roomCode: roomCodeFor(row.room_id),
        role: 'admin',
        authenticatedHomeroomId: ws.config.mainAdminHomeroomId ?? null,
        workspace: ws,
        authLock: lockStatus(row),
      };
    }
    if (session?.role === 'teacher') {
      return {
        ...base,
        roomCode: roomCodeFor(row.room_id),
        role: 'teacher',
        authenticatedHomeroomId: session.homeroomId,
        workspace: teacherView(ws, session.homeroomId),
      };
    }
    if (bearerToken) {
      throw new WorkspaceStoreError('인증 세션이 만료되었습니다. 다시 로그인해 주세요.', 401);
    }
    return { ...base, role: 'guest', authenticatedHomeroomId: null, workspace: guestView(ws) };
  } catch (err) {
    wrapError(err);
  }
}

export async function authenticateTeacherInRoom(
  roomId: string,
  authCodeRaw: unknown
): Promise<{
  roomCode: string;
  teacherToken: string;
  homeroomId: string;
  isMainAdminClass: boolean;
  version: number;
  updatedAt: string;
  workspace: WorkspacePayload;
}> {
  try {
    assertRoomId(roomId);
    const authCode = typeof authCodeRaw === 'string' ? authCodeRaw.trim() : '';
    if (!/^\d{6}$/.test(authCode)) {
      throw new WorkspaceStoreError('6자리 숫자 인증번호를 정확히 입력해 주세요.', 400);
    }
    const repo = getRoomRepository();
    const gate = await repo.beginAuth(roomId, 'teacher');
    if (gate === 'not_found') await loadRoom(roomId);
    if (gate === 'hard_locked') {
      throw new WorkspaceStoreError(
        '인증번호 오류가 너무 많아 이 방의 담임 로그인이 차단되었습니다. 메인 관리자에게 인증번호 재발급을 요청해 주세요.',
        423
      );
    }
    if (gate === 'locked') {
      throw new WorkspaceStoreError(
        '인증번호 오류가 반복되어 잠시 로그인이 제한되었습니다. 5분 이상 지난 뒤 다시 시도해 주세요.',
        429
      );
    }

    const row = await loadRoom(roomId);
    const ws = readWorkspace(row);
    const matched = ws.homerooms.find(
      (hr) => /^\d{6}$/.test(hr.authCode) && safeEqual(hr.authCode, authCode)
    );
    if (!matched) {
      throw new WorkspaceStoreError(
        '일치하는 인증번호가 없습니다. 부여받은 6자리 번호를 다시 확인해 주세요.',
        401
      );
    }
    await repo.authSuccess(roomId, 'teacher');

    const teacherToken = signSession({
      r: row.room_id,
      k: 't',
      h: matched.id,
      c: codeFingerprint(row.room_id, matched.authCode),
      x: Date.now() + TEACHER_TOKEN_TTL_MS,
    });

    return {
      roomCode: roomCodeFor(row.room_id),
      teacherToken,
      homeroomId: matched.id,
      isMainAdminClass: ws.config.mainAdminHomeroomId === matched.id,
      version: row.version,
      updatedAt: row.updated_at,
      workspace: teacherView(ws, matched.id),
    };
  } catch (err) {
    wrapError(err);
  }
}

/** 담임이 자기 반 관계조건을 추가/삭제하면 상대 학생(다른 반)의 대칭 조건도 서버에서 맞춰 줌 */
function syncCrossClassMirrors(
  allStudents: Student[],
  homeroomId: string,
  prevOwn: Student[],
  nextOwn: Student[]
): Student[] {
  const ownIds = new Set(nextOwn.map((s) => s.id));
  const prevRelIds = new Set(prevOwn.flatMap((s) => s.relations.map((r) => r.id)));
  const nextRelIds = new Set(nextOwn.flatMap((s) => s.relations.map((r) => r.id)));
  const removed = new Set([...prevRelIds].filter((id) => !nextRelIds.has(id)));
  const counterpartIds = (relId: string) =>
    relId.endsWith('-mirror') ? [relId, relId.slice(0, -'-mirror'.length)] : [relId, `${relId}-mirror`];

  const removedCounterparts = new Set([...removed].flatMap(counterpartIds));
  const byId = new Map(allStudents.map((s) => [s.id, s]));

  // 다른 반 학생의 관계 정리 (삭제된 조건의 짝 제거)
  const updated = allStudents.map((s) => {
    if (s.homeroomId === homeroomId) return s;
    const filtered = s.relations.filter(
      (r) => !(r.targetStudentId && ownIds.has(r.targetStudentId) && removedCounterparts.has(r.id))
    );
    return filtered.length === s.relations.length ? s : { ...s, relations: filtered };
  });
  const updatedById = new Map(updated.map((s) => [s.id, s]));

  // 새로 생긴 조건의 짝 추가
  nextOwn.forEach((src) => {
    src.relations.forEach((rel) => {
      if (!rel.targetStudentId) return;
      const target = updatedById.get(rel.targetStudentId);
      if (!target || target.homeroomId === homeroomId || !byId.has(target.id)) return;
      const exists = target.relations.some(
        (r) => r.type === rel.type && r.targetStudentId === src.id
      );
      if (exists) return;
      const mirrorId = counterpartIds(rel.id)[1];
      const next: Student = {
        ...target,
        relations: [
          ...target.relations,
          { id: mirrorId, type: rel.type, targetName: src.name, targetStudentId: src.id },
        ],
      };
      updatedById.set(target.id, next);
    });
  });

  return updated.map((s) => updatedById.get(s.id) ?? s);
}

export async function updateWorkspaceRoom(
  roomId: string,
  bearerToken: string | null,
  body: unknown
): Promise<{
  version: number;
  updatedAt: string;
  workspace: WorkspacePayload;
  mergedFromOthers: boolean;
}> {
  try {
    if (!bearerToken) {
      throw new WorkspaceStoreError('인증이 필요합니다. 다시 로그인해 주세요.', 401);
    }
    const repo = getRoomRepository();

    for (let attempt = 0; attempt < CAS_RETRIES; attempt++) {
      const row = await loadRoom(roomId);
      const current = readWorkspace(row);
      const session = resolveSession(row, current, bearerToken);
      if (!session) {
        throw new WorkspaceStoreError(
          '인증 세션이 만료되었거나 인증번호가 재발급되었습니다. 다시 로그인해 주세요.',
          401
        );
      }

      const nextVersion = row.version + 1;
      const revs = { ...row.homeroom_revs };
      let next: WorkspacePayload;
      let mergedFromOthers = false;
      const extraPatch: Partial<RoomRow> = {};

      if (session.role === 'admin') {
        const payload = (body ?? {}) as Record<string, unknown>;
        const incoming = sanitizeWorkspace(payload);
        const baseVersion =
          typeof payload.baseVersion === 'number' ? payload.baseVersion : row.version;

        // 관리자 화면이 오래된 상태일 때, 그 사이 담임이 저장한 반은 서버 값을 유지
        const protectedHomerooms = new Set(
          Object.entries(revs)
            .filter(([, rev]) => rev > baseVersion)
            .map(([hid]) => hid)
        );
        if (protectedHomerooms.size > 0) mergedFromOthers = true;

        const students = [
          ...incoming.students.filter((s) => !protectedHomerooms.has(s.homeroomId)),
          ...current.students.filter((s) => protectedHomerooms.has(s.homeroomId)),
        ];
        const homerooms = incoming.homerooms.map((h) => {
          if (!protectedHomerooms.has(h.id)) return h;
          const serverH = current.homerooms.find((x) => x.id === h.id);
          return serverH ? { ...h, status: serverH.status, submittedAt: serverH.submittedAt } : h;
        });
        next = { config: incoming.config, homerooms, students };

        // 인증번호가 바뀌었으면 무차별 대입 잠금 카운터 초기화
        const codesChanged = homerooms.some((h) => {
          const before = current.homerooms.find((x) => x.id === h.id);
          return !before || before.authCode !== h.authCode;
        });
        if (codesChanged) {
          extraPatch.auth_fail_count = 0;
          extraPatch.auth_fail_total = 0;
          extraPatch.auth_locked_until = null;
        }
        homerooms.forEach((h) => {
          if (!protectedHomerooms.has(h.id)) revs[h.id] = revs[h.id] ?? 0;
        });
      } else {
        const hid = session.homeroomId;
        const payload = (body ?? {}) as {
          homeroomId?: unknown;
          homeroomStudents?: unknown;
          homeroomStatus?: unknown;
          submittedAt?: unknown;
        };
        if (payload.homeroomId !== hid || !Array.isArray(payload.homeroomStudents)) {
          throw new WorkspaceStoreError('담당 학급 명단만 수정할 수 있습니다.', 403);
        }
        const otherIds = new Set(
          current.students.filter((s) => s.homeroomId !== hid).map((s) => s.id)
        );
        const seen = new Set<string>();
        const ownNext = payload.homeroomStudents
          .map(sanitizeStudent)
          .filter((s): s is Student => Boolean(s))
          .filter((s) => s.homeroomId === hid && !otherIds.has(s.id))
          .filter((s) => (seen.has(s.id) ? false : (seen.add(s.id), true)))
          .slice(0, MAX_CLASS_STUDENTS);
        const ownPrev = current.students.filter((s) => s.homeroomId === hid);

        const merged = [...current.students.filter((s) => s.homeroomId !== hid), ...ownNext];
        const students = syncCrossClassMirrors(merged, hid, ownPrev, ownNext);

        next = {
          ...current,
          homerooms: current.homerooms.map((hr) => {
            if (hr.id !== hid) return hr;
            const st = payload.homeroomStatus;
            return {
              ...hr,
              status: st === 'submitted' || st === 'in_progress' || st === 'pending' ? st : hr.status,
              submittedAt:
                typeof payload.submittedAt === 'string'
                  ? payload.submittedAt.slice(0, 40)
                  : hr.submittedAt,
            };
          }),
          students,
        };
        revs[hid] = nextVersion;
      }

      assertPayloadSize(next);
      const ts = nowIso();
      const ok = await repo.updateIfVersion(roomId, row.version, {
        payload_enc: encryptPayload(roomId, next),
        version: nextVersion,
        homeroom_revs: revs,
        updated_at: ts,
        ...(row.hard_expiry ? {} : { expires_at: slidingExpiry() }),
        ...extraPatch,
      });
      if (!ok) continue; // 동시에 다른 저장이 일어남 → 최신 상태로 다시 병합

      const out =
        session.role === 'admin' ? next : teacherView(next, session.homeroomId);
      return { version: nextVersion, updatedAt: ts, workspace: out, mergedFromOthers };
    }
    throw new WorkspaceStoreError('동시에 저장하는 사용자가 많습니다. 잠시 후 다시 시도해 주세요.', 409);
  } catch (err) {
    wrapError(err);
  }
}

async function requireAdmin(roomId: string, bearerToken: string | null): Promise<RoomRow> {
  if (!bearerToken) throw new WorkspaceStoreError('관리자 인증이 필요합니다.', 401);
  const row = await loadRoom(roomId);
  const session = resolveSession(row, readWorkspace(row), bearerToken);
  if (session?.role !== 'admin') {
    throw new WorkspaceStoreError('메인 관리자만 수행할 수 있는 작업입니다.', 403);
  }
  return row;
}

export async function deleteWorkspaceRoom(
  roomId: string,
  bearerToken: string | null
): Promise<{ deleted: boolean }> {
  try {
    await requireAdmin(roomId, bearerToken);
    await getRoomRepository().delete(roomId);
    return { deleted: true };
  } catch (err) {
    wrapError(err);
  }
}

export async function setWorkspaceTemporaryRetention(
  roomId: string,
  bearerToken: string | null,
  hours = 24
): Promise<{ expiresAt: string }> {
  try {
    await requireAdmin(roomId, bearerToken);
    const safeHours = Math.max(1, Math.min(72, hours));
    const expiresAt = new Date(Date.now() + safeHours * 3600_000).toISOString();
    await getRoomRepository().patch(roomId, {
      expires_at: expiresAt,
      hard_expiry: true,
      updated_at: nowIso(),
    });
    return { expiresAt };
  } catch (err) {
    wrapError(err);
  }
}

// ---------------------------------------------------------------------------
// 짧은 방 코드 + 인증번호(담임) / 관리자 비밀번호(관리자)로 다시 접속
// 방 코드만으로는 방 id를 알려 주지 않고, 인증까지 성공해야 방 id를 돌려줍니다.
// ---------------------------------------------------------------------------
const roomCodeCache = new Map<string, string>(); // roomId → roomCode (계산 결과 캐시)

async function findRoomIdByCode(codeRaw: unknown): Promise<string> {
  const code = normalizeRoomCode(codeRaw);
  if (!code) {
    throw new WorkspaceStoreError('방 코드는 영문·숫자 8자리입니다. 예: 7K3Q-M9XD', 400);
  }
  const ids = await getRoomRepository().listActiveRoomIds();
  for (const id of ids) {
    let c = roomCodeCache.get(id);
    if (!c) {
      c = roomCodeFor(id);
      roomCodeCache.set(id, c);
    }
    if (c === code) return id;
  }
  throw new WorkspaceStoreError(
    '방 코드나 인증 정보가 맞지 않습니다. 메인 관리자에게 방 코드를 다시 확인해 주세요.',
    404
  );
}

export async function codeLoginToRoom(input: unknown): Promise<
  | ({ role: 'teacher'; roomId: string } & Awaited<ReturnType<typeof authenticateTeacherInRoom>>)
  | ({ role: 'admin'; roomId: string } & Awaited<ReturnType<typeof adminLoginToRoom>>)
> {
  try {
    const body = (input ?? {}) as { roomCode?: unknown; role?: unknown; authCode?: unknown; password?: unknown };
    const roomId = await findRoomIdByCode(body.roomCode);
    if (body.role === 'admin') {
      return { role: 'admin', roomId, ...(await adminLoginToRoom(roomId, body.password)) };
    }
    return { role: 'teacher', roomId, ...(await authenticateTeacherInRoom(roomId, body.authCode)) };
  } catch (err) {
    wrapError(err);
  }
}
