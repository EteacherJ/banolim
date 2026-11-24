const LOCK_STORAGE_KEY = 'smart_class_admin_lock_v1';
const DEFAULT_INITIAL_PASSWORD = '0000';

interface StoredLockCredential {
  salt: string;
  hash: string;
  isCustom: boolean;
}

function generateSaltHex(bytes = 16): string {
  const arr = new Uint8Array(bytes);
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < arr.length; i++) {
      arr[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(arr)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function hashWithSalt(salt: string, password: string): Promise<string> {
  const input = `${salt}:${password}`;
  if (typeof window !== 'undefined' && window.crypto?.subtle) {
    const encoded = new TextEncoder().encode(input);
    const digest = await window.crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Deterministic fallback hash only if Web Crypto Subtle is unavailable in non-HTTPS contexts
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

function readStoredCredential(): StoredLockCredential | null {
  try {
    const raw = window.localStorage.getItem(LOCK_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredLockCredential>;
    if (
      parsed &&
      typeof parsed.salt === 'string' &&
      typeof parsed.hash === 'string' &&
      typeof parsed.isCustom === 'boolean'
    ) {
      return {
        salt: parsed.salt,
        hash: parsed.hash,
        isCustom: parsed.isCustom,
      };
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

function saveStoredCredential(cred: StoredLockCredential): void {
  try {
    window.localStorage.setItem(LOCK_STORAGE_KEY, JSON.stringify(cred));
  } catch {
    // Ignore storage write errors
  }
}

export function isUsingDefaultAdminPassword(): boolean {
  const stored = readStoredCredential();
  return !stored || !stored.isCustom;
}

export async function verifyAdminPassword(candidate: string): Promise<boolean> {
  const trimmed = candidate.trim();
  if (!trimmed) return false;

  const stored = readStoredCredential();
  if (!stored || !stored.isCustom) {
    return trimmed === DEFAULT_INITIAL_PASSWORD;
  }
  const candidateHash = await hashWithSalt(stored.salt, trimmed);
  return candidateHash === stored.hash;
}

export async function updateAdminPassword(
  currentPassword: string,
  newPassword: string,
  confirmPassword: string
): Promise<{ ok: boolean; error?: string }> {
  const validCurrent = await verifyAdminPassword(currentPassword);
  if (!validCurrent) {
    return {
      ok: false,
      error: isUsingDefaultAdminPassword()
        ? '현재 비밀번호가 일치하지 않습니다. (초기 비밀번호: 0000)'
        : '현재 비밀번호가 일치하지 않습니다.',
    };
  }

  const nextTrimmed = newPassword.trim();
  if (nextTrimmed.length < 4 || nextTrimmed.length > 20) {
    return {
      ok: false,
      error: '새 비밀번호는 4자리 이상 20자리 이하로 설정해 주세요.',
    };
  }
  if (nextTrimmed !== confirmPassword.trim()) {
    return {
      ok: false,
      error: '새 비밀번호와 확인 비밀번호가 일치하지 않습니다.',
    };
  }
  if (nextTrimmed === DEFAULT_INITIAL_PASSWORD) {
    return {
      ok: false,
      error: '보안을 위해 초기 비밀번호(0000) 외의 개인 비밀번호를 설정해 주세요.',
    };
  }

  const salt = generateSaltHex(16);
  const hash = await hashWithSalt(salt, nextTrimmed);
  saveStoredCredential({
    salt,
    hash,
    isCustom: true,
  });

  return { ok: true };
}
