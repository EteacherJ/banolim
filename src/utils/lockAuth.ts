/**
 * 메인 관리자 잠금 비밀번호 + 브라우저 저장 데이터 암호화 키
 *
 * - 비밀번호는 PBKDF2-SHA256(310,000회)로 해시해 저장합니다.
 * - 같은 비밀번호에서 별도 salt로 AES-256-GCM 키를 만들어, 이 브라우저에 저장되는
 *   학생 데이터(localVault)를 암호화합니다. 키는 화면 메모리에만 있고 저장되지 않습니다.
 * - 초기 비밀번호(0000)로는 데이터를 저장하지 않으며, 첫 사용 시 개인 비밀번호 설정이 필수입니다.
 */

const LOCK_STORAGE_KEY = 'smart_class_admin_lock_v2';
const LEGACY_LOCK_STORAGE_KEY = 'smart_class_admin_lock_v1';
const DEFAULT_INITIAL_PASSWORD = '0000';
const PBKDF2_ITERATIONS = 310_000;

interface StoredLockCredential {
  v: 2;
  salt: string; // 비밀번호 검증용 salt (hex)
  hash: string; // PBKDF2 결과 (hex)
  vaultSalt: string; // 데이터 암호화 키 유도용 salt (hex)
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function fromHex(hex: string): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(hex.length / 2));
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function requireCrypto(): SubtleCrypto {
  if (typeof window === 'undefined' || !window.crypto?.subtle) {
    throw new Error('보안 연결(HTTPS) 환경에서만 사용할 수 있습니다.');
  }
  return window.crypto.subtle;
}

function randomHex(bytes = 16): string {
  const arr = new Uint8Array(bytes);
  window.crypto.getRandomValues(arr);
  return toHex(arr);
}

async function pbkdf2Bits(password: string, saltHex: string): Promise<Uint8Array> {
  const subtle = requireCrypto();
  const baseKey = await subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits', 'deriveKey']
  );
  const bits = await subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: fromHex(saltHex), iterations: PBKDF2_ITERATIONS },
    baseKey,
    256
  );
  return new Uint8Array(bits);
}

async function deriveVaultKeyFromSalt(password: string, vaultSaltHex: string): Promise<CryptoKey> {
  const subtle = requireCrypto();
  const baseKey = await subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: fromHex(vaultSaltHex), iterations: PBKDF2_ITERATIONS },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function readStoredCredential(): StoredLockCredential | null {
  try {
    const raw = window.localStorage.getItem(LOCK_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredLockCredential>;
    if (
      parsed &&
      parsed.v === 2 &&
      typeof parsed.salt === 'string' &&
      typeof parsed.hash === 'string' &&
      typeof parsed.vaultSalt === 'string'
    ) {
      return parsed as StoredLockCredential;
    }
  } catch {
    // 손상된 값은 무시
  }
  return null;
}

/** 이전 버전(평문 SHA-256) 잠금 정보는 보안상 폐기하고 개인 비밀번호를 새로 설정하게 함 */
function dropLegacyCredential(): void {
  try {
    window.localStorage.removeItem(LEGACY_LOCK_STORAGE_KEY);
  } catch {
    // 무시
  }
}

export function isUsingDefaultAdminPassword(): boolean {
  dropLegacyCredential();
  return readStoredCredential() === null;
}

export const ADMIN_PASSWORD_RULE_TEXT = '8자 이상, 영문과 숫자를 모두 포함';

export function checkAdminPasswordRule(pw: string): string | null {
  if (pw.length < 8 || pw.length > 64) return '비밀번호는 8자 이상 64자 이하로 설정해 주세요.';
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return '비밀번호에 영문과 숫자를 모두 포함해 주세요.';
  return null;
}

/**
 * 비밀번호 확인. 성공하면 브라우저 데이터 암호화 키를 돌려줍니다.
 * 초기 비밀번호(0000) 상태에서는 키가 null 입니다 (개인 비밀번호 설정 필요).
 */
export async function unlockWithPassword(
  candidate: string
): Promise<{ ok: boolean; vaultKey: CryptoKey | null }> {
  const pw = candidate.trim();
  if (!pw) return { ok: false, vaultKey: null };
  const stored = readStoredCredential();
  if (!stored) {
    return { ok: pw === DEFAULT_INITIAL_PASSWORD, vaultKey: null };
  }
  const hash = toHex(await pbkdf2Bits(pw, stored.salt));
  if (!constantTimeEqual(hash, stored.hash)) return { ok: false, vaultKey: null };
  return { ok: true, vaultKey: await deriveVaultKeyFromSalt(pw, stored.vaultSalt) };
}

export async function updateAdminPassword(
  currentPassword: string,
  newPassword: string,
  confirmPassword: string
): Promise<{
  ok: boolean;
  error?: string;
  vaultKey?: CryptoKey;
  previousVaultKey?: CryptoKey | null;
}> {
  const current = await unlockWithPassword(currentPassword);
  if (!current.ok) {
    return {
      ok: false,
      error: isUsingDefaultAdminPassword()
        ? '현재 비밀번호가 일치하지 않습니다. (초기 비밀번호: 0000)'
        : '현재 비밀번호가 일치하지 않습니다.',
    };
  }

  const nextTrimmed = newPassword.trim();
  const ruleError = checkAdminPasswordRule(nextTrimmed);
  if (ruleError) return { ok: false, error: ruleError };
  if (nextTrimmed !== confirmPassword.trim()) {
    return { ok: false, error: '새 비밀번호와 확인 비밀번호가 일치하지 않습니다.' };
  }

  const salt = randomHex(16);
  const vaultSalt = randomHex(16);
  const hash = toHex(await pbkdf2Bits(nextTrimmed, salt));
  const cred: StoredLockCredential = { v: 2, salt, hash, vaultSalt };
  try {
    window.localStorage.setItem(LOCK_STORAGE_KEY, JSON.stringify(cred));
  } catch {
    return { ok: false, error: '브라우저 저장소에 접근할 수 없어 비밀번호를 저장하지 못했습니다.' };
  }

  return {
    ok: true,
    vaultKey: await deriveVaultKeyFromSalt(nextTrimmed, vaultSalt),
    previousVaultKey: current.vaultKey,
  };
}
