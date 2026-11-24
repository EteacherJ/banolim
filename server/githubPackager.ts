import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

export type PackageCategory = 'config' | 'frontend' | 'server' | 'docs';

export interface PackagedFileMeta {
  path: string;
  size: number;
  category: PackageCategory;
}

export interface GitHubPackageManifest {
  archiveFileName: string;
  rootFolderName: string;
  totalFiles: number;
  totalRawBytes: number;
  generatedAt: string;
  securityChecks: {
    envExcluded: boolean;
    noSecretsDetected: boolean;
    vercelReady: boolean;
    ciReady: boolean;
  };
  files: PackagedFileMeta[];
}

export interface GitHubPackageResult {
  zipBuffer: Buffer;
  manifest: GitHubPackageManifest;
}

const ARCHIVE_FILE_NAME = 'smart-class-assignment-github.zip';
const ROOT_FOLDER_NAME = 'smart-class-assignment';

const ALLOWED_ROOT_FILES = [
  'package.json',
  'tsconfig.json',
  'vite.config.ts',
  'index.html',
  'vercel.json',
  'server.ts',
  'README.md',
  'LICENSE',
  '.gitignore',
  '.env.example',
] as const;

const ALLOWED_ROOT_DIRS = ['src', 'server', 'api', '.github', 'public'] as const;

const EXCLUDED_DIR_NAMES = new Set([
  'node_modules',
  'dist',
  'build',
  'coverage',
  '.git',
  '.vercel',
  '.aistudio',
  'aistudio',
]);

const BLOCKED_EXTENSIONS = new Set([
  '.pem',
  '.key',
  '.p12',
  '.pfx',
  '.zip',
  '.log',
]);

const SECRET_PATTERNS: RegExp[] = [
  new RegExp('AIza' + '[0-9A-Za-z\\-_]{25,}'),
  new RegExp('sk-' + '[A-Za-z0-9]{20,}'),
  new RegExp('ghp_' + '[A-Za-z0-9]{20,}'),
  new RegExp('github_pat_' + '[A-Za-z0-9_]{20,}'),
  new RegExp('-----BEGIN [A-Z ]*PRIVATE' + ' KEY-----'),
];

const TEXT_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.json',
  '.html',
  '.css',
  '.md',
  '.yml',
  '.yaml',
  '.svg',
  '.txt',
  '.example',
]);

function isBlockedFileName(fileName: string): boolean {
  if (fileName === '.env.example') return false;
  if (fileName === '.env' || fileName.startsWith('.env.')) return true;
  if (fileName === '.DS_Store' || fileName === 'Thumbs.db') return true;
  if (fileName === 'metadata.json' || fileName === 'bun.lock' || fileName === 'bun.lockb') {
    return true;
  }
  const ext = path.extname(fileName).toLowerCase();
  return BLOCKED_EXTENSIONS.has(ext);
}

function classifyCategory(relPath: string): PackageCategory {
  if (relPath.startsWith('src/') || relPath === 'index.html' || relPath.startsWith('public/')) {
    return 'frontend';
  }
  if (relPath.startsWith('server/') || relPath.startsWith('api/') || relPath === 'server.ts') {
    return 'server';
  }
  if (
    relPath === 'README.md' ||
    relPath === 'LICENSE' ||
    relPath.startsWith('.github/')
  ) {
    return 'docs';
  }
  return 'config';
}

function assertNoSecretLeak(relPath: string, content: Buffer): void {
  const baseName = path.basename(relPath);
  const ext = path.extname(baseName).toLowerCase();
  const shouldScan =
    TEXT_EXTENSIONS.has(ext) ||
    baseName === '.gitignore' ||
    baseName === '.env.example' ||
    baseName === 'LICENSE';

  if (!shouldScan) return;

  const text = content.toString('utf8');
  for (const pattern of SECRET_PATTERNS) {
    if (pattern.test(text)) {
      throw new Error(
        `보안 검사 실패: ${relPath} 파일에서 민감한 키 패턴이 감지되어 패키징을 중단했습니다.`
      );
    }
  }
}

interface CollectedFile {
  relPath: string;
  data: Buffer;
  mtime: Date;
  category: PackageCategory;
}

function collectAllowedFiles(rootDir: string): CollectedFile[] {
  const resolvedRoot = path.resolve(rootDir);
  const rootPrefix = resolvedRoot.endsWith(path.sep)
    ? resolvedRoot
    : `${resolvedRoot}${path.sep}`;
  const collected: CollectedFile[] = [];

  const tryAddFile = (absCandidate: string) => {
    const resolved = path.resolve(absCandidate);
    if (!resolved.startsWith(rootPrefix)) {
      return;
    }
    if (!fs.existsSync(resolved)) {
      return;
    }
    const stat = fs.lstatSync(resolved);
    if (stat.isSymbolicLink() || !stat.isFile()) {
      return;
    }
    const baseName = path.basename(resolved);
    if (isBlockedFileName(baseName)) {
      return;
    }

    const relPath = path.relative(resolvedRoot, resolved).split(path.sep).join('/');
    const data = fs.readFileSync(resolved);
    assertNoSecretLeak(relPath, data);

    collected.push({
      relPath,
      data,
      mtime: stat.mtime,
      category: classifyCategory(relPath),
    });
  };

  const walkDir = (absDir: string) => {
    const resolvedDir = path.resolve(absDir);
    if (!resolvedDir.startsWith(rootPrefix)) {
      return;
    }
    if (!fs.existsSync(resolvedDir)) {
      return;
    }
    const dirStat = fs.lstatSync(resolvedDir);
    if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) {
      return;
    }

    const entries = fs.readdirSync(resolvedDir).sort((a, b) => a.localeCompare(b));
    for (const entry of entries) {
      const fullPath = path.resolve(resolvedDir, entry);
      if (!fullPath.startsWith(rootPrefix)) {
        continue;
      }
      const stat = fs.lstatSync(fullPath);
      if (stat.isSymbolicLink()) {
        continue;
      }
      if (stat.isDirectory()) {
        if (EXCLUDED_DIR_NAMES.has(entry)) {
          continue;
        }
        walkDir(fullPath);
      } else if (stat.isFile()) {
        tryAddFile(fullPath);
      }
    }
  };

  for (const fileName of ALLOWED_ROOT_FILES) {
    tryAddFile(path.join(resolvedRoot, fileName));
  }

  for (const dirName of ALLOWED_ROOT_DIRS) {
    walkDir(path.join(resolvedRoot, dirName));
  }

  collected.sort((a, b) => a.relPath.localeCompare(b.relPath));
  return collected;
}

// Standard CRC-32 lookup table (IEEE 802.3)
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function computeCrc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    crc = CRC32_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function toDosTimeDate(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.min(2107, Math.max(1980, date.getFullYear()));
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = Math.floor(date.getSeconds() / 2);

  const dosTime = (hours << 11) | (minutes << 5) | seconds;
  const dosDate = ((year - 1980) << 9) | (month << 5) | day;
  return { dosTime, dosDate };
}

function buildZipBuffer(entries: Array<{ name: string; data: Buffer; mtime: Date }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const crc = computeCrc32(entry.data);
    const compressed = zlib.deflateRawSync(entry.data, { level: 6 });
    const useDeflate = compressed.length < entry.data.length;
    const payload = useDeflate ? compressed : entry.data;
    const method = useDeflate ? 8 : 0; // 8 = DEFLATE, 0 = STORE
    const { dosTime, dosDate } = toDosTimeDate(entry.mtime);
    const utf8Flag = 0x0800; // Bit 11: UTF-8 filename encoding

    // Local file header (30 bytes + filename)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0); // Local file header signature
    localHeader.writeUInt16LE(20, 4);         // Version needed to extract (2.0)
    localHeader.writeUInt16LE(utf8Flag, 6);   // General purpose bit flag
    localHeader.writeUInt16LE(method, 8);     // Compression method
    localHeader.writeUInt16LE(dosTime, 10);   // Last mod file time
    localHeader.writeUInt16LE(dosDate, 12);   // Last mod file date
    localHeader.writeUInt32LE(crc, 14);       // CRC-32
    localHeader.writeUInt32LE(payload.length, 18);    // Compressed size
    localHeader.writeUInt32LE(entry.data.length, 22); // Uncompressed size
    localHeader.writeUInt16LE(nameBuf.length, 26);    // File name length
    localHeader.writeUInt16LE(0, 28);                 // Extra field length

    localParts.push(localHeader, nameBuf, payload);

    // Central directory header (46 bytes + filename)
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0); // Central directory signature
    centralHeader.writeUInt16LE(0x0314, 4);     // Version made by (Unix, 2.0)
    centralHeader.writeUInt16LE(20, 6);         // Version needed to extract
    centralHeader.writeUInt16LE(utf8Flag, 8);   // General purpose bit flag
    centralHeader.writeUInt16LE(method, 10);    // Compression method
    centralHeader.writeUInt16LE(dosTime, 12);   // Last mod file time
    centralHeader.writeUInt16LE(dosDate, 14);   // Last mod file date
    centralHeader.writeUInt32LE(crc, 16);       // CRC-32
    centralHeader.writeUInt32LE(payload.length, 20);    // Compressed size
    centralHeader.writeUInt32LE(entry.data.length, 24); // Uncompressed size
    centralHeader.writeUInt16LE(nameBuf.length, 28);    // File name length
    centralHeader.writeUInt16LE(0, 30);                 // Extra field length
    centralHeader.writeUInt16LE(0, 32);                 // File comment length
    centralHeader.writeUInt16LE(0, 34);                 // Disk number start
    centralHeader.writeUInt16LE(0, 36);                 // Internal file attributes
    centralHeader.writeUInt32LE((0o100644 << 16) >>> 0, 38); // External file attributes (rw-r--r--)
    centralHeader.writeUInt32LE(offset, 42);            // Relative offset of local header

    centralParts.push(centralHeader, nameBuf);

    offset += localHeader.length + nameBuf.length + payload.length;
  }

  const centralDirBuffer = Buffer.concat(centralParts);

  // End of central directory record (22 bytes)
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); // EOCD signature
  eocd.writeUInt16LE(0, 4);          // Number of this disk
  eocd.writeUInt16LE(0, 6);          // Disk where central directory starts
  eocd.writeUInt16LE(entries.length, 8);       // Entries on this disk
  eocd.writeUInt16LE(entries.length, 10);      // Total entries
  eocd.writeUInt32LE(centralDirBuffer.length, 12); // Size of central directory
  eocd.writeUInt32LE(offset, 16);              // Offset of start of central directory
  eocd.writeUInt16LE(0, 20);                   // Comment length

  return Buffer.concat([...localParts, centralDirBuffer, eocd]);
}

export function buildGitHubPackage(rootDir: string): GitHubPackageResult {
  const files = collectAllowedFiles(rootDir);

  const zipEntries = files.map((f) => ({
    name: `${ROOT_FOLDER_NAME}/${f.relPath}`,
    data: f.data,
    mtime: f.mtime,
  }));

  const zipBuffer = buildZipBuffer(zipEntries);
  const totalRawBytes = files.reduce((sum, f) => sum + f.data.length, 0);
  const relSet = new Set(files.map((f) => f.relPath));

  const manifest: GitHubPackageManifest = {
    archiveFileName: ARCHIVE_FILE_NAME,
    rootFolderName: ROOT_FOLDER_NAME,
    totalFiles: files.length,
    totalRawBytes,
    generatedAt: new Date().toISOString(),
    securityChecks: {
      envExcluded: !files.some((f) => {
        const base = path.basename(f.relPath);
        return base === '.env' || (base.startsWith('.env.') && base !== '.env.example');
      }),
      noSecretsDetected: true,
      vercelReady: relSet.has('vercel.json') && relSet.has('api/analyze-plan.ts'),
      ciReady: relSet.has('.github/workflows/ci.yml'),
    },
    files: files.map((f) => ({
      path: f.relPath,
      size: f.data.length,
      category: f.category,
    })),
  };

  return { zipBuffer, manifest };
}
