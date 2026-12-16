import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BalanceAdvisorPanel } from './BalanceAdvisorPanel';
import {
  DEFAULT_BURDEN_WEIGHTS,
  computeClassBalance,
  recommendSwapPartners,
  studentBurden,
  type BurdenWeights,
} from '../utils/balanceAdvisor';
import {
  AlertTriangle,
  ArrowLeftRight,
  Bell,
  CheckCircle2,
  ChevronDown,
  Download,
  Filter,
  GripVertical,
  History,
  Pencil,
  Redo2,
  RotateCcw,
  Search,
  ShieldCheck,
  Shuffle,
  SlidersHorizontal,
  Undo2,
  Users,
  X,
} from 'lucide-react';
import {
  ConflictAlert,
  HomeroomClass,
  NewClassStats,
  SchoolConfig,
  Student,
} from '../types/classAssignment';
import {
  calculateCompositeScore,
  computeCalibratedScoresForTargetClass,
  CONFLICT_LABELS,
  findBestSwapPartner,
  getAcademicTraitLabels,
  getBehaviorTraitLabels,
  getClassDisplayName,
  hasSpecialNeeds,
  RELATION_LABELS,
} from '../utils/assignmentEngine';
import { SpecialTraitsChartPanel } from './SpecialTraitsChartPanel';
import { buildHighlightIndex, HIGHLIGHT_ORDER, HIGHLIGHT_STYLES } from '../utils/studentHighlight';
import { maskStudentName, maskStudentNamesInText } from '../utils/cryptoBackup';

export type MoveSyncStrategy = 'swap_sync' | 'solo_calibrate';

export interface UndoHistoryItem {
  id: string;
  label: string;
  timestamp: string;
}

interface GradeBoardViewProps {
  config: SchoolConfig;
  homerooms: HomeroomClass[];
  students: Student[];
  classStats: NewClassStats[];
  conflicts: ConflictAlert[];
  maskStudentNames: boolean;
  canUndo: boolean;
  undoSteps: UndoHistoryItem[];
  redoCount: number;
  lastRedoLabel?: string | null;
  onRunAutoAssign: () => void;
  onMoveStudent: (
    studentId: string,
    targetClassNumber: number,
    adjustmentReason?: string,
    moveMode?: MoveSyncStrategy
  ) => void;
  onSwapStudents: (
    studentAId: string,
    studentBId: string,
    adjustmentReason?: string,
    syncScores?: boolean
  ) => void;
  onRestoreOriginalScore: (studentId: string) => void;
  onApplyBalanceMoves: (
    moves: Array<{ studentId: string; toClass: number; reason: string; swappedWithName?: string }>,
    label: string
  ) => void;
  onUpdateBurdenWeights: (next: BurdenWeights) => void;
  onUndo: () => void;
  onUndoSteps: (stepsCount: number) => void;
  onRedo: () => void;
  onExportExcel: () => void;
}

const CLASS_HEADER_ACCENTS = [
  'bg-indigo-50/70 text-indigo-900',
  'bg-emerald-50/70 text-emerald-900',
  'bg-sky-50/70 text-sky-900',
  'bg-violet-50/70 text-violet-900',
  'bg-amber-50/70 text-amber-900',
  'bg-rose-50/70 text-rose-900',
];

export const GradeBoardView: React.FC<GradeBoardViewProps> = ({
  config,
  homerooms,
  students,
  classStats,
  conflicts,
  maskStudentNames,
  canUndo,
  undoSteps,
  redoCount,
  lastRedoLabel,
  onRunAutoAssign,
  onMoveStudent,
  onSwapStudents,
  onRestoreOriginalScore,
  onApplyBalanceMoves,
  onUpdateBurdenWeights,
  onUndo,
  onUndoSteps,
  onRedo,
  onExportExcel,
}) => {
  const allStudentNames = useMemo(
    () => students.map((s) => s.name).filter((n) => n.trim().length > 0),
    [students]
  );
  const formatName = (raw: string) => maskStudentName(raw, maskStudentNames);
  const formatText = (raw: string) =>
    maskStudentNamesInText(raw, allStudentNames, maskStudentNames);

  const [editMode, setEditMode] = useState(true);

  // 특이사항 균형(지도 부담 지수) – 드래그 미리보기·교환 추천용
  const burdenWeights: BurdenWeights = useMemo(
    () => ({ ...DEFAULT_BURDEN_WEIGHTS, ...(config.burdenWeights ?? {}) }),
    [config.burdenWeights]
  );
  const labelOfClass = useCallback(
    (n: number) => getClassDisplayName(n, config.planRules.koreanClassNames),
    [config.planRules.koreanClassNames]
  );
  const classBalances = useMemo(
    () => computeClassBalance(students, config.classCount, config.weights, burdenWeights),
    [students, config.classCount, config.weights, burdenWeights]
  );
  const [moveStrategy, setMoveStrategy] = useState<MoveSyncStrategy>('swap_sync');
  const [syncScoresOnManualSwap, setSyncScoresOnManualSwap] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [originFilter, setOriginFilter] = useState<string>('all');
  const [originFilterMode, setOriginFilterMode] = useState<'filter' | 'highlight'>('filter');
  const [specialOnlyHighlight, setSpecialOnlyHighlight] = useState(false);

  // Imbalance warning thresholds (configurable by teacher)
  const [genderThreshold, setGenderThreshold] = useState<number>(60);
  const [specialThreshold, setSpecialThreshold] = useState<number>(20);
  const [showThresholdPanel, setShowThresholdPanel] = useState<boolean>(false);

  // Individual adjustment advisory modal state
  const [showAdvisoryModal, setShowAdvisoryModal] = useState<boolean>(false);
  const lastAlertSignatureRef = useRef<string>('');

  // Step-by-step undo history popover state
  const [showUndoMenu, setShowUndoMenu] = useState<boolean>(false);
  const undoMenuRef = useRef<HTMLDivElement | null>(null);

  const latestUndoStep =
    undoSteps.length > 0 ? undoSteps[undoSteps.length - 1] : null;

  // Close undo history menu when clicking outside or pressing Escape
  useEffect(() => {
    if (!showUndoMenu) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (
        undoMenuRef.current &&
        !undoMenuRef.current.contains(e.target as Node)
      ) {
        setShowUndoMenu(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowUndoMenu(false);
    };
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKey);
    };
  }, [showUndoMenu]);

  // Close history popover automatically when stack becomes empty
  useEffect(() => {
    if (undoSteps.length === 0 && showUndoMenu) {
      setShowUndoMenu(false);
    }
  }, [undoSteps.length, showUndoMenu]);

  // Keyboard shortcuts: Ctrl+Z / Cmd+Z (1-step Undo), Ctrl+Shift+Z / Ctrl+Y (Redo)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        if (canUndo) {
          e.preventDefault();
          onUndo();
        }
      } else if ((key === 'z' && e.shiftKey) || key === 'y') {
        if (redoCount > 0) {
          e.preventDefault();
          onRedo();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [canUndo, redoCount, onUndo, onRedo]);

  // Drag-and-drop state
  const [draggingStudentId, setDraggingStudentId] = useState<string | null>(null);
  const [dragOverClass, setDragOverClass] = useState<number | null>(null);

  // Student inspection / manual move & swap modal
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [swapClassFilter, setSwapClassFilter] = useState<number>(1);
  const [adjustmentReason, setAdjustmentReason] = useState<string>('');
  const [highlightedConflictIds, setHighlightedConflictIds] = useState<Set<string>>(
    new Set()
  );

  const useKoreanNames = config.planRules.koreanClassNames;
  const mainAdminHomeroom =
    homerooms.find((h) => h.id === config.mainAdminHomeroomId) || null;
  const adjustedStudentsCount = useMemo(
    () => students.filter((s) => Boolean(s.scoreAdjustment)).length,
    [students]
  );

  const homeroomMap = useMemo(() => {
    const map = new Map<string, HomeroomClass>();
    homerooms.forEach((h) => map.set(h.id, h));
    return map;
  }, [homerooms]);

  const highlightIndex = useMemo(() => buildHighlightIndex(students), [students]);

  const conflictStudentIds = useMemo(() => {
    const set = new Set<string>();
    conflicts.forEach((c) => {
      set.add(c.studentAId);
      set.add(c.studentBId);
    });
    return set;
  }, [conflicts]);

  const submittedHomeroomsCount = homerooms.filter(
    (h) => h.status === 'submitted'
  ).length;

  const totalEffectiveStudents = useMemo(
    () => students.filter((s) => !s.transferPlanned).length,
    [students]
  );

  const hasUnevenClassHeadcount =
    totalEffectiveStudents % config.classCount !== 0;

  // Compute gender ratio & special-needs ratio warnings per class
  const classMetricsMap = useMemo(() => {
    const map = new Map<
      number,
      {
        malePercent: number;
        femalePercent: number;
        dominantGender: 'M' | 'F' | 'E';
        dominantPercent: number;
        specialPercent: number;
        isGenderWarning: boolean;
        isSpecialWarning: boolean;
        hasWarning: boolean;
      }
    >();

    for (const stat of classStats) {
      const malePercent =
        stat.total > 0 ? Math.round((stat.maleCount / stat.total) * 100) : 0;
      const femalePercent = stat.total > 0 ? 100 - malePercent : 0;
      const dominantGender: 'M' | 'F' | 'E' =
        malePercent > femalePercent
          ? 'M'
          : femalePercent > malePercent
          ? 'F'
          : 'E';
      const dominantPercent = Math.max(malePercent, femalePercent);
      const specialPercent =
        stat.total > 0
          ? Math.round((stat.specialNeedsTotal / stat.total) * 100)
          : 0;
      const isGenderWarning =
        stat.total > 0 && dominantPercent >= genderThreshold;
      const isSpecialWarning =
        stat.total > 0 && specialPercent >= specialThreshold;

      map.set(stat.classNumber, {
        malePercent,
        femalePercent,
        dominantGender,
        dominantPercent,
        specialPercent,
        isGenderWarning,
        isSpecialWarning,
        hasWarning: isGenderWarning || isSpecialWarning,
      });
    }
    return map;
  }, [classStats, genderThreshold, specialThreshold]);

  const warningClassesCount = useMemo(() => {
    let count = 0;
    classMetricsMap.forEach((m) => {
      if (m.hasWarning) count++;
    });
    return count;
  }, [classMetricsMap]);

  // Grade-wide gender summary & spread metrics (live-synced with board edits)
  const gradeGenderSummary = useMemo(() => {
    const activeMaleCounts = classStats.map((st) =>
      st.students.filter(
        (s) =>
          s.gender === 'M' &&
          (!config.planRules.compensateTransferHeadcount || !s.transferPlanned)
      ).length
    );
    const activeFemaleCounts = classStats.map((st) =>
      st.students.filter(
        (s) =>
          s.gender === 'F' &&
          (!config.planRules.compensateTransferHeadcount || !s.transferPlanned)
      ).length
    );
    const activeTotals = classStats.map((st) => st.effectiveTotal);
    const totalMales = classStats.reduce((sum, st) => sum + st.maleCount, 0);
    const totalFemales = classStats.reduce((sum, st) => sum + st.femaleCount, 0);
    const maleSpread =
      activeMaleCounts.length > 0
        ? Math.max(...activeMaleCounts) - Math.min(...activeMaleCounts)
        : 0;
    const femaleSpread =
      activeFemaleCounts.length > 0
        ? Math.max(...activeFemaleCounts) - Math.min(...activeFemaleCounts)
        : 0;
    const headcountSpread =
      activeTotals.length > 0
        ? Math.max(...activeTotals) - Math.min(...activeTotals)
        : 0;

    return {
      totalMales,
      totalFemales,
      maleSpread,
      femaleSpread,
      headcountSpread,
    };
  }, [classStats, config.planRules.compensateTransferHeadcount]);

  // Existing homeroom total student counts for the quick filter pill bar
  const originHomeroomCounts = useMemo(() => {
    const map = new Map<string, { total: number; male: number; female: number }>();
    for (const hr of homerooms) {
      map.set(hr.id, { total: 0, male: 0, female: 0 });
    }
    for (const s of students) {
      const entry = map.get(s.homeroomId);
      if (entry) {
        entry.total += 1;
        if (s.gender === 'M') entry.male += 1;
        else entry.female += 1;
      }
    }
    return map;
  }, [homerooms, students]);

  // Structured individual adjustment advisories for the alert modal
  const adjustmentAdvisories = useMemo(() => {
    const items: Array<{
      id: string;
      severity: 'critical' | 'warning';
      category: string;
      title: string;
      detail: string;
      recommendation: string;
      conflictAlert?: ConflictAlert;
    }> = [];

    // 1. Hard conflicts (학폭분리, 갈등분리, 동명이인, 쌍생아)
    for (const alert of conflicts) {
      items.push({
        id: `conflict-${alert.id}`,
        severity: alert.severity === 'critical' ? 'critical' : 'warning',
        category: CONFLICT_LABELS[alert.type],
        title: alert.message,
        detail: `${alert.studentAName} · ${alert.studentBName} 학생이 편성 조건과 충돌하고 있습니다.`,
        recommendation:
          alert.type === 'twin_same'
            ? '두 쌍생아 중 1명을 같은 반으로 이동·맞교환해 주세요.'
            : '대상 학생 중 1명을 다른 반 동성 학생과 맞교환해 주세요.',
        conflictAlert: alert,
      });
    }

    // 2. Inter-class gender spread > 1
    if (
      students.length > 0 &&
      (gradeGenderSummary.maleSpread > 1 || gradeGenderSummary.femaleSpread > 1)
    ) {
      const sortedByMale = [...classStats].sort((a, b) => b.maleCount - a.maleCount);
      const sortedByFemale = [...classStats].sort(
        (a, b) => b.femaleCount - a.femaleCount
      );
      const highM = sortedByMale[0];
      const lowM = sortedByMale[sortedByMale.length - 1];
      const highF = sortedByFemale[0];
      const lowF = sortedByFemale[sortedByFemale.length - 1];

      items.push({
        id: `gender-spread-${gradeGenderSummary.maleSpread}-${gradeGenderSummary.femaleSpread}`,
        severity: 'warning',
        category: '성비 편차',
        title: `반별 성비 편차 조정 필요 (남 ±${gradeGenderSummary.maleSpread}명 · 여 ±${gradeGenderSummary.femaleSpread}명)`,
        detail:
          gradeGenderSummary.maleSpread > 1
            ? `${highM.classLabel}(남 ${highM.maleCount}명)과 ${lowM.classLabel}(남 ${lowM.maleCount}명)의 남학생 수 차이가 2명 이상입니다.`
            : `${highF.classLabel}(여 ${highF.femaleCount}명)과 ${lowF.classLabel}(여 ${lowF.femaleCount}명)의 여학생 수 차이가 2명 이상입니다.`,
        recommendation:
          gradeGenderSummary.maleSpread > 1
            ? `${highM.classLabel} 남학생 1명과 ${lowM.classLabel} 여학생 1명을 맞교환하거나 [자동 반편성 재실행]을 눌러 주세요.`
            : `${highF.classLabel} 여학생 1명과 ${lowF.classLabel} 남학생 1명을 맞교환하거나 [자동 반편성 재실행]을 눌러 주세요.`,
      });
    }

    // 3. Per-class gender threshold warning (only if intra-class diff >= 2 or threshold exceeded)
    for (const stat of classStats) {
      const m = classMetricsMap.get(stat.classNumber);
      if (m?.isGenderWarning && Math.abs(stat.maleCount - stat.femaleCount) >= 2) {
        const dominantLabel = m.dominantGender === 'M' ? '남학생' : '여학생';
        const oppositeStat = [...classStats].sort((a, b) =>
          m.dominantGender === 'M'
            ? (a.maleCount - a.femaleCount) - (b.maleCount - b.femaleCount)
            : (b.maleCount - b.femaleCount) - (a.maleCount - a.femaleCount)
        )[0];
        const canSwapImprove =
          oppositeStat &&
          oppositeStat.classNumber !== stat.classNumber &&
          Math.abs(
            (stat.maleCount - stat.femaleCount) -
              (oppositeStat.maleCount - oppositeStat.femaleCount)
          ) >= 2;

        items.push({
          id: `gender-warn-${stat.classNumber}-${m.dominantPercent}`,
          severity: 'warning',
          category: '성비 편중',
          title: `${stat.classLabel} ${dominantLabel} 비율 ${m.dominantPercent}% (기준 ${genderThreshold}%↑)`,
          detail: `${stat.classLabel} 현재 남 ${stat.maleCount}명 / 여 ${stat.femaleCount}명입니다.`,
          recommendation: canSwapImprove
            ? `${stat.classLabel} ${dominantLabel} 1명 ↔ ${oppositeStat.classLabel} ${
                m.dominantGender === 'M' ? '여학생' : '남학생'
              } 1명 맞교환을 권장합니다.`
            : `전체 학년 남·여 인원(남 ${gradeGenderSummary.totalMales}명 / 여 ${gradeGenderSummary.totalFemales}명) 차이로 인한 자연 편중입니다. 필요 시 임계치를 조정하거나 담임 협의로 미세 조정해 주세요.`,
        });
      }
    }

    // 4. Headcount spread > 1 or special-class min headcount violation
    if (students.length > 0 && gradeGenderSummary.headcountSpread > 1) {
      const maxH = [...classStats].sort((a, b) => b.effectiveTotal - a.effectiveTotal)[0];
      const minH = [...classStats].sort((a, b) => a.effectiveTotal - b.effectiveTotal)[0];
      items.push({
        id: `headcount-spread-${gradeGenderSummary.headcountSpread}`,
        severity: 'warning',
        category: '인원 편차',
        title: `학급 실인원 편차 ${gradeGenderSummary.headcountSpread}명 (${maxH.classLabel} ${maxH.effectiveTotal}명 vs ${minH.classLabel} ${minH.effectiveTotal}명)`,
        detail: '모든 학급의 실인원 차이는 1명 이내로 맞추는 것이 권장됩니다.',
        recommendation: `${maxH.classLabel} 학생 1명을 ${minH.classLabel}으로 이동하거나 [자동 반편성 재실행]을 눌러 주세요.`,
      });
    }

    if (
      config.planRules.specialClassMinHeadcount &&
      hasUnevenClassHeadcount &&
      students.length > 0
    ) {
      const floorActive = Math.floor(totalEffectiveStudents / config.classCount);
      const overSpecialClasses = classStats.filter(
        (st) => st.specialClassCount > 0 && st.effectiveTotal > floorActive
      );
      if (overSpecialClasses.length > 0) {
        items.push({
          id: `special-headcount-${overSpecialClasses.map((c) => c.classNumber).join('-')}`,
          severity: 'warning',
          category: '특수학급 최소인원',
          title: `${overSpecialClasses
            .map((c) => c.classLabel)
            .join(', ')} 특수학급 포함 반 인원 조정 필요`,
          detail: `특수학급 대상 학생이 포함된 반은 최소 인원(${floorActive}명)으로 배정해야 합니다.`,
          recommendation:
            '해당 반 일반 학생 1명을 특수학급 미포함 반으로 이동하거나 [자동 반편성 재실행]을 눌러 주세요.',
        });
      }
    }

    // 5. Special-needs ratio overcrowding
    for (const stat of classStats) {
      const m = classMetricsMap.get(stat.classNumber);
      if (m?.isSpecialWarning) {
        const minSpecialClass = [...classStats].sort(
          (a, b) => a.specialNeedsTotal - b.specialNeedsTotal
        )[0];
        items.push({
          id: `special-warn-${stat.classNumber}-${stat.specialNeedsTotal}`,
          severity: 'warning',
          category: '특이사항 과밀',
          title: `${stat.classLabel} 특이사항 비율 ${m.specialPercent}% (${stat.specialNeedsTotal}명 / 기준 ${specialThreshold}%↑)`,
          detail: `특수학급 ${stat.specialClassCount}명, ADHD·폭력 ${stat.adhdViolenceCount}명, 학력특이 ${stat.academicSpecialCount}명이 배치되어 있습니다.`,
          recommendation:
            minSpecialClass &&
            minSpecialClass.classNumber !== stat.classNumber &&
            stat.specialNeedsTotal - minSpecialClass.specialNeedsTotal >= 2
              ? `${stat.classLabel} 특이사항 학생 1명 ↔ ${minSpecialClass.classLabel}(${minSpecialClass.specialNeedsTotal}명) 일반 학생 맞교환을 권장합니다.`
              : '전체 학년 특이사항 학생 비율을 고려해 담임 협의 후 개별 조정 여부를 결정해 주세요.',
        });
      }
    }

    return items;
  }, [
    classMetricsMap,
    classStats,
    config.classCount,
    config.planRules.specialClassMinHeadcount,
    conflicts,
    genderThreshold,
    gradeGenderSummary,
    hasUnevenClassHeadcount,
    specialThreshold,
    students.length,
    totalEffectiveStudents,
  ]);

  const advisorySignature = useMemo(
    () => adjustmentAdvisories.map((a) => a.id).join('|'),
    [adjustmentAdvisories]
  );

  // Automatically pop up the individual-adjustment alert modal when new actionable issues appear
  useEffect(() => {
    if (adjustmentAdvisories.length > 0 && advisorySignature !== lastAlertSignatureRef.current) {
      lastAlertSignatureRef.current = advisorySignature;
      setShowAdvisoryModal(true);
    } else if (adjustmentAdvisories.length === 0) {
      lastAlertSignatureRef.current = '';
    }
  }, [adjustmentAdvisories.length, advisorySignature]);

  const selectedStudent = selectedStudentId
    ? students.find((s) => s.id === selectedStudentId) || null
    : null;

  const swapCandidates = useMemo(() => {
    if (!selectedStudent) return [];
    return students
      .filter(
        (s) =>
          s.id !== selectedStudent.id &&
          s.assignedClassNumber === swapClassFilter
      )
      .sort((a, b) => {
        // Prioritize same gender & same origin homeroom first for clean audit-trail swap
        const aSameGender = a.gender === selectedStudent.gender ? 0 : 1;
        const bSameGender = b.gender === selectedStudent.gender ? 0 : 1;
        if (aSameGender !== bSameGender) return aSameGender - bSameGender;
        const aSameHr = a.homeroomId === selectedStudent.homeroomId ? 0 : 1;
        const bSameHr = b.homeroomId === selectedStudent.homeroomId ? 0 : 1;
        if (aSameHr !== bSameHr) return aSameHr - bSameHr;
        return a.name.localeCompare(b.name, 'ko');
      });
  }, [students, selectedStudent, swapClassFilter]);

  const balanceRecommendations = useMemo(() => {
    if (!selectedStudent || !selectedStudent.assignedClassNumber) return [];
    return recommendSwapPartners(students, selectedStudent.id, {
      classCount: config.classCount,
      weights: config.weights,
      rules: config.planRules,
      bw: burdenWeights,
      labelOf: labelOfClass,
    });
  }, [selectedStudent, students, config.classCount, config.weights, config.planRules, burdenWeights, labelOfClass]);

  const gridColumnsClass =
    config.classCount <= 3
      ? 'grid-cols-1 md:grid-cols-3'
      : config.classCount === 4
      ? 'grid-cols-1 md:grid-cols-2 xl:grid-cols-4'
      : config.classCount === 5
      ? 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5'
      : 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6';

  const liveStripColumnsClass =
    config.classCount <= 4
      ? 'grid-cols-2 md:grid-cols-4'
      : config.classCount <= 6
      ? 'grid-cols-3 md:grid-cols-6'
      : 'grid-cols-3 md:grid-cols-6 xl:grid-cols-12';

  // 학생 이동 직후 바뀐 남·여 숫자를 잠깐 강조
  const prevCountsRef = useRef<Map<number, { m: number; f: number; total: number }> | null>(null);
  const [countFlash, setCountFlash] = useState<{
    key: number;
    byClass: Map<number, { m: number; f: number; total: number }>;
  } | null>(null);
  useEffect(() => {
    const next = new Map(
      classStats.map((st) => [st.classNumber, { m: st.maleCount, f: st.femaleCount, total: st.total }])
    );
    const prev = prevCountsRef.current;
    prevCountsRef.current = next;
    if (!prev) return;
    const byClass = new Map<number, { m: number; f: number; total: number }>();
    next.forEach((v, cls) => {
      const p = prev.get(cls);
      if (!p) return;
      const d = { m: v.m - p.m, f: v.f - p.f, total: v.total - p.total };
      if (d.m || d.f || d.total) byClass.set(cls, d);
    });
    if (byClass.size === 0) return;
    const key = Date.now();
    setCountFlash({ key, byClass });
    window.setTimeout(() => {
      setCountFlash((cur) => (cur && cur.key === key ? null : cur));
    }, 3500);
  }, [classStats]);

  const handleDragStart = (e: React.DragEvent, studentId: string) => {
    if (!editMode) {
      e.preventDefault();
      return;
    }
    setDraggingStudentId(studentId);
    e.dataTransfer.setData('text/plain', studentId);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (e: React.DragEvent, classNumber: number) => {
    if (!editMode) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverClass !== classNumber) {
      setDragOverClass(classNumber);
    }
  };

  const handleDrop = (e: React.DragEvent, targetClassNumber: number) => {
    if (!editMode) return;
    e.preventDefault();
    const droppedId = e.dataTransfer.getData('text/plain') || draggingStudentId;
    setDraggingStudentId(null);
    setDragOverClass(null);
    if (droppedId) {
      onMoveStudent(droppedId, targetClassNumber, undefined, moveStrategy);
    }
  };

  const handleDragEnd = () => {
    setDraggingStudentId(null);
    setDragOverClass(null);
  };

  const handleOpenStudentDetail = (student: Student) => {
    setSelectedStudentId(student.id);
    setAdjustmentReason('');
    const otherClass =
      student.assignedClassNumber === 1 && config.classCount > 1 ? 2 : 1;
    setSwapClassFilter(otherClass);
  };

  const handleHighlightConflict = (alert: ConflictAlert) => {
    setHighlightedConflictIds(new Set([alert.studentAId, alert.studentBId]));
    window.setTimeout(() => {
      setHighlightedConflictIds(new Set());
    }, 2400);
  };

  return (
    <main className="flex-1 max-w-[1920px] w-full mx-auto px-6 lg:px-8 py-6 space-y-5">
      {/* Top Control & Summary Bar (Sticky while scrolling - Item 6) */}
      <section className="sticky top-16 z-20 bg-white/95 backdrop-blur-md border border-slate-200 rounded-xl p-4 space-y-4 shadow-[0_6px_20px_-8px_rgba(15,23,42,0.12)]">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 tabular-nums">
              <span className="font-bold text-slate-900 text-sm">
                {config.schoolName} · {config.gradeLabel}
              </span>
              {mainAdminHomeroom && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold text-indigo-800 bg-indigo-50 border border-indigo-200 rounded">
                  <ShieldCheck className="w-3 h-3 text-indigo-600" aria-hidden="true" />
                  메인 관리자: {mainAdminHomeroom.classNumber}반 {mainAdminHomeroom.teacherName || '미지정'}
                </span>
              )}
              <span aria-hidden="true" className="text-slate-300">
                |
              </span>
              <span className="font-semibold text-emerald-700">
                재적 {students.length}명 (실인원 {totalEffectiveStudents}명) 편성 완료
              </span>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <span>
                담임 반영 {submittedHomeroomsCount}/{homerooms.length}반
              </span>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <span
                className={
                  conflicts.length === 0
                    ? 'text-emerald-700 font-semibold'
                    : 'text-rose-700 font-bold'
                }
              >
                조건 위반 {conflicts.length}건
              </span>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <span
                className={
                  warningClassesCount === 0
                    ? 'text-slate-600 font-medium'
                    : 'text-amber-700 font-bold'
                }
              >
                비율 경고 {warningClassesCount}개 반
              </span>
              {adjustedStudentsCount > 0 && (
                <>
                  <span aria-hidden="true" className="text-slate-300">
                    ·
                  </span>
                  <span className="inline-flex items-center gap-1 font-bold text-amber-800">
                    <ArrowLeftRight className="w-3 h-3" aria-hidden="true" />
                    점수 동기화 {adjustedStudentsCount}명
                  </span>
                </>
              )}
            </div>
            <p className="text-xs text-slate-500">
              임시 학급명(가~{getClassDisplayName(config.classCount, useKoreanNames).replace('반', '')}반) · 각 반 이름 가나다순 정렬 · 모든 반 남·여 성비 균등 배정 (±1명 이내)
              {config.planRules.specialClassMinHeadcount && hasUnevenClassHeadcount
                ? ' · 특수학급 포함 반 최소 인원 적용됨'
                : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowAdvisoryModal(true)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold rounded-lg border transition-colors whitespace-nowrap tabular-nums ${
                adjustmentAdvisories.length > 0
                  ? 'bg-rose-50 text-rose-800 border-rose-300 hover:bg-rose-100'
                  : 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
              }`}
            >
              <Bell className="w-3.5 h-3.5" aria-hidden="true" />
              {adjustmentAdvisories.length > 0
                ? `개별 조정 알림 (${adjustmentAdvisories.length}건)`
                : '편성 점검 완료 (0건)'}
            </button>

            <button
              type="button"
              onClick={onRunAutoAssign}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
            >
              <Shuffle className="w-3.5 h-3.5" aria-hidden="true" />
              자동 반편성 재실행
            </button>

            <button
              type="button"
              aria-pressed={editMode}
              onClick={() => setEditMode((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
                editMode
                  ? 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100'
                  : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200'
              }`}
            >
              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
              {editMode ? '편집모드 ON' : '편집모드 OFF'}
            </button>

            {/* Step-by-step Undo / Redo & History Control */}
            <div className="relative inline-flex items-center" ref={undoMenuRef}>
              <div className="inline-flex items-stretch rounded-lg shadow-xs">
                <button
                  type="button"
                  onClick={onUndo}
                  disabled={!canUndo}
                  title={
                    latestUndoStep
                      ? `1단계 되돌리기 (Ctrl+Z): ${latestUndoStep.label}`
                      : '되돌릴 작업 이력이 없습니다 (Ctrl+Z)'
                  }
                  className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border transition-colors whitespace-nowrap tabular-nums ${
                    canUndo
                      ? 'bg-indigo-50 text-indigo-800 border-indigo-300 hover:bg-indigo-100 rounded-l-lg'
                      : 'bg-white text-slate-400 border-slate-200 cursor-not-allowed rounded-lg'
                  }`}
                >
                  <Undo2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>되돌리기</span>
                  {undoSteps.length > 0 && (
                    <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 text-[10px] font-bold bg-indigo-600 text-white rounded-full">
                      {undoSteps.length}
                    </span>
                  )}
                </button>

                {canUndo && (
                  <button
                    type="button"
                    onClick={() => setShowUndoMenu((prev) => !prev)}
                    aria-expanded={showUndoMenu}
                    aria-haspopup="menu"
                    title="작업 단계별 되돌리기 이력 보기"
                    className="inline-flex items-center px-1.5 py-2 text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border-y border-r border-indigo-300 rounded-r-lg transition-colors"
                  >
                    <ChevronDown
                      className={`w-3.5 h-3.5 transition-transform ${
                        showUndoMenu ? 'rotate-180' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                )}
              </div>

              {redoCount > 0 && (
                <button
                  type="button"
                  onClick={onRedo}
                  title={
                    lastRedoLabel
                      ? `다시 실행 (Ctrl+Shift+Z): ${lastRedoLabel}`
                      : '다시 실행 (Ctrl+Shift+Z)'
                  }
                  className="ml-1 inline-flex items-center gap-1 px-2.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap tabular-nums"
                >
                  <Redo2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span className="hidden xl:inline">다시 실행</span>
                  <span className="text-[10px] text-slate-500">({redoCount})</span>
                </button>
              )}

              {showUndoMenu && undoSteps.length > 0 && (
                <div
                  role="menu"
                  className="absolute right-0 top-full mt-2 w-80 bg-white border border-slate-200 rounded-xl shadow-xl z-40 overflow-hidden"
                >
                  <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <History className="w-3.5 h-3.5 text-indigo-600" aria-hidden="true" />
                      <span className="text-xs font-bold text-slate-900">
                        단계별 되돌리기 ({undoSteps.length}단계)
                      </span>
                    </div>
                    <span className="text-[10px] font-medium text-slate-500">
                      단축키 Ctrl+Z
                    </span>
                  </div>

                  <div className="max-h-64 overflow-y-auto divide-y divide-slate-100">
                    {[...undoSteps].reverse().map((step, revIdx) => {
                      const stepsBack = revIdx + 1;
                      return (
                        <button
                          key={step.id}
                          type="button"
                          onClick={() => {
                            onUndoSteps(stepsBack);
                            setShowUndoMenu(false);
                          }}
                          className="w-full text-left px-3.5 py-2.5 hover:bg-indigo-50/70 transition-colors flex items-start justify-between gap-2.5 group"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`inline-flex items-center px-1.5 py-0.5 text-[10px] font-bold rounded ${
                                  stepsBack === 1
                                    ? 'bg-indigo-100 text-indigo-800'
                                    : 'bg-slate-100 text-slate-600'
                                }`}
                              >
                                {stepsBack}단계 전
                              </span>
                              <span className="text-[10px] text-slate-400 tabular-nums">
                                {step.timestamp}
                              </span>
                            </div>
                            <p className="text-xs font-medium text-slate-800 group-hover:text-indigo-900 mt-1 truncate">
                              {formatText(step.label)}
                            </p>
                          </div>
                          <span className="shrink-0 text-[11px] font-semibold text-indigo-600 opacity-75 group-hover:opacity-100 mt-1">
                            복원
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {undoSteps.length >= 2 && (
                    <div className="px-3 py-2 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onUndo();
                          setShowUndoMenu(false);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-md transition-colors"
                      >
                        <Undo2 className="w-3 h-3" aria-hidden="true" />
                        1단계만 되돌리기
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onUndoSteps(undoSteps.length);
                          setShowUndoMenu(false);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 rounded-md transition-colors"
                      >
                        <RotateCcw className="w-3 h-3" aria-hidden="true" />
                        처음 상태로 ({undoSteps.length}단계)
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={onExportExcel}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              최종 반편성표 엑셀(.xlsx)
            </button>
          </div>
        </div>

        {/* Filter & Search Sub-bar */}
        <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative w-52">
              <Search
                className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="학생 이름 검색"
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:border-indigo-500"
              />
            </div>

            <button
              type="button"
              aria-pressed={specialOnlyHighlight}
              onClick={() => setSpecialOnlyHighlight((prev) => !prev)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                specialOnlyHighlight
                  ? 'bg-indigo-50 text-indigo-800 border-indigo-300'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              특이사항·조건·전출 학생만 보기
            </button>

            <button
              type="button"
              aria-expanded={showThresholdPanel}
              onClick={() => setShowThresholdPanel((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap tabular-nums ${
                showThresholdPanel || warningClassesCount > 0
                  ? 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
              경고 임계치 (성비 {genderThreshold}%↑ · 특이 {specialThreshold}%↑)
            </button>

            {editMode && (
              <div
                role="group"
                aria-label="드래그 이동 시 담임 평가 점수 근거 동기화 방식"
                className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200 text-[11px]"
              >
                <button
                  type="button"
                  onClick={() => setMoveStrategy('swap_sync')}
                  className={`px-2.5 py-1 rounded-md font-semibold transition-colors whitespace-nowrap ${
                    moveStrategy === 'swap_sync'
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  동성 맞교환 + 점수동기화 (권장)
                </button>
                <button
                  type="button"
                  onClick={() => setMoveStrategy('solo_calibrate')}
                  className={`px-2.5 py-1 rounded-md font-semibold transition-colors whitespace-nowrap ${
                    moveStrategy === 'solo_calibrate'
                      ? 'bg-amber-600 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  단독이동 + 점수보정
                </button>
              </div>
            )}
          </div>

          {/* Live Constraint Status Line */}
          {conflicts.length === 0 ? (
            <div className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              모든 동명이인 · 학폭분리 · 갈등분리 · 쌍생아 조건 충족됨
            </div>
          ) : (
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-700">
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
              제약조건 위반 {conflicts.length}건 확인 필요
            </div>
          )}
        </div>

        {/* Configurable Imbalance Thresholds Panel */}
        {showThresholdPanel && (
          <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4 bg-slate-50/70 -mx-4 px-4 py-3">
            <div className="flex flex-wrap items-center gap-5 text-xs">
              <div className="flex items-center gap-2">
                <label
                  htmlFor="gender-threshold-input"
                  className="font-semibold text-slate-700 whitespace-nowrap"
                >
                  성비 편중 경고 기준 (한쪽 성별 %)
                </label>
                <input
                  id="gender-threshold-input"
                  type="number"
                  min={51}
                  max={85}
                  value={genderThreshold}
                  onChange={(e) =>
                    setGenderThreshold(
                      Math.max(51, Math.min(85, Number(e.target.value) || 60))
                    )
                  }
                  className="w-16 px-2 py-1 text-right font-mono font-bold tabular-nums bg-white border border-slate-300 rounded-md focus:border-indigo-500"
                />
                <span className="text-slate-500">% 이상</span>
              </div>

              <div className="flex items-center gap-2">
                <label
                  htmlFor="special-threshold-input"
                  className="font-semibold text-slate-700 whitespace-nowrap"
                >
                  특이사항 과밀 경고 기준 (학급 대비 %)
                </label>
                <input
                  id="special-threshold-input"
                  type="number"
                  min={5}
                  max={60}
                  value={specialThreshold}
                  onChange={(e) =>
                    setSpecialThreshold(
                      Math.max(5, Math.min(60, Number(e.target.value) || 20))
                    )
                  }
                  className="w-16 px-2 py-1 text-right font-mono font-bold tabular-nums bg-white border border-slate-300 rounded-md focus:border-indigo-500"
                />
                <span className="text-slate-500">% 이상</span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setGenderThreshold(60);
                setSpecialThreshold(20);
              }}
              className="text-xs font-medium text-indigo-700 hover:underline whitespace-nowrap"
            >
              기본값 복원 (60% / 20%)
            </button>
          </div>
        )}

        {/* 실시간 반별 남·여 인원 (상단 고정): 학생을 한 명씩 옮길 때 바로 확인 */}
        <div aria-label="반별 실시간 남·여 인원" aria-live="polite" className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-slate-700">
              반별 실시간 남·여 인원
              <span className="ml-1.5 font-medium text-slate-500">
                (학생을 옮기면 바로 바뀌고, 바뀐 숫자는 잠시 강조돼요)
              </span>
            </span>
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-bold border tabular-nums ${
                gradeGenderSummary.maleSpread <= 1 && gradeGenderSummary.femaleSpread <= 1
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-amber-50 text-amber-900 border-amber-300'
              }`}
            >
              반 사이 차이 남 {gradeGenderSummary.maleSpread}명 · 여 {gradeGenderSummary.femaleSpread}명
            </span>
          </div>
          <div className={`grid ${liveStripColumnsClass} gap-1.5`}>
            {classStats.map((stat) => {
              const flash = countFlash?.byClass.get(stat.classNumber);
              const dragged = draggingStudentId
                ? students.find((x) => x.id === draggingStudentId) ?? null
                : null;
              const dragDelta =
                dragged && dragOverClass && dragged.assignedClassNumber !== dragOverClass
                  ? stat.classNumber === dragOverClass
                    ? 1
                    : stat.classNumber === dragged.assignedClassNumber
                    ? -1
                    : 0
                  : 0;
              const previewM = dragDelta !== 0 && dragged?.gender === 'M' ? stat.maleCount + dragDelta : null;
              const previewF = dragDelta !== 0 && dragged?.gender === 'F' ? stat.femaleCount + dragDelta : null;
              const deltaText = (d: number | undefined) =>
                d ? (
                  <span className={`ml-0.5 text-[10px] font-extrabold ${d > 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                    {d > 0 ? `+${d}` : d}
                  </span>
                ) : null;
              return (
                <div
                  key={`live-strip-${stat.classNumber}`}
                  className={`rounded-lg border px-2 py-1.5 tabular-nums transition-colors ${
                    dragDelta === 1
                      ? 'bg-indigo-50 border-indigo-400 ring-2 ring-indigo-200'
                      : flash
                      ? 'bg-yellow-50 border-yellow-400'
                      : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-1">
                    <span className="text-xs font-extrabold text-slate-900">{stat.classLabel}</span>
                    <span className="text-[11px] font-bold text-slate-700">
                      {stat.total}명{deltaText(flash?.total)}
                      {stat.transferPlannedCount > 0 && (
                        <span className="text-[10px] font-medium text-slate-500"> (실{stat.effectiveTotal})</span>
                      )}
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-[11px] font-bold">
                    <span className="flex-1 text-center rounded bg-sky-100 text-sky-900 px-1 py-0.5">
                      남 {previewM !== null ? (
                        <>
                          {stat.maleCount}→<b className="text-indigo-800">{previewM}</b>
                        </>
                      ) : (
                        stat.maleCount
                      )}
                      {deltaText(flash?.m)}
                    </span>
                    <span className="flex-1 text-center rounded bg-rose-100 text-rose-900 px-1 py-0.5">
                      여 {previewF !== null ? (
                        <>
                          {stat.femaleCount}→<b className="text-indigo-800">{previewF}</b>
                        </>
                      ) : (
                        stat.femaleCount
                      )}
                      {deltaText(flash?.f)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Conflict Details Drawer */}
        {conflicts.length > 0 && (
          <div className="bg-rose-50/70 border border-rose-200 rounded-lg p-3 space-y-1.5">
            {conflicts.map((alert) => (
              <div
                key={alert.id}
                className="flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <span className="font-medium text-rose-900">
                  [{CONFLICT_LABELS[alert.type]}] {formatText(alert.message)}
                </span>
                <button
                  type="button"
                  onClick={() => handleHighlightConflict(alert)}
                  className="text-rose-700 font-semibold hover:underline shrink-0"
                >
                  대상 학생 강조
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Class-by-Class Special & Academic Traits Distribution Charts (Recharts) */}
      <SpecialTraitsChartPanel classStats={classStats} />

      {/* Live Gender & Headcount Overview Bar directly ABOVE 가~마반 Board + Existing Homeroom Filter */}
      <section
        aria-label="가~마반 실시간 남·여 배치 현황 및 기존 반 필터"
        className="bg-white border border-slate-200 rounded-xl p-4 space-y-3.5"
      >
        {/* Top Row: Live Boy/Girl Placement Summary Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-sm font-bold text-slate-900 inline-flex items-center gap-1.5">
              <Users className="w-4 h-4 text-indigo-600" aria-hidden="true" />
              {getClassDisplayName(1, useKoreanNames).replace('반', '')}~
              {getClassDisplayName(config.classCount, useKoreanNames)} 실시간 남·여 배치 현황
            </h2>
            <span className="text-xs text-slate-600 tabular-nums">
              전체{' '}
              <strong className="text-sky-700">남 {gradeGenderSummary.totalMales}명</strong> ·{' '}
              <strong className="text-rose-600">여 {gradeGenderSummary.totalFemales}명</strong>
            </span>
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-bold border tabular-nums ${
                gradeGenderSummary.maleSpread <= 1 && gradeGenderSummary.femaleSpread <= 1
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-amber-50 text-amber-900 border-amber-300'
              }`}
            >
              반별 성비 편차 남 ±{gradeGenderSummary.maleSpread}명 · 여 ±{gradeGenderSummary.femaleSpread}명
            </span>
          </div>
          <span className="text-[11px] text-slate-500">
            하단에서 학생 이동·맞교환 시 숫자가 실시간으로 연동됩니다.
          </span>
        </div>

        {/* Aligned Live Candy-Bar Strip for 가~마반 Male / Female Counts + Ordered Origin Homeroom Breakdown */}
        <div className={`grid ${gridColumnsClass} gap-3`}>
          {classStats.map((stat) => {
            const metrics = classMetricsMap.get(stat.classNumber);
            const orderedOriginRows = [...homerooms]
              .sort((a, b) => a.classNumber - b.classNumber)
              .map((hr) => {
                const subset = stat.students.filter((s) => s.homeroomId === hr.id);
                const male = subset.filter((s) => s.gender === 'M').length;
                const female = subset.length - male;
                return {
                  hr,
                  total: subset.length,
                  male,
                  female,
                };
              });

            return (
              <div
                key={`live-gender-${stat.classNumber}`}
                className={`rounded-xl border px-3 py-2.5 space-y-2 transition-colors ${
                  metrics?.isGenderWarning
                    ? 'bg-amber-50/70 border-amber-300'
                    : 'bg-slate-50/70 border-slate-200'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-extrabold text-slate-900">
                    {stat.classLabel}
                  </span>
                  <span className="text-[11px] font-mono font-bold text-slate-700 tabular-nums">
                    총 {stat.total}명
                    {stat.transferPlannedCount > 0 ? ` (실${stat.effectiveTotal})` : ''}
                  </span>
                </div>

                {/* Live Boy / Girl Candy-Bar Pills */}
                <div className="grid grid-cols-2 gap-1.5">
                  <div className="flex items-center justify-between px-2 py-1 rounded-full bg-sky-100/90 border border-sky-300 text-sky-950 text-xs font-bold tabular-nums">
                    <span className="text-[10px] font-semibold text-sky-800">남</span>
                    <span>{stat.maleCount}명</span>
                  </div>
                  <div className="flex items-center justify-between px-2 py-1 rounded-full bg-rose-100/90 border border-rose-300 text-rose-950 text-xs font-bold tabular-nums">
                    <span className="text-[10px] font-semibold text-rose-800">여</span>
                    <span>{stat.femaleCount}명</span>
                  </div>
                </div>

                {/* Per-Origin Homeroom Placement Breakdown: 1반: N명(남 A명, 여 B명) */}
                {orderedOriginRows.length > 0 && (
                  <div className="pt-1.5 border-t border-slate-200/80 space-y-0.5">
                    {orderedOriginRows.map((row) => {
                      const isFiltered = originFilter === row.hr.id;
                      return (
                        <button
                          key={row.hr.id}
                          type="button"
                          onClick={() =>
                            setOriginFilter((prev) =>
                              prev === row.hr.id ? 'all' : row.hr.id
                            )
                          }
                          className={`w-full flex items-center justify-between gap-1 px-1.5 py-0.5 rounded text-[11px] transition-colors tabular-nums ${
                            isFiltered
                              ? 'bg-indigo-100 text-indigo-950 font-bold'
                              : 'text-slate-700 hover:bg-white/90'
                          }`}
                        >
                          <span className="font-semibold text-slate-800 shrink-0">
                            {row.hr.classNumber}반: {row.total}명
                          </span>
                          <span className="text-[10px] font-medium text-slate-600 shrink-0">
                            (
                            <span className="text-sky-700 font-semibold">
                              남 {row.male}명
                            </span>
                            ,{' '}
                            <span className="text-rose-600 font-semibold">
                              여 {row.female}명
                            </span>
                            )
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Existing Homeroom Filter Pill Bar (Requirement 3) */}
        <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-700 mr-1 whitespace-nowrap">
              <Filter className="w-3.5 h-3.5 text-indigo-600" aria-hidden="true" />
              기존 반별 필터:
            </span>
            <button
              type="button"
              onClick={() => setOriginFilter('all')}
              className={`px-2.5 py-1 rounded-full text-xs font-bold border transition-colors whitespace-nowrap tabular-nums ${
                originFilter === 'all'
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              전체 ({students.length}명)
            </button>
            {homerooms.map((hr) => {
              const cnt = originHomeroomCounts.get(hr.id) ?? {
                total: 0,
                male: 0,
                female: 0,
              };
              const isSelected = originFilter === hr.id;
              return (
                <button
                  key={hr.id}
                  type="button"
                  onClick={() =>
                    setOriginFilter((prev) => (prev === hr.id ? 'all' : hr.id))
                  }
                  className={`px-2.5 py-1 rounded-full text-xs font-bold border transition-colors whitespace-nowrap tabular-nums ${
                    isSelected
                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                      : 'bg-white text-slate-700 border-slate-200 hover:border-indigo-300 hover:text-indigo-800'
                  }`}
                >
                  기존 {hr.classNumber}반
                  {hr.teacherName ? `(${hr.teacherName})` : ''} · {cnt.total}명
                </button>
              );
            })}
          </div>

          {originFilter !== 'all' && (
            <div className="inline-flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg border border-slate-200 text-[11px]">
              <button
                type="button"
                onClick={() => setOriginFilterMode('filter')}
                className={`px-2.5 py-1 rounded-md font-bold transition-colors whitespace-nowrap ${
                  originFilterMode === 'filter'
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                선택 반만 보기
              </button>
              <button
                type="button"
                onClick={() => setOriginFilterMode('highlight')}
                className={`px-2.5 py-1 rounded-md font-bold transition-colors whitespace-nowrap ${
                  originFilterMode === 'highlight'
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                전체 중 강조 보기
              </button>
            </div>
          )}
        </div>
      </section>

      <BalanceAdvisorPanel
        config={config}
        students={students}
        labelOf={labelOfClass}
        formatName={formatName}
        editMode={editMode}
        onEnableEditMode={() => setEditMode(true)}
        onApplyMoves={onApplyBalanceMoves}
        onUpdateBurdenWeights={onUpdateBurdenWeights}
      />

      {/* N-Class Assignment Board (가반, 나반, 다반, 라반, 마반, 바반 ...) */}
      <section className={`grid ${gridColumnsClass} gap-4 items-start`}>
        {classStats.map((stat) => {
          const headerStyle =
            CLASS_HEADER_ACCENTS[
              (stat.classNumber - 1) % CLASS_HEADER_ACCENTS.length
            ];
          const isDropTarget = dragOverClass === stat.classNumber;
          const metrics = classMetricsMap.get(stat.classNumber) ?? {
            malePercent: 0,
            femalePercent: 0,
            dominantGender: 'E' as const,
            dominantPercent: 0,
            specialPercent: 0,
            isGenderWarning: false,
            isSpecialWarning: false,
            hasWarning: false,
          };

          const visibleStudents = stat.students.filter((st) => {
            if (
              originFilter !== 'all' &&
              originFilterMode === 'filter' &&
              st.homeroomId !== originFilter
            ) {
              return false;
            }
            if (
              specialOnlyHighlight &&
              !hasSpecialNeeds(st) &&
              st.relations.length === 0 &&
              !st.transferPlanned
            ) {
              return false;
            }
            return true;
          });

          const regularVisible = visibleStudents.filter((s) => !s.transferPlanned);
          const transferVisible = visibleStudents.filter((s) => s.transferPlanned);

          return (
            <div
              key={stat.classNumber}
              onDragOver={(e) => handleDragOver(e, stat.classNumber)}
              onDragLeave={() => {
                if (dragOverClass === stat.classNumber) setDragOverClass(null);
              }}
              onDrop={(e) => handleDrop(e, stat.classNumber)}
              className={`bg-white rounded-xl border transition-colors flex flex-col overflow-hidden ${
                isDropTarget
                  ? 'border-indigo-500 ring-2 ring-indigo-200'
                  : stat.conflictCount > 0
                  ? 'border-rose-400'
                  : metrics.hasWarning
                  ? 'border-amber-400'
                  : 'border-slate-200'
              }`}
            >
              {/* Class Column Summary Card Header */}
              <div
                className={`px-3.5 py-3 border-b border-slate-200 space-y-2 ${
                  metrics.hasWarning ? 'bg-amber-50/85' : headerStyle
                }`}
              >
                <div className="flex items-baseline justify-between gap-1.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <h2 className="text-sm font-bold text-slate-900">
                      {stat.classLabel}
                    </h2>
                    {stat.specialClassCount > 0 && (
                      <span className="text-[10px] font-semibold text-purple-800">
                        특수{stat.specialClassCount}
                      </span>
                    )}
                    {metrics.hasWarning && (
                      <AlertTriangle
                        className="w-3.5 h-3.5 text-amber-700 shrink-0"
                        aria-label="임계치 초과 경고"
                      />
                    )}
                  </div>
                  <div className="text-xs font-mono font-bold tabular-nums text-right">
                    {stat.transferPlannedCount > 0 ? (
                      <span>
                        재적 {stat.total}
                        <span className="text-[10px] font-medium text-slate-600">
                          (실{stat.effectiveTotal})
                        </span>
                      </span>
                    ) : (
                      <span>총 {stat.total}명</span>
                    )}
                  </div>
                </div>

                {(() => {
                  const bal = classBalances[stat.classNumber - 1];
                  const dragged = draggingStudentId
                    ? students.find((x) => x.id === draggingStudentId)
                    : null;
                  if (!bal) return null;
                  if (dragged && dragOverClass && dragged.assignedClassNumber !== dragOverClass) {
                    const b = studentBurden(dragged, burdenWeights);
                    if (stat.classNumber === dragOverClass) {
                      return (
                        <p className="text-[11px] font-bold text-indigo-800 bg-indigo-100 rounded-md px-2 py-1">
                          놓으면 부담 지수 {bal.burden.toFixed(1)} → {(bal.burden + b).toFixed(1)}
                        </p>
                      );
                    }
                    if (stat.classNumber === dragged.assignedClassNumber) {
                      return (
                        <p className="text-[11px] font-bold text-slate-700 bg-slate-100 rounded-md px-2 py-1">
                          빠지면 부담 지수 {bal.burden.toFixed(1)} → {(bal.burden - b).toFixed(1)}
                        </p>
                      );
                    }
                  }
                  return (
                    <p className="text-[10px] text-slate-500">
                      지도 부담 지수 <b className="text-slate-800 tabular-nums">{bal.burden.toFixed(1)}</b>
                    </p>
                  );
                })()}

                {/* 3-Cell Tabular Stats Strip: Boys / Girls / Special+Academic with Percentages */}
                <div className="grid grid-cols-3 bg-white/95 rounded-lg border border-slate-200/80 divide-x divide-slate-200 text-center overflow-hidden">
                  <div
                    className={`py-1.5 px-1 ${
                      metrics.isGenderWarning && metrics.dominantGender === 'M'
                        ? 'bg-amber-100/85'
                        : ''
                    }`}
                  >
                    <span className="block text-[10px] text-slate-500">남학생</span>
                    <strong className="block text-xs font-bold text-sky-700 tabular-nums leading-tight">
                      {stat.maleCount}명
                    </strong>
                    <span
                      className={`block text-[10px] font-mono tabular-nums ${
                        metrics.isGenderWarning && metrics.dominantGender === 'M'
                          ? 'text-amber-900 font-bold'
                          : 'text-slate-500'
                      }`}
                    >
                      {metrics.malePercent}%
                    </span>
                  </div>

                  <div
                    className={`py-1.5 px-1 ${
                      metrics.isGenderWarning && metrics.dominantGender === 'F'
                        ? 'bg-amber-100/85'
                        : ''
                    }`}
                  >
                    <span className="block text-[10px] text-slate-500">여학생</span>
                    <strong className="block text-xs font-bold text-rose-600 tabular-nums leading-tight">
                      {stat.femaleCount}명
                    </strong>
                    <span
                      className={`block text-[10px] font-mono tabular-nums ${
                        metrics.isGenderWarning && metrics.dominantGender === 'F'
                          ? 'text-amber-900 font-bold'
                          : 'text-slate-500'
                      }`}
                    >
                      {metrics.femalePercent}%
                    </span>
                  </div>

                  <div
                    className={`py-1.5 px-1 ${
                      metrics.isSpecialWarning ? 'bg-rose-100/80' : ''
                    }`}
                  >
                    <span className="block text-[10px] text-slate-500">특이사항</span>
                    <strong
                      className={`block text-xs font-bold tabular-nums leading-tight ${
                        metrics.isSpecialWarning ? 'text-rose-700' : 'text-amber-800'
                      }`}
                    >
                      {stat.specialNeedsTotal}명
                    </strong>
                    <span
                      className={`block text-[10px] font-mono tabular-nums ${
                        metrics.isSpecialWarning
                          ? 'text-rose-700 font-bold'
                          : 'text-slate-500'
                      }`}
                    >
                      {metrics.specialPercent}%
                    </span>
                  </div>
                </div>

                {/* Gender Proportion Visual Bar */}
                {stat.total > 0 && (
                  <div
                    aria-label={`${stat.classLabel} 남녀 성비 ${metrics.malePercent}% 대 ${metrics.femalePercent}%`}
                    className="w-full h-1.5 rounded-full bg-slate-200 overflow-hidden flex"
                  >
                    <div
                      className={`h-full transition-all ${
                        metrics.isGenderWarning && metrics.dominantGender === 'M'
                          ? 'bg-amber-500'
                          : 'bg-sky-500'
                      }`}
                      style={{ width: `${metrics.malePercent}%` }}
                    />
                    <div
                      className={`h-full transition-all ${
                        metrics.isGenderWarning && metrics.dominantGender === 'F'
                          ? 'bg-amber-500'
                          : 'bg-rose-400'
                      }`}
                      style={{ width: `${metrics.femalePercent}%` }}
                    />
                  </div>
                )}

                {/* Explicit Threshold Warning Messages (Icon + Text, never hue-only) */}
                {metrics.hasWarning && (
                  <div
                    role="alert"
                    className="rounded-md bg-white/95 border border-amber-300 px-2 py-1.5 space-y-0.5 text-[11px] leading-snug"
                  >
                    {metrics.isGenderWarning && (
                      <p className="flex items-center gap-1 font-semibold text-amber-900 tabular-nums">
                        <AlertTriangle
                          className="w-3 h-3 text-amber-700 shrink-0"
                          aria-hidden="true"
                        />
                        성비 편중: {metrics.dominantGender === 'M' ? '남' : '여'}{' '}
                        {metrics.dominantPercent}% ({genderThreshold}%↑)
                      </p>
                    )}
                    {metrics.isSpecialWarning && (
                      <p className="flex items-center gap-1 font-semibold text-rose-700 tabular-nums">
                        <AlertTriangle
                          className="w-3 h-3 text-rose-600 shrink-0"
                          aria-hidden="true"
                        />
                        특이사항 과밀: {metrics.specialPercent}% ({specialThreshold}%↑)
                      </p>
                    )}
                  </div>
                )}

                <div className="flex items-center justify-between text-[10px] text-slate-600 tabular-nums">
                  <span>평균 {stat.averageScore.toFixed(2)}점</span>
                  <span>
                    학력특이 {stat.academicSpecialCount}명
                    {stat.transferPlannedCount > 0
                      ? ` · 전출 ${stat.transferPlannedCount}`
                      : ''}
                  </span>
                </div>
              </div>

              {/* Student List (가나다순, 전출예정 맨 마지막) */}
              <div className="p-2 space-y-1.5 bg-slate-50/50 min-h-[260px] max-h-[640px] overflow-y-auto">
                {visibleStudents.length === 0 ? (
                  <p className="py-10 text-center text-xs text-slate-400">
                    조건에 맞는 학생 없음
                  </p>
                ) : (
                  <>
                    {regularVisible.map((student, idx) => {
                      const behaviorLabels = getBehaviorTraitLabels(student);
                      const academicLabels = getAcademicTraitLabels(student);
                      const score = calculateCompositeScore(student, config.weights);
                      const originHr = homeroomMap.get(student.homeroomId);
                      const isConflict = conflictStudentIds.has(student.id);
                      const isPulseHighlight = highlightedConflictIds.has(student.id);

                      const matchesSearch =
                        searchQuery.trim() !== '' &&
                        student.name
                          .toLowerCase()
                          .includes(searchQuery.trim().toLowerCase());
                      const dimmedBySearch =
                        searchQuery.trim() !== '' && !matchesSearch;
                      const dimmedByOrigin =
                        originFilter !== 'all' &&
                        originFilterMode === 'highlight' &&
                        student.homeroomId !== originFilter;
                      const isDimmed = dimmedBySearch || dimmedByOrigin;

                      const isBoth = student.traits.adhd && student.traits.violence;
                      const adj = student.scoreAdjustment ?? null;
                      const kinds = highlightIndex.get(student.id) ?? [];
                      const primaryKind = kinds[0];
                      const hasBehavior =
                        student.traits.specialClass || student.traits.adhd || student.traits.violence;
                      const cardTone = primaryKind
                        ? HIGHLIGHT_STYLES[primaryKind].cell
                        : adj
                        ? 'bg-indigo-50/80 border-indigo-300'
                        : isBoth
                        ? 'bg-purple-50/60 border-purple-300'
                        : hasBehavior
                        ? 'bg-purple-50/40 border-purple-200'
                        : 'bg-white border-slate-200';
                      const cardMarks = `${isConflict ? 'ring-2 ring-red-600 ' : ''}${
                        hasBehavior && primaryKind ? 'border-l-4 border-l-purple-500 ' : ''
                      }${adj && primaryKind ? 'outline-2 outline-dashed outline-offset-1 outline-indigo-400 ' : ''}`;

                      return (
                        <div
                          key={student.id}
                          draggable={editMode}
                          onDragStart={(e) => handleDragStart(e, student.id)}
                          onDragEnd={handleDragEnd}
                          onClick={() => handleOpenStudentDetail(student)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              handleOpenStudentDetail(student);
                            }
                          }}
                          className={`relative px-2.5 py-2 rounded-lg border text-xs transition-all select-none ${cardTone} ${cardMarks}${
                            editMode
                              ? 'cursor-grab active:cursor-grabbing'
                              : 'cursor-pointer'
                          } ${
                            draggingStudentId === student.id ? 'opacity-40' : ''
                          } ${
                            isPulseHighlight || matchesSearch
                              ? 'ring-2 ring-indigo-500 border-indigo-400'
                              : 'hover:border-slate-400'
                          } ${isDimmed ? 'opacity-30' : ''}`}
                        >
                          {kinds.length > 1 && (
                            <span className="absolute -top-1 -right-1 flex gap-0.5" aria-hidden="true">
                              {kinds.slice(1).map((k) => (
                                <span key={k} className={`w-2.5 h-2.5 rounded-full ring-1 ring-white ${HIGHLIGHT_STYLES[k].dot}`} />
                              ))}
                            </span>
                          )}
                          <div className="flex items-center justify-between gap-1.5">
                            <div className="flex items-center gap-1 min-w-0">
                              {editMode && (
                                <GripVertical
                                  className="w-3 h-3 text-slate-400 shrink-0"
                                  aria-hidden="true"
                                />
                              )}
                              <span className="font-mono text-[10px] text-slate-400 tabular-nums shrink-0">
                                {idx + 1}.
                              </span>
                              <span className="font-bold text-slate-900 truncate">
                                {formatName(student.name)}
                              </span>
                              <span
                                className={`text-[10px] font-bold px-1 rounded shrink-0 ${
                                  student.gender === 'M'
                                    ? 'bg-sky-100 text-sky-800'
                                    : 'bg-rose-100 text-rose-800'
                                }`}
                              >
                                {student.gender === 'M' ? '남' : '여'}
                              </span>
                            </div>

                            <span className="text-[10px] font-mono text-slate-500 tabular-nums shrink-0">
                              {originHr ? `${originHr.classNumber}반` : '-'}·{score.toFixed(1)}
                            </span>
                          </div>

                          {adj && (
                            <div className="mt-1 flex items-center gap-1 text-[10px] font-bold text-amber-900">
                              <ArrowLeftRight className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                              <span className="truncate">
                                {adj.mode === 'balance_auto' ? (
                                  <>
                                    균형조정 ({labelOfClass(adj.fromClassNumber)}→{labelOfClass(adj.toClassNumber)}
                                    {adj.swappedWithName ? ` · ${formatName(adj.swappedWithName)}` : ''})
                                  </>
                                ) : (
                                  <>
                                    점수동기화 ({adj.previousScore.toFixed(1)}→{adj.newScore.toFixed(1)}
                                    {adj.swappedWithName ? ` · ${formatName(adj.swappedWithName)}` : ''})
                                  </>
                                )}
                              </span>
                            </div>
                          )}

                          {(behaviorLabels.length > 0 ||
                            academicLabels.length > 0 ||
                            student.relations.length > 0) && (
                            <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] leading-tight">
                              {behaviorLabels.map((lbl) => (
                                <span
                                  key={lbl}
                                  className={`font-semibold ${
                                    lbl.includes('폭력')
                                      ? 'text-rose-700'
                                      : lbl === '특수학급'
                                      ? 'text-purple-700'
                                      : 'text-amber-800'
                                  }`}
                                >
                                  {lbl}
                                </span>
                              ))}
                              {academicLabels.map((lbl) => (
                                <span
                                  key={lbl}
                                  className="font-semibold text-teal-800"
                                >
                                  {lbl}
                                </span>
                              ))}
                              {student.relations.map((rel) => (
                                <span
                                  key={rel.id}
                                  className={`font-medium ${
                                    rel.type === 'violence_sep'
                                      ? 'text-rose-700'
                                      : rel.type === 'twin_same' ||
                                        rel.type === 'twin_sep'
                                      ? 'text-sky-700'
                                      : 'text-amber-800'
                                  }`}
                                >
                                  {RELATION_LABELS[rel.type]}({formatName(rel.targetName)})
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}

                    {/* Outgoing Transfer Planned Students at the very bottom (Rule 6) */}
                    {transferVisible.length > 0 && (
                      <div className="pt-2 mt-2 border-t border-dashed border-slate-300 space-y-1.5">
                        <p className="text-[10px] font-semibold text-slate-500 px-1">
                          전출 예정 (명단 맨 마지막 기재)
                        </p>
                        {transferVisible.map((student) => {
                          const originHr = homeroomMap.get(student.homeroomId);
                          return (
                            <div
                              key={student.id}
                              draggable={editMode}
                              onDragStart={(e) => handleDragStart(e, student.id)}
                              onDragEnd={handleDragEnd}
                              onClick={() => handleOpenStudentDetail(student)}
                              role="button"
                              tabIndex={0}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  handleOpenStudentDetail(student);
                                }
                              }}
                              className={`px-2.5 py-2 rounded-lg border border-slate-300 bg-slate-100/90 text-xs transition-all select-none ${
                                editMode
                                  ? 'cursor-grab active:cursor-grabbing'
                                  : 'cursor-pointer'
                              } hover:border-slate-500`}
                            >
                              <div className="flex items-center justify-between gap-1.5">
                                <span className="font-bold text-slate-800 truncate">
                                  {formatName(student.name)}{' '}
                                  <span
                                    className={`text-[11px] font-medium ${
                                      student.gender === 'M'
                                        ? 'text-sky-700'
                                        : 'text-rose-600'
                                    }`}
                                  >
                                    {student.gender === 'M' ? '남' : '여'}
                                  </span>
                                </span>
                                <span className="text-[10px] font-semibold text-slate-600 shrink-0">
                                  전출예정 · 기존 {originHr?.classNumber ?? '-'}반
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          );
        })}
      </section>

      {/* Student Detail / Move / Swap Modal */}
      {selectedStudent && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="student-detail-title"
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-5 shadow-lg max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
              <div>
                <p className="text-xs text-slate-500 tabular-nums">
                  현재 배정:{' '}
                  {getClassDisplayName(
                    selectedStudent.assignedClassNumber,
                    useKoreanNames
                  )}{' '}
                  · 기존 {homeroomMap.get(selectedStudent.homeroomId)?.classNumber ?? '-'}반 (
                  {homeroomMap.get(selectedStudent.homeroomId)?.teacherName ?? '-'})
                </p>
                <h3
                  id="student-detail-title"
                  className="text-lg font-bold text-slate-900 mt-0.5"
                >
                  {formatName(selectedStudent.name)}{' '}
                  <span
                    className={`text-sm font-medium ${
                      selectedStudent.gender === 'M'
                        ? 'text-sky-700'
                        : 'text-rose-600'
                    }`}
                  >
                    ({selectedStudent.gender === 'M' ? '남학생' : '여학생'})
                  </span>
                  {selectedStudent.transferPlanned && (
                    <span className="ml-2 text-xs font-semibold text-slate-600">
                      · 전출예정
                    </span>
                  )}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedStudentId(null)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {/* Scores & Traits Summary */}
            <div className="grid grid-cols-4 border border-slate-200 rounded-lg divide-x divide-slate-200 text-center py-2.5 bg-slate-50/70">
              <div>
                <span className="block text-[11px] text-slate-500">종합점수</span>
                <strong className="text-sm font-mono font-bold text-indigo-700 tabular-nums">
                  {calculateCompositeScore(selectedStudent, config.weights).toFixed(2)}
                </strong>
              </div>
              <div>
                <span className="block text-[11px] text-slate-500">학습</span>
                <strong className="text-sm font-mono font-semibold text-slate-900 tabular-nums">
                  {selectedStudent.learning}
                </strong>
              </div>
              <div>
                <span className="block text-[11px] text-slate-500">생활</span>
                <strong className="text-sm font-mono font-semibold text-slate-900 tabular-nums">
                  {selectedStudent.behavior}
                </strong>
              </div>
              <div>
                <span className="block text-[11px] text-slate-500">사회성</span>
                <strong className="text-sm font-mono font-semibold text-slate-900 tabular-nums">
                  {selectedStudent.social}
                </strong>
              </div>
            </div>

            {balanceRecommendations.length > 0 && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3 space-y-2">
                <p className="text-xs font-bold text-emerald-900">
                  균형 추천 교환 상대 (같은 성별 · 점수 비슷 · 특이사항 쏠림이 줄어드는 순)
                </p>
                <ul className="space-y-1.5">
                  {balanceRecommendations.map((r) => (
                    <li key={r.partner.id} className="flex items-center justify-between gap-2 text-xs">
                      <span className="min-w-0">
                        <b>{formatName(r.partner.name)}</b>{' '}
                        <span className="text-slate-500">
                          ({labelOfClass(r.partner.assignedClassNumber ?? 0)} ·{' '}
                          {calculateCompositeScore(r.partner, config.weights).toFixed(2)}점)
                        </span>
                        <span className="block text-[10px] text-slate-500">{r.afterIssue}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const me = selectedStudent!;
                          onApplyBalanceMoves(
                            [
                              {
                                studentId: me.id,
                                toClass: r.partner.assignedClassNumber!,
                                reason: '균형 추천 교환',
                                swappedWithName: r.partner.name,
                              },
                              {
                                studentId: r.partner.id,
                                toClass: me.assignedClassNumber!,
                                reason: '균형 추천 교환',
                                swappedWithName: me.name,
                              },
                            ],
                            `${me.name} ↔ ${r.partner.name} 균형 교환`
                          );
                          setSelectedStudentId(null);
                        }}
                        className="shrink-0 px-2.5 py-1 text-[11px] font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-md"
                      >
                        맞바꾸기
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="space-y-1.5 text-xs">
              <p className="text-slate-600">
                <strong className="text-slate-900">특수·행동:</strong>{' '}
                {getBehaviorTraitLabels(selectedStudent).join(', ') || '해당 없음'}
              </p>
              <p className="text-slate-600">
                <strong className="text-slate-900">학력특이사항:</strong>{' '}
                {getAcademicTraitLabels(selectedStudent).join(', ') || '해당 없음'}
              </p>
              <p className="text-slate-600">
                <strong className="text-slate-900">분리·쌍생아 조건:</strong>{' '}
                {selectedStudent.relations.length > 0
                  ? selectedStudent.relations
                      .map((r) => `${RELATION_LABELS[r.type]}: ${formatName(r.targetName)}`)
                      .join(' · ')
                  : '해당 없음'}
              </p>
              {selectedStudent.note && (
                <p className="text-slate-600">
                  <strong className="text-slate-900">비고(조정 사유):</strong>{' '}
                  {formatText(selectedStudent.note)}
                </p>
              )}
            </div>

            {/* Existing Score Synchronization History (if adjusted) */}
            {selectedStudent.scoreAdjustment && (
              <div className="rounded-lg bg-amber-50 border border-amber-300 p-3 space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 font-bold text-amber-950">
                    <ArrowLeftRight className="w-3.5 h-3.5 text-amber-700" aria-hidden="true" />
                    반 변경에 따른 평가 점수 자동 동기화 이력
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onRestoreOriginalScore(selectedStudent.id);
                      setSelectedStudentId(null);
                    }}
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold text-amber-900 bg-white border border-amber-300 hover:bg-amber-100 rounded"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                    원점수 복구
                  </button>
                </div>
                <p className="text-amber-900 tabular-nums">
                  {getClassDisplayName(
                    selectedStudent.scoreAdjustment.fromClassNumber,
                    useKoreanNames
                  )}{' '}
                  →{' '}
                  {getClassDisplayName(
                    selectedStudent.scoreAdjustment.toClassNumber,
                    useKoreanNames
                  )}{' '}
                  · 종합 {selectedStudent.scoreAdjustment.previousScore.toFixed(2)}점 →{' '}
                  <strong>{selectedStudent.scoreAdjustment.newScore.toFixed(2)}점</strong> (원점수: 학습{' '}
                  {selectedStudent.scoreAdjustment.originalLearning} · 생활{' '}
                  {selectedStudent.scoreAdjustment.originalBehavior} · 사회{' '}
                  {selectedStudent.scoreAdjustment.originalSocial})
                </p>
                {selectedStudent.scoreAdjustment.swappedWithName && (
                  <p className="text-amber-800">
                    맞교환 대상: <strong>{formatName(selectedStudent.scoreAdjustment.swappedWithName)}</strong> 학생과 위치·점수 동시 교환
                  </p>
                )}
              </div>
            )}

            {/* Adjustment Reason Input (Rule 4) */}
            <div className="space-y-1.5 pt-3 border-t border-slate-200">
              <label
                htmlFor="adjustment-reason"
                className="block text-xs font-semibold text-slate-700"
              >
                조정 사유 (이동·맞교환 시 비고란 및 근거 자료에 자동 기록)
              </label>
              <input
                id="adjustment-reason"
                type="text"
                value={adjustmentReason}
                onChange={(e) => setAdjustmentReason(e.target.value)}
                placeholder="예: 담임 판단 및 동학년 협의(생활지도 균형 조정)"
                className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:border-indigo-500"
              />
            </div>

            {/* Move to Another Class with Automatic Score & Evidence Sync */}
            <div className="space-y-2.5 pt-3 border-t border-slate-200">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-slate-700">
                  다른 반으로 이동 (3. 담임 평가·순위 점수 자동 동기화)
                </p>
                <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-md text-[11px]">
                  <button
                    type="button"
                    onClick={() => setMoveStrategy('swap_sync')}
                    className={`px-2 py-0.5 rounded font-semibold ${
                      moveStrategy === 'swap_sync'
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-600'
                    }`}
                  >
                    동성 자동 맞교환 (권장)
                  </button>
                  <button
                    type="button"
                    onClick={() => setMoveStrategy('solo_calibrate')}
                    className={`px-2 py-0.5 rounded font-semibold ${
                      moveStrategy === 'solo_calibrate'
                        ? 'bg-amber-600 text-white'
                        : 'text-slate-600'
                    }`}
                  >
                    단독 이동+점수보정
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                {Array.from({ length: config.classCount }, (_, i) => i + 1).map(
                  (classNum) => {
                    const isCurrent =
                      selectedStudent.assignedClassNumber === classNum;
                    const label = getClassDisplayName(classNum, useKoreanNames);
                    const autoPartner =
                      !isCurrent && moveStrategy === 'swap_sync'
                        ? findBestSwapPartner(
                            students,
                            selectedStudent,
                            classNum,
                            config.weights,
                            config.planRules
                          )
                        : null;
                    const calibrated =
                      !isCurrent && (!autoPartner || moveStrategy === 'solo_calibrate')
                        ? computeCalibratedScoresForTargetClass(
                            students,
                            selectedStudent,
                            classNum,
                            config.weights
                          )
                        : null;

                    return (
                      <button
                        key={classNum}
                        type="button"
                        disabled={isCurrent}
                        onClick={() => {
                          onMoveStudent(
                            selectedStudent.id,
                            classNum,
                            adjustmentReason.trim() || undefined,
                            moveStrategy
                          );
                          setSelectedStudentId(null);
                        }}
                        className={`px-2.5 py-2 text-left rounded-lg border transition-colors ${
                          isCurrent
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : 'bg-white text-slate-800 border-slate-300 hover:bg-indigo-50 hover:border-indigo-400'
                        }`}
                      >
                        <span className="block text-xs font-bold">{label}</span>
                        {isCurrent ? (
                          <span className="block text-[10px] text-indigo-100">
                            현재 배정 반
                          </span>
                        ) : autoPartner ? (
                          <span className="block text-[10px] text-slate-500 truncate tabular-nums">
                            ↔ {formatName(autoPartner.name)} ({calculateCompositeScore(autoPartner, config.weights).toFixed(1)}점)
                          </span>
                        ) : calibrated ? (
                          <span className="block text-[10px] text-amber-800 truncate tabular-nums">
                            점수 → {calibrated.composite.toFixed(1)}점 보정
                          </span>
                        ) : null}
                      </button>
                    );
                  }
                )}
              </div>
            </div>

            {/* 1:1 Swap with Specific Student in Another Class */}
            <div className="space-y-2.5 pt-3 border-t border-slate-200">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5">
                  <ArrowLeftRight
                    className="w-3.5 h-3.5 text-slate-500"
                    aria-hidden="true"
                  />
                  특정 학생 직접 선택 1:1 맞교환 (동성·동일 기존반 우선 정렬)
                </p>
                <select
                  aria-label="맞교환 대상 반 선택"
                  value={swapClassFilter}
                  onChange={(e) => setSwapClassFilter(Number(e.target.value))}
                  className="px-2.5 py-1 text-xs font-medium bg-slate-50 border border-slate-300 rounded-md"
                >
                  {Array.from({ length: config.classCount }, (_, i) => i + 1)
                    .filter((n) => n !== selectedStudent.assignedClassNumber)
                    .map((n) => (
                      <option key={n} value={n}>
                        {getClassDisplayName(n, useKoreanNames)}
                      </option>
                    ))}
                </select>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={syncScoresOnManualSwap}
                  onChange={(e) => setSyncScoresOnManualSwap(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <span>
                  <strong>평가 점수 동시 맞교환</strong> (담임 평가·순위표 반편성 근거 자료 일치)
                </span>
              </label>

              <div className="max-h-40 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
                {swapCandidates.map((cand) => {
                  const candScore = calculateCompositeScore(cand, config.weights);
                  const candHr = homeroomMap.get(cand.homeroomId);
                  const isSameGender = cand.gender === selectedStudent.gender;
                  const isSameHomeroom = cand.homeroomId === selectedStudent.homeroomId;
                  const allTraits = [
                    ...getBehaviorTraitLabels(cand),
                    ...getAcademicTraitLabels(cand),
                  ];
                  return (
                    <button
                      key={cand.id}
                      type="button"
                      onClick={() => {
                        onSwapStudents(
                          selectedStudent.id,
                          cand.id,
                          adjustmentReason.trim() || undefined,
                          syncScoresOnManualSwap
                        );
                        setSelectedStudentId(null);
                      }}
                      className="w-full px-3 py-2 text-left text-xs flex items-center justify-between hover:bg-indigo-50 transition-colors"
                    >
                      <span className="font-medium text-slate-900">
                        {formatName(cand.name)}{' '}
                        <span
                          className={
                            cand.gender === 'M' ? 'text-sky-700 font-semibold' : 'text-rose-600 font-semibold'
                          }
                        >
                          ({cand.gender === 'M' ? '남' : '여'})
                        </span>
                        <span className="ml-1 text-[11px] text-slate-500">
                          기존 {candHr?.classNumber ?? '-'}반
                        </span>
                        {isSameGender && isSameHomeroom && (
                          <span className="ml-1.5 text-[10px] font-bold text-emerald-700">
                            · 근거 최적
                          </span>
                        )}
                        {allTraits.length > 0 && (
                          <span className="ml-1.5 text-[11px] text-amber-800">
                            {allTraits.join(', ')}
                          </span>
                        )}
                      </span>
                      <span className="font-mono text-[11px] text-slate-600 tabular-nums shrink-0">
                        {candScore.toFixed(2)}점 · 맞교환
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Individual Adjustment Alert Modal (개별 수정 필요 알림창) */}
      {showAdvisoryModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="advisory-modal-title"
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-xl w-full p-5 space-y-4 shadow-xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
              <div className="flex items-start gap-2.5">
                <span
                  className={`p-2 rounded-lg shrink-0 ${
                    adjustmentAdvisories.length > 0
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-emerald-100 text-emerald-700'
                  }`}
                >
                  {adjustmentAdvisories.length > 0 ? (
                    <AlertTriangle className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                  )}
                </span>
                <div>
                  <h3
                    id="advisory-modal-title"
                    className="text-sm font-bold text-slate-900"
                  >
                    {adjustmentAdvisories.length > 0
                      ? `개별 수정·확인 필요 알림 (${adjustmentAdvisories.length}건)`
                      : '학년 전체 편성 점검 완료'}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {adjustmentAdvisories.length > 0
                      ? '편성 기준(성비 균등·인원 편차·특수학급·분리조건) 점검 결과 아래 항목의 확인 또는 개별 조정이 필요합니다.'
                      : '모든 반의 성비·인원 균형, 분리·쌍생아·동명이인 조건이 편성 기준에 맞게 충족되었습니다.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAdvisoryModal(false)}
                aria-label="알림창 닫기"
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {adjustmentAdvisories.length === 0 ? (
              <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-4 text-xs text-emerald-900 space-y-1">
                <p className="font-bold">
                  현재 편성 기준 위반 및 불균형 항목이 0건입니다.
                </p>
                <p className="text-emerald-800 tabular-nums">
                  전체 남 {gradeGenderSummary.totalMales}명 / 여{' '}
                  {gradeGenderSummary.totalFemales}명 · 반별 남녀 편차 최대 ±
                  {Math.max(
                    gradeGenderSummary.maleSpread,
                    gradeGenderSummary.femaleSpread
                  )}
                  명 · 실인원 편차 ±{gradeGenderSummary.headcountSpread}명
                </p>
              </div>
            ) : (
              <div className="max-h-[380px] overflow-y-auto space-y-2.5 pr-0.5">
                {adjustmentAdvisories.map((item) => (
                  <div
                    key={item.id}
                    className={`rounded-lg border p-3 space-y-1.5 text-xs ${
                      item.severity === 'critical'
                        ? 'bg-rose-50/80 border-rose-300'
                        : 'bg-amber-50/75 border-amber-300'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                            item.severity === 'critical'
                              ? 'bg-rose-600 text-white'
                              : 'bg-amber-600 text-white'
                          }`}
                        >
                          {item.category}
                        </span>
                        <span className="font-bold text-slate-900">
                          {item.title}
                        </span>
                      </div>
                      {item.conflictAlert && (
                        <button
                          type="button"
                          onClick={() => {
                            handleHighlightConflict(item.conflictAlert!);
                            setShowAdvisoryModal(false);
                          }}
                          className="text-[11px] font-bold text-rose-700 hover:underline shrink-0"
                        >
                          대상 강조
                        </button>
                      )}
                    </div>
                    <p className="text-slate-700">{formatText(item.detail)}</p>
                    <p className="text-[11px] font-semibold text-indigo-900 bg-white/85 border border-slate-200/80 rounded px-2 py-1">
                      권장 조치: {formatText(item.recommendation)}
                    </p>
                  </div>
                ))}
              </div>
            )}

            <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
              {adjustmentAdvisories.length > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    onRunAutoAssign();
                    setShowAdvisoryModal(false);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors"
                >
                  <Shuffle className="w-3.5 h-3.5" aria-hidden="true" />
                  자동 균등 재편성 실행
                </button>
              ) : (
                <span className="text-[11px] text-slate-500">
                  엑셀 다운로드 또는 추가 미세 조정을 진행할 수 있습니다.
                </span>
              )}
              <button
                type="button"
                onClick={() => setShowAdvisoryModal(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
              >
                확인 (직접 조정하기)
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
};
