import type { HomeroomClass, SchoolConfig, Student } from '../types/classAssignment';

export interface WorkspaceBackupData {
  config: SchoolConfig;
  homerooms: HomeroomClass[];
  students: Student[];
}

export interface EncryptedBackupEnvelope {
  format: 'SMARTCLASS_ENCRYPTED_BACKUP_V1';
  cipher: 'AES-256-GCM';
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  salt: string;       // Base64
  iv: string;         // Base64
  ciphertext: string; // Base64
  metadata: {
    schoolName: string;
    schoolCode: string;
    gradeLabel: string;
    exportedAt: string;
  };
}

export interface PasswordRuleStatus {
  minLength: boolean;
  hasLetter: boolean;
  hasNumber: boolean;
  hasSpecial: boolean;
  isValid: boolean;
}

const PBKDF2_ITERATIONS = 310000;
const MAX_BACKUP_FILE_BYTES = 15 * 1024 * 1024; // 15MB safety cap

/**
 * Cryptographically secure uniform random 6-digit numeric code (100000~999999)
 * using Web Crypto API (crypto.getRandomValues) with rejection sampling.
 */
export function generateCryptoAuthCode(existingCodes?: Set<string>): string {
  const range = 900000; // 100000..999999
  const maxUnbiased = Math.floor(0x100000000 / range) * range;
  const buf = new Uint32Array(1);

  const nextSixDigit = (): string => {
    const cryptoApi =
      typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
    if (cryptoApi?.getRandomValues) {
      let rand = 0;
      do {
        cryptoApi.getRandomValues(buf);
        rand = buf[0];
      } while (rand >= maxUnbiased);
      return String(100000 + (rand % range));
    }
    return String(100000 + Math.floor(Math.random() * range));
  };

  for (let attempt = 0; attempt < 256; attempt++) {
    const code = nextSixDigit();
    if (!existingCodes || !existingCodes.has(code)) {
      return code;
    }
  }
  return nextSixDigit();
}

export function checkBackupPasswordRules(password: string): PasswordRuleStatus {
  const minLength = password.length >= 8;
  const hasLetter = /[A-Za-z]/.test(password);
  const hasNumber = /\d/.test(password);
  const hasSpecial = /[^A-Za-z0-9\s]/.test(password);
  return {
    minLength,
    hasLetter,
    hasNumber,
    hasSpecial,
    isValid: minLength && hasLetter && hasNumber && hasSpecial,
  };
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function deriveAesGcmKey(
  password: string,
  salt: Uint8Array,
  iterations: number,
  usage: KeyUsage[]
): Promise<CryptoKey> {
  if (typeof window === 'undefined' || !window.crypto?.subtle) {
    throw new Error(
      '현재 브라우저 환경에서 Web Crypto 암호화 기능을 사용할 수 없습니다. 최신 HTTPS 브라우저를 이용해 주세요.'
    );
  }

  const encoder = new TextEncoder();
  const baseKey = await window.crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  return window.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    {
      name: 'AES-GCM',
      length: 256,
    },
    false,
    usage
  );
}

export function buildEncryptedBackupFilename(
  schoolName: string,
  gradeLabel: string
): string {
  const safeSchool = (schoolName || '초등학교')
    .trim()
    .replace(/[\\/:*?"<>|\s]+/g, '_')
    .slice(0, 30);
  const gradeDigitsMatch = (gradeLabel || '').match(/\d+/);
  const gradePart = gradeDigitsMatch ? `${gradeDigitsMatch[0]}학년` : '학년';
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${safeSchool}_${gradePart}_반편성_암호화백업_${y}${m}${d}.smartclass`;
}

export async function encryptWorkspaceBackup(
  data: WorkspaceBackupData,
  password: string
): Promise<{
  envelope: EncryptedBackupEnvelope;
  serialized: string;
  fileName: string;
}> {
  const rules = checkBackupPasswordRules(password);
  if (!rules.isValid) {
    throw new Error(
      '비밀번호는 영문, 숫자, 특수문자를 모두 포함하여 8자 이상이어야 합니다.'
    );
  }

  const salt = new Uint8Array(16);
  const iv = new Uint8Array(12);
  window.crypto.getRandomValues(salt);
  window.crypto.getRandomValues(iv);

  const key = await deriveAesGcmKey(password, salt, PBKDF2_ITERATIONS, [
    'encrypt',
  ]);

  const exportedAt = new Date().toISOString();
  const plaintextPayload = JSON.stringify({
    version: 1,
    exportedAt,
    config: data.config,
    homerooms: data.homerooms,
    students: data.students,
  });

  const encoded = new TextEncoder().encode(plaintextPayload);
  const encryptedBuffer = await window.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    encoded
  );

  const envelope: EncryptedBackupEnvelope = {
    format: 'SMARTCLASS_ENCRYPTED_BACKUP_V1',
    cipher: 'AES-256-GCM',
    kdf: 'PBKDF2-SHA256',
    iterations: PBKDF2_ITERATIONS,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encryptedBuffer)),
    metadata: {
      schoolName: data.config.schoolName || '초등학교',
      schoolCode: data.config.schoolCode || '',
      gradeLabel: data.config.gradeLabel || '',
      exportedAt,
    },
  };

  const fileName = buildEncryptedBackupFilename(
    data.config.schoolName,
    data.config.gradeLabel
  );

  return {
    envelope,
    serialized: JSON.stringify(envelope, null, 2),
    fileName,
  };
}

export function triggerEncryptedFileDownload(
  serialized: string,
  fileName: string
): void {
  const blob = new Blob([serialized], {
    type: 'application/octet-stream',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export async function decryptWorkspaceBackup(
  rawFileText: string,
  password: string
): Promise<
  | { ok: true; data: WorkspaceBackupData; exportedAt: string }
  | { ok: false; error: string }
> {
  if (!rawFileText || rawFileText.length > MAX_BACKUP_FILE_BYTES) {
    return {
      ok: false,
      error: '백업 파일 크기가 올바르지 않거나 지원 범위를 초과했습니다.',
    };
  }

  if (!password) {
    return {
      ok: false,
      error: '복호화할 메인 관리자 비밀번호를 입력해 주세요.',
    };
  }

  let envelope: Partial<EncryptedBackupEnvelope>;
  try {
    envelope = JSON.parse(rawFileText) as Partial<EncryptedBackupEnvelope>;
  } catch {
    return {
      ok: false,
      error: '올바른 .smartclass 암호화 백업 파일 형식이 아닙니다.',
    };
  }

  if (
    envelope.format !== 'SMARTCLASS_ENCRYPTED_BACKUP_V1' ||
    envelope.cipher !== 'AES-256-GCM' ||
    envelope.kdf !== 'PBKDF2-SHA256' ||
    typeof envelope.salt !== 'string' ||
    typeof envelope.iv !== 'string' ||
    typeof envelope.ciphertext !== 'string' ||
    typeof envelope.iterations !== 'number' ||
    envelope.iterations < 100000 ||
    envelope.iterations > 1000000
  ) {
    return {
      ok: false,
      error: '암호화 백업 헤더 검증에 실패했습니다. 손상되었거나 지원하지 않는 파일입니다.',
    };
  }

  try {
    const salt = base64ToBytes(envelope.salt);
    const iv = base64ToBytes(envelope.iv);
    const ciphertext = base64ToBytes(envelope.ciphertext);

    const key = await deriveAesGcmKey(password, salt, envelope.iterations, [
      'decrypt',
    ]);

    const decryptedBuffer = await window.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      ciphertext as BufferSource
    );

    const decodedText = new TextDecoder().decode(decryptedBuffer);
    const parsed = JSON.parse(decodedText) as Partial<WorkspaceBackupData> & {
      exportedAt?: string;
    };

    if (
      !parsed ||
      !parsed.config ||
      typeof parsed.config !== 'object' ||
      !Array.isArray(parsed.homerooms) ||
      parsed.homerooms.length < 2 ||
      !Array.isArray(parsed.students)
    ) {
      return {
        ok: false,
        error: '복호화된 데이터 구조가 올바르지 않습니다.',
      };
    }

    return {
      ok: true,
      data: {
        config: parsed.config,
        homerooms: parsed.homerooms,
        students: parsed.students,
      },
      exportedAt: parsed.exportedAt || envelope.metadata?.exportedAt || '',
    };
  } catch {
    return {
      ok: false,
      error:
        '메인 관리자 비밀번호가 일치하지 않거나 파일이 변조되어 복호화가 차단되었습니다. 비밀번호를 다시 확인해 주세요.',
    };
  }
}

/**
 * Masks Korean/English student real names for privacy on shared screens.
 * Examples: "김철수" -> "김*수", "김수" -> "김*", "남궁민수" -> "남**수"
 */
export function maskStudentName(name: string, enabled: boolean): string {
  if (!enabled) return name;
  const trimmed = name.trim();
  if (!trimmed) return name;
  const chars = Array.from(trimmed);
  if (chars.length === 1) return '*';
  if (chars.length === 2) return `${chars[0]}*`;
  return `${chars[0]}${'*'.repeat(chars.length - 2)}${chars[chars.length - 1]}`;
}

/**
 * Masks any occurrence of student names inside alert/conflict strings when masking is enabled.
 */
export function maskStudentNamesInText(
  text: string,
  studentNames: string[],
  enabled: boolean
): string {
  if (!enabled || !text || studentNames.length === 0) return text;
  const uniqueSorted = [...new Set(studentNames.filter((n) => n.trim().length >= 2))].sort(
    (a, b) => b.length - a.length
  );
  let output = text;
  for (const name of uniqueSorted) {
    if (output.includes(name)) {
      output = output.split(name).join(maskStudentName(name, true));
    }
  }
  return output;
}
