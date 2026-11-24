import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Header } from './components/Header';
import { SetupView } from './components/SetupView';
import { LoginView } from './components/LoginView';
import { EvaluationView } from './components/EvaluationView';
import {
  GradeBoardView,
  MoveSyncStrategy,
  UndoHistoryItem,
} from './components/GradeBoardView';
import { GitHubExportModal } from './components/GitHubExportModal';
import { LockScreen } from './components/LockScreen';
import { createInitialSeedData } from './data/seedData';
import {
  AssignmentPlanRules,
  AutoLockMinutes,
  Gender,
  HomeroomClass,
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

const STORAGE_KEY = 'smart_class_assignment_v2';

interface PersistedState {
  config: SchoolConfig;
  homerooms: HomeroomClass[];
  students: Student[];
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
  };
}

function loadInitialState(): PersistedState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as PersistedState;
      if (
        parsed &&
        parsed.config &&
        Array.isArray(parsed.homerooms) &&
        parsed.homerooms.length >= 2 &&
        Array.isArray(parsed.students)
      ) {
        return normalizeLoadedState(parsed);
      }
    }
  } catch {
    // Fallback to fresh seed data
  }
  return createInitialSeedData();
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
} {
  try {
    const params = new URLSearchParams(window.location.search);
    const rawRoom = params.get('room')?.trim() || '';
    const validRoom = /^[A-Za-z0-9_-]{8,32}$/.test(rawRoom) ? rawRoom : null;
    const isTeacher = params.get('role') === 'teacher' || Boolean(validRoom);
    return { urlRoomId: validRoom, isTeacherInviteLink: isTeacher };
  } catch {
    return { urlRoomId: null, isTeacherInviteLink: false };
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
  const [isLocked, setIsLocked] = useState<boolean>(!urlBoot.isTeacherInviteLink);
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
  const [roomId, setRoomId] = useState<string | null>(urlBoot.urlRoomId);
  const [roomToken, setRoomToken] = useState<string | null>(null);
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
  const [showGitHubModal, setShowGitHubModal] = useState(false);

  const notify = useCallback((message: string) => {
    setToastMessage(message);
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  // Persist to localStorage automatically (Main Admin local mode)
  useEffect(() => {
    if (baseRole === 'teacher') return;
    try {
      const payload: PersistedState = { config, homerooms, students };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }
  }, [baseRole, config, homerooms, students]);

  // Fetch room metadata when joining via invite link (?room=...)
  useEffect(() => {
    if (!urlBoot.urlRoomId) return;
    let cancelled = false;
    const fetchInitialRoom = async () => {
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
  }, [notify, urlBoot.urlRoomId]);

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

      if (baseRole === 'admin') {
        if (!isLocked) {
          setIsTeacherPreview(false);
          setIsLocked(true);
          setLockReason('timeout');
        }
      } else if (authenticatedHomeroomId) {
        setAuthenticatedHomeroomId(null);
        setRoomToken(null);
        setActiveView('login');
        lastActivityRef.current = Date.now();
        notify(
          `${config.autoLockMinutes ?? 10}분 동안 입력이 없어 자동 잠금되었습니다. 6자리 인증번호로 다시 로그인해 주세요.`
        );
      }
    }, 1000);

    return () => {
      events.forEach((ev) => window.removeEventListener(ev, recordActivity));
      window.clearInterval(timer);
    };
  }, [authenticatedHomeroomId, baseRole, config.autoLockMinutes, isLocked, notify]);

  const roomInviteUrl = useMemo(() => {
    if (!roomId || typeof window === 'undefined') return null;
    return `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(
      roomId
    )}&role=teacher`;
  }, [roomId]);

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
        if (!res.ok) return;
        const data = (await res.json()) as {
          version: number;
          updatedAt: string;
          workspace: PersistedState;
        };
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
    [notify, roomId, roomToken]
  );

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
            ? { config, homerooms, students }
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
        if (res.ok) {
          const data = (await res.json()) as { version: number; updatedAt: string };
          roomVersionRef.current = data.version;
          setLastSyncedAt(formatClockTime(data.updatedAt));
        }
      } catch {
        // Ignore transient sync error; next edit or poll will recover
      } finally {
        isPushingRef.current = false;
      }
    }, 650);

    return () => window.clearTimeout(timeout);
  }, [authenticatedHomeroomId, baseRole, config, homerooms, isLocked, roomId, roomToken, students]);

  const handleCreateInviteLink = useCallback(async () => {
    setIsCreatingRoom(true);
    try {
      const res = await fetch('/api/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ config, homerooms, students }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.roomId || !data.adminToken) {
        notify(
          typeof data?.error === 'string'
            ? data.error
            : '접속 링크 생성에 실패했습니다. 잠시 후 다시 시도해 주세요.'
        );
        return;
      }
      skipNextPushRef.current = true;
      roomVersionRef.current = data.version ?? 1;
      setRoomId(data.roomId);
      setRoomToken(data.adminToken);
      setLastSyncedAt(formatClockTime(data.updatedAt || new Date().toISOString()));
      notify('담임교사 공동작업 접속 링크가 생성되었습니다. 링크를 복사해 각 반 담임교사에게 전달하세요.');
    } catch {
      notify('서버와 통신하지 못해 접속 링크를 생성하지 못했습니다.');
    } finally {
      setIsCreatingRoom(false);
    }
  }, [config, homerooms, notify, students]);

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
    setStudents(fresh.students);
    setActiveHomeroomId(fresh.homerooms[0].id);
    assignmentHistoryRef.current = [];
    redoHistoryRef.current = [];
    setAssignmentHistory([]);
    setRedoHistory([]);
    window.localStorage.removeItem(STORAGE_KEY);
    notify('초기 샘플 데이터(새말초등학교 3학년 6개 반, 129명)로 복원되었습니다.');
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
      if (!isMainAdminUser && !authenticatedHomeroomId && (view === 'eval' || view === 'grade')) {
        notify('먼저 6자리 인증번호로 담임교사 인증을 완료해 주세요.');
        setActiveView('login');
        return;
      }
      setActiveView(view);
    },
    [authenticatedHomeroomId, isMainAdminUser, notify]
  );

  const handleGoToLogin = useCallback((prefillClassId?: string) => {
    setPrefillLoginClassId(prefillClassId ?? null);
    setActiveView('login');
  }, []);

  const handleAuthenticateWithCode = useCallback(
    async (authCode: string): Promise<{ ok: boolean; error?: string }> => {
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
    setIsTeacherPreview(false);
    setIsLocked(true);
    setLockReason('manual');
  }, [baseRole]);

  const handleUnlocked = useCallback(
    (passwordUpdated?: boolean) => {
      lastActivityRef.current = Date.now();
      setIsLocked(false);
      if (passwordUpdated) {
        notify('개인 비밀번호가 안전하게 설정되었으며 잠금이 해제되었습니다.');
      } else {
        notify('메인 관리자 잠금이 해제되었습니다.');
      }
    },
    [notify]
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
    exportAssignmentToExcel(config, homerooms, students, classStats, conflicts)
      .then(() => {
        notify(
          `${config.schoolName} 최종 반편성표 엑셀(.xlsx) 파일이 다운로드되었습니다.`
        );
      })
      .catch(() => {
        notify('엑셀 파일 생성 중 오류가 발생했습니다. 다시 시도해 주세요.');
      });
  }, [config, homerooms, students, classStats, conflicts, notify]);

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
        onSelectView={handleSelectView}
        onExportExcel={handleExportExcel}
        onOpenGitHubExport={() => setShowGitHubModal(true)}
        onLockNow={handleLockScreenNow}
        onExitTeacherPreview={handleExitTeacherPreview}
      />

      {activeView === 'setup' && (
        <SetupView
          config={config}
          homerooms={homerooms}
          students={students}
          isMainAdminUser={isMainAdminUser}
          authenticatedHomeroomId={authenticatedHomeroomId}
          roomId={roomId}
          roomInviteUrl={roomInviteUrl}
          isCreatingRoom={isCreatingRoom}
          isSyncingRoom={isSyncingRoom}
          lastSyncedAt={lastSyncedAt}
          onUpdateConfig={handleUpdateConfig}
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
          canUndo={assignmentHistory.length > 0}
          undoSteps={undoHistoryItems}
          redoCount={redoHistory.length}
          lastRedoLabel={lastRedoLabel}
          onRunAutoAssign={handleRunAutoAssign}
          onMoveStudent={handleMoveStudent}
          onSwapStudents={handleSwapStudents}
          onRestoreOriginalScore={handleRestoreOriginalScore}
          onUndo={handleUndo}
          onUndoSteps={handleUndoSteps}
          onRedo={handleRedo}
          onExportExcel={handleExportExcel}
        />
      )}

      <GitHubExportModal
        isOpen={showGitHubModal}
        onClose={() => setShowGitHubModal(false)}
        onNotify={notify}
      />

      {/* Main Admin Initial / Auto-Timeout / Manual Lock Screen (Item 4 & 5) */}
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
