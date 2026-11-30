import type { HomeroomClass, SchoolConfig, Student } from '../types/classAssignment';

/**
 * 메인 관리자 브라우저에 저장되는 작업 데이터 (AES-256-GCM 암호화)
 * - 키는 잠금 비밀번호에서 유도되며 메모리에만 존재합니다.
 * - 이전 버전이 남긴 평문 데이터는 처음 잠금 해제 시 암호화 보관함으로 옮기고 즉시 삭제합니다.
 */

export interface PersistedSchoolState {
  config: SchoolConfig;
  homerooms: HomeroomClass[];
  students: Student[];
  expiresAt?: number | null;
  roomId?: string | null;
}

export interface VaultData {
  activeStorageKey: string | null;
  schools: Record<string, PersistedSchoolState>;
  /** 공동작업 방 자동 재연결용 관리자 비밀번호 (보관함 전체가 잠금 비밀번호로 암호화됨) */
  roomPasswords?: Record<string, string>;
}

const VAULT_STORAGE_KEY = 'smart_class_vault_v3';
const LEGACY_KEYS_PREFIX = 'smart_class_assignment_v2';
const LEGACY_ACTIVE_KEY = 'smart_class_active_school_v2';

function b64(bytes: Uint8Array): string {
  let s = '';
  bytes.forEach((b) => {
    s += String.fromCharCode(b);
  });
  return btoa(s);
}

function unb64(text: string): Uint8Array<ArrayBuffer> {
  const bin = atob(text);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function emptyVault(): VaultData {
  return { activeStorageKey: null, schools: {} };
}

export function hasVault(): boolean {
  try {
    return Boolean(window.localStorage.getItem(VAULT_STORAGE_KEY));
  } catch {
    return false;
  }
}

export async function loadVault(key: CryptoKey): Promise<VaultData> {
  const raw = window.localStorage.getItem(VAULT_STORAGE_KEY);
  if (!raw) return emptyVault();
  const parsed = JSON.parse(raw) as { iv: string; ct: string };
  const plain = await window.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: unb64(parsed.iv) },
    key,
    unb64(parsed.ct)
  );
  const data = JSON.parse(new TextDecoder().decode(plain)) as VaultData;
  if (!data || typeof data !== 'object' || typeof data.schools !== 'object') return emptyVault();
  return data;
}

export async function saveVault(key: CryptoKey, data: VaultData): Promise<void> {
  const iv = window.crypto.getRandomValues(new Uint8Array(12));
  const ct = await window.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(JSON.stringify(data))
  );
  window.localStorage.setItem(
    VAULT_STORAGE_KEY,
    JSON.stringify({ iv: b64(iv), ct: b64(new Uint8Array(ct)) })
  );
}

/** 이전 버전의 평문 저장 데이터를 꺼내고 브라우저에서 즉시 삭제 */
export function takeLegacyPlaintextStates(): {
  schools: Record<string, PersistedSchoolState>;
  activeSchoolCode: string | null;
} {
  const schools: Record<string, PersistedSchoolState> = {};
  let activeSchoolCode: string | null = null;
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && (k === LEGACY_KEYS_PREFIX || k.startsWith(`${LEGACY_KEYS_PREFIX}:`))) keys.push(k);
    }
    keys.forEach((k) => {
      try {
        const parsed = JSON.parse(window.localStorage.getItem(k) || 'null') as PersistedSchoolState;
        if (parsed && parsed.config && Array.isArray(parsed.homerooms) && Array.isArray(parsed.students)) {
          const code = (parsed.config.schoolCode || '').trim();
          const storageKey = /^[A-Za-z0-9]{5,15}$/.test(code) ? `school:${code}` : 'school:local';
          schools[storageKey] = { ...parsed, roomId: null };
        }
      } catch {
        // 손상 데이터 무시
      }
      window.localStorage.removeItem(k);
    });
    activeSchoolCode = window.localStorage.getItem(LEGACY_ACTIVE_KEY);
    window.localStorage.removeItem(LEGACY_ACTIVE_KEY);
  } catch {
    // 저장소 접근 불가
  }
  return { schools, activeSchoolCode };
}

export function storageKeyForSchool(schoolCode?: string): string {
  const cleaned = (schoolCode || '').trim();
  return /^[A-Za-z0-9]{5,15}$/.test(cleaned) ? `school:${cleaned}` : 'school:local';
}

/**
 * 이 사이트가 브라우저에 남긴 모든 데이터 삭제
 * (localStorage, sessionStorage, IndexedDB, Cache Storage, 서비스워커, 쿠키)
 * 서버의 Clear-Site-Data 응답과 함께 이중으로 수행합니다.
 */
export async function wipeAllBrowserData(): Promise<void> {
  try {
    await fetch('/api/wipe', { method: 'POST', cache: 'no-store', credentials: 'same-origin' });
  } catch {
    // 오프라인이어도 아래 수동 삭제 진행
  }
  try {
    window.localStorage.clear();
  } catch {
    // 무시
  }
  try {
    window.sessionStorage.clear();
  } catch {
    // 무시
  }
  try {
    const idb = window.indexedDB as IDBFactory & {
      databases?: () => Promise<Array<{ name?: string }>>;
    };
    if (idb?.databases) {
      const dbs = await idb.databases();
      dbs.forEach((d) => d.name && idb.deleteDatabase(d.name));
    }
  } catch {
    // 무시
  }
  try {
    if ('caches' in window) {
      const names = await window.caches.keys();
      await Promise.all(names.map((n) => window.caches.delete(n)));
    }
  } catch {
    // 무시
  }
  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
    }
  } catch {
    // 무시
  }
  try {
    document.cookie.split(';').forEach((c) => {
      const name = c.split('=')[0]?.trim();
      if (name) document.cookie = `${name}=; Max-Age=0; path=/`;
    });
  } catch {
    // 무시
  }
}
