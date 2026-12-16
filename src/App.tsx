import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Clock } from 'lucide-react';
import { Header } from './components/Header';
import { SetupView } from './components/SetupView';
import { LoginView } from './components/LoginView';
import { EvaluationView } from './components/EvaluationView';
import {
  GradeBoardView,
  MoveSyncStrategy,
  UndoHistoryItem,
} from './components/GradeBoardView';
import { LockScreen } from './components/LockScreen';
import { FinalizeAssignmentModal } from './components/FinalizeAssignmentModal';
import { RestoreBackupModal } from './components/RestoreBackupModal';
import { createInitialSeedData } from './data/seedData';
import {
  AssignmentPlanRules,
  AutoLockMinutes,
  Gender,
  HomeroomClass,
  NeisSchoolInfo,
  RelationType,
  SchoolConfig,
  ScoreAdjustmentMeta,
  Student,
  UserRole,
  ViewKey,
} from './types/classAssignment';
import {
  calculateCompositeScore,
  computeCalibratedScoresForTargetClass,
  computeNewClassStats,
  DEFAULT_PLAN_RULES,
  findBestSwapPartner,
  generateAuthCode,
  getClassDisplayName,
  rankHomeroomStudents,
  runBalancedAssignment,
  validateAssignments,
} from './utils/assignmentEngine';
import { exportAssignmentToExcel } from './utils/excelExport';
import { WorkspaceBackupData } from './utils/cryptoBackup';
import {
  emptyVault,
  loadVault,
  saveVault,
  storageKeyForSchool,
  takeLegacyPlaintextStates,
  wipeAllBrowserData,
  type VaultData,
} from './utils/localVault';
import { CopyrightNotice } from './components/TigerT';
import { IntroSplash, shouldShowIntro } from './components/IntroSplash';
import { TeacherLockOverlay } from './components/TeacherLockOverlay';
import { isUsingDefaultAdminPassword } from './utils/lockAuth';
import { clearTeacherSession, loadTeacherSession, saveTeacherSession } from './utils/teacherSession';
import { rememberRecentRoom, takeAdminHandoff } from './utils/recentRooms';
import { RoomAdminAuthModal, type RoomAdminAuthMode } from './components/RoomAdminAuthModal';

interface PersistedState {
  config: SchoolConfig;
  homerooms: HomeroomClass[];
  students: Student[];
  expiresAt?: number | null;
}

interface UndoStudentSnapshot {
  assignedClassNumber: number | null;
  learning: number;
  behavior: number;
  social: number;
  note: string;
  scoreAdjustment: ScoreAdjustmentMeta | null;
}

interface UndoStepEntry {
  id: string;
  label: string;
  timestamp: string;
  snapshot: Record<string, UndoStudentSnapshot>;
}

const MAX_UNDO_HISTORY = 30;

function createStudentSnapshot(
  studentList: Student[]
): Record<string, UndoStudentSnapshot> {
  const snapshot: Record<string, UndoStudentSnapshot> = {};
  studentList.forEach((s) => {
    snapshot[s.id] = {
      assignedClassNumber: s.assignedClassNumber,
      learning: s.learning,
      behavior: s.behavior,
      social: s.social,
      note: s.note,
      scoreAdjustment: s.scoreAdjustment ?? null,
    };
  });
  return snapshot;
}

function applyStudentSnapshot(
  studentList: Student[],
  snapshot: Record<string, UndoStudentSnapshot>
): Student[] {
  return studentList.map((s) => {
    const snap = snapshot[s.id];
    if (!snap) return s;
    return {
      ...s,
      assignedClassNumber: snap.assignedClassNumber,
      learning: snap.learning,
      behavior: snap.behavior,
      social: snap.social,
      note: snap.note,
      scoreAdjustment: snap.scoreAdjustment,
    };
  });
}

function formatHistoryTimestamp(): string {
  return new Date().toLocaleTimeString('ko-KR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

function syncAssignmentsPreservingManual(
  students: Student[],
  classCount: number,
  weights: SchoolConfig['weights'],
  planRules: AssignmentPlanRules
): Student[] {
  if (students.length === 0) return students;
  const manualOverrides = new Map<string, number>();
  for (const s of students) {
    if (
      s.scoreAdjustment &&
      s.assignedClassNumber &&
      s.assignedClassNumber >= 1 &&
      s.assignedClassNumber <= classCount
    ) {
      manualOverrides.set(s.id, s.assignedClassNumber);
    }
  }
  const reassigned = runBalancedAssignment(
    students,
    classCount,
    weights,
    planRules
  );
  if (manualOverrides.size === 0) return reassigned;
  return reassigned.map((s) => {
    const manualCls = manualOverrides.get(s.id);
    return manualCls !== undefined ? { ...s, assignedClassNumber: manualCls } : s;
  });
}

function normalizeLoadedState(parsed: PersistedState): PersistedState {
  const planRules: AssignmentPlanRules = {
    ...DEFAULT_PLAN_RULES,
    ...(parsed.config.planRules ?? {}),
  };
  const validAdmin =
    parsed.config.mainAdminHomeroomId &&
    parsed.homerooms.some((h) => h.id === parsed.config.mainAdminHomeroomId)
      ? parsed.config.mainAdminHomeroomId
      : parsed.homerooms[0]?.id ?? null;

  const rawStudents: Student[] = parsed.students.map((s) => ({
    ...s,
    academicTraits: {
      basicLearning: s.academicTraits?.basicLearning ?? false,
      dyslexia: s.academicTraits?.dyslexia ?? false,
      underachiever: s.academicTraits?.underachiever ?? false,
    },
    transferPlanned: Boolean(s.transferPlanned),
    scoreAdjustment: s.scoreAdjustment ?? null,
  }));

  const rawAutoLock = parsed.config.autoLockMinutes;
  const autoLockMinutes: AutoLockMinutes =
    rawAutoLock === 5 || rawAutoLock === 10 || rawAutoLock === 20 ? rawAutoLock : 10;

  const normalizedConfig: SchoolConfig = {
    ...parsed.config,
    schoolCode: parsed.config.schoolCode ?? '',
    eduOfficeCode: parsed.config.eduOfficeCode ?? '',
    eduOfficeName: parsed.config.eduOfficeName ?? '',
    schoolRoadAddress: parsed.config.schoolRoadAddress ?? '',
    schoolVerified: Boolean(
      parsed.config.schoolVerified &&
        parsed.config.schoolCode &&
        /^[A-Za-z0-9]{5,15}$/.test(parsed.config.schoolCode)
    ),
    currentClassCount:
      parsed.config.currentClassCount ??
      parsed.homerooms.length ??
      parsed.config.classCount,
    mainAdminHomeroomId: validAdmin,
    autoLockMinutes,
    planRules,
  };

  // Re-sync assignments with the latest rotation-first engine while preserving any manual Step 4 edits
  const students = syncAssignmentsPreservingManual(
    rawStudents,
    normalizedConfig.classCount,
    normalizedConfig.weights,
    normalizedConfig.planRules
  );

  return {
    config: normalizedConfig,
    homerooms: parsed.homerooms,
    students,
    expiresAt: typeof parsed.expiresAt === 'number' ? parsed.expiresAt : null,
  };
}

function readVaultSchoolState(
  vault: VaultData | null,
  storageKey: string
): (PersistedState & { roomId?: string | null }) | null {
  const parsed = vault?.schools[storageKey];
  if (!parsed) return null;
  if (typeof parsed.expiresAt === 'number' && Date.now() >= parsed.expiresAt) return null;
  if (
    parsed.config &&
    Array.isArray(parsed.homerooms) &&
    parsed.homerooms.length >= 2 &&
    Array.isArray(parsed.students)
  ) {
    try {
      return { ...normalizeLoadedState(parsed), roomId: parsed.roomId ?? null };
    } catch {
      return null;
    }
  }
  return null;
}

// 잠금 해제 전에는 어떤 저장 데이터도 읽지 않음 (샘플 데이터로 시작 → 잠금 해제 후 암호화 보관함에서 복원)
function loadInitialState(): PersistedState {
  return { ...createInitialSeedData(), expiresAt: null };
}

function appendNote(existing: string, addition: string): string {
  const trimmed = existing.trim();
  if (!trimmed) return addition;
  if (trimmed.includes(addition)) return trimmed;
  return `${trimmed} / ${addition}`;
}

function renumberHomeroomStudents(
  allStudents: Student[],
  homeroomId: string,
  orderedHomeroomIds?: string[]
): Student[] {
  const classList = allStudents.filter((s) => s.homeroomId === homeroomId);
  const ordered = orderedHomeroomIds
    ? orderedHomeroomIds
        .map((id) => classList.find((s) => s.id === id))
        .filter((s): s is Student => Boolean(s))
    : [...classList].sort((a, b) => a.number - b.number);

  const numberMap = new Map<string, number>();
  ordered.forEach((s, idx) => {
    numberMap.set(s.id, idx + 1);
  });

  return allStudents.map((s) => {
    if (s.homeroomId !== homeroomId) return s;
    const nextNum = numberMap.get(s.id);
    return nextNum !== undefined ? { ...s, number: nextNum } : s;
  });
}

function parseInitialUrlParams(): {
  urlRoomId: string | null;
  isTeacherInviteLink: boolean;
  isAdminLink: boolean;
} {
  try {
    const params = new URLSearchParams(window.location.search);
    const rawRoom = params.get('room')?.trim() || '';
    const validRoom = /^[A-Za-z0-9_-]{8,48}$/.test(rawRoom) ? rawRoom : null;
    const role = params.get('role');
    const isAdminLink = role === 'admin' && Boolean(validRoom);
    const isTeacher = !isAdminLink && (role === 'teacher' || Boolean(validRoom));
    return { urlRoomId: validRoom, isTeacherInviteLink: isTeacher, isAdminLink };
  } catch {
    return { urlRoomId: null, isTeacherInviteLink: false, isAdminLink: false };
  }
}

function formatClockTime(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toTimeString().slice(0, 8);
  } catch {
    return '';
  }
}

export default function App() {
  const [showIntro, setShowIntro] = useState<boolean>(() => shouldShowIntro());
  const [urlBoot] = useState(() => parseInitialUrlParams());
  const [initial] = useState<PersistedState>(() => loadInitialState());

  const [config, setConfig] = useState<SchoolConfig>(initial.config);
  const [homerooms, setHomerooms] = useState<HomeroomClass[]>(initial.homerooms);
  const [students, setStudents] = useState<Student[]>(initial.students);

  // Role & Lock Screen state (Item 2, 3, 4, 5)
  const [baseRole] = useState<UserRole>(urlBoot.isTeacherInviteLink ? 'teacher' : 'admin');
  const [isTeacherPreview, setIsTeacherPreview] = useState(false);
  const isMainAdminUser = baseRole === 'admin' && !isTeacherPreview;

  // Main Admin starts in locked state on first launch (initial password: 0000)
  // 관리자 전용 링크로 이 PC에 처음 접속한 경우: 이 PC에 저장하지 않고 서버 자료로만 작업
  const [serverOnlyAdmin] = useState<boolean>(
    () => urlBoot.isAdminLink && isUsingDefaultAdminPassword()
  );
  const [isLocked, setIsLocked] = useState<boolean>(
    !urlBoot.isTeacherInviteLink && !serverOnlyAdmin
  );
  const [teacherLocked, setTeacherLocked] = useState(false);
  const [lockReason, setLockReason] = useState<'initial' | 'timeout' | 'manual'>('initial');

  const [authenticatedHomeroomId, setAuthenticatedHomeroomId] = useState<string | null>(null);
  const [activeView, setActiveView] = useState<ViewKey>(
    urlBoot.isTeacherInviteLink ? 'login' : 'setup'
  );
  const [prefillLoginClassId, setPrefillLoginClassId] = useState<string | null>(null);
  const [activeHomeroomId, setActiveHomeroomId] = useState<string>(
    initial.homerooms[0]?.id || 'class-1'
  );

  // Collaborative workspace room state (Bearer token strictly kept in React memory)
  const [roomId, setRoomId] = useState<string | null>(
    urlBoot.isTeacherInviteLink ? urlBoot.urlRoomId : null
  );
  const [roomToken, setRoomToken] = useState<string | null>(null);
  // 짧은 방 코드 (서버가 알려 준 값, 방 id와 짝으로 보관해 다른 방으로 바뀌면 자동으로 무시)
  const [roomCodePair, setRoomCodePair] = useState<{ roomId: string; code: string } | null>(null);
  const roomCode = roomCodePair && roomCodePair.roomId === roomId ? roomCodePair.code : null;
  const learnRoomCode = useCallback((rid: string | null | undefined, code: unknown) => {
    if (rid && typeof code === 'string' && code) setRoomCodePair({ roomId: rid, code });
  }, []);
  const [authLockAlert, setAuthLockAlert] = useState(false);
  const roomTokenRef = useRef<string | null>(null);
  useEffect(() => {
    roomTokenRef.current = roomToken;
  }, [roomToken]);
  const lockServerOnlyAdminRef = useRef<(() => void) | null>(null);
  const [isCreatingRoom, setIsCreatingRoom] = useState(false);
  const [isSyncingRoom, setIsSyncingRoom] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const roomVersionRef = useRef<number>(0);
  const skipNextPushRef = useRef<boolean>(false);
  const isPushingRef = useRef<boolean>(false);
  const lastActivityRef = useRef<number>(Date.now());

  // Undo / Redo step history for Grade Board moves/swaps/re-runs (restores both class & synchronized scores)
  const [assignmentHistory, setAssignmentHistory] = useState<UndoStepEntry[]>([]);
  const [redoHistory, setRedoHistory] = useState<UndoStepEntry[]>([]);
  const studentsRef = useRef<Student[]>(students);
  studentsRef.current = students;
  const assignmentHistoryRef = useRef<UndoStepEntry[]>(assignmentHistory);
  assignmentHistoryRef.current = assignmentHistory;
  const redoHistoryRef = useRef<UndoStepEntry[]>(redoHistory);
  redoHistoryRef.current = redoHistory;

  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [maskStudentNames, setMaskStudentNames] = useState(false);
  const [showFinalizeModal, setShowFinalizeModal] = useState(false);
  const [showRestoreBackupModal, setShowRestoreBackupModal] = useState(false);
  const [temporaryRetentionUntil, setTemporaryRetentionUntil] = useState<number | null>(
    initial.expiresAt ?? null
  );
  const skipNextLocalSaveRef = useRef<boolean>(false);

  const notify = useCallback((message: string) => {
    setToastMessage(message);
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  // ---------------------------------------------------------------------------
  // 메인 관리자 브라우저 저장: 잠금 비밀번호로 암호화한 보관함(localVault)에만 저장
  // ---------------------------------------------------------------------------
  const vaultKeyRef = useRef<CryptoKey | null>(null);
  const vaultDataRef = useRef<VaultData | null>(null);
  const [vaultReady, setVaultReady] = useState(false);
  const vaultSaveTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (baseRole === 'teacher' || !vaultReady) return;
    if (skipNextLocalSaveRef.current) {
      skipNextLocalSaveRef.current = false;
      return;
    }
    const key = vaultKeyRef.current;
    if (!key) return;
    const storageKey = storageKeyForSchool(config.schoolVerified ? config.schoolCode : '');
    const vault = vaultDataRef.current ?? emptyVault();
    vault.schools[storageKey] = {
      config,
      homerooms,
      students,
      expiresAt: temporaryRetentionUntil,
      roomId,
    };
    vault.activeStorageKey = storageKey;
    vaultDataRef.current = vault;
    if (vaultSaveTimerRef.current) window.clearTimeout(vaultSaveTimerRef.current);
    vaultSaveTimerRef.current = window.setTimeout(() => {
      saveVault(key, vault).catch(() => {
        // 저장 공간 부족 등 – 다음 변경 때 다시 시도
      });
    }, 400);
  }, [baseRole, config, homerooms, roomId, students, temporaryRetentionUntil, vaultReady]);

  // Enforce 24-hour temporary retention auto-expiration while tab is open
  useEffect(() => {
    if (!temporaryRetentionUntil) return;
    const checkExpiry = () => {
      if (Date.now() < temporaryRetentionUntil) return;
      vaultDataRef.current = null;
      vaultKeyRef.current = null;
      setVaultReady(false);
      void wipeAllBrowserData();
      const fresh = createInitialSeedData();
      skipNextLocalSaveRef.current = true;
      setConfig(fresh.config);
      setHomerooms(fresh.homerooms);
      studentsRef.current = [];
      setStudents([]);
      setRoomId(null);
      setRoomToken(null);
      setLastSyncedAt(null);
      setTemporaryRetentionUntil(null);
      setActiveView('login');
      notify('24시간 임시 보관 기한이 만료되어 모든 학생 데이터가 자동 파기되었습니다.');
    };
    const timer = window.setInterval(checkExpiry, 30000);
    return () => window.clearInterval(timer);
  }, [notify, temporaryRetentionUntil]);

  // Fetch room metadata when joining via invite link (?room=...)
  useEffect(() => {
    if (!urlBoot.urlRoomId || !urlBoot.isTeacherInviteLink) return;
    let cancelled = false;
    const fetchInitialRoom = async () => {
      // 로그인 유지: 이 탭(또는 '로그인 유지'를 선택한 PC)에 남은 담임 세션으로 바로 입장
      const saved = loadTeacherSession(urlBoot.urlRoomId!);
      if (saved) {
        try {
          const res = await fetch(
            `/api/workspace?roomId=${encodeURIComponent(urlBoot.urlRoomId!)}`,
            { cache: 'no-store', headers: { Authorization: `Bearer ${saved.token}` } }
          );
          const data = res.ok ? await res.json() : null;
          if (!cancelled && data && data.role === 'teacher' && data.workspace) {
            learnRoomCode(urlBoot.urlRoomId, data.roomCode);
            skipNextPushRef.current = true;
            roomVersionRef.current = data.version;
            setRoomToken(saved.token);
            setAuthenticatedHomeroomId(data.authenticatedHomeroomId);
            setActiveHomeroomId(data.authenticatedHomeroomId);
            setConfig(data.workspace.config);
            setHomerooms(data.workspace.homerooms);
            setStudents(
              syncAssignmentsPreservingManual(
                data.workspace.students,
                data.workspace.config.classCount,
                data.workspace.config.weights,
                data.workspace.config.planRules
              )
            );
            setLastSyncedAt(formatClockTime(data.updatedAt));
            setActiveView('eval');
            lastActivityRef.current = Date.now();
            notify('로그인이 유지되어 이전 작업 화면으로 바로 이어집니다.');
            return;
          }
          clearTeacherSession();
        } catch {
          // 네트워크 오류: 아래 일반 접속으로 진행
        }
      }
      try {
        const res = await fetch(
          `/api/workspace?roomId=${encodeURIComponent(urlBoot.urlRoomId!)}`,
          { cache: 'no-store' }
        );
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          if (!cancelled) {
            notify(
              typeof data?.error === 'string'
                ? data.error
                : '공동작업 링크를 불러올 수 없습니다.'
            );
          }
          return;
        }
        const data = (await res.json()) as {
          version: number;
          updatedAt: string;
          workspace: PersistedState;
        };
        if (!cancelled && data.workspace) {
          skipNextPushRef.current = true;
          roomVersionRef.current = data.version;
          setConfig(data.workspace.config);
          setHomerooms(data.workspace.homerooms);
          setStudents(data.workspace.students);
          setLastSyncedAt(formatClockTime(data.updatedAt));
        }
      } catch {
        if (!cancelled) {
          notify('공동작업 서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.');
        }
      }
    };
    fetchInitialRoom();
    return () => {
      cancelled = true;
    };
  }, [learnRoomCode, notify, urlBoot.isTeacherInviteLink, urlBoot.urlRoomId]);

  // Auto-lock inactivity timer (5 / 10 / 20 minutes - Item 5)
  useEffect(() => {
    const recordActivity = () => {
      lastActivityRef.current = Date.now();
    };
    const events: Array<keyof WindowEventMap> = [
      'mousemove',
      'mousedown',
      'keydown',
      'touchstart',
      'scroll',
      'click',
    ];
    events.forEach((ev) => window.addEventListener(ev, recordActivity, { passive: true }));

    const timer = window.setInterval(() => {
      const limitMs = (config.autoLockMinutes ?? 10) * 60 * 1000;
      if (Date.now() - lastActivityRef.current < limitMs) return;

      if (baseRole === 'admin' && serverOnlyAdmin) {
        if (roomTokenRef.current) {
          lockServerOnlyAdminRef.current?.();
          lastActivityRef.current = Date.now();
        }
      } else if (baseRole === 'admin') {
        if (!isLocked) {
          setIsTeacherPreview(false);
          setIsLocked(true);
          setLockReason('timeout');
        }
      } else if (authenticatedHomeroomId && !teacherLocked) {
        // 로그인은 유지하고 화면만 잠금 → 자기 반 6자리 번호로 바로 해제
        setTeacherLocked(true);
        lastActivityRef.current = Date.now();
      }
    }, 1000);

    return () => {
      events.forEach((ev) => window.removeEventListener(ev, recordActivity));
      window.clearInterval(timer);
    };
  }, [authenticatedHomeroomId, baseRole, config.autoLockMinutes, isLocked, notify, serverOnlyAdmin, teacherLocked]);

  const roomInviteUrl = useMemo(() => {
    if (!roomId || typeof window === 'undefined') return null;
    return `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(
      roomId
    )}&role=teacher`;
  }, [roomId]);

  const roomAdminUrl = useMemo(() => {
    if (!roomId || typeof window === 'undefined') return null;
    return `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(
      roomId
    )}&role=admin`;
  }, [roomId]);

  // 담임 로그아웃 (로그인 유지 정보까지 삭제)
  const handleTeacherLogout = useCallback(() => {
    clearTeacherSession();
    setTeacherLocked(false);
    setRoomToken(null);
    setAuthenticatedHomeroomId(null);
    setStudents([]);
    setActiveView('login');
    notify('로그아웃되었습니다. 이 PC에 남은 로그인 정보도 삭제했습니다.');
  }, [notify]);

  // 세션 만료(12시간/8시간) 또는 인증번호 재발급 시 처리
  const handleSessionExpired = useCallback(() => {
    setRoomToken(null);
    if (baseRole === 'teacher') {
      clearTeacherSession();
      setTeacherLocked(false);
      setAuthenticatedHomeroomId(null);
      setStudents([]);
      setActiveView('login');
      notify('로그인 세션이 만료되었거나 인증번호가 재발급되었습니다. 6자리 인증번호로 다시 로그인해 주세요.');
    } else {
      notify('관리자 세션이 만료되었습니다. [1. 학교·담임 설정]에서 관리자 비밀번호로 방을 다시 연결해 주세요.');
    }
  }, [baseRole, notify]);

  // Pull latest workspace updates from shared room
  const pullRoomUpdates = useCallback(
    async (silent = true) => {
      if (!roomId || !roomToken || isPushingRef.current) return;
      if (!silent) setIsSyncingRoom(true);
      try {
        const res = await fetch(
          `/api/workspace?roomId=${encodeURIComponent(roomId)}`,
          {
            method: 'GET',
            cache: 'no-store',
            headers: {
              Authorization: `Bearer ${roomToken}`,
            },
          }
        );
        if (res.status === 401 || res.status === 403) {
          handleSessionExpired();
          return;
        }
        if (res.status === 404) {
          setRoomToken(null);
          notify('공동작업 방이 삭제되었거나 만료되었습니다.');
          return;
        }
        if (!res.ok) return;
        const data = (await res.json()) as {
          version: number;
          updatedAt: string;
          workspace: PersistedState;
          authLock?: { hardLocked: boolean };
          roomCode?: string;
        };
        learnRoomCode(roomId, data.roomCode);
        if (data.authLock) setAuthLockAlert(Boolean(data.authLock.hardLocked));
        if (data.version > roomVersionRef.current && data.workspace) {
          skipNextPushRef.current = true;
          roomVersionRef.current = data.version;
          setConfig(data.workspace.config);
          setHomerooms(data.workspace.homerooms);
          setStudents(
            syncAssignmentsPreservingManual(
              data.workspace.students,
              data.workspace.config.classCount,
              data.workspace.config.weights,
              data.workspace.config.planRules
            )
          );
          setLastSyncedAt(formatClockTime(data.updatedAt));
          if (!silent) {
            notify('다른 담임교사의 최신 입력 내용을 동기화했습니다.');
          }
        } else if (!silent) {
          setLastSyncedAt(formatClockTime(data.updatedAt));
          notify('현재 최신 상태입니다.');
        }
      } catch {
        if (!silent) {
          notify('동기화 중 네트워크 오류가 발생했습니다.');
        }
      } finally {
        if (!silent) setIsSyncingRoom(false);
      }
    },
    [handleSessionExpired, learnRoomCode, notify, roomId, roomToken]
  );

  // ① 이 PC의 '최근 연 방' 목록에 기록 (학교·학년·반 이름과 방 코드만, 학생 자료는 저장 안 함)
  const recentClassLabel = (() => {
    if (baseRole !== 'teacher') return '';
    const hr = homerooms.find((h) => h.id === authenticatedHomeroomId);
    return hr ? `${hr.classNumber}반 담임` : '';
  })();
  useEffect(() => {
    if (!roomId || !roomToken || isTeacherPreview) return;
    if (baseRole === 'teacher' && !authenticatedHomeroomId) return;
    rememberRecentRoom({
      roomId,
      role: baseRole === 'teacher' ? 'teacher' : 'admin',
      roomCode,
      schoolName: config.schoolName,
      gradeLabel: config.gradeLabel,
      classLabel: recentClassLabel,
    });
  }, [
    authenticatedHomeroomId,
    baseRole,
    config.gradeLabel,
    config.schoolName,
    isTeacherPreview,
    recentClassLabel,
    roomCode,
    roomId,
    roomToken,
  ]);

  // Periodic polling while connected to a shared room
  useEffect(() => {
    if (!roomId || !roomToken || isLocked) return;
    const interval = window.setInterval(() => {
      pullRoomUpdates(true);
    }, 4000);
    return () => window.clearInterval(interval);
  }, [isLocked, pullRoomUpdates, roomId, roomToken]);

  // Debounced auto-push to shared room when state changes
  useEffect(() => {
    if (!roomId || !roomToken || isLocked) return;
    if (skipNextPushRef.current) {
      skipNextPushRef.current = false;
      return;
    }

    const timeout = window.setTimeout(async () => {
      isPushingRef.current = true;
      try {
        const body =
          baseRole === 'admin'
            ? { baseVersion: roomVersionRef.current, config, homerooms, students }
            : authenticatedHomeroomId
            ? {
                homeroomId: authenticatedHomeroomId,
                homeroomStudents: students.filter(
                  (s) => s.homeroomId === authenticatedHomeroomId
                ),
                homeroomStatus:
                  homerooms.find((h) => h.id === authenticatedHomeroomId)?.status ??
                  'in_progress',
                submittedAt: homerooms.find((h) => h.id === authenticatedHomeroomId)
                  ?.submittedAt,
              }
            : null;

        if (!body) return;

        const res = await fetch(
          `/api/workspace?roomId=${encodeURIComponent(roomId)}`,
          {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${roomToken}`,
            },
            body: JSON.stringify(body),
          }
        );
        if (res.status === 401 || res.status === 403) {
          handleSessionExpired();
          return;
        }
        if (res.ok) {
          const data = (await res.json()) as {
            version: number;
            updatedAt: string;
            mergedFromOthers?: boolean;
            workspace?: PersistedState;
          };
          roomVersionRef.current = data.version;
          setLastSyncedAt(formatClockTime(data.updatedAt));
          if (data.mergedFromOthers && data.workspace && baseRole === 'admin') {
            // 그 사이 담임이 저장한 반은 담임 입력이 우선 → 최신 상태로 화면 갱신
            skipNextPushRef.current = true;
            setHomerooms(data.workspace.homerooms);
            setStudents(
              syncAssignmentsPreservingManual(
                data.workspace.students,
                data.workspace.config.classCount,
                data.workspace.config.weights,
                data.workspace.config.planRules
              )
            );
            notify('다른 담임교사가 방금 저장한 반은 담임 입력 내용을 우선 반영했습니다.');
          }
        }
      } catch {
        // Ignore transient sync error; next edit or poll will recover
      } finally {
        isPushingRef.current = false;
      }
    }, 650);

    return () => window.clearTimeout(timeout);
  }, [authenticatedHomeroomId, baseRole, config, handleSessionExpired, homerooms, isLocked, notify, roomId, roomToken, students]);

  // 공동작업 방 만들기 / 다시 연결 (관리자 비밀번호)
  const [roomAuthModal, setRoomAuthModal] = useState<RoomAdminAuthMode | null>(null);
  const [roomAuthError, setRoomAuthError] = useState<string | null>(null);

  const handleCreateInviteLink = useCallback(() => {
    if (!config.schoolVerified || !config.schoolCode) {
      notify(
        '먼저 [1. 학교·담임 설정] 또는 로그인 화면에서 교육부(NEIS) 초등학교 검색·인증을 완료해 주세요.'
      );
      return;
    }
    if (roomId && !roomToken) {
      notify('기존 공동작업 방이 있습니다. 먼저 관리자 비밀번호로 다시 연결해 주세요.');
      setRoomAuthError(null);
      setRoomAuthModal('reconnect');
      return;
    }
    setRoomAuthError(null);
    setRoomAuthModal('create');
  }, [config.schoolCode, config.schoolVerified, notify, roomId, roomToken]);

  const handleOpenReconnectRoom = useCallback(() => {
    setRoomAuthError(null);
    setRoomAuthModal('reconnect');
  }, []);

  // 관리자 비밀번호를 이 PC의 암호화 보관함에 기억 → 다음 잠금 해제 때 자동 재연결
  const rememberRoomPassword = useCallback((targetRoomId: string, password: string | null) => {
    const vault = vaultDataRef.current;
    const key = vaultKeyRef.current;
    if (!vault || !key) return; // 서버 전용 모드(관리자 링크)에서는 이 PC에 저장하지 않음
    const map = { ...(vault.roomPasswords ?? {}) };
    if (password) map[targetRoomId] = password;
    else delete map[targetRoomId];
    vault.roomPasswords = map;
    saveVault(key, vault).catch(() => undefined);
  }, []);

  const submitCreateRoom = useCallback(
    async (adminPassword: string) => {
      setIsCreatingRoom(true);
      setRoomAuthError(null);
      try {
        const res = await fetch('/api/workspace', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            workspace: { config, homerooms, students },
            adminPassword,
            replaceRoomId: roomId && roomToken ? roomId : undefined,
            replaceToken: roomId && roomToken ? roomToken : undefined,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.roomId || !data.adminToken) {
          setRoomAuthError(
            typeof data?.error === 'string'
              ? data.error
              : '접속 링크 생성에 실패했습니다. 잠시 후 다시 시도해 주세요.'
          );
          return;
        }
        skipNextPushRef.current = true;
        roomVersionRef.current = data.version ?? 1;
        rememberRoomPassword(data.roomId, adminPassword);
        learnRoomCode(data.roomId, data.roomCode);
        setRoomId(data.roomId);
        setRoomToken(data.adminToken);
        setLastSyncedAt(formatClockTime(data.updatedAt || new Date().toISOString()));
        setRoomAuthModal(null);
        notify(`[${config.schoolName}] 담임교사 공동작업 접속 링크가 생성되었습니다.`);
      } catch {
        setRoomAuthError('서버와 통신하지 못해 접속 링크를 생성하지 못했습니다.');
      } finally {
        setIsCreatingRoom(false);
      }
    },
    [config, homerooms, learnRoomCode, notify, rememberRoomPassword, roomId, roomToken, students]
  );

  /** 서버에서 받은 관리자 작업 내용을 화면에 반영 (비밀번호 재연결·방 코드 접속 공통) */
  const applyAdminRoomData = useCallback(
    (
      targetRoomId: string,
      data: {
        adminToken: string;
        version?: number;
        updatedAt: string;
        workspace: PersistedState;
        authLock?: { hardLocked?: boolean };
        roomCode?: string;
      }
    ) => {
      const normalized = normalizeLoadedState(data.workspace);
      skipNextPushRef.current = true;
      roomVersionRef.current = data.version ?? 1;
      setConfig(normalized.config);
      setHomerooms(normalized.homerooms);
      studentsRef.current = normalized.students;
      setStudents(normalized.students);
      setActiveHomeroomId(normalized.homerooms[0]?.id || 'class-1');
      learnRoomCode(targetRoomId, data.roomCode);
      setRoomId(targetRoomId);
      setRoomToken(data.adminToken);
      setLastSyncedAt(formatClockTime(data.updatedAt));
      setAuthLockAlert(Boolean(data.authLock?.hardLocked));
      setRoomAuthModal(null);
      lastActivityRef.current = Date.now();
    },
    [learnRoomCode]
  );

  const submitReconnectRoom = useCallback(
    async (targetInput: string, password: string, opts: { auto?: boolean } = {}) => {
      setIsCreatingRoom(true);
      setRoomAuthError(null);
      // 긴 방 id 대신 8자리 방 코드(예: 7K3Q-M9XD)를 넣어도 연결
      const isShortCode = /^[0-9A-Za-z]{4}-?[0-9A-Za-z]{4}$/.test(targetInput.trim());
      try {
        const res = isShortCode
          ? await fetch('/api/workspace?action=code-login', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ roomCode: targetInput.trim(), role: 'admin', password }),
            })
          : await fetch(
              `/api/workspace?roomId=${encodeURIComponent(targetInput)}&action=admin-login`,
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ password }),
              }
            );
        const data = await res.json().catch(() => ({}));
        const targetRoomId: string = isShortCode
          ? typeof data?.roomId === 'string'
            ? data.roomId
            : ''
          : targetInput;
        if (!res.ok || !data.adminToken || !data.workspace || !targetRoomId) {
          const msg =
            typeof data?.error === 'string' ? data.error : '공동작업 방에 다시 연결하지 못했습니다.';
          if (!isShortCode && (res.status === 401 || res.status === 404)) {
            rememberRoomPassword(targetInput, null);
          }
          setRoomAuthError(opts.auto ? `자동 재연결 실패: ${msg}` : msg);
          if (opts.auto) setRoomAuthModal('reconnect');
          return;
        }
        rememberRoomPassword(targetRoomId, password);
        applyAdminRoomData(targetRoomId, data);
        notify(
          opts.auto
            ? '이전 작업 내용을 불러오고 공동작업 방에 자동으로 다시 연결했습니다.'
            : '메인 관리자로 공동작업 방에 다시 연결되었습니다.'
        );
      } catch {
        setRoomAuthError('서버와 통신하지 못했습니다. 잠시 후 다시 시도해 주세요.');
        if (opts.auto) setRoomAuthModal('reconnect');
      } finally {
        setIsCreatingRoom(false);
      }
    },
    [applyAdminRoomData, notify, rememberRoomPassword]
  );

  /** 첫 화면에서 방 코드 + 관리자 비밀번호로 로그인한 직후: 받은 관리자 세션으로 바로 연결 */
  const connectWithAdminHandoff = useCallback(
    async (targetRoomId: string): Promise<boolean> => {
      const token = takeAdminHandoff(targetRoomId);
      if (!token) return false;
      try {
        const res = await fetch(`/api/workspace?roomId=${encodeURIComponent(targetRoomId)}`, {
          cache: 'no-store',
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = res.ok ? await res.json() : null;
        if (!data || data.role !== 'admin' || !data.workspace) return false;
        applyAdminRoomData(targetRoomId, { ...data, adminToken: token });
        notify('방 코드로 메인 관리자 작업 방에 연결했습니다.');
        return true;
      } catch {
        return false;
      }
    },
    [applyAdminRoomData, notify]
  );

  // 관리자 링크(서버 전용 모드)의 화면 잠금: 연결을 끊고 화면의 학생 정보를 지운 뒤 비밀번호 재입력
  useEffect(() => {
    lockServerOnlyAdminRef.current = () => {
      setRoomToken(null);
      studentsRef.current = [];
      setStudents([]);
      setRoomAuthError(null);
      setRoomAuthModal('reconnect');
      notify('화면이 잠겼습니다. 관리자 비밀번호를 다시 입력하면 이어서 작업할 수 있습니다.');
    };
  }, [notify]);

  // 관리자 링크로 처음 접속한 PC: 바로 관리자 비밀번호 입력창 열기
  useEffect(() => {
    if (!serverOnlyAdmin) return;
    let cancelled = false;
    void (async () => {
      const ok = urlBoot.urlRoomId ? await connectWithAdminHandoff(urlBoot.urlRoomId) : false;
      if (!ok && !cancelled) setRoomAuthModal('reconnect');
    })();
    return () => {
      cancelled = true;
    };
    // 처음 한 번만 실행
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverOnlyAdmin]);

  // NEIS Elementary School selection & strict per-school data isolation
  const handleSelectSchool = useCallback(
    (school: NeisSchoolInfo) => {
      const schoolChanged = config.schoolCode !== school.schoolCode;

      if (baseRole === 'admin' && schoolChanged) {
        const isolated = readVaultSchoolState(
          vaultDataRef.current,
          storageKeyForSchool(school.schoolCode)
        );
        setRoomId(isolated?.roomId ?? null);
        setRoomToken(null);
        setLastSyncedAt(null);
        assignmentHistoryRef.current = [];
        redoHistoryRef.current = [];
        setAssignmentHistory([]);
        setRedoHistory([]);

        if (isolated) {
          const updatedConfig: SchoolConfig = {
            ...isolated.config,
            schoolName: school.schoolName,
            schoolCode: school.schoolCode,
            eduOfficeCode: school.eduOfficeCode,
            eduOfficeName: school.eduOfficeName,
            schoolRoadAddress: school.roadAddress,
            schoolVerified: true,
          };
          setConfig(updatedConfig);
          setHomerooms(isolated.homerooms);
          studentsRef.current = isolated.students;
          setStudents(isolated.students);
          setActiveHomeroomId(isolated.homerooms[0]?.id || 'class-1');
          setTemporaryRetentionUntil(isolated.expiresAt ?? null);
          notify(
            `[${school.eduOfficeName}] ${school.schoolName} (${school.schoolCode}) 인증 완료 · 저장된 학교 데이터를 불러왔습니다.`
          );
          return;
        }

        // Brand-new school workspace: dynamically regenerate CSPRNG 6-digit auth codes
        setHomerooms((prev) => {
          const used = new Set<string>();
          return prev.map((h) => {
            const nextCode = generateAuthCode(used);
            used.add(nextCode);
            return { ...h, authCode: nextCode };
          });
        });
        setTemporaryRetentionUntil(null);
      }

      setConfig((prev) => ({
        ...prev,
        schoolName: school.schoolName,
        schoolCode: school.schoolCode,
        eduOfficeCode: school.eduOfficeCode,
        eduOfficeName: school.eduOfficeName,
        schoolRoadAddress: school.roadAddress,
        schoolVerified: true,
      }));
      notify(
        `[${school.eduOfficeName}] ${school.schoolName} (행정표준코드 ${school.schoolCode}) 학교 인증이 완료되었습니다.`
      );
    },
    [baseRole, config.schoolCode, notify]
  );

  // 최종 삭제: 서버 공동작업 방 → 브라우저 로컬 데이터 전체(Clear-Site-Data) → 화면 메모리 순으로 삭제
  const purgedRef = useRef(false);
  const handlePurgeAllData = useCallback(async () => {
    if (roomId && roomToken && baseRole === 'admin') {
      const res = await fetch(`/api/workspace?roomId=${encodeURIComponent(roomId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${roomToken}` },
      }).catch(() => null);
      if (!res || (!res.ok && res.status !== 404)) {
        throw new Error(
          '서버의 공동작업 데이터를 삭제하지 못했습니다. 네트워크를 확인한 뒤 다시 시도해 주세요. (브라우저 데이터는 아직 지우지 않았습니다)'
        );
      }
    } else if (roomId && baseRole === 'admin') {
      throw new Error(
        '서버에 공동작업 방이 남아 있습니다. [1. 학교·담임 설정]에서 관리자 비밀번호로 방을 다시 연결한 뒤 삭제해 주세요. (그대로 두어도 마지막 수정 14일 후 자동 삭제됩니다)'
      );
    }

    vaultDataRef.current = null;
    vaultKeyRef.current = null;
    setVaultReady(false);
    await wipeAllBrowserData();
    purgedRef.current = true;

    const fresh = createInitialSeedData();
    skipNextLocalSaveRef.current = true;
    setConfig({
      ...fresh.config,
      schoolVerified: false,
      schoolCode: '',
      eduOfficeCode: '',
      eduOfficeName: '',
      schoolRoadAddress: '',
    });
    setHomerooms(fresh.homerooms.map((h) => ({ ...h, status: 'pending' as const, submittedAt: undefined })));
    studentsRef.current = [];
    setStudents([]);
    setAuthenticatedHomeroomId(null);
    setRoomId(null);
    setRoomToken(null);
    setLastSyncedAt(null);
    setTemporaryRetentionUntil(null);
    assignmentHistoryRef.current = [];
    redoHistoryRef.current = [];
    setAssignmentHistory([]);
    setRedoHistory([]);
    notify('서버와 이 브라우저에 남아 있던 반편성 데이터를 모두 삭제했습니다.');
  }, [baseRole, notify, roomId, roomToken]);

  const handleCloseFinalizeModal = useCallback(() => {
    setShowFinalizeModal(false);
    if (purgedRef.current) {
      // 완전히 새 상태로 다시 시작 (메모리에 남은 내용까지 제거)
      window.location.replace(window.location.pathname);
    }
  }, []);

  // Finalize Step 3B: Temporary retention with 24-hour auto-destruction schedule
  const handleKeepTemporary24h = useCallback(async () => {
    const expiresAt = Date.now() + 24 * 60 * 60 * 1000;
    setTemporaryRetentionUntil(expiresAt);

    if (roomId && roomToken && baseRole === 'admin') {
      try {
        await fetch(
          `/api/workspace?roomId=${encodeURIComponent(roomId)}&action=retain24h`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${roomToken}`,
            },
          }
        );
      } catch {
        // Local 24-hour expiry still enforced
      }
    }

    notify('임시 보관으로 설정되었습니다. 24시간 후 저장 데이터가 자동 파기됩니다.');
  }, [baseRole, notify, roomId, roomToken]);

  // Decrypt & Restore Main Admin .smartclass backup file
  const handleRestoreEncryptedBackup = useCallback(
    (data: WorkspaceBackupData, exportedAt: string) => {
      const normalized = normalizeLoadedState({
        config: data.config,
        homerooms: data.homerooms,
        students: data.students,
        expiresAt: null,
      });

      setConfig(normalized.config);
      setHomerooms(normalized.homerooms);
      studentsRef.current = normalized.students;
      setStudents(normalized.students);
      setActiveHomeroomId(normalized.homerooms[0]?.id || 'class-1');
      setRoomId(null);
      setRoomToken(null);
      setLastSyncedAt(null);
      setTemporaryRetentionUntil(null);
      assignmentHistoryRef.current = [];
      redoHistoryRef.current = [];
      setAssignmentHistory([]);
      setRedoHistory([]);
      setShowRestoreBackupModal(false);
      setActiveView(normalized.students.length > 0 ? 'grade' : 'setup');

      const dateTag = exportedAt ? exportedAt.slice(0, 10) : '';
      notify(
        `${normalized.config.schoolName} ${normalized.config.gradeLabel} 암호화 백업${
          dateTag ? ` (${dateTag})` : ''
        }이 안전하게 복원되었습니다.`
      );
    },
    [notify]
  );

  const conflicts = useMemo(
    () => validateAssignments(students, config.planRules),
    [students, config.planRules]
  );

  const classStats = useMemo(
    () =>
      computeNewClassStats(
        students,
        config.classCount,
        config.weights,
        conflicts,
        config.planRules
      ),
    [students, config.classCount, config.weights, conflicts, config.planRules]
  );

  const pushUndoStep = useCallback((currentStudents: Student[], label: string) => {
    const entry: UndoStepEntry = {
      id: `undo-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      label,
      timestamp: formatHistoryTimestamp(),
      snapshot: createStudentSnapshot(currentStudents),
    };
    const nextHistory = [
      ...assignmentHistoryRef.current.slice(-(MAX_UNDO_HISTORY - 1)),
      entry,
    ];
    assignmentHistoryRef.current = nextHistory;
    redoHistoryRef.current = [];
    setAssignmentHistory(nextHistory);
    setRedoHistory([]);
  }, []);

  // --- Setup Handlers ---
  const handleUpdateConfig = useCallback((next: Partial<SchoolConfig>) => {
    setConfig((prev) => {
      const updated = { ...prev, ...next };
      if (next.weights) {
        setStudents((prevStudents) =>
          syncAssignmentsPreservingManual(
            prevStudents,
            updated.classCount,
            updated.weights,
            updated.planRules
          )
        );
      }
      return updated;
    });
  }, []);

  const handleUpdatePlanRules = useCallback(
    (next: Partial<AssignmentPlanRules>, reapply = false) => {
      setConfig((prev) => {
        const mergedRules: AssignmentPlanRules = {
          ...prev.planRules,
          ...next,
        };
        if (reapply) {
          setStudents((prevStudents) =>
            runBalancedAssignment(
              prevStudents,
              prev.classCount,
              prev.weights,
              mergedRules
            )
          );
        }
        return {
          ...prev,
          planRules: mergedRules,
        };
      });
      if (reapply) {
        notify('변경된 반편성 기준이 학년 전체 편성에 즉시 반영되었습니다.');
      }
    },
    [notify]
  );

  const handleChangeCurrentClassCount = useCallback(
    (newCount: number) => {
      const clamped = Math.max(2, Math.min(12, newCount));
      setConfig((prev) => {
        const currentAdminIdx = prev.mainAdminHomeroomId
          ? Number(prev.mainAdminHomeroomId.replace('class-', '')) || 1
          : 1;
        const safeMainAdmin =
          currentAdminIdx > clamped ? `class-${clamped}` : prev.mainAdminHomeroomId;
        const nextConfig = {
          ...prev,
          currentClassCount: clamped,
          mainAdminHomeroomId: safeMainAdmin,
        };
        setStudents((prevStudents) => {
          let normalized: Student[] = prevStudents.map((s) => {
            const idx = Number(s.homeroomId.replace('class-', '')) || 1;
            if (idx > clamped) {
              return { ...s, homeroomId: `class-${clamped}`, scoreAdjustment: null };
            }
            return { ...s, scoreAdjustment: null };
          });
          normalized = renumberHomeroomStudents(normalized, `class-${clamped}`);
          return runBalancedAssignment(
            normalized,
            prev.classCount,
            prev.weights,
            prev.planRules
          );
        });
        return nextConfig;
      });

      setHomerooms((prevHomerooms) => {
        if (clamped === prevHomerooms.length) return prevHomerooms;

        if (clamped > prevHomerooms.length) {
          const existingCodes = new Set(prevHomerooms.map((h) => h.authCode));
          const additions: HomeroomClass[] = [];
          for (let num = prevHomerooms.length + 1; num <= clamped; num++) {
            const code = generateAuthCode(existingCodes);
            existingCodes.add(code);
            additions.push({
              id: `class-${num}`,
              classNumber: num,
              teacherName: '',
              authCode: code,
              status: 'pending',
            });
          }
          return [...prevHomerooms, ...additions];
        } else {
          return prevHomerooms.slice(0, clamped);
        }
      });

      setActiveHomeroomId((curr) => {
        const idx = Number(curr.replace('class-', '')) || 1;
        return idx > clamped ? `class-${clamped}` : curr;
      });

      notify(`현재 학급 수가 ${clamped}개 반으로 변경되었습니다.`);
    },
    [notify]
  );

  const handleChangeTargetClassCount = useCallback(
    (newCount: number) => {
      const clamped = Math.max(2, Math.min(12, newCount));
      setConfig((prev) => {
        const nextConfig = {
          ...prev,
          classCount: clamped,
        };
        setStudents((prevStudents) => {
          const cleared: Student[] = prevStudents.map((s) => ({
            ...s,
            scoreAdjustment: null,
          }));
          return runBalancedAssignment(
            cleared,
            clamped,
            prev.weights,
            prev.planRules
          );
        });
        return nextConfig;
      });

      notify(
        `편성예정 학급 수가 ${clamped}개 반으로 변경되고 자동 반편성이 갱신되었습니다.`
      );
    },
    [notify]
  );

  const handleApplyAnalyzedPlan = useCallback(
    (nextRules: AssignmentPlanRules, detectedClassCount: number | null) => {
      const targetCount =
        detectedClassCount && detectedClassCount >= 2 && detectedClassCount <= 12
          ? detectedClassCount
          : config.classCount;

      if (targetCount !== config.classCount) {
        handleChangeTargetClassCount(targetCount);
      }

      setConfig((prev) => ({
        ...prev,
        classCount: targetCount,
        planRules: nextRules,
      }));

      const prevStudents = studentsRef.current;
      pushUndoStep(
        prevStudents,
        `반편성 계획 적용 (${nextRules.planSourceName || '업로드 계획'})`
      );
      const nextStudents = runBalancedAssignment(
        prevStudents,
        targetCount,
        config.weights,
        nextRules
      );
      studentsRef.current = nextStudents;
      setStudents(nextStudents);

      notify(
        `학교 반편성 계획(${nextRules.planSourceName})이 분석·적용되어 전체 반편성이 갱신되었습니다.`
      );
    },
    [
      config.classCount,
      config.weights,
      handleChangeTargetClassCount,
      notify,
      pushUndoStep,
    ]
  );

  const handleUpdateTeacherName = useCallback(
    (homeroomId: string, name: string) => {
      setHomerooms((prev) =>
        prev.map((h) => (h.id === homeroomId ? { ...h, teacherName: name } : h))
      );
    },
    []
  );

  const handleSetMainAdmin = useCallback(
    (homeroomId: string) => {
      setConfig((prev) => ({
        ...prev,
        mainAdminHomeroomId: homeroomId,
      }));
      const targetHr = homerooms.find((h) => h.id === homeroomId);
      if (targetHr) {
        notify(
          `${targetHr.classNumber}반 ${targetHr.teacherName || '담임'} 선생님이 메인 관리자(총괄)로 지정되었습니다.`
        );
      }
    },
    [homerooms, notify]
  );

  const handleRegenerateCode = useCallback(
    (homeroomId: string) => {
      setHomerooms((prev) => {
        const existingCodes = new Set(prev.map((h) => h.authCode));
        const nextCode = generateAuthCode(existingCodes);
        return prev.map((h) =>
          h.id === homeroomId ? { ...h, authCode: nextCode } : h
        );
      });
      notify('6자리 인증번호가 새로 발급되었습니다.');
    },
    [notify]
  );

  const handleRegenerateAllCodes = useCallback(() => {
    setHomerooms((prev) => {
      const used = new Set<string>();
      return prev.map((h) => {
        const nextCode = generateAuthCode(used);
        used.add(nextCode);
        return { ...h, authCode: nextCode };
      });
    });
    notify('전체 학급의 6자리 인증번호가 일괄 재발급되었습니다.');
  }, [notify]);

  const handleResetSampleData = useCallback(() => {
    const fresh = createInitialSeedData();
    setConfig(fresh.config);
    setHomerooms(fresh.homerooms);
    studentsRef.current = fresh.students;
    setStudents(fresh.students);
    setActiveHomeroomId(fresh.homerooms[0].id);
    setRoomId(null);
    setRoomToken(null);
    setLastSyncedAt(null);
    setTemporaryRetentionUntil(null);
    assignmentHistoryRef.current = [];
    redoHistoryRef.current = [];
    setAssignmentHistory([]);
    setRedoHistory([]);
    if (vaultDataRef.current) vaultDataRef.current = emptyVault();
    notify('초기 샘플 데이터와 새 동적 6자리 인증번호로 복원되었습니다.');
  }, [notify]);

  const handleClearAllStudents = useCallback(() => {
    studentsRef.current = [];
    setStudents([]);
    setHomerooms((prev) =>
      prev.map((h) => ({ ...h, status: 'pending', submittedAt: undefined }))
    );
    assignmentHistoryRef.current = [];
    redoHistoryRef.current = [];
    setAssignmentHistory([]);
    setRedoHistory([]);
    notify('전 학년 예시 학생 명단이 모두 삭제되었습니다. 새 명단을 입력해 주세요.');
  }, [notify]);

  const handleClearHomeroomStudents = useCallback(
    (homeroomId: string) => {
      setStudents((prev) => {
        const removedIds = new Set(
          prev.filter((s) => s.homeroomId === homeroomId).map((s) => s.id)
        );
        const remaining = prev
          .filter((s) => s.homeroomId !== homeroomId)
          .map((s) => ({
            ...s,
            relations: s.relations.filter(
              (r) => !r.targetStudentId || !removedIds.has(r.targetStudentId)
            ),
          }));
        return syncAssignmentsPreservingManual(
          remaining,
          config.classCount,
          config.weights,
          config.planRules
        );
      });
      setHomerooms((prev) =>
        prev.map((h) =>
          h.id === homeroomId
            ? { ...h, status: 'pending', submittedAt: undefined }
            : h
        )
      );
      const hr = homerooms.find((h) => h.id === homeroomId);
      notify(
        `${hr ? `${hr.classNumber}반 ` : ''}학생 명단이 전체 삭제되었습니다.`
      );
    },
    [config.classCount, config.planRules, config.weights, homerooms, notify]
  );

  // --- Navigation / Auth Handlers ---
  const handleSelectView = useCallback(
    (view: ViewKey) => {
      if (baseRole === 'teacher' && (view === 'grade' || view === 'setup')) {
        notify('학년 전체 편성·설정은 메인 관리자(학년부장) 화면에서만 진행할 수 있습니다.');
        return;
      }
      if (!isMainAdminUser && !authenticatedHomeroomId && (view === 'eval' || view === 'grade')) {
        notify('먼저 6자리 인증번호로 담임교사 인증을 완료해 주세요.');
        setActiveView('login');
        return;
      }
      setActiveView(view);
    },
    [authenticatedHomeroomId, baseRole, isMainAdminUser, notify]
  );

  const handleGoToLogin = useCallback((prefillClassId?: string) => {
    setPrefillLoginClassId(prefillClassId ?? null);
    setActiveView('login');
  }, []);

  const handleAuthenticateWithCode = useCallback(
    async (authCode: string, remember = false): Promise<{ ok: boolean; error?: string }> => {
      // Server-verified authentication when connected to a shared room as teacher
      if (roomId && baseRole === 'teacher') {
        try {
          const res = await fetch(
            `/api/workspace?roomId=${encodeURIComponent(roomId)}&action=auth`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ authCode }),
            }
          );
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data.teacherToken || !data.homeroomId) {
            return {
              ok: false,
              error:
                typeof data?.error === 'string'
                  ? data.error
                  : '일치하는 인증번호가 없습니다. 부여받은 6자리 번호를 다시 확인해 주세요.',
            };
          }
          skipNextPushRef.current = true;
          roomVersionRef.current = data.version ?? 1;
          learnRoomCode(roomId, data.roomCode);
          saveTeacherSession({
            roomId,
            token: data.teacherToken,
            homeroomId: data.homeroomId,
            remember,
          });
          setTeacherLocked(false);
          setRoomToken(data.teacherToken);
          setAuthenticatedHomeroomId(data.homeroomId);
          setActiveHomeroomId(data.homeroomId);
          if (data.workspace) {
            setConfig(data.workspace.config);
            setHomerooms(data.workspace.homerooms);
            setStudents(
              syncAssignmentsPreservingManual(
                data.workspace.students,
                data.workspace.config.classCount,
                data.workspace.config.weights,
                data.workspace.config.planRules
              )
            );
          }
          if (data.updatedAt) {
            setLastSyncedAt(formatClockTime(data.updatedAt));
          }
          setActiveView('eval');
          const matchedHr = (data.workspace?.homerooms as HomeroomClass[] | undefined)?.find(
            (h) => h.id === data.homeroomId
          );
          notify(
            `${matchedHr ? `${matchedHr.classNumber}반 (${matchedHr.teacherName || '담임'}) ` : ''}인증 완료 · 공동작업 연결됨`
          );
          return { ok: true };
        } catch {
          return {
            ok: false,
            error: '공동작업 서버와 통신할 수 없습니다. 잠시 후 다시 시도해 주세요.',
          };
        }
      }

      // Local verification (Main Admin or local teacher preview)
      const exactMatch = homerooms.find((h) => h.authCode === authCode);
      if (!exactMatch) {
        return {
          ok: false,
          error: '일치하는 인증번호가 없습니다. 부여받은 6자리 번호를 다시 확인해 주세요.',
        };
      }
      setAuthenticatedHomeroomId(exactMatch.id);
      setActiveHomeroomId(exactMatch.id);
      setActiveView('eval');
      notify(`${exactMatch.classNumber}반 (${exactMatch.teacherName || '담임'}) 인증 완료`);
      return { ok: true };
    },
    [baseRole, homerooms, notify, roomId]
  );

  const handlePreviewTeacherMode = useCallback(() => {
    setIsTeacherPreview(true);
    setAuthenticatedHomeroomId(null);
    setActiveView('login');
    notify('일반 담임교사 접속 화면 미리보기 모드입니다. 상단 [메인 관리자 복귀] 버튼으로 언제든 돌아올 수 있습니다.');
  }, [notify]);

  const handleExitTeacherPreview = useCallback(() => {
    setIsTeacherPreview(false);
    setActiveView('setup');
    notify('메인 관리자 모드로 복귀했습니다.');
  }, [notify]);

  const handleLockScreenNow = useCallback(() => {
    if (baseRole !== 'admin') return;
    if (serverOnlyAdmin) {
      lockServerOnlyAdminRef.current?.();
      return;
    }
    setIsTeacherPreview(false);
    setIsLocked(true);
    setLockReason('manual');
  }, [baseRole, serverOnlyAdmin]);

  const handleUnlocked = useCallback(
    async (
      passwordUpdated: boolean,
      vaultKey: CryptoKey,
      previousVaultKey?: CryptoKey | null
    ) => {
      lastActivityRef.current = Date.now();

      // 이미 보관함을 연 상태(자동 잠금 후 재해제)라면 키만 교체
      if (vaultReady && vaultDataRef.current) {
        vaultKeyRef.current = vaultKey;
        if (passwordUpdated) {
          await saveVault(vaultKey, vaultDataRef.current).catch(() => undefined);
        }
        setIsLocked(false);
        notify(passwordUpdated ? '개인 비밀번호가 변경되었습니다.' : '메인 관리자 잠금이 해제되었습니다.');
        const pw = roomId ? vaultDataRef.current.roomPasswords?.[roomId] : undefined;
        if (roomId && !roomTokenRef.current && pw) {
          void submitReconnectRoom(roomId, pw, { auto: true });
        }
        return;
      }

      let vault: VaultData = emptyVault();
      try {
        const readKey = previousVaultKey ?? (passwordUpdated ? null : vaultKey);
        if (readKey) vault = await loadVault(readKey);
      } catch {
        notify('이 PC에 저장된 이전 자료를 열 수 없어 새로 시작합니다.');
        vault = emptyVault();
      }

      // 이전 버전이 남긴 평문 데이터는 암호화 보관함으로 옮기고 즉시 삭제
      const legacy = takeLegacyPlaintextStates();
      Object.entries(legacy.schools).forEach(([k, v]) => {
        if (!vault.schools[k]) vault.schools[k] = v;
      });
      if (!vault.activeStorageKey && legacy.activeSchoolCode) {
        vault.activeStorageKey = storageKeyForSchool(legacy.activeSchoolCode);
      }

      // 만료된 임시 보관 데이터 제거
      Object.entries(vault.schools).forEach(([k, v]) => {
        if (typeof v.expiresAt === 'number' && Date.now() >= v.expiresAt) delete vault.schools[k];
      });

      vaultKeyRef.current = vaultKey;
      vaultDataRef.current = vault;
      await saveVault(vaultKey, vault).catch(() => undefined);

      const restored = vault.activeStorageKey
        ? readVaultSchoolState(vault, vault.activeStorageKey)
        : null;
      if (restored) {
        skipNextLocalSaveRef.current = true;
        setConfig(restored.config);
        setHomerooms(restored.homerooms);
        studentsRef.current = restored.students;
        setStudents(restored.students);
        setActiveHomeroomId(restored.homerooms[0]?.id || 'class-1');
        setTemporaryRetentionUntil(restored.expiresAt ?? null);
        setRoomId(restored.roomId ?? null);
        setRoomToken(null);
      }
      setVaultReady(true);
      setIsLocked(false);

      // 자동 재연결: 관리자 링크로 열었으면 그 방, 아니면 마지막으로 쓰던 방
      const targetRoom = urlBoot.isAdminLink ? urlBoot.urlRoomId : restored?.roomId ?? null;
      const savedPw = targetRoom ? vault.roomPasswords?.[targetRoom] : undefined;
      if (targetRoom && urlBoot.isAdminLink && (await connectWithAdminHandoff(targetRoom))) {
        // 방 코드로 방금 로그인한 경우: 비밀번호를 다시 묻지 않고 연결 완료
      } else if (targetRoom && savedPw) {
        void submitReconnectRoom(targetRoom, savedPw, { auto: true });
      } else if (targetRoom) {
        if (urlBoot.isAdminLink) setRoomId(targetRoom);
        setRoomAuthError(null);
        setRoomAuthModal('reconnect');
        notify('저장된 자료를 불러왔습니다. 관리자 비밀번호를 한 번 입력하면 다음부터는 자동으로 연결됩니다.');
      } else {
        notify(
          passwordUpdated
            ? '개인 비밀번호가 설정되었습니다. 이 PC에 저장되는 자료는 암호화됩니다.'
            : '메인 관리자 잠금이 해제되었습니다.'
        );
      }
    },
    [
      connectWithAdminHandoff,
      notify,
      roomId,
      submitReconnectRoom,
      urlBoot.isAdminLink,
      urlBoot.urlRoomId,
      vaultReady,
    ]
  );

  const handleQuickEnterClass = useCallback((homeroomId: string) => {
    setActiveHomeroomId(homeroomId);
    setActiveView('eval');
  }, []);

  // --- Evaluation Handlers ---
  const markHomeroomInProgress = useCallback((homeroomId: string) => {
    setHomerooms((prev) =>
      prev.map((h) =>
        h.id === homeroomId && h.status === 'pending'
          ? { ...h, status: 'in_progress' }
          : h
      )
    );
  }, []);

  const handleUpdateStudent = useCallback(
    (studentId: string, updater: (prev: Student) => Student) => {
      setStudents((prev) => {
        const target = prev.find((s) => s.id === studentId);
        if (target) markHomeroomInProgress(target.homeroomId);
        const updated = prev.map((s) => (s.id === studentId ? updater(s) : s));
        return syncAssignmentsPreservingManual(
          updated,
          config.classCount,
          config.weights,
          config.planRules
        );
      });
    },
    [config.classCount, config.planRules, config.weights, markHomeroomInProgress]
  );

  const handleAddStudent = useCallback(
    (homeroomId: string): string => {
      const newId = `stu-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setStudents((prev) => {
        const inClass = prev.filter((s) => s.homeroomId === homeroomId);
        const nextNum =
          inClass.reduce((max, s) => Math.max(max, s.number), 0) + 1;

        const newStudent: Student = {
          id: newId,
          homeroomId,
          number: nextNum,
          name: `신규학생${nextNum}`,
          gender: nextNum % 2 === 0 ? 'F' : 'M',
          learning: 3,
          behavior: 3,
          social: 3,
          traits: { specialClass: false, adhd: false, violence: false },
          academicTraits: {
            basicLearning: false,
            dyslexia: false,
            underachiever: false,
          },
          transferPlanned: false,
          relations: [],
          note: '',
          assignedClassNumber: null,
        };
        const renumbered = renumberHomeroomStudents([...prev, newStudent], homeroomId);
        return syncAssignmentsPreservingManual(
          renumbered,
          config.classCount,
          config.weights,
          config.planRules
        );
      });
      markHomeroomInProgress(homeroomId);
      notify('새 학생 행이 추가되었습니다.');
      return newId;
    },
    [config.classCount, config.planRules, config.weights, markHomeroomInProgress, notify]
  );

  const handleBulkAddStudents = useCallback(
    (homeroomId: string, entries: Array<{ name: string; gender: Gender }>) => {
      setStudents((prev) => {
        const inClass = prev.filter((s) => s.homeroomId === homeroomId);
        let nextNum = inClass.length + 1;
        const added: Student[] = entries.map((entry, idx) => ({
          id: `stu-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
          homeroomId,
          number: nextNum++,
          name: entry.name,
          gender: entry.gender,
          learning: 3,
          behavior: 3,
          social: 3,
          traits: { specialClass: false, adhd: false, violence: false },
          academicTraits: {
            basicLearning: false,
            dyslexia: false,
            underachiever: false,
          },
          transferPlanned: false,
          relations: [],
          note: '',
          assignedClassNumber: null,
        }));
        const renumbered = renumberHomeroomStudents([...prev, ...added], homeroomId);
        return syncAssignmentsPreservingManual(
          renumbered,
          config.classCount,
          config.weights,
          config.planRules
        );
      });
      markHomeroomInProgress(homeroomId);
      notify(`${entries.length}명의 학생이 명단에 추가되었습니다.`);
    },
    [config.classCount, config.planRules, config.weights, markHomeroomInProgress, notify]
  );

  const handleDeleteStudent = useCallback(
    (studentId: string) => {
      setStudents((prev) => {
        const target = prev.find((s) => s.id === studentId);
        const filtered = prev
          .filter((s) => s.id !== studentId)
          .map((s) => ({
            ...s,
            relations: s.relations.filter((r) => r.targetStudentId !== studentId),
          }));
        const renumbered = target
          ? renumberHomeroomStudents(filtered, target.homeroomId)
          : filtered;
        return syncAssignmentsPreservingManual(
          renumbered,
          config.classCount,
          config.weights,
          config.planRules
        );
      });
      notify('학생이 삭제되고 번호가 자동으로 재정렬되었습니다.');
    },
    [config.classCount, config.planRules, config.weights, notify]
  );

  const handleReorderStudentPosition = useCallback(
    (studentId: string, targetNumber: number) => {
      setStudents((prev) => {
        const target = prev.find((s) => s.id === studentId);
        if (!target) return prev;

        const classList = prev
          .filter((s) => s.homeroomId === target.homeroomId)
          .sort((a, b) => a.number - b.number);

        const currentIdx = classList.findIndex((s) => s.id === studentId);
        if (currentIdx === -1) return prev;

        const clampedIdx = Math.max(
          0,
          Math.min(classList.length - 1, Math.round(targetNumber) - 1)
        );
        if (currentIdx === clampedIdx) return prev;

        const reordered = [...classList];
        const [moved] = reordered.splice(currentIdx, 1);
        reordered.splice(clampedIdx, 0, moved);

        return renumberHomeroomStudents(
          prev,
          target.homeroomId,
          reordered.map((s) => s.id)
        );
      });
    },
    []
  );

  const handleSortHomeroomByName = useCallback(
    (homeroomId: string) => {
      setStudents((prev) => {
        const sortedIds = prev
          .filter((s) => s.homeroomId === homeroomId)
          .sort((a, b) => a.name.localeCompare(b.name, 'ko'))
          .map((s) => s.id);
        return renumberHomeroomStudents(prev, homeroomId, sortedIds);
      });
      notify('가나다순으로 정렬하고 1번부터 번호를 자동으로 맞췄습니다.');
    },
    [notify]
  );

  const handleReorderTiedStudent = useCallback(
    (homeroomId: string, sourceStudentId: string, targetStudentId: string) => {
      if (sourceStudentId === targetStudentId) return;
      setStudents((prev) => {
        const sourceStudent = prev.find(
          (s) => s.id === sourceStudentId && s.homeroomId === homeroomId
        );
        const targetStudent = prev.find(
          (s) => s.id === targetStudentId && s.homeroomId === homeroomId
        );
        if (
          !sourceStudent ||
          !targetStudent ||
          sourceStudent.gender !== targetStudent.gender
        ) {
          return prev;
        }

        const sameGenderStudents = prev.filter(
          (s) => s.homeroomId === homeroomId && s.gender === sourceStudent.gender
        );
        const ranked = rankHomeroomStudents(sameGenderStudents, config.weights);
        const sourceEntry = ranked.find((r) => r.student.id === sourceStudentId);
        const targetEntry = ranked.find((r) => r.student.id === targetStudentId);
        if (
          !sourceEntry ||
          !targetEntry ||
          sourceEntry.tieGroupKey !== targetEntry.tieGroupKey
        ) {
          return prev;
        }

        const sameGroupIds = ranked
          .filter((r) => r.tieGroupKey === sourceEntry.tieGroupKey)
          .map((r) => r.student.id);

        const fromIdx = sameGroupIds.indexOf(sourceStudentId);
        const toIdx = sameGroupIds.indexOf(targetStudentId);
        if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return prev;

        const reorderedIds = [...sameGroupIds];
        const [moved] = reorderedIds.splice(fromIdx, 1);
        reorderedIds.splice(toIdx, 0, moved);

        const tieOrderMap = new Map<string, number>();
        reorderedIds.forEach((id, idx) => {
          tieOrderMap.set(id, idx + 1);
        });

        const updated = prev.map((s) => {
          const nextTieOrder = tieOrderMap.get(s.id);
          return nextTieOrder !== undefined ? { ...s, tieOrder: nextTieOrder } : s;
        });
        return syncAssignmentsPreservingManual(
          updated,
          config.classCount,
          config.weights,
          config.planRules
        );
      });
      markHomeroomInProgress(homeroomId);
    },
    [config.classCount, config.planRules, config.weights, markHomeroomInProgress]
  );

  const handleAddRelation = useCallback(
    (
      studentId: string,
      type: RelationType,
      targetName: string,
      targetStudentId?: string
    ) => {
      setStudents((prev) => {
        const source = prev.find((s) => s.id === studentId);
        if (!source) return prev;

        const resolvedTarget =
          (targetStudentId
            ? prev.find((s) => s.id === targetStudentId)
            : prev.find(
                (s) => s.name.trim() === targetName.trim() && s.id !== studentId
              )) || undefined;

        const relId = `rel-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;

        const updated = prev.map((s) => {
          if (s.id === studentId) {
            const exists = s.relations.some(
              (r) =>
                r.type === type &&
                (r.targetStudentId === resolvedTarget?.id ||
                  r.targetName === targetName)
            );
            if (exists) return s;
            return {
              ...s,
              relations: [
                ...s.relations,
                {
                  id: relId,
                  type,
                  targetName: resolvedTarget ? resolvedTarget.name : targetName,
                  targetStudentId: resolvedTarget?.id,
                },
              ],
            };
          }

          if (resolvedTarget && s.id === resolvedTarget.id) {
            const exists = s.relations.some(
              (r) => r.type === type && r.targetStudentId === source.id
            );
            if (exists) return s;
            return {
              ...s,
              relations: [
                ...s.relations,
                {
                  id: `${relId}-mirror`,
                  type,
                  targetName: source.name,
                  targetStudentId: source.id,
                },
              ],
            };
          }

          return s;
        });

        return syncAssignmentsPreservingManual(
          updated,
          config.classCount,
          config.weights,
          config.planRules
        );
      });
      notify('분리·쌍생아 조건이 등록되었습니다.');
    },
    [config.classCount, config.planRules, config.weights, notify]
  );

  const handleRemoveRelation = useCallback(
    (studentId: string, relationId: string) => {
      setStudents((prev) => {
        const source = prev.find((s) => s.id === studentId);
        const rel = source?.relations.find((r) => r.id === relationId);
        if (!source || !rel) return prev;

        const updated = prev.map((s) => {
          if (s.id === studentId) {
            return {
              ...s,
              relations: s.relations.filter((r) => r.id !== relationId),
            };
          }
          if (rel.targetStudentId && s.id === rel.targetStudentId) {
            return {
              ...s,
              relations: s.relations.filter(
                (r) => !(r.type === rel.type && r.targetStudentId === studentId)
              ),
            };
          }
          return s;
        });

        return syncAssignmentsPreservingManual(
          updated,
          config.classCount,
          config.weights,
          config.planRules
        );
      });
      notify('조건이 삭제되었습니다.');
    },
    [config.classCount, config.planRules, config.weights, notify]
  );

  const handleSubmitHomeroom = useCallback(
    (homeroomId: string) => {
      const nowStr = new Date().toLocaleString('ko-KR', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      });

      setHomerooms((prev) =>
        prev.map((h) =>
          h.id === homeroomId
            ? { ...h, status: 'submitted', submittedAt: nowStr }
            : h
        )
      );

      const hr = homerooms.find((h) => h.id === homeroomId);

      // 공동작업 방의 담임교사: 자기 반 제출만 하고, 학년 전체 편성은 메인 관리자 화면에서 진행
      if (baseRole === 'teacher') {
        notify(
          `${hr ? `${hr.classNumber}반 ` : ''}평가가 최종 반영(제출)되었습니다. 학년 전체 편성은 메인 관리자 화면에 자동 반영됩니다.`
        );
        return;
      }

      const prevStudents = studentsRef.current;
      pushUndoStep(
        prevStudents,
        `${hr ? `${hr.classNumber}반 ` : ''}평가 최종 반영 및 자동 편성`
      );
      const cleared = prevStudents.map((s) => ({ ...s, scoreAdjustment: null }));
      const nextStudents = runBalancedAssignment(
        cleared,
        config.classCount,
        config.weights,
        config.planRules
      );
      studentsRef.current = nextStudents;
      setStudents(nextStudents);

      setActiveView('grade');
      notify(
        `${hr ? `${hr.classNumber}반 ` : ''}평가 데이터가 최종 반영되어 학년 전체 반편성이 갱신되었습니다.`
      );
    },
    [
      baseRole,
      config.classCount,
      config.weights,
      config.planRules,
      homerooms,
      notify,
      pushUndoStep,
    ]
  );

  const handleRestoreOriginalScore = useCallback(
    (studentId: string) => {
      const prev = studentsRef.current;
      const target = prev.find((s) => s.id === studentId);
      if (!target?.scoreAdjustment) return;

      pushUndoStep(prev, `${target.name} 원점수 복구`);
      const adj = target.scoreAdjustment;
      const restored = prev.map((s) =>
        s.id === studentId
          ? {
              ...s,
              learning: adj.originalLearning,
              behavior: adj.originalBehavior,
              social: adj.originalSocial,
              scoreAdjustment: null,
            }
          : s
      );
      const nextStudents = syncAssignmentsPreservingManual(
        restored,
        config.classCount,
        config.weights,
        config.planRules
      );
      studentsRef.current = nextStudents;
      setStudents(nextStudents);
      notify(
        `${target.name} 학생의 평가 점수가 원점수(학습 ${adj.originalLearning}·생활 ${adj.originalBehavior}·사회 ${adj.originalSocial})로 복구되었습니다.`
      );
    },
    [config.classCount, config.planRules, config.weights, notify, pushUndoStep]
  );

  // --- Grade Board Handlers ---
  const handleRunAutoAssign = useCallback(() => {
    const prev = studentsRef.current;
    pushUndoStep(prev, '자동 반편성 재실행');
    const cleared = prev.map((s) => ({ ...s, scoreAdjustment: null }));
    const nextStudents = runBalancedAssignment(
      cleared,
      config.classCount,
      config.weights,
      config.planRules
    );
    studentsRef.current = nextStudents;
    setStudents(nextStudents);
    notify('학교 반편성 기준(성비 균등·가나다 순환·동명이인·특수 최소인원)으로 자동 편성이 완료되었습니다.');
  }, [config.classCount, config.weights, config.planRules, notify, pushUndoStep]);

  const handleMoveStudent = useCallback(
    (
      studentId: string,
      targetClassNumber: number,
      adjustmentReason?: string,
      moveMode: MoveSyncStrategy = 'swap_sync'
    ) => {
      const prev = studentsRef.current;
      const target = prev.find((s) => s.id === studentId);
      if (
        !target ||
        !target.assignedClassNumber ||
        target.assignedClassNumber === targetClassNumber
      ) {
        return;
      }

      const useKorean = config.planRules.koreanClassNames;
      const shouldRecordNote = config.planRules.recordAdjustmentNote;
      const nowStr = new Date().toLocaleTimeString('ko-KR', {
        hour: '2-digit',
        minute: '2-digit',
      });

      const fromClassNumber = target.assignedClassNumber;
      const fromLabel = getClassDisplayName(fromClassNumber, useKorean);
      const toLabel = getClassDisplayName(targetClassNumber, useKorean);
      const prevScore = calculateCompositeScore(target, config.weights);

      // Mode 1 (Recommended): Find best same-gender/same-homeroom swap partner & sync both scores
      if (moveMode === 'swap_sync') {
        const partner = findBestSwapPartner(
          prev,
          target,
          targetClassNumber,
          config.weights,
          config.planRules
        );

        if (partner) {
          pushUndoStep(
            prev,
            `${target.name}(${fromLabel}→${toLabel}) ↔ ${partner.name} 맞교환`
          );

          const partnerPrevScore = calculateCompositeScore(partner, config.weights);
          const reasonText =
            adjustmentReason || '담임 판단 반 변경 (동성 맞교환·점수 동기화)';

          const targetOrigL =
            target.scoreAdjustment?.originalLearning ?? target.learning;
          const targetOrigB =
            target.scoreAdjustment?.originalBehavior ?? target.behavior;
          const targetOrigS =
            target.scoreAdjustment?.originalSocial ?? target.social;

          const partnerOrigL =
            partner.scoreAdjustment?.originalLearning ?? partner.learning;
          const partnerOrigB =
            partner.scoreAdjustment?.originalBehavior ?? partner.behavior;
          const partnerOrigS =
            partner.scoreAdjustment?.originalSocial ?? partner.social;

          const nextStudents = prev.map((s) => {
            if (s.id === target.id) {
              const noteEntry = `[조정] ${reasonText} (${fromLabel}→${toLabel}, ${partner.name} 맞교환, ${prevScore.toFixed(2)}→${partnerPrevScore.toFixed(2)})`;
              return {
                ...s,
                assignedClassNumber: targetClassNumber,
                learning: partner.learning,
                behavior: partner.behavior,
                social: partner.social,
                note: shouldRecordNote ? appendNote(s.note, noteEntry) : s.note,
                scoreAdjustment: {
                  originalLearning: targetOrigL,
                  originalBehavior: targetOrigB,
                  originalSocial: targetOrigS,
                  previousScore: prevScore,
                  newScore: partnerPrevScore,
                  fromClassNumber,
                  toClassNumber: targetClassNumber,
                  swappedWithName: partner.name,
                  mode: 'swap_sync' as const,
                  reason: reasonText,
                  adjustedAt: nowStr,
                },
              };
            }
            if (s.id === partner.id) {
              const noteEntry = `[조정] ${reasonText} (${toLabel}→${fromLabel}, ${target.name} 맞교환, ${partnerPrevScore.toFixed(2)}→${prevScore.toFixed(2)})`;
              return {
                ...s,
                assignedClassNumber: fromClassNumber,
                learning: target.learning,
                behavior: target.behavior,
                social: target.social,
                note: shouldRecordNote ? appendNote(s.note, noteEntry) : s.note,
                scoreAdjustment: {
                  originalLearning: partnerOrigL,
                  originalBehavior: partnerOrigB,
                  originalSocial: partnerOrigS,
                  previousScore: partnerPrevScore,
                  newScore: prevScore,
                  fromClassNumber: targetClassNumber,
                  toClassNumber: fromClassNumber,
                  swappedWithName: target.name,
                  mode: 'swap_sync' as const,
                  reason: reasonText,
                  adjustedAt: nowStr,
                },
              };
            }
            return s;
          });

          studentsRef.current = nextStudents;
          setStudents(nextStudents);
          notify(
            `${target.name}(${fromLabel}→${toLabel}) ↔ ${partner.name}(${toLabel}→${fromLabel}) 동성 맞교환 및 담임 평가 점수 자동 동기화 완료`
          );
          return;
        }
      }

      // Mode 2 (Solo move + automatic score calibration to target class band)
      pushUndoStep(prev, `${target.name} (${fromLabel}→${toLabel}) 이동`);
      const calibrated = computeCalibratedScoresForTargetClass(
        prev,
        target,
        targetClassNumber,
        config.weights
      );
      const reasonText =
        adjustmentReason || '담임 판단 반 이동 (평가 점수 자동 보정)';
      const noteEntry = `[조정] ${reasonText} (${fromLabel}→${toLabel}, 점수 ${prevScore.toFixed(2)}→${calibrated.composite.toFixed(2)})`;

      const targetOrigL =
        target.scoreAdjustment?.originalLearning ?? target.learning;
      const targetOrigB =
        target.scoreAdjustment?.originalBehavior ?? target.behavior;
      const targetOrigS =
        target.scoreAdjustment?.originalSocial ?? target.social;

      const nextStudents = prev.map((s) =>
        s.id === studentId
          ? {
              ...s,
              assignedClassNumber: targetClassNumber,
              learning: calibrated.learning,
              behavior: calibrated.behavior,
              social: calibrated.social,
              note: shouldRecordNote ? appendNote(s.note, noteEntry) : s.note,
              scoreAdjustment: {
                originalLearning: targetOrigL,
                originalBehavior: targetOrigB,
                originalSocial: targetOrigS,
                previousScore: prevScore,
                newScore: calibrated.composite,
                fromClassNumber,
                toClassNumber: targetClassNumber,
                mode: 'solo_calibrate' as const,
                reason: reasonText,
                adjustedAt: nowStr,
              },
            }
          : s
      );

      studentsRef.current = nextStudents;
      setStudents(nextStudents);
      notify(
        `${target.name} 학생이 ${toLabel}으로 이동되고 평가 점수가 ${calibrated.composite.toFixed(2)}점으로 자동 동기화되었습니다.`
      );
    },
    [config.planRules, config.weights, notify, pushUndoStep]
  );

  // 균형 자동 조정 제안 적용 / 추천 교환 적용 (평가 점수는 바꾸지 않고 반 배정만 고정)
  const handleApplyBalanceMoves = useCallback(
    (
      moves: Array<{ studentId: string; toClass: number; reason: string; swappedWithName?: string }>,
      label: string
    ) => {
      if (moves.length === 0) return;
      const prev = studentsRef.current;
      pushUndoStep(prev, label);
      const useKorean = config.planRules.koreanClassNames;
      const shouldRecordNote = config.planRules.recordAdjustmentNote;
      const nowStr = new Date().toLocaleTimeString('ko-KR', {
        hour: '2-digit',
        minute: '2-digit',
      });
      const moveMap = new Map(moves.map((m) => [m.studentId, m]));
      const nextStudents = prev.map((s) => {
        const m = moveMap.get(s.id);
        if (!m || !s.assignedClassNumber || s.assignedClassNumber === m.toClass) return s;
        const score = calculateCompositeScore(s, config.weights);
        const fromLabel = getClassDisplayName(s.assignedClassNumber, useKorean);
        const toLabel = getClassDisplayName(m.toClass, useKorean);
        const noteEntry = `[균형조정] ${m.reason} (${fromLabel}→${toLabel}${
          m.swappedWithName ? `, ${m.swappedWithName} 맞교환` : ''
        })`;
        return {
          ...s,
          assignedClassNumber: m.toClass,
          note: shouldRecordNote ? appendNote(s.note, noteEntry) : s.note,
          scoreAdjustment: {
            originalLearning: s.scoreAdjustment?.originalLearning ?? s.learning,
            originalBehavior: s.scoreAdjustment?.originalBehavior ?? s.behavior,
            originalSocial: s.scoreAdjustment?.originalSocial ?? s.social,
            previousScore: score,
            newScore: score,
            fromClassNumber: s.assignedClassNumber,
            toClassNumber: m.toClass,
            swappedWithName: m.swappedWithName,
            mode: 'balance_auto' as const,
            reason: `${label}: ${m.reason}`,
            adjustedAt: nowStr,
          },
        };
      });
      studentsRef.current = nextStudents;
      setStudents(nextStudents);
      notify(`${label} 적용 완료 – ${moves.length}명의 반 배정이 조정되었습니다. (되돌리기 가능)`);
    },
    [config.planRules, config.weights, notify, pushUndoStep]
  );

  const handleUpdateBurdenWeights = useCallback(
    (next: NonNullable<SchoolConfig['burdenWeights']>) => {
      setConfig((c) => ({ ...c, burdenWeights: next }));
    },
    []
  );

  const handleSwapStudents = useCallback(
    (
      studentAId: string,
      studentBId: string,
      adjustmentReason?: string,
      syncScores = true
    ) => {
      const prev = studentsRef.current;
      const a = prev.find((s) => s.id === studentAId);
      const b = prev.find((s) => s.id === studentBId);
      if (
        !a ||
        !b ||
        !a.assignedClassNumber ||
        !b.assignedClassNumber ||
        a.assignedClassNumber === b.assignedClassNumber
      ) {
        return;
      }

      const useKorean = config.planRules.koreanClassNames;
      const shouldRecordNote = config.planRules.recordAdjustmentNote;
      const nowStr = new Date().toLocaleTimeString('ko-KR', {
        hour: '2-digit',
        minute: '2-digit',
      });

      const classA = a.assignedClassNumber;
      const classB = b.assignedClassNumber;
      const labelA = getClassDisplayName(classA, useKorean);
      const labelB = getClassDisplayName(classB, useKorean);
      const scoreA = calculateCompositeScore(a, config.weights);
      const scoreB = calculateCompositeScore(b, config.weights);
      const reasonText =
        adjustmentReason ||
        (syncScores
          ? '동학년 협의 맞교환 (점수 동기화)'
          : '동학년 협의 1:1 맞교환');

      pushUndoStep(prev, `${a.name}(${labelA}) ↔ ${b.name}(${labelB}) 맞교환`);

      const aOrigL = a.scoreAdjustment?.originalLearning ?? a.learning;
      const aOrigB = a.scoreAdjustment?.originalBehavior ?? a.behavior;
      const aOrigS = a.scoreAdjustment?.originalSocial ?? a.social;
      const bOrigL = b.scoreAdjustment?.originalLearning ?? b.learning;
      const bOrigB = b.scoreAdjustment?.originalBehavior ?? b.behavior;
      const bOrigS = b.scoreAdjustment?.originalSocial ?? b.social;

      const nextStudents = prev.map((s) => {
        if (s.id === a.id) {
          const noteEntry = syncScores
            ? `[조정] ${reasonText} (${labelA}→${labelB}, ${b.name} 맞교환, ${scoreA.toFixed(2)}→${scoreB.toFixed(2)})`
            : `[조정] ${reasonText} (${labelA}→${labelB})`;
          return {
            ...s,
            assignedClassNumber: classB,
            learning: syncScores ? b.learning : s.learning,
            behavior: syncScores ? b.behavior : s.behavior,
            social: syncScores ? b.social : s.social,
            note: shouldRecordNote ? appendNote(s.note, noteEntry) : s.note,
            scoreAdjustment: syncScores
              ? {
                  originalLearning: aOrigL,
                  originalBehavior: aOrigB,
                  originalSocial: aOrigS,
                  previousScore: scoreA,
                  newScore: scoreB,
                  fromClassNumber: classA,
                  toClassNumber: classB,
                  swappedWithName: b.name,
                  mode: 'swap_sync' as const,
                  reason: reasonText,
                  adjustedAt: nowStr,
                }
              : s.scoreAdjustment ?? null,
          };
        }
        if (s.id === b.id) {
          const noteEntry = syncScores
            ? `[조정] ${reasonText} (${labelB}→${labelA}, ${a.name} 맞교환, ${scoreB.toFixed(2)}→${scoreA.toFixed(2)})`
            : `[조정] ${reasonText} (${labelB}→${labelA})`;
          return {
            ...s,
            assignedClassNumber: classA,
            learning: syncScores ? a.learning : s.learning,
            behavior: syncScores ? a.behavior : s.behavior,
            social: syncScores ? a.social : s.social,
            note: shouldRecordNote ? appendNote(s.note, noteEntry) : s.note,
            scoreAdjustment: syncScores
              ? {
                  originalLearning: bOrigL,
                  originalBehavior: bOrigB,
                  originalSocial: bOrigS,
                  previousScore: scoreB,
                  newScore: scoreA,
                  fromClassNumber: classB,
                  toClassNumber: classA,
                  swappedWithName: a.name,
                  mode: 'swap_sync' as const,
                  reason: reasonText,
                  adjustedAt: nowStr,
                }
              : s.scoreAdjustment ?? null,
          };
        }
        return s;
      });

      studentsRef.current = nextStudents;
      setStudents(nextStudents);
      notify(
        syncScores
          ? `${a.name}(${labelA}) ↔ ${b.name}(${labelB}) 맞교환 및 평가 점수 동기화 완료`
          : `${a.name}(${labelA}) ↔ ${b.name}(${labelB}) 맞교환 완료`
      );
    },
    [config.planRules, config.weights, notify, pushUndoStep]
  );

  const handleUndoSteps = useCallback(
    (stepsCount = 1) => {
      const history = assignmentHistoryRef.current;
      if (history.length === 0) return;

      const count = Math.max(1, Math.min(stepsCount, history.length));
      const removedEntries = history.slice(history.length - count);
      const targetEntry = removedEntries[0];
      const remainingHistory = history.slice(0, history.length - count);

      // Build redo entries so each undone step can be cleanly stepped forward again
      const currentSnap = createStudentSnapshot(studentsRef.current);
      const newRedoEntries: UndoStepEntry[] = [];
      for (let i = removedEntries.length - 1; i >= 0; i--) {
        const entry = removedEntries[i];
        const postActionSnap =
          i === removedEntries.length - 1
            ? currentSnap
            : removedEntries[i + 1].snapshot;
        newRedoEntries.push({
          id: `redo-${entry.id}`,
          label: entry.label,
          timestamp: entry.timestamp,
          snapshot: postActionSnap,
        });
      }

      const nextStudents = applyStudentSnapshot(
        studentsRef.current,
        targetEntry.snapshot
      );
      const nextRedo = [
        ...redoHistoryRef.current,
        ...newRedoEntries,
      ].slice(-MAX_UNDO_HISTORY);

      studentsRef.current = nextStudents;
      assignmentHistoryRef.current = remainingHistory;
      redoHistoryRef.current = nextRedo;

      setStudents(nextStudents);
      setAssignmentHistory(remainingHistory);
      setRedoHistory(nextRedo);

      if (count === 1) {
        notify(`되돌리기 완료: "${targetEntry.label}" 이전 상태로 복원했습니다.`);
      } else {
        notify(
          `${count}단계 되돌리기 완료: "${targetEntry.label}" 이전 상태로 복원했습니다.`
        );
      }
    },
    [notify]
  );

  const handleUndo = useCallback(() => {
    handleUndoSteps(1);
  }, [handleUndoSteps]);

  const handleRedo = useCallback(() => {
    const redoStack = redoHistoryRef.current;
    if (redoStack.length === 0) return;

    const entryToRedo = redoStack[redoStack.length - 1];
    const remainingRedo = redoStack.slice(0, -1);

    const undoEntry: UndoStepEntry = {
      id: `undo-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      label: entryToRedo.label,
      timestamp: entryToRedo.timestamp,
      snapshot: createStudentSnapshot(studentsRef.current),
    };

    const nextStudents = applyStudentSnapshot(
      studentsRef.current,
      entryToRedo.snapshot
    );
    const nextHistory = [
      ...assignmentHistoryRef.current.slice(-(MAX_UNDO_HISTORY - 1)),
      undoEntry,
    ];

    studentsRef.current = nextStudents;
    assignmentHistoryRef.current = nextHistory;
    redoHistoryRef.current = remainingRedo;

    setStudents(nextStudents);
    setAssignmentHistory(nextHistory);
    setRedoHistory(remainingRedo);

    notify(`다시 실행 완료: "${entryToRedo.label}" 작업을 복원했습니다.`);
  }, [notify]);

  const undoHistoryItems = useMemo<UndoHistoryItem[]>(
    () =>
      assignmentHistory.map(({ id, label, timestamp }) => ({
        id,
        label,
        timestamp,
      })),
    [assignmentHistory]
  );

  const lastRedoLabel =
    redoHistory.length > 0 ? redoHistory[redoHistory.length - 1].label : null;

  const handleExportExcel = useCallback(() => {
    if (baseRole === 'teacher') {
      notify('최종 반편성표 엑셀은 메인 관리자 화면에서만 내려받을 수 있습니다.');
      return;
    }
    exportAssignmentToExcel(config, homerooms, students, classStats, conflicts)
      .then(() => {
        notify(
          `${config.schoolName} 최종 반편성표 엑셀(.xlsx) 파일이 다운로드되었습니다.`
        );
      })
      .catch(() => {
        notify('엑셀 파일 생성 중 오류가 발생했습니다. 다시 시도해 주세요.');
      });
  }, [baseRole, config, homerooms, students, classStats, conflicts, notify]);

  const authenticatedHomeroom = authenticatedHomeroomId
    ? homerooms.find((h) => h.id === authenticatedHomeroomId) || null
    : null;
  const mainAdminHomeroom = config.mainAdminHomeroomId
    ? homerooms.find((h) => h.id === config.mainAdminHomeroomId) || null
    : null;
  const mainAdminLabel = mainAdminHomeroom
    ? `${mainAdminHomeroom.classNumber}반 ${mainAdminHomeroom.teacherName || '미지정'} 선생님`
    : '메인 관리자';

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {showIntro && <IntroSplash onDone={() => setShowIntro(false)} />}
      <Header
        activeView={activeView}
        isMainAdminUser={isMainAdminUser}
        isTeacherPreview={isTeacherPreview}
        authenticatedHomeroomLabel={
          authenticatedHomeroom
            ? `${authenticatedHomeroom.classNumber}반 ${authenticatedHomeroom.teacherName || '담임'}`
            : null
        }
        autoLockMinutes={config.autoLockMinutes ?? 10}
        maskStudentNames={maskStudentNames}
        onToggleMaskStudentNames={() => {
          setMaskStudentNames((prev) => {
            const next = !prev;
            notify(
              next
                ? '실명 가리기 모드가 활성화되었습니다. 모든 학생 이름이 김*수 형식으로 마스킹됩니다.'
                : '실명 가리기 모드가 해제되었습니다.'
            );
            return next;
          });
        }}
        onSelectView={handleSelectView}
        onTeacherLogout={
          baseRole === 'teacher' && authenticatedHomeroomId ? handleTeacherLogout : undefined
        }
        onExportExcel={handleExportExcel}
        onOpenFinalizeModal={() => setShowFinalizeModal(true)}
        onLockNow={handleLockScreenNow}
        onExitTeacherPreview={handleExitTeacherPreview}
      />

      {temporaryRetentionUntil && isMainAdminUser && (
        <div className="bg-amber-50 border-b border-amber-200 px-4 sm:px-6 lg:px-8 py-2">
          <div className="max-w-[1920px] mx-auto flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              임시 보관 모드 적용 중 ·{' '}
              {new Date(temporaryRetentionUntil).toLocaleString('ko-KR', {
                month: 'long',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              })}{' '}
              이후 24시간 자동 파기 예정입니다.
            </span>
            <button
              type="button"
              onClick={() => setShowFinalizeModal(true)}
              className="text-[11px] font-semibold text-rose-700 hover:text-rose-800 underline underline-offset-2"
            >
              지금 즉시 완전 삭제 / 다시 백업
            </button>
          </div>
        </div>
      )}

      {activeView === 'setup' && (
        <SetupView
          config={config}
          homerooms={homerooms}
          students={students}
          isMainAdminUser={isMainAdminUser}
          authenticatedHomeroomId={authenticatedHomeroomId}
          roomId={roomId}
          roomInviteUrl={roomInviteUrl}
          roomAdminUrl={roomAdminUrl}
          isRoomConnected={Boolean(roomId && roomToken)}
          roomCode={roomCode}
          onReconnectRoom={handleOpenReconnectRoom}
          isCreatingRoom={isCreatingRoom}
          isSyncingRoom={isSyncingRoom}
          lastSyncedAt={lastSyncedAt}
          onUpdateConfig={handleUpdateConfig}
          onSelectSchool={handleSelectSchool}
          onOpenRestoreBackup={() => setShowRestoreBackupModal(true)}
          onUpdatePlanRules={handleUpdatePlanRules}
          onApplyAnalyzedPlan={handleApplyAnalyzedPlan}
          onChangeCurrentClassCount={handleChangeCurrentClassCount}
          onChangeTargetClassCount={handleChangeTargetClassCount}
          onUpdateTeacherName={handleUpdateTeacherName}
          onSetMainAdmin={handleSetMainAdmin}
          onRegenerateCode={handleRegenerateCode}
          onRegenerateAllCodes={handleRegenerateAllCodes}
          onCreateInviteLink={handleCreateInviteLink}
          onSyncRoomNow={() => pullRoomUpdates(false)}
          onPreviewTeacherMode={handlePreviewTeacherMode}
          onLockScreenNow={handleLockScreenNow}
          onResetSampleData={handleResetSampleData}
          onClearAllStudents={handleClearAllStudents}
          onGoToLogin={handleGoToLogin}
          onQuickEnterClass={handleQuickEnterClass}
          onNotify={notify}
        />
      )}

      {activeView === 'login' && (
        <LoginView
          config={config}
          homerooms={homerooms}
          students={students}
          prefillClassId={prefillLoginClassId}
          isMainAdminUser={isMainAdminUser}
          isConnectedRoom={Boolean(roomId)}
          onSelectSchool={handleSelectSchool}
          onOpenRestoreBackup={() => setShowRestoreBackupModal(true)}
          onAuthenticateWithCode={handleAuthenticateWithCode}
        />
      )}

      {activeView === 'eval' && (
        <EvaluationView
          config={config}
          homerooms={homerooms}
          activeHomeroomId={activeHomeroomId}
          students={students}
          isMainAdminUser={isMainAdminUser}
          maskStudentNames={maskStudentNames}
          onSwitchHomeroom={setActiveHomeroomId}
          onUpdateStudent={handleUpdateStudent}
          onAddStudent={handleAddStudent}
          onBulkAddStudents={handleBulkAddStudents}
          onDeleteStudent={handleDeleteStudent}
          onClearHomeroomStudents={handleClearHomeroomStudents}
          onClearAllStudents={handleClearAllStudents}
          onReorderStudentPosition={handleReorderStudentPosition}
          onSortHomeroomByName={handleSortHomeroomByName}
          onReorderTiedStudent={handleReorderTiedStudent}
          onAddRelation={handleAddRelation}
          onRemoveRelation={handleRemoveRelation}
          onRestoreOriginalScore={handleRestoreOriginalScore}
          onSubmitHomeroom={handleSubmitHomeroom}
        />
      )}

      {activeView === 'grade' && (
        <GradeBoardView
          config={config}
          homerooms={homerooms}
          students={students}
          classStats={classStats}
          conflicts={conflicts}
          maskStudentNames={maskStudentNames}
          canUndo={assignmentHistory.length > 0}
          undoSteps={undoHistoryItems}
          redoCount={redoHistory.length}
          lastRedoLabel={lastRedoLabel}
          onRunAutoAssign={handleRunAutoAssign}
          onMoveStudent={handleMoveStudent}
          onSwapStudents={handleSwapStudents}
          onApplyBalanceMoves={handleApplyBalanceMoves}
          onUpdateBurdenWeights={handleUpdateBurdenWeights}
          onRestoreOriginalScore={handleRestoreOriginalScore}
          onUndo={handleUndo}
          onUndoSteps={handleUndoSteps}
          onRedo={handleRedo}
          onExportExcel={handleExportExcel}
        />
      )}

      <FinalizeAssignmentModal
        isOpen={showFinalizeModal}
        config={config}
        homerooms={homerooms}
        students={students}
        hasActiveRoom={Boolean(roomId)}
        onClose={handleCloseFinalizeModal}
        onPurgeAllData={handlePurgeAllData}
        onKeepTemporary24h={handleKeepTemporary24h}
      />

      <RoomAdminAuthModal
        isOpen={roomAuthModal !== null}
        mode={roomAuthModal ?? 'create'}
        defaultRoomCode={roomId ?? urlBoot.urlRoomId ?? ''}
        isBusy={isCreatingRoom}
        errorMessage={roomAuthError}
        onClose={() => setRoomAuthModal(null)}
        onSubmit={({ password, roomCode }) => {
          if (roomAuthModal === 'create') void submitCreateRoom(password);
          else void submitReconnectRoom(roomCode, password);
        }}
      />

      <RestoreBackupModal
        isOpen={showRestoreBackupModal}
        onClose={() => setShowRestoreBackupModal(false)}
        onRestored={handleRestoreEncryptedBackup}
      />

      {/* Main Admin Initial / Auto-Timeout / Manual Lock Screen (Item 4 & 5) */}
      {teacherLocked && baseRole === 'teacher' && authenticatedHomeroom && (
        <TeacherLockOverlay
          classLabel={`${authenticatedHomeroom.classNumber}반`}
          expectedCode={authenticatedHomeroom.authCode}
          onUnlock={() => {
            setTeacherLocked(false);
            lastActivityRef.current = Date.now();
          }}
          onLogout={handleTeacherLogout}
        />
      )}

      {isLocked && baseRole === 'admin' && (
        <LockScreen
          schoolName={config.schoolName}
          gradeLabel={config.gradeLabel}
          mainAdminLabel={mainAdminLabel}
          autoLockMinutes={config.autoLockMinutes ?? 10}
          lockReason={lockReason}
          onUnlocked={handleUnlocked}
        />
      )}

      {baseRole === 'admin' && authLockAlert && (
        <div
          role="alert"
          className="fixed bottom-20 left-1/2 -translate-x-1/2 z-40 max-w-xl w-[calc(100%-2rem)] px-4 py-3 rounded-xl bg-rose-700 text-white text-xs font-semibold shadow-xl"
        >
          보안 경고: 담임 인증번호 입력 실패가 30회를 넘어 이 방의 담임 로그인이 차단되었습니다.
          누군가 번호를 추측하고 있을 수 있습니다. [1. 학교·담임 설정]에서 <b>전체 인증번호 재발급</b>을
          누르고 새 번호를 담임교사에게 다시 전달해 주세요.
        </div>
      )}

      <footer className="mt-10 mb-6 border-t border-slate-200 pt-4">
        <CopyrightNotice iconSize={22} />
      </footer>

      {/* Non-intrusive Toast Notification */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 bg-slate-900 text-white text-xs font-medium px-4 py-3 rounded-lg shadow-lg max-w-sm"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
}
