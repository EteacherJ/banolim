import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { HomeroomClass, SchoolConfig, Student } from '../src/types/classAssignment';

export interface WorkspacePayload {
  config: SchoolConfig;
  homerooms: HomeroomClass[];
  students: Student[];
}

interface StoredRoom {
  roomId: string;
  adminTokenHash: string;
  teacherTokenHashes: Record<string, string>; // tokenHash -> homeroomId
  workspace: WorkspacePayload;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export class WorkspaceStoreError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

const ROOM_ID_REGEX = /^[A-Za-z0-9_-]{8,32}$/;
const MAX_ROOMS = 200;
const ROOM_TTL_MS = 1000 * 60 * 60 * 24 * 14; // 14 days
const STORE_FILE_PATH = path.join(os.tmpdir(), 'smart-class-assignment-rooms.json');

const rooms = new Map<string, StoredRoom>();
let loadedFromDisk = false;

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function timingSafeHexEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function ensureLoaded(): void {
  if (loadedFromDisk) return;
  loadedFromDisk = true;
  try {
    if (!fs.existsSync(STORE_FILE_PATH)) return;
    const raw = fs.readFileSync(STORE_FILE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Record<string, StoredRoom>;
    const now = Date.now();
    for (const [id, room] of Object.entries(parsed)) {
      if (!ROOM_ID_REGEX.test(id)) continue;
      const updatedMs = Date.parse(room.updatedAt || room.createdAt || '');
      if (Number.isFinite(updatedMs) && now - updatedMs > ROOM_TTL_MS) continue;
      rooms.set(id, room);
    }
  } catch {
    // Ignore corrupted or unavailable temp cache
  }
}

function persistToDisk(): void {
  try {
    const obj: Record<string, StoredRoom> = {};
    for (const [id, room] of rooms.entries()) {
      obj[id] = room;
    }
    fs.writeFileSync(STORE_FILE_PATH, JSON.stringify(obj), { mode: 0o600 });
  } catch {
    // Ignore read-only serverless filesystems cleanly
  }
}

function pruneOldRooms(): void {
  const now = Date.now();
  for (const [id, room] of rooms.entries()) {
    const updatedMs = Date.parse(room.updatedAt || room.createdAt || '');
    if (Number.isFinite(updatedMs) && now - updatedMs > ROOM_TTL_MS) {
      rooms.delete(id);
    }
  }
  if (rooms.size > MAX_ROOMS) {
    const sorted = [...rooms.values()].sort(
      (a, b) => Date.parse(a.updatedAt) - Date.parse(b.updatedAt)
    );
    const removeCount = rooms.size - MAX_ROOMS;
    for (let i = 0; i < removeCount; i++) {
      rooms.delete(sorted[i].roomId);
    }
  }
}

function validateWorkspacePayload(input: unknown): WorkspacePayload {
  if (!input || typeof input !== 'object') {
    throw new WorkspaceStoreError('유효한 작업공간 데이터가 필요합니다.', 400);
  }
  const candidate = input as Partial<WorkspacePayload>;
  if (
    !candidate.config ||
    typeof candidate.config !== 'object' ||
    !Array.isArray(candidate.homerooms) ||
    !Array.isArray(candidate.students)
  ) {
    throw new WorkspaceStoreError('학교 설정, 학급 목록, 학생 명단 형식이 올바르지 않습니다.', 400);
  }
  if (candidate.homerooms.length < 2 || candidate.homerooms.length > 12) {
    throw new WorkspaceStoreError('학급 수는 2~12개 범위여야 합니다.', 400);
  }
  if (candidate.students.length > 1200) {
    throw new WorkspaceStoreError('학생 수는 최대 1,200명까지 지원합니다.', 400);
  }
  return {
    config: candidate.config,
    homerooms: candidate.homerooms,
    students: candidate.students,
  };
}

function getRoomOrThrow(roomId: string): StoredRoom {
  ensureLoaded();
  if (!ROOM_ID_REGEX.test(roomId)) {
    throw new WorkspaceStoreError('유효하지 않은 공동작업 방 코드입니다.', 400);
  }
  const room = rooms.get(roomId);
  if (!room) {
    throw new WorkspaceStoreError(
      '해당 공동작업 링크를 찾을 수 없거나 만료되었습니다. 메인 관리자에게 새 접속 링크를 요청해 주세요.',
      404
    );
  }
  return room;
}

function maskHomeroomsForRole(
  homerooms: HomeroomClass[],
  allowedHomeroomId: string | null,
  isAdmin: boolean
): HomeroomClass[] {
  if (isAdmin) return homerooms;
  return homerooms.map((hr) => ({
    ...hr,
    authCode: allowedHomeroomId && hr.id === allowedHomeroomId ? hr.authCode : '',
  }));
}

export function extractBearerToken(authHeader: string | string[] | undefined): string | null {
  const raw = Array.isArray(authHeader) ? authHeader[0] : authHeader;
  if (!raw || typeof raw !== 'string') return null;
  const match = raw.match(/^Bearer\s+([A-Za-z0-9_-]{16,128})$/);
  return match ? match[1] : null;
}

export function createWorkspaceRoom(input: unknown): {
  roomId: string;
  adminToken: string;
  version: number;
  updatedAt: string;
} {
  ensureLoaded();
  pruneOldRooms();
  const workspace = validateWorkspacePayload(input);
  const roomId = crypto.randomBytes(9).toString('base64url');
  const adminToken = crypto.randomBytes(24).toString('base64url');
  const nowIso = new Date().toISOString();

  const stored: StoredRoom = {
    roomId,
    adminTokenHash: sha256Hex(adminToken),
    teacherTokenHashes: {},
    workspace,
    version: 1,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  rooms.set(roomId, stored);
  persistToDisk();

  return {
    roomId,
    adminToken,
    version: stored.version,
    updatedAt: stored.updatedAt,
  };
}

export function getWorkspaceRoom(
  roomId: string,
  bearerToken: string | null
): {
  roomId: string;
  role: 'admin' | 'teacher' | 'guest';
  authenticatedHomeroomId: string | null;
  version: number;
  updatedAt: string;
  workspace: WorkspacePayload;
} {
  const room = getRoomOrThrow(roomId);
  const tokenHash = bearerToken ? sha256Hex(bearerToken) : null;

  if (tokenHash && timingSafeHexEqual(tokenHash, room.adminTokenHash)) {
    return {
      roomId: room.roomId,
      role: 'admin',
      authenticatedHomeroomId: room.workspace.config.mainAdminHomeroomId,
      version: room.version,
      updatedAt: room.updatedAt,
      workspace: room.workspace,
    };
  }

  if (tokenHash && room.teacherTokenHashes[tokenHash]) {
    const authedHomeroomId = room.teacherTokenHashes[tokenHash];
    return {
      roomId: room.roomId,
      role: 'teacher',
      authenticatedHomeroomId: authedHomeroomId,
      version: room.version,
      updatedAt: room.updatedAt,
      workspace: {
        config: room.workspace.config,
        homerooms: maskHomeroomsForRole(room.workspace.homerooms, authedHomeroomId, false),
        students: room.workspace.students,
      },
    };
  }

  // Unauthenticated guest arriving via invite link: expose only minimal school/homeroom labels (NO auth codes, NO student data)
  return {
    roomId: room.roomId,
    role: 'guest',
    authenticatedHomeroomId: null,
    version: room.version,
    updatedAt: room.updatedAt,
    workspace: {
      config: room.workspace.config,
      homerooms: maskHomeroomsForRole(room.workspace.homerooms, null, false),
      students: [],
    },
  };
}

export function authenticateTeacherInRoom(
  roomId: string,
  authCodeRaw: unknown
): {
  teacherToken: string;
  homeroomId: string;
  isMainAdminClass: boolean;
  version: number;
  updatedAt: string;
  workspace: WorkspacePayload;
} {
  const room = getRoomOrThrow(roomId);
  const authCode = typeof authCodeRaw === 'string' ? authCodeRaw.trim() : '';
  if (!/^\d{6}$/.test(authCode)) {
    throw new WorkspaceStoreError('6자리 숫자 인증번호를 정확히 입력해 주세요.', 400);
  }

  const matched = room.workspace.homerooms.find((hr) => {
    if (!/^\d{6}$/.test(hr.authCode)) return false;
    return timingSafeHexEqual(hr.authCode, authCode);
  });

  if (!matched) {
    throw new WorkspaceStoreError(
      '일치하는 인증번호가 없습니다. 부여받은 6자리 번호를 다시 확인해 주세요.',
      401
    );
  }

  const teacherToken = crypto.randomBytes(24).toString('base64url');
  room.teacherTokenHashes[sha256Hex(teacherToken)] = matched.id;
  persistToDisk();

  return {
    teacherToken,
    homeroomId: matched.id,
    isMainAdminClass: room.workspace.config.mainAdminHomeroomId === matched.id,
    version: room.version,
    updatedAt: room.updatedAt,
    workspace: {
      config: room.workspace.config,
      homerooms: maskHomeroomsForRole(room.workspace.homerooms, matched.id, false),
      students: room.workspace.students,
    },
  };
}

export function updateWorkspaceRoom(
  roomId: string,
  bearerToken: string | null,
  body: unknown
): {
  version: number;
  updatedAt: string;
  workspace: WorkspacePayload;
} {
  const room = getRoomOrThrow(roomId);
  if (!bearerToken) {
    throw new WorkspaceStoreError('인증이 필요합니다. 다시 로그인해 주세요.', 401);
  }

  const tokenHash = sha256Hex(bearerToken);
  const isAdmin = timingSafeHexEqual(tokenHash, room.adminTokenHash);

  if (isAdmin) {
    const nextWorkspace = validateWorkspacePayload(body);
    room.workspace = nextWorkspace;
    room.version += 1;
    room.updatedAt = new Date().toISOString();
    persistToDisk();
    return {
      version: room.version,
      updatedAt: room.updatedAt,
      workspace: room.workspace,
    };
  }

  const authedHomeroomId = room.teacherTokenHashes[tokenHash];
  if (!authedHomeroomId) {
    throw new WorkspaceStoreError('유효하지 않은 인증 세션입니다. 6자리 인증번호로 다시 로그인해 주세요.', 403);
  }

  // Teacher can ONLY update their own homeroom's students and homeroom submission status
  const payload = body as {
    homeroomId?: unknown;
    homeroomStudents?: unknown;
    homeroomStatus?: unknown;
    submittedAt?: unknown;
  };

  if (payload.homeroomId !== authedHomeroomId || !Array.isArray(payload.homeroomStudents)) {
    throw new WorkspaceStoreError('담당 학급 명단만 수정할 수 있습니다.', 403);
  }

  const sanitizedClassStudents = (payload.homeroomStudents as Student[])
    .filter((s) => s && typeof s === 'object' && s.homeroomId === authedHomeroomId)
    .slice(0, 120);

  const otherStudents = room.workspace.students.filter(
    (s) => s.homeroomId !== authedHomeroomId
  );

  room.workspace = {
    ...room.workspace,
    homerooms: room.workspace.homerooms.map((hr) => {
      if (hr.id !== authedHomeroomId) return hr;
      const validStatus =
        payload.homeroomStatus === 'submitted' ||
        payload.homeroomStatus === 'in_progress' ||
        payload.homeroomStatus === 'pending'
          ? payload.homeroomStatus
          : hr.status;
      return {
        ...hr,
        status: validStatus,
        submittedAt:
          typeof payload.submittedAt === 'string' ? payload.submittedAt : hr.submittedAt,
      };
    }),
    students: [...otherStudents, ...sanitizedClassStudents],
  };

  room.version += 1;
  room.updatedAt = new Date().toISOString();
  persistToDisk();

  return {
    version: room.version,
    updatedAt: room.updatedAt,
    workspace: {
      config: room.workspace.config,
      homerooms: maskHomeroomsForRole(room.workspace.homerooms, authedHomeroomId, false),
      students: room.workspace.students,
    },
  };
}
