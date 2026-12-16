import crypto from 'crypto';

/**
 * 서버 전용 보안 유틸리티
 * - 학생 데이터 AES-256-GCM 암호화/복호화 (DB에는 암호문만 저장)
 * - 무상태(stateless) 서명 세션 토큰 (HMAC-SHA256)
 * - 관리자 비밀번호 scrypt 해시
 */

export class SecurityConfigError extends Error {
  statusCode = 503;
}

let cachedMasterKey: Buffer | null = null;
let devFallbackKeyWarned = false;

function loadMasterKey(): Buffer {
  if (cachedMasterKey) return cachedMasterKey;
  const raw = (process.env.DATA_ENCRYPTION_KEY || '').trim().replace(/^['"]|['"]$/g, '').trim();
  if (raw) {
    let key: Buffer | null = null;
    if (/^[0-9a-fA-F]{64}$/.test(raw)) {
      key = Buffer.from(raw, 'hex');
    } else {
      try {
        const b = Buffer.from(raw, 'base64');
        if (b.length === 32) key = b;
      } catch {
        key = null;
      }
    }
    if (!key || key.length !== 32) {
      throw new SecurityConfigError(
        'DATA_ENCRYPTION_KEY 형식이 올바르지 않습니다. 32바이트 키(base64 44자 또는 hex 64자)를 설정해 주세요.'
      );
    }
    cachedMasterKey = key;
    return key;
  }

  if (process.env.NODE_ENV === 'production' || process.env.VERCEL) {
    throw new SecurityConfigError(
      '서버에 DATA_ENCRYPTION_KEY 환경 변수가 없어 학생 데이터를 안전하게 저장할 수 없습니다. [1. 학교·담임 설정] 화면의 서버 설정 안내대로 Vercel 환경 변수를 등록한 뒤 Redeploy 해 주세요.'
    );
  }

  // 로컬 개발 전용: 프로세스 실행마다 새 임시 키 (재시작 시 기존 개발 데이터는 읽을 수 없음)
  if (!devFallbackKeyWarned) {
    devFallbackKeyWarned = true;
    console.warn('[보안] DATA_ENCRYPTION_KEY 미설정 – 로컬 개발용 임시 키를 사용합니다.');
  }
  cachedMasterKey = crypto.randomBytes(32);
  return cachedMasterKey;
}

function deriveSubKey(label: string): Buffer {
  const master = loadMasterKey();
  return Buffer.from(
    crypto.hkdfSync('sha256', master, Buffer.alloc(0), Buffer.from(`smart-class:${label}`), 32)
  );
}

/** 서버가 안전하게 동작 가능한지 사전 확인 (키 누락 시 예외) */
export function assertSecurityReady(): void {
  loadMasterKey();
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

// ---------------------------------------------------------------------------
// 1) 학생 데이터 암호화 (AES-256-GCM, roomId를 AAD로 결합해 다른 방으로 옮겨 붙이기 방지)
// ---------------------------------------------------------------------------
export function encryptPayload(roomId: string, data: unknown): string {
  const key = deriveSubKey('payload');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(roomId, 'utf8'));
  const plaintext = Buffer.from(JSON.stringify(data), 'utf8');
  const enc = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1.${iv.toString('base64')}.${tag.toString('base64')}.${enc.toString('base64')}`;
}

export function decryptPayload<T>(roomId: string, packed: string): T {
  const parts = packed.split('.');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('암호화 데이터 형식 오류');
  }
  const key = deriveSubKey('payload');
  const iv = Buffer.from(parts[1], 'base64');
  const tag = Buffer.from(parts[2], 'base64');
  const enc = Buffer.from(parts[3], 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAAD(Buffer.from(roomId, 'utf8'));
  decipher.setAuthTag(tag);
  const dec = Buffer.concat([decipher.update(enc), decipher.final()]);
  return JSON.parse(dec.toString('utf8')) as T;
}

// ---------------------------------------------------------------------------
// 2) 서명 세션 토큰 (DB 저장 없이 검증, 만료시간 포함)
// ---------------------------------------------------------------------------
export interface SessionClaims {
  r: string; // roomId
  k: 'a' | 't'; // admin | teacher
  h?: string; // homeroomId (teacher)
  c?: string; // 인증번호 지문 (인증번호 재발급 시 즉시 무효화)
  p?: string; // 관리자 비밀번호 해시 지문 (비밀번호 변경 시 무효화)
  x: number; // 만료 epoch ms
}

export const ADMIN_TOKEN_TTL_MS = 1000 * 60 * 60 * 12; // 12시간
export const TEACHER_TOKEN_TTL_MS = 1000 * 60 * 60 * 8; // 8시간

export function signSession(claims: SessionClaims): string {
  const body = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', deriveSubKey('session')).update(body).digest('base64url');
  return `v1.${body}.${sig}`;
}

export function verifySession(token: string | null): SessionClaims | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') return null;
  const expected = crypto
    .createHmac('sha256', deriveSubKey('session'))
    .update(parts[1])
    .digest('base64url');
  if (!safeEqual(expected, parts[2])) return null;
  try {
    const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as SessionClaims;
    if (!claims || typeof claims.r !== 'string' || typeof claims.x !== 'number') return null;
    if (Date.now() >= claims.x) return null;
    return claims;
  } catch {
    return null;
  }
}

export function codeFingerprint(roomId: string, authCode: string): string {
  return crypto
    .createHmac('sha256', deriveSubKey('code-fp'))
    .update(`${roomId}:${authCode}`)
    .digest('base64url')
    .slice(0, 16);
}

// ---------------------------------------------------------------------------
// 3) 관리자 비밀번호 (scrypt)
// ---------------------------------------------------------------------------
const SCRYPT_PARAMS = { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export function hashAdminPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 32, SCRYPT_PARAMS);
  return `scrypt.${salt.toString('base64')}.${hash.toString('base64')}`;
}

export function verifyAdminPasswordHash(password: string, stored: string): boolean {
  const parts = stored.split('.');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const salt = Buffer.from(parts[1], 'base64');
  const expected = Buffer.from(parts[2], 'base64');
  const actual = crypto.scryptSync(password, salt, expected.length, SCRYPT_PARAMS);
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

export function validateAdminPasswordStrength(password: unknown): string {
  const pw = typeof password === 'string' ? password : '';
  if (pw.length < 8 || pw.length > 64) {
    throw Object.assign(new Error('관리자 비밀번호는 8자 이상 64자 이하로 설정해 주세요.'), {
      statusCode: 400,
    });
  }
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) {
    throw Object.assign(new Error('관리자 비밀번호에는 영문과 숫자를 모두 포함해 주세요.'), {
      statusCode: 400,
    });
  }
  return pw;
}

export function randomRoomSuffix(): string {
  return crypto.randomBytes(16).toString('base64url');
}

// ---------------------------------------------------------------------------
// 4) 짧은 방 코드 (예: BAN-7K3Q-M9XD)
//    방 id에서 서버 비밀키로 계산하므로 DB 구조를 바꾸지 않고 기존 방에도 바로 생깁니다.
//    코드만으로는 아무것도 볼 수 없고, 인증번호·관리자 비밀번호가 함께 맞아야 접속됩니다.
// ---------------------------------------------------------------------------
const ROOM_CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // 헷갈리는 I·L·O·U 제외

export function roomCodeFor(roomId: string): string {
  const digest = crypto.createHmac('sha256', deriveSubKey('room-code')).update(roomId).digest();
  let out = '';
  for (let i = 0; i < 8; i += 1) out += ROOM_CODE_ALPHABET[digest[i] & 31];
  return `${out.slice(0, 4)}-${out.slice(4)}`;
}

/** 사용자가 입력한 방 코드를 표준형(XXXX-XXXX)으로 정리. 형식이 틀리면 null */
export function normalizeRoomCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let s = raw.toUpperCase().replace(/[^0-9A-Z]/g, '');
  if (s.startsWith('BAN') && s.length === 11) s = s.slice(3);
  s = s.replace(/O/g, '0').replace(/[IL]/g, '1').replace(/U/g, 'V');
  if (s.length !== 8) return null;
  for (const ch of s) if (!ROOM_CODE_ALPHABET.includes(ch)) return null;
  return `${s.slice(0, 4)}-${s.slice(4)}`;
}
