import React, { useMemo, useRef, useState } from 'react';
import { buildHighlightIndex, HIGHLIGHT_ORDER, HIGHLIGHT_STYLES } from '../utils/studentHighlight';
import { diagnoseHomeroomPreview, isAcademicKey, isBalanceTarget, studentTraitKeys } from '../utils/balanceAdvisor';
import {
  ArrowLeftRight,
  ArrowUpDown,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  GripVertical,
  Link2,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  AcademicTraits,
  Gender,
  HomeroomClass,
  RelationType,
  SchoolConfig,
  SpecialTraits,
  Student,
} from '../types/classAssignment';
import {
  computeHomeroomRotationPreview,
  getAcademicTraitLabels,
  getClassDisplayName,
  hasAcademicSpecial,
  hasBehaviorSpecial,
  hasSpecialNeeds,
  LiveGenderRotationTable,
  RELATION_LABELS,
} from '../utils/assignmentEngine';
import { RankedStudent } from '../types/classAssignment';
import { maskStudentName } from '../utils/cryptoBackup';

interface EvaluationViewProps {
  config: SchoolConfig;
  homerooms: HomeroomClass[];
  activeHomeroomId: string;
  students: Student[];
  isMainAdminUser: boolean;
  maskStudentNames: boolean;
  onSwitchHomeroom: (homeroomId: string) => void;
  onUpdateStudent: (studentId: string, updater: (prev: Student) => Student) => void;
  onAddStudent: (homeroomId: string) => string;
  onBulkAddStudents: (
    homeroomId: string,
    entries: Array<{ name: string; gender: Gender }>
  ) => void;
  onDeleteStudent: (studentId: string) => void;
  onClearHomeroomStudents: (homeroomId: string) => void;
  onClearAllStudents: () => void;
  onReorderStudentPosition: (studentId: string, targetNumber: number) => void;
  onSortHomeroomByName: (homeroomId: string) => void;
  onReorderTiedStudent: (
    homeroomId: string,
    sourceStudentId: string,
    targetStudentId: string
  ) => void;
  onAddRelation: (
    studentId: string,
    type: RelationType,
    targetName: string,
    targetStudentId?: string
  ) => void;
  onRemoveRelation: (studentId: string, relationId: string) => void;
  onRestoreOriginalScore: (studentId: string) => void;
  onSubmitHomeroom: (homeroomId: string) => void;
}

type EvalFilter = 'all' | 'behavior' | 'academic' | 'relation' | 'adjusted';

export const EvaluationView: React.FC<EvaluationViewProps> = ({
  config,
  homerooms,
  activeHomeroomId,
  students,
  isMainAdminUser,
  maskStudentNames,
  onSwitchHomeroom,
  onUpdateStudent,
  onAddStudent,
  onBulkAddStudents,
  onDeleteStudent,
  onClearHomeroomStudents,
  onClearAllStudents,
  onReorderStudentPosition,
  onSortHomeroomByName,
  onReorderTiedStudent,
  onAddRelation,
  onRemoveRelation,
  onRestoreOriginalScore,
  onSubmitHomeroom,
}) => {
  const formatName = (raw: string) => maskStudentName(raw, maskStudentNames);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<EvalFilter>('all');
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [relationModalStudentId, setRelationModalStudentId] = useState<string | null>(null);
  const [showBulkModal, setShowBulkModal] = useState(false);
  const [showClearModal, setShowClearModal] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [showFloatingPreview, setShowFloatingPreview] = useState(true);

  // Editable student number drafts + drag-and-drop row reordering state
  const [numberDrafts, setNumberDrafts] = useState<Record<string, string>>({});
  const [draggingRowId, setDraggingRowId] = useState<string | null>(null);
  const [dragOverRowId, setDragOverRowId] = useState<string | null>(null);
  const dragArmedRowIdRef = useRef<string | null>(null);

  // Ranking gender view tab ('both' | 'M' | 'F')
  const [rankingGenderTab, setRankingGenderTab] = useState<'both' | 'M' | 'F'>('both');

  // Tied-student rank drag-and-drop state (inside right ranking list, scoped by gender + score)
  const [draggingTieId, setDraggingTieId] = useState<string | null>(null);
  const [draggingTieKey, setDraggingTieKey] = useState<string | null>(null);
  const [dragOverTieId, setDragOverTieId] = useState<string | null>(null);

  // Relation modal state
  const [newRelType, setNewRelType] = useState<RelationType>('conflict_sep');
  const [newRelTargetId, setNewRelTargetId] = useState<string>('');
  const [newRelCustomName, setNewRelCustomName] = useState<string>('');
  const [targetSearch, setTargetSearch] = useState<string>('');

  const rowRefs = useRef<Map<string, HTMLTableRowElement>>(new Map());

  const activeHomeroom =
    homerooms.find((h) => h.id === activeHomeroomId) || homerooms[0];

  const classStudents = useMemo(
    () =>
      students
        .filter((s) => s.homeroomId === activeHomeroom?.id)
        .sort((a, b) => a.number - b.number),
    [students, activeHomeroom?.id]
  );

  // Live Boy/Girl rotation preview tables, per-gender rankings & real-time predicted class per student
  // planPreview: 담임 순위(+쌍생아 고정)만으로 계산한 예정 반 → 쏠림 점검·순서 바꾸기 추천에 사용
  const planPreview = useMemo(
    () =>
      computeHomeroomRotationPreview(
        classStudents,
        activeHomeroom?.classNumber ?? 1,
        config.classCount,
        config.weights,
        config.planRules
      ),
    [
      classStudents,
      activeHomeroom?.classNumber,
      config.classCount,
      config.weights,
      config.planRules,
    ]
  );
  // rotationPreview: 화면 표시용. 메인 관리자는 학년 전체 자료가 있으므로
  // 4단계 학년 전체 편성 결과(직접 이동·조건 보정 포함)를 그대로 보여 줘 두 화면이 일치하게 한다.
  const rotationPreview = useMemo(
    () =>
      isMainAdminUser
        ? computeHomeroomRotationPreview(
            classStudents,
            activeHomeroom?.classNumber ?? 1,
            config.classCount,
            config.weights,
            config.planRules,
            { useGradeAssignment: true }
          )
        : planPreview,
    [
      isMainAdminUser,
      planPreview,
      classStudents,
      activeHomeroom?.classNumber,
      config.classCount,
      config.weights,
      config.planRules,
    ]
  );
  const highlightIndex = useMemo(() => buildHighlightIndex(students), [students]);
  const gradeChangedCount = useMemo(() => {
    let n = 0;
    for (const t of [rotationPreview.boysTable, rotationPreview.girlsTable]) {
      t.rows.forEach((row) => row.forEach((c) => {
        if (c?.overrideKind === 'grade') n++;
      }));
    }
    return n;
  }, [rotationPreview]);

  // 특이사항 쏠림 점검: 이 반 학생들이 같은 예정 반으로 몰리는지 확인하고 동점 순서 바꾸기를 추천
  const labelOfClass = (n: number) => getClassDisplayName(n, config.planRules.koreanClassNames);
  const clusterIssues = useMemo(
    () =>
      diagnoseHomeroomPreview(
        classStudents,
        planPreview.predictedClassByStudentId,
        labelOfClass
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [classStudents, planPreview, config.planRules.koreanClassNames]
  );
  const clusterSuggestions = useMemo(() => {
    if (clusterIssues.length === 0 || !activeHomeroom) return [];
    const ranked = [...planPreview.rankedBoys, ...planPreview.rankedGirls];
    const out: Array<{ sourceId: string; targetId: string; sourceName: string; targetName: string; after: number }> = [];
    const seen = new Set<string>();
    for (const issue of clusterIssues) {
      for (const sid of issue.studentIds) {
        const entry = ranked.find((r) => r.student.id === sid);
        if (!entry) continue;
        const group = ranked.filter(
          (r) => r.student.gender === entry.student.gender && r.tieGroupKey === entry.tieGroupKey
        );
        for (const partner of group) {
          if (partner.student.id === sid || isBalanceTarget(partner.student)) continue;
          const key = `${sid}:${partner.student.id}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const ids = group.map((g) => g.student.id);
          const reordered = [...ids];
          const [moved] = reordered.splice(ids.indexOf(sid), 1);
          reordered.splice(ids.indexOf(partner.student.id), 0, moved);
          const tie = new Map(reordered.map((id, i) => [id, i + 1]));
          const sim = classStudents.map((st) => (tie.has(st.id) ? { ...st, tieOrder: tie.get(st.id) } : st));
          const simPreview = computeHomeroomRotationPreview(
            sim,
            activeHomeroom.classNumber,
            config.classCount,
            config.weights,
            config.planRules
          );
          const after = diagnoseHomeroomPreview(sim, simPreview.predictedClassByStudentId, labelOfClass).length;
          if (after < clusterIssues.length) {
            out.push({
              sourceId: sid,
              targetId: partner.student.id,
              sourceName: entry.student.name,
              targetName: partner.student.name,
              after,
            });
          }
        }
      }
    }
    return out.sort((a, b) => a.after - b.after).slice(0, 3);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clusterIssues, planPreview, classStudents, activeHomeroom, config.classCount, config.weights, config.planRules]);

  // Helper to group consecutive ranked students of one gender by tieGroupKey for Candy-Bar rendering
  const buildRankedBlocks = (entries: RankedStudent[], gender: 'M' | 'F') => {
    const blocks: Array<{
      scopedTieKey: string;
      tieGroupKey: string;
      rank: number;
      compositeScore: number;
      isTied: boolean;
      entries: RankedStudent[];
    }> = [];

    for (const entry of entries) {
      const last = blocks[blocks.length - 1];
      if (last && last.tieGroupKey === entry.tieGroupKey && entry.isTied) {
        last.entries.push(entry);
      } else {
        blocks.push({
          scopedTieKey: `${gender}:${entry.tieGroupKey}`,
          tieGroupKey: entry.tieGroupKey,
          rank: entry.rank,
          compositeScore: entry.compositeScore,
          isTied: entry.isTied,
          entries: [entry],
        });
      }
    }
    return blocks;
  };

  const boyRankedBlocks = useMemo(
    () => buildRankedBlocks(rotationPreview.rankedBoys, 'M'),
    [rotationPreview.rankedBoys]
  );

  const girlRankedBlocks = useMemo(
    () => buildRankedBlocks(rotationPreview.rankedGirls, 'F'),
    [rotationPreview.rankedGirls]
  );

  const boyTieGroupCount = useMemo(
    () => boyRankedBlocks.filter((b) => b.isTied).length,
    [boyRankedBlocks]
  );

  const girlTieGroupCount = useMemo(
    () => girlRankedBlocks.filter((b) => b.isTied).length,
    [girlRankedBlocks]
  );

  const totalTieGroupCount = boyTieGroupCount + girlTieGroupCount;

  const mainAdminHomeroom =
    homerooms.find((h) => h.id === config.mainAdminHomeroomId) || null;
  const isActiveMainAdmin = activeHomeroom?.id === config.mainAdminHomeroomId;
  const useKoreanNames = config.planRules.koreanClassNames;

  const filteredClassStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return classStudents.filter((s) => {
      if (filterMode === 'behavior' && !hasBehaviorSpecial(s)) return false;
      if (filterMode === 'academic' && !hasAcademicSpecial(s)) return false;
      if (filterMode === 'relation' && s.relations.length === 0 && !s.transferPlanned) {
        return false;
      }
      if (filterMode === 'adjusted' && !s.scoreAdjustment) return false;
      if (q && !s.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [classStudents, searchQuery, filterMode]);

  const classStats = useMemo(() => {
    const male = classStudents.filter((s) => s.gender === 'M').length;
    const female = classStudents.length - male;
    const behaviorCount = classStudents.filter(hasBehaviorSpecial).length;
    const academicCount = classStudents.filter(hasAcademicSpecial).length;
    const special = classStudents.filter(hasSpecialNeeds).length;
    const transfer = classStudents.filter((s) => s.transferPlanned).length;
    const adjusted = classStudents.filter((s) => Boolean(s.scoreAdjustment)).length;
    const allRanked = [...rotationPreview.rankedBoys, ...rotationPreview.rankedGirls];
    const avg =
      allRanked.length > 0
        ? (
            allRanked.reduce((acc, r) => acc + r.compositeScore, 0) /
            allRanked.length
          ).toFixed(2)
        : '0.00';
    return {
      total: classStudents.length,
      male,
      female,
      behaviorCount,
      academicCount,
      special,
      transfer,
      adjusted,
      avg,
    };
  }, [classStudents, rotationPreview.rankedBoys, rotationPreview.rankedGirls]);

  const relationModalStudent = relationModalStudentId
    ? students.find((s) => s.id === relationModalStudentId) || null
    : null;

  const homeroomMap = useMemo(() => {
    const map = new Map<string, HomeroomClass>();
    homerooms.forEach((h) => map.set(h.id, h));
    return map;
  }, [homerooms]);

  const candidateTargets = useMemo(() => {
    if (!relationModalStudent) return [];
    const q = targetSearch.trim().toLowerCase();
    return students
      .filter((s) => s.id !== relationModalStudent.id)
      .filter((s) => {
        if (!q) return true;
        const hr = homeroomMap.get(s.homeroomId);
        const label = `${hr?.classNumber ?? ''}반 ${s.name}`.toLowerCase();
        return label.includes(q);
      })
      .slice(0, 40);
  }, [students, relationModalStudent, targetSearch, homeroomMap]);

  const handleToggleTrait = (studentId: string, traitKey: keyof SpecialTraits) => {
    onUpdateStudent(studentId, (prev) => ({
      ...prev,
      traits: {
        ...prev.traits,
        [traitKey]: !prev.traits[traitKey],
      },
    }));
  };

  const handleToggleAcademicTrait = (
    studentId: string,
    traitKey: keyof AcademicTraits
  ) => {
    onUpdateStudent(studentId, (prev) => ({
      ...prev,
      academicTraits: {
        basicLearning: prev.academicTraits?.basicLearning ?? false,
        dyslexia: prev.academicTraits?.dyslexia ?? false,
        underachiever: prev.academicTraits?.underachiever ?? false,
        [traitKey]: !(prev.academicTraits?.[traitKey] ?? false),
      },
    }));
  };

  const handleToggleTransfer = (studentId: string) => {
    onUpdateStudent(studentId, (prev) => ({
      ...prev,
      transferPlanned: !prev.transferPlanned,
    }));
  };

  const handleScoreChange = (
    studentId: string,
    field: 'learning' | 'behavior' | 'social',
    raw: string
  ) => {
    const parsed = Math.max(1, Math.min(5, Math.round(Number(raw) || 1)));
    onUpdateStudent(studentId, (prev) => ({
      ...prev,
      [field]: parsed,
      scoreAdjustment: null,
    }));
  };

  const commitStudentNumber = (student: Student, rawValue?: string) => {
    const raw = (rawValue ?? numberDrafts[student.id] ?? '').trim();
    setNumberDrafts((prev) => {
      if (!(student.id in prev)) return prev;
      const next = { ...prev };
      delete next[student.id];
      return next;
    });
    if (!raw) return;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return;
    const clamped = Math.max(1, Math.min(classStudents.length, Math.round(parsed)));
    if (clamped !== student.number) {
      onReorderStudentPosition(student.id, clamped);
    }
  };

  const handleRowDragStart = (e: React.DragEvent, studentId: string) => {
    if (dragArmedRowIdRef.current !== studentId) {
      e.preventDefault();
      return;
    }
    setDraggingRowId(studentId);
    e.dataTransfer.setData('text/plain', studentId);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleRowDragOver = (e: React.DragEvent, targetStudentId: string) => {
    if (!draggingRowId || draggingRowId === targetStudentId) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverRowId !== targetStudentId) {
      setDragOverRowId(targetStudentId);
    }
  };

  const handleRowDrop = (e: React.DragEvent, targetStudent: Student) => {
    e.preventDefault();
    const draggedId = e.dataTransfer.getData('text/plain') || draggingRowId;
    setDraggingRowId(null);
    setDragOverRowId(null);
    dragArmedRowIdRef.current = null;
    if (draggedId && draggedId !== targetStudent.id) {
      onReorderStudentPosition(draggedId, targetStudent.number);
    }
  };

  const handleRowDragEnd = () => {
    setDraggingRowId(null);
    setDragOverRowId(null);
    dragArmedRowIdRef.current = null;
  };

  const handleFocusStudentRow = (studentId: string) => {
    setHighlightedId(studentId);
    const el = rowRefs.current.get(studentId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    window.setTimeout(() => {
      setHighlightedId((prev) => (prev === studentId ? null : prev));
    }, 1800);
  };

  const handleAddStudentAndFocus = () => {
    if (!activeHomeroom) return;
    setFilterMode('all');
    setSearchQuery('');
    const newId = onAddStudent(activeHomeroom.id);
    window.setTimeout(() => handleFocusStudentRow(newId), 80);
  };

  const handleSaveRelation = (e: React.FormEvent) => {
    e.preventDefault();
    if (!relationModalStudent) return;

    const selectedTarget = students.find((s) => s.id === newRelTargetId);
    const targetName = selectedTarget
      ? selectedTarget.name
      : newRelCustomName.trim();

    if (!targetName) return;

    onAddRelation(
      relationModalStudent.id,
      newRelType,
      targetName,
      selectedTarget?.id
    );
    setNewRelTargetId('');
    setNewRelCustomName('');
    setTargetSearch('');
  };

  const handleBulkImportSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeHomeroom) return;
    const lines = bulkText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const parsed: Array<{ name: string; gender: Gender }> = [];
    for (const line of lines) {
      const tokens = line.split(/[\s,\t/]+/).filter(Boolean);
      if (tokens.length === 0) continue;
      const name = tokens[0].replace(/^\d+\.?/, '').trim() || tokens[1] || '';
      if (!name) continue;
      const joined = tokens.join(' ');
      const gender: Gender =
        joined.includes('여') || joined.toUpperCase().includes('F') ? 'F' : 'M';
      parsed.push({ name, gender });
    }

    if (parsed.length > 0) {
      onBulkAddStudents(activeHomeroom.id, parsed);
      setBulkText('');
      setShowBulkModal(false);
    }
  };

  if (!activeHomeroom) return null;

  return (
    <main className="flex-1 flex flex-col max-w-[1920px] w-full mx-auto px-6 lg:px-8 py-6 gap-5">
      {/* Sticky & Floating Top Bar + 2-Split Live Class Assignment Progress Tables (Item 7) */}
      <div className="sticky top-16 z-20 -mx-2 px-2.5 py-2.5 bg-slate-50/92 backdrop-blur-md rounded-2xl border border-slate-200/90 shadow-[0_12px_28px_-10px_rgba(15,23,42,0.16)] space-y-3">
        {/* Contextual Homeroom Bar */}
        <div className="bg-white border border-slate-200 rounded-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            {isMainAdminUser ? (
              <select
                aria-label="평가할 담당 학급 전환"
                value={activeHomeroom.id}
                onChange={(e) => onSwitchHomeroom(e.target.value)}
                className="px-3 py-1.5 text-sm font-bold text-indigo-800 bg-indigo-50 border border-indigo-200 rounded-lg focus:border-indigo-500"
              >
                {homerooms.map((hr) => (
                  <option key={hr.id} value={hr.id}>
                    {hr.classNumber}반 · {hr.teacherName || '미지정'} 담임
                    {config.mainAdminHomeroomId === hr.id ? ' [메인 관리자]' : ''}
                  </option>
                ))}
              </select>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-bold text-indigo-900 bg-indigo-50 border border-indigo-200 rounded-lg">
                {activeHomeroom.classNumber}반 · {activeHomeroom.teacherName || '담임'} 선생님 (인증됨)
              </span>
            )}

            {isActiveMainAdmin ? (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold text-white bg-indigo-600 rounded-md whitespace-nowrap">
                <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                메인 관리자
              </span>
            ) : (
              mainAdminHomeroom && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-indigo-800 bg-indigo-50 border border-indigo-200 rounded-md whitespace-nowrap">
                  <ShieldCheck className="w-3.5 h-3.5 text-indigo-600" aria-hidden="true" />
                  총괄: {mainAdminHomeroom.classNumber}반 {mainAdminHomeroom.teacherName || '미지정'}
                </span>
              )
            )}

            <span className="text-xs text-slate-600 tabular-nums">
              총 {classStats.total}명 ·{' '}
              <strong className="text-sky-700 font-bold">남 {classStats.male}</strong> ·{' '}
              <strong className="text-rose-700 font-bold">여 {classStats.female}</strong> · 특수/행동 {classStats.behaviorCount}명 · 학력특이 {classStats.academicCount}명
              {classStats.transfer > 0 ? ` · 전출예정 ${classStats.transfer}명` : ''}
              {classStats.adjusted > 0 ? (
                <span className="ml-1 font-bold text-amber-800">
                  · 편성·점수조정 {classStats.adjusted}명
                </span>
              ) : null}{' '}
              · 평균 {classStats.avg}점
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowFloatingPreview((prev) => !prev)}
              aria-expanded={showFloatingPreview}
              className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-lg transition-colors whitespace-nowrap"
            >
              {showFloatingPreview ? (
                <>
                  <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                  편성현황 접기
                </>
              ) : (
                <>
                  <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                  편성현황 펼치기
                </>
              )}
            </button>
            <button
              type="button"
              disabled={students.length === 0}
              onClick={() => setShowClearModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-rose-700 bg-white border border-rose-200 hover:bg-rose-50 disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              명단 전체 삭제
            </button>
            <button
              type="button"
              disabled={classStudents.length < 2}
              onClick={() => onSortHomeroomByName(activeHomeroom.id)}
              title="현재 반 학생을 이름 가나다순으로 정렬하고 1번부터 자동 부여"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap"
            >
              <ArrowUpDown className="w-3.5 h-3.5" aria-hidden="true" />
              가나다순 번호맞춤
            </button>
            <button
              type="button"
              onClick={() => setShowBulkModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
            >
              <ClipboardList className="w-3.5 h-3.5" aria-hidden="true" />
              명단 일괄 입력
            </button>
            <button
              type="button"
              onClick={handleAddStudentAndFocus}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              학생 행 추가
            </button>
            <button
              type="button"
              onClick={() => onSubmitHomeroom(activeHomeroom.id)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap"
            >
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
              {isMainAdminUser ? '최종 반영 (학년 전체 탭 이동)' : '최종 반영 (제출)'}
            </button>
          </div>
        </div>

        {/* Top 2-Split Live Class Assignment Progress Tables: Left Boys / Right Girls */}
        {showFloatingPreview && (
          <>
          <section
            aria-label="실시간 남학생·여학생 편성 현황 표"
            className="grid grid-cols-1 lg:grid-cols-2 gap-4"
          >
        {(
          [
            {
              key: 'M' as const,
              title: '남학생 실시간 편성 현황',
              startLabel: getClassDisplayName(
                rotationPreview.boysTable.startClassNumber,
                useKoreanNames
              ),
              subtitle: `기존 ${activeHomeroom.classNumber}반 자기반 시작 기준 (1위→${getClassDisplayName(
                rotationPreview.boysTable.startClassNumber,
                useKoreanNames
              )})`,
              table: rotationPreview.boysTable,
              headerBg: 'bg-sky-50/90 border-sky-200',
              titleColor: 'text-sky-950',
              badgeClass: 'bg-sky-600 text-white border-sky-700',
              startColBg: 'bg-sky-100/95 text-sky-950',
              cellPillBg: 'bg-sky-50/80 hover:bg-sky-100 text-sky-950 border-sky-200',
              firstCellBg:
                'bg-sky-100 hover:bg-sky-200/80 text-sky-950 border-sky-500 ring-1 ring-sky-400',
              seqColor: 'text-sky-600',
            },
            {
              key: 'F' as const,
              title: '여학생 실시간 편성 현황',
              startLabel: getClassDisplayName(
                rotationPreview.girlsTable.startClassNumber,
                useKoreanNames
              ),
              subtitle: config.planRules.genderOffsetRotation
                ? `기존 ${activeHomeroom.classNumber}반 +1반 시작 기준 (1위→${getClassDisplayName(
                    rotationPreview.girlsTable.startClassNumber,
                    useKoreanNames
                  )})`
                : `기존 ${activeHomeroom.classNumber}반 기준 (1위→${getClassDisplayName(
                    rotationPreview.girlsTable.startClassNumber,
                    useKoreanNames
                  )})`,
              table: rotationPreview.girlsTable,
              headerBg: 'bg-rose-50/90 border-rose-200',
              titleColor: 'text-rose-950',
              badgeClass: 'bg-rose-600 text-white border-rose-700',
              startColBg: 'bg-rose-100/95 text-rose-950',
              cellPillBg: 'bg-rose-50/80 hover:bg-rose-100 text-rose-950 border-rose-200',
              firstCellBg:
                'bg-rose-100 hover:bg-rose-200/80 text-rose-950 border-rose-500 ring-1 ring-rose-400',
              seqColor: 'text-rose-600',
            },
          ] as Array<{
            key: 'M' | 'F';
            title: string;
            startLabel: string;
            subtitle: string;
            table: LiveGenderRotationTable;
            headerBg: string;
            titleColor: string;
            badgeClass: string;
            startColBg: string;
            cellPillBg: string;
            firstCellBg: string;
            seqColor: string;
          }>
        ).map((panel) => (
          <div
            key={panel.key}
            className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col"
          >
            <div
              className={`px-4 py-2.5 border-b flex flex-wrap items-center justify-between gap-2 ${panel.headerBg}`}
            >
              <div className="min-w-0">
                <h2 className={`text-xs sm:text-sm font-bold ${panel.titleColor}`}>
                  {panel.title}{' '}
                  <span className="font-mono tabular-nums font-semibold opacity-80">
                    ({panel.table.totalCount}명)
                  </span>
                </h2>
                <p className="text-[11px] text-slate-600 truncate">
                  {panel.subtitle}
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <span
                  className={`px-2 py-0.5 text-[11px] font-bold rounded-full border whitespace-nowrap ${panel.badgeClass}`}
                >
                  1위 시작: {panel.startLabel}
                </span>
                <span className="px-2 py-0.5 text-[11px] font-semibold rounded-full bg-white text-slate-700 border border-slate-200 whitespace-nowrap">
                  예정 {config.classCount}개 반
                </span>
              </div>
            </div>

            <div className="overflow-x-auto max-h-[240px] overflow-y-auto">
              <table className="w-full text-center border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-700">
                    <th className="py-2 px-2.5 text-left border-r border-slate-200 whitespace-nowrap w-[78px] bg-slate-100/80">
                      편성학급
                    </th>
                    {panel.table.columns.map((col) => {
                      const isStart = col.classNumber === panel.table.startClassNumber;
                      return (
                        <th
                          key={col.classNumber}
                          className={`py-2 px-1.5 border-r last:border-r-0 border-slate-200 whitespace-nowrap ${
                            isStart ? panel.startColBg : ''
                          }`}
                        >
                          <span>{col.shortLabel}</span>
                          {isStart && (
                            <span className="ml-0.5 text-[10px] font-extrabold opacity-90">
                              &lt;기준&gt;
                            </span>
                          )}
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {panel.table.rows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={panel.table.columns.length + 1}
                        className="py-5 text-xs text-slate-400"
                      >
                        등록된 {panel.key === 'M' ? '남학생' : '여학생'}이 없습니다. 아래에서 학생을 입력하면 실시간으로 편성됩니다.
                      </td>
                    </tr>
                  ) : (
                    panel.table.rows.map((row, rowIdx) => (
                      <tr key={rowIdx} className="bg-white">
                        <td className="py-1.5 px-2.5 text-left text-[11px] font-mono font-semibold text-slate-500 border-r border-slate-200 bg-slate-50/70 whitespace-nowrap tabular-nums">
                          {rowIdx + 1}차 편성
                        </td>
                        {row.map((cell, colIdx) => {
                          if (!cell) {
                            return (
                              <td
                                key={colIdx}
                                className="py-1.5 px-1 border-r last:border-r-0 border-slate-100 text-slate-300 text-[11px]"
                              >
                                -
                              </td>
                            );
                          }
                          const isFirstRank = cell.seqOrder === 1;
                          const kinds = highlightIndex.get(cell.student.id) ?? [];
                          const primaryKind = kinds[0];
                          const hasBehavior = studentTraitKeys(cell.student).some((k) => !isAcademicKey(k));
                          const plannedLabel = getClassDisplayName(cell.plannedClassNumber, useKoreanNames);
                          const titleParts = [
                            `${panel.key === 'M' ? '남학생' : '여학생'} ${cell.seqOrder}위 편성 · ${formatName(cell.student.name)} (종합 ${cell.compositeScore.toFixed(2)}점${cell.isTied ? ' · 동점' : ''})`,
                            ...kinds.map((k) => HIGHLIGHT_STYLES[k].label),
                            ...(hasBehavior ? ['특수·행동'] : []),
                            ...(cell.isTwinPinned ? ['쌍생아 같은 반 조건으로 짝의 반에 고정'] : []),
                            ...(cell.overrideKind === 'manual'
                              ? [`학년 전체 편성에서 직접 옮김 (담임 순위대로라면 ${plannedLabel})`]
                              : cell.overrideKind === 'grade'
                              ? [`학년 전체 편성에서 조건·균형 보정으로 바뀜 (담임 순위대로라면 ${plannedLabel})`]
                              : []),
                          ];
                          return (
                            <td
                              key={colIdx}
                              className="py-1.5 px-1 border-r last:border-r-0 border-slate-100"
                            >
                              <button
                                type="button"
                                onClick={() => handleFocusStudentRow(cell.student.id)}
                                title={titleParts.join(' · ')}
                                className={`relative w-full inline-flex items-center justify-center gap-1 px-1.5 py-1 rounded-md border text-[11px] font-bold transition-colors truncate ${
                                  hasBehavior ? 'ring-2 ring-purple-400 ' : ''
                                }${
                                  cell.overrideKind ? 'outline-2 outline-dashed outline-offset-1 outline-slate-500 ' : ''
                                }${
                                  primaryKind
                                    ? HIGHLIGHT_STYLES[primaryKind].cell
                                    : isFirstRank
                                    ? panel.firstCellBg
                                    : cell.isTied
                                    ? 'bg-violet-50 border-violet-300 text-violet-950 hover:bg-violet-100'
                                    : panel.cellPillBg
                                }`}
                              >
                                <span
                                  className={`font-mono text-[10px] tabular-nums shrink-0 ${
                                    primaryKind
                                      ? 'opacity-80'
                                      : cell.isTied && !isFirstRank
                                      ? 'text-violet-600'
                                      : panel.seqColor
                                  }`}
                                >
                                  {cell.seqOrder}.
                                </span>
                                <span className="truncate">
                                  {cell.student.name ? formatName(cell.student.name) : '(미입력)'}
                                </span>
                                {cell.isTwinPinned && (
                                  <span className="shrink-0 text-[9px] font-extrabold text-blue-800" aria-label="쌍생아 고정">
                                    고정
                                  </span>
                                )}
                                {cell.overrideKind && (
                                  <span className="shrink-0 text-[9px] font-extrabold text-slate-700" aria-label="학년 편성에서 반이 바뀜">
                                    ⇆
                                  </span>
                                )}
                                {kinds.length > 1 && (
                                  <span className="absolute -top-1 -right-1 flex gap-0.5" aria-hidden="true">
                                    {kinds.slice(1).map((k) => (
                                      <span key={k} className={`w-2 h-2 rounded-full ring-1 ring-white ${HIGHLIGHT_STYLES[k].dot}`} />
                                    ))}
                                  </span>
                                )}
                              </button>
                            </td>
                          );
                        })}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </section>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-1 text-[11px] font-semibold text-slate-700" aria-label="편성 현황 표 색상 안내">
            <span className="text-slate-500">색상 안내</span>
            {HIGHLIGHT_ORDER.map((k) => (
              <span key={k} className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border ${HIGHLIGHT_STYLES[k].chip}`}>
                <span className={`w-2 h-2 rounded-full ${HIGHLIGHT_STYLES[k].dot}`} aria-hidden="true" />
                {HIGHLIGHT_STYLES[k].label}
              </span>
            ))}
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-300 bg-white ring-2 ring-purple-400">
              특수·행동
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-blue-300 bg-white text-blue-900">
              <b className="text-[10px]">고정</b> 쌍생아 같은 반 고정
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-300 bg-white outline-2 outline-dashed outline-offset-1 outline-slate-500">
              ⇆ 학년 편성에서 반이 바뀜
            </span>
            {isMainAdminUser && gradeChangedCount > 0 && (
              <span className="text-slate-600 font-medium">
                · 학년 전체 편성 결과를 그대로 보여 줘요 (조건·균형 보정 {gradeChangedCount}명)
              </span>
            )}
          </div>
          </>
        )}

        {clusterIssues.length > 0 && (
          <section
            aria-label="특이사항 쏠림 점검"
            className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 space-y-2"
          >
            <p className="text-xs font-bold text-amber-950">
              ⚠️ 특이사항 쏠림 점검 – 이 반에서 같은 예정 반으로 특이 학생이 몰립니다
              <span className="ml-2 font-medium text-amber-900/80">
                (표에서 <span className="px-1 rounded ring-2 ring-purple-400">특수·행동</span>{' '}
                <span className="px-1 rounded border border-orange-500 bg-orange-100">학력</span> 학생 표시)
              </span>
            </p>
            <ul className="space-y-0.5 text-xs text-amber-900 list-disc list-inside">
              {clusterIssues.map((i, idx) => (
                <li key={idx}>{maskStudentNames ? i.message.replace(/\(.*\)/, '') : i.message}</li>
              ))}
            </ul>
            {clusterSuggestions.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="text-[11px] font-semibold text-amber-950">동점 순서 바꾸기 추천:</span>
                {clusterSuggestions.map((sg) => (
                  <button
                    key={`${sg.sourceId}-${sg.targetId}`}
                    type="button"
                    onClick={() => onReorderTiedStudent(activeHomeroom.id, sg.sourceId, sg.targetId)}
                    className="px-2.5 py-1 text-[11px] font-bold text-white bg-amber-600 hover:bg-amber-700 rounded-md"
                  >
                    {formatName(sg.sourceName)} ↔ {formatName(sg.targetName)} 순서 바꾸기
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-[11px] text-amber-900/80">
                평가 점수가 서로 달라 담임 화면에서는 순서를 바꿀 수 없습니다. 메인 관리자의 [학년 전체 편성] 화면에서
                자동 조정 제안으로 고르게 나눕니다. (점수를 억지로 바꾸지 마세요)
              </p>
            )}
          </section>
        )}
      </div>

      {/* 2-Split Main Workspace (7 cols Left / 5 cols Right on wide displays) */}
      <div className="flex-1 grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* LEFT PANEL: Student Roster, Scores, Special/Behavior, Academic Traits, Transfer & Conditions */}
        <section className="xl:col-span-7 2xl:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
          <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                1. 학생 명단 및 평가·특이사항 입력
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                남·여 학생 색상 구분 및 학년 전체 편성에서 반이 변경된 학생의 점수 동기화 이력이 함께 표시됩니다.
              </p>
            </div>
            {/* Gender Color Legend */}
            <div className="flex items-center gap-2 text-[11px] font-semibold">
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-sky-100 text-sky-900 border border-sky-300">
                <span className="w-2 h-2 rounded-full bg-sky-500" aria-hidden="true" />
                남학생
              </span>
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-rose-100 text-rose-900 border border-rose-300">
                <span className="w-2 h-2 rounded-full bg-rose-500" aria-hidden="true" />
                여학생
              </span>
              {classStats.adjusted > 0 && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300">
                  <ArrowLeftRight className="w-3 h-3" aria-hidden="true" />
                  편성·점수조정
                </span>
              )}
            </div>
          </div>

          {/* Search & Filter Toolbar */}
          <div className="px-5 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[170px] max-w-xs">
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

            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  { key: 'all', label: `전체 (${classStudents.length})` },
                  { key: 'behavior', label: `특수·행동 (${classStats.behaviorCount})` },
                  { key: 'academic', label: `학력특이 (${classStats.academicCount})` },
                  {
                    key: 'relation',
                    label: `분리·쌍생아·전출 (${
                      classStudents.filter(
                        (s) => s.relations.length > 0 || s.transferPlanned
                      ).length
                    })`,
                  },
                  { key: 'adjusted', label: `편성·점수조정 (${classStats.adjusted})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setFilterMode(tab.key)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap tabular-nums ${
                    filterMode === tab.key
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {/* Evaluation Table */}
          <div className="overflow-x-auto max-h-[680px] overflow-y-auto">
            {filteredClassStudents.length === 0 ? (
              <div className="py-16 px-6 text-center space-y-3">
                <p className="text-sm font-semibold text-slate-700">
                  {classStudents.length === 0
                    ? `${activeHomeroom.classNumber}반에 등록된 학생 명단이 비어 있습니다.`
                    : '검색 또는 필터 조건에 맞는 학생이 없습니다.'}
                </p>
                <p className="text-xs text-slate-500">
                  {classStudents.length === 0
                    ? '나이스(NEIS)나 엑셀에서 명단을 일괄 붙여넣거나 아래 버튼으로 학생을 추가해 주세요.'
                    : '검색어를 지우거나 필터 탭을 전체로 전환해 주세요.'}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowBulkModal(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 rounded-lg"
                  >
                    <ClipboardList className="w-3.5 h-3.5" aria-hidden="true" />
                    명단 일괄 붙여넣기
                  </button>
                  <button
                    type="button"
                    onClick={handleAddStudentAndFocus}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    첫 학생 추가하기
                  </button>
                </div>
              </div>
            ) : (
              <table className="w-full text-left border-collapse text-xs">
                <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th
                      className="py-2.5 px-2.5 font-semibold whitespace-nowrap"
                      title="번호를 직접 수정하거나 드래그·화살표로 위치를 변경하면 1번부터 자동 정렬됩니다."
                    >
                      순서·번호 / 이름
                    </th>
                    <th className="py-2.5 px-1.5 font-semibold text-center whitespace-nowrap">성별</th>
                    <th className="py-2.5 px-1 font-semibold text-center whitespace-nowrap">학습</th>
                    <th className="py-2.5 px-1 font-semibold text-center whitespace-nowrap">생활</th>
                    <th className="py-2.5 px-1 font-semibold text-center whitespace-nowrap">사회</th>
                    <th className="py-2.5 px-2 font-semibold whitespace-nowrap">
                      특수·행동
                    </th>
                    <th className="py-2.5 px-2 font-semibold whitespace-nowrap">
                      학력특이사항
                    </th>
                    <th className="py-2.5 px-2 font-semibold whitespace-nowrap">
                      분리·쌍생아·전출
                    </th>
                    <th className="py-2.5 px-2 text-right font-semibold whitespace-nowrap">삭제</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredClassStudents.map((student) => {
                    const isHighlighted = highlightedId === student.id;
                    const isMale = student.gender === 'M';
                    const adj = student.scoreAdjustment ?? null;
                    const acad = student.academicTraits ?? {
                      basicLearning: false,
                      dyslexia: false,
                      underachiever: false,
                    };
                    const rowBg = isHighlighted
                      ? 'bg-indigo-100/80'
                      : adj
                      ? 'bg-amber-50/85 hover:bg-amber-100/60'
                      : student.transferPlanned
                      ? 'bg-slate-100/85 hover:bg-slate-200/60'
                      : isMale
                      ? 'bg-sky-50/55 hover:bg-sky-100/55'
                      : 'bg-rose-50/55 hover:bg-rose-100/55';

                    const isDraggingThis = draggingRowId === student.id;
                    const isDragOverThis = dragOverRowId === student.id;
                    const numInputVal =
                      student.id in numberDrafts
                        ? numberDrafts[student.id]
                        : String(student.number);

                    return (
                      <tr
                        key={student.id}
                        draggable
                        onDragStart={(e) => handleRowDragStart(e, student.id)}
                        onDragOver={(e) => handleRowDragOver(e, student.id)}
                        onDragLeave={() => {
                          if (dragOverRowId === student.id) setDragOverRowId(null);
                        }}
                        onDrop={(e) => handleRowDrop(e, student)}
                        onDragEnd={handleRowDragEnd}
                        ref={(node) => {
                          if (node) rowRefs.current.set(student.id, node);
                          else rowRefs.current.delete(student.id);
                        }}
                        className={`${rowBg} transition-colors ${
                          isDraggingThis ? 'opacity-45' : ''
                        } ${
                          isDragOverThis ? 'ring-2 ring-inset ring-indigo-500' : ''
                        }`}
                      >
                        {/* Drag Handle + Up/Down + Editable Auto-Renumbering Number + Editable Name */}
                        <td className="py-2 px-2 whitespace-nowrap">
                          <div className="flex flex-col gap-0.5">
                            <div className="flex items-center gap-1">
                              <span
                                onMouseDown={() => {
                                  dragArmedRowIdRef.current = student.id;
                                }}
                                onMouseUp={() => {
                                  dragArmedRowIdRef.current = null;
                                }}
                                title="드래그하여 학생 순서 변경 (번호 자동 정렬)"
                                className="p-0.5 text-slate-400 hover:text-indigo-600 cursor-grab active:cursor-grabbing shrink-0"
                              >
                                <GripVertical className="w-3.5 h-3.5" aria-hidden="true" />
                              </span>

                              <div className="flex flex-col shrink-0">
                                <button
                                  type="button"
                                  disabled={student.number <= 1}
                                  onClick={() =>
                                    onReorderStudentPosition(student.id, student.number - 1)
                                  }
                                  title="위로 이동 (번호 자동 맞춤)"
                                  aria-label={`${student.name} 위로 이동`}
                                  className="p-0 text-slate-400 hover:text-indigo-700 disabled:opacity-25 leading-none"
                                >
                                  <ChevronUp className="w-3 h-3" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  disabled={student.number >= classStudents.length}
                                  onClick={() =>
                                    onReorderStudentPosition(student.id, student.number + 1)
                                  }
                                  title="아래로 이동 (번호 자동 맞춤)"
                                  aria-label={`${student.name} 아래로 이동`}
                                  className="p-0 text-slate-400 hover:text-indigo-700 disabled:opacity-25 leading-none"
                                >
                                  <ChevronDown className="w-3 h-3" aria-hidden="true" />
                                </button>
                              </div>

                              <input
                                type="number"
                                min={1}
                                max={Math.max(1, classStudents.length)}
                                value={numInputVal}
                                onChange={(e) =>
                                  setNumberDrafts((prev) => ({
                                    ...prev,
                                    [student.id]: e.target.value,
                                  }))
                                }
                                onBlur={(e) => commitStudentNumber(student, e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    commitStudentNumber(student, e.currentTarget.value);
                                    e.currentTarget.blur();
                                  } else if (e.key === 'Escape') {
                                    setNumberDrafts((prev) => {
                                      const next = { ...prev };
                                      delete next[student.id];
                                      return next;
                                    });
                                    e.currentTarget.blur();
                                  }
                                }}
                                title="번호를 입력하고 Enter를 누르면 해당 위치로 이동하며 전체 번호가 자동 정렬됩니다."
                                aria-label={`${student.name} 번호`}
                                className={`w-9 text-center py-0.5 font-mono text-[11px] font-bold tabular-nums bg-white/80 border border-slate-200 hover:border-slate-300 focus:bg-white focus:border-indigo-500 rounded shrink-0 ${
                                  isMale ? 'text-sky-800' : 'text-rose-800'
                                }`}
                              />

                              {maskStudentNames ? (
                                <span
                                  title="실명 가리기 활성화 중 (상단 [실명 가림 ON] 버튼으로 해제 가능)"
                                  className={`w-[74px] px-1.5 py-1 text-xs font-bold truncate select-none ${
                                    isMale ? 'text-sky-950' : 'text-rose-950'
                                  }`}
                                >
                                  {student.name ? formatName(student.name) : '(미입력)'}
                                </span>
                              ) : (
                                <input
                                  type="text"
                                  value={student.name}
                                  onChange={(e) =>
                                    onUpdateStudent(student.id, (prev) => ({
                                      ...prev,
                                      name: e.target.value,
                                    }))
                                  }
                                  aria-label={`${student.number}번 학생 이름`}
                                  className={`w-[74px] px-1.5 py-1 text-xs font-bold bg-transparent border border-transparent hover:border-slate-300 focus:bg-white focus:border-indigo-500 rounded ${
                                    isMale ? 'text-sky-950' : 'text-rose-950'
                                  }`}
                                />
                              )}
                            </div>
                            {adj && (
                              <div className="pl-10 flex items-center gap-1.5 text-[10px] text-amber-900">
                                <span
                                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-200/80 border border-amber-400 font-bold"
                                  title={`${getClassDisplayName(adj.fromClassNumber, useKoreanNames)}→${getClassDisplayName(adj.toClassNumber, useKoreanNames)} 변경으로 점수 자동 조정 (${adj.previousScore.toFixed(2)}→${adj.newScore.toFixed(2)})${adj.swappedWithName ? ` · ${formatName(adj.swappedWithName)} 맞교환` : ''}`}
                                >
                                  <ArrowLeftRight className="w-2.5 h-2.5" aria-hidden="true" />
                                  {getClassDisplayName(adj.fromClassNumber, useKoreanNames)}→
                                  {getClassDisplayName(adj.toClassNumber, useKoreanNames)} (
                                  {adj.previousScore.toFixed(1)}→{adj.newScore.toFixed(1)})
                                </span>
                                <button
                                  type="button"
                                  onClick={() => onRestoreOriginalScore(student.id)}
                                  title="반 변경 이전 원점수로 복구"
                                  className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-amber-800 hover:text-amber-950 underline"
                                >
                                  <RotateCcw className="w-2.5 h-2.5" aria-hidden="true" />
                                  복구
                                </button>
                              </div>
                            )}
                          </div>
                        </td>

                        {/* Gender Toggle */}
                        <td className="py-2 px-1.5 text-center whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateStudent(student.id, (prev) => ({
                                ...prev,
                                gender: prev.gender === 'M' ? 'F' : 'M',
                              }))
                            }
                            className={`w-8 py-1 rounded-md text-xs font-bold border transition-colors ${
                              isMale
                                ? 'bg-sky-100 text-sky-900 border-sky-300 hover:bg-sky-200'
                                : 'bg-rose-100 text-rose-900 border-rose-300 hover:bg-rose-200'
                            }`}
                          >
                            {isMale ? '남' : '여'}
                          </button>
                        </td>

                        {/* 3 Scores (1~5) */}
                        {(['learning', 'behavior', 'social'] as const).map((field) => {
                          const origVal =
                            adj &&
                            (field === 'learning'
                              ? adj.originalLearning
                              : field === 'behavior'
                              ? adj.originalBehavior
                              : adj.originalSocial);
                          const isFieldChanged = adj && origVal !== student[field];
                          return (
                            <td key={field} className="py-2 px-1 text-center">
                              <input
                                type="number"
                                min={1}
                                max={5}
                                value={student[field]}
                                onChange={(e) =>
                                  handleScoreChange(student.id, field, e.target.value)
                                }
                                title={
                                  isFieldChanged
                                    ? `반 변경 반영 점수 (원점수: ${origVal})`
                                    : undefined
                                }
                                aria-label={`${student.name} ${field} 점수`}
                                className={`w-10 text-center py-1 text-xs font-mono font-bold tabular-nums rounded-md border focus:border-indigo-500 ${
                                  isFieldChanged
                                    ? 'bg-amber-100 border-amber-400 text-amber-950'
                                    : 'bg-white border-slate-300 text-slate-900'
                                }`}
                              />
                            </td>
                          );
                        })}

                        {/* Multi-select Special/Behavior Toggles */}
                        <td className="py-2 px-2 whitespace-nowrap">
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              aria-pressed={student.traits.specialClass}
                              onClick={() =>
                                handleToggleTrait(student.id, 'specialClass')
                              }
                              className={`px-1.5 py-1 rounded-md text-[11px] font-semibold border transition-colors ${
                                student.traits.specialClass
                                  ? 'bg-purple-100 text-purple-900 border-purple-400'
                                  : 'bg-white text-slate-500 border-slate-200 hover:border-slate-300 hover:text-slate-700'
                              }`}
                            >
                              특수
                            </button>
                            <button
                              type="button"
                              aria-pressed={student.traits.adhd}
                              onClick={() => handleToggleTrait(student.id, 'adhd')}
                              className={`px-1.5 py-1 rounded-md text-[11px] font-semibold border transition-colors ${
                                student.traits.adhd
                                  ? 'bg-amber-100 text-amber-900 border-amber-400'
                                  : 'bg-white text-slate-500 border-slate-200 hover:border-slate-300 hover:text-slate-700'
                              }`}
                            >
                              ADHD
                            </button>
                            <button
                              type="button"
                              aria-pressed={student.traits.violence}
                              onClick={() =>
                                handleToggleTrait(student.id, 'violence')
                              }
                              className={`px-1.5 py-1 rounded-md text-[11px] font-semibold border transition-colors ${
                                student.traits.violence
                                  ? 'bg-rose-100 text-rose-900 border-rose-400'
                                  : 'bg-white text-slate-500 border-slate-200 hover:border-slate-300 hover:text-slate-700'
                              }`}
                            >
                              폭력
                            </button>
                          </div>
                        </td>

                        {/* Multi-select Academic Special Traits: 기초학력부진, 난독증, 학습부진 */}
                        <td className="py-2 px-2 whitespace-nowrap">
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              aria-pressed={acad.basicLearning}
                              onClick={() =>
                                handleToggleAcademicTrait(
                                  student.id,
                                  'basicLearning'
                                )
                              }
                              className={`px-1.5 py-1 rounded-md text-[11px] font-semibold border transition-colors ${
                                acad.basicLearning
                                  ? 'bg-teal-100 text-teal-900 border-teal-400'
                                  : 'bg-white text-slate-500 border-slate-200 hover:border-slate-300 hover:text-slate-700'
                              }`}
                            >
                              기초학력부진
                            </button>
                            <button
                              type="button"
                              aria-pressed={acad.dyslexia}
                              onClick={() =>
                                handleToggleAcademicTrait(student.id, 'dyslexia')
                              }
                              className={`px-1.5 py-1 rounded-md text-[11px] font-semibold border transition-colors ${
                                acad.dyslexia
                                  ? 'bg-cyan-100 text-cyan-900 border-cyan-400'
                                  : 'bg-white text-slate-500 border-slate-200 hover:border-slate-300 hover:text-slate-700'
                              }`}
                            >
                              난독증
                            </button>
                            <button
                              type="button"
                              aria-pressed={acad.underachiever}
                              onClick={() =>
                                handleToggleAcademicTrait(
                                  student.id,
                                  'underachiever'
                                )
                              }
                              className={`px-1.5 py-1 rounded-md text-[11px] font-semibold border transition-colors ${
                                acad.underachiever
                                  ? 'bg-blue-100 text-blue-900 border-blue-400'
                                  : 'bg-white text-slate-500 border-slate-200 hover:border-slate-300 hover:text-slate-700'
                              }`}
                            >
                              학습부진
                            </button>
                          </div>
                        </td>

                        {/* Separation / Twin Conditions + Transfer Planned */}
                        <td className="py-2 px-2 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              aria-pressed={student.transferPlanned}
                              onClick={() => handleToggleTransfer(student.id)}
                              title="전출이 확실한 전출 예정 학생 (명단 맨 마지막 기재)"
                              className={`px-1.5 py-0.5 rounded text-[11px] font-semibold border transition-colors ${
                                student.transferPlanned
                                  ? 'bg-slate-800 text-white border-slate-800'
                                  : 'bg-white text-slate-400 border-slate-200 hover:text-slate-700'
                              }`}
                            >
                              전출
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setRelationModalStudentId(student.id);
                                setNewRelTargetId('');
                                setNewRelCustomName('');
                                setTargetSearch('');
                              }}
                              className="inline-flex items-center gap-1 text-left text-[11px] hover:underline focus:underline"
                            >
                              {student.relations.length > 0 ? (
                                <span
                                  className={`font-semibold ${
                                    student.relations.some(
                                      (r) => r.type === 'violence_sep'
                                    )
                                      ? 'text-rose-700'
                                      : student.relations.some(
                                          (r) =>
                                            r.type === 'twin_same' ||
                                            r.type === 'twin_sep'
                                        )
                                      ? 'text-sky-700'
                                      : 'text-amber-700'
                                  }`}
                                >
                                  {student.relations
                                    .map(
                                      (r) =>
                                        `${RELATION_LABELS[r.type]}:${formatName(r.targetName)}`
                                    )
                                    .join(' · ')}
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-slate-400 hover:text-indigo-700">
                                  <Link2 className="w-3 h-3" aria-hidden="true" />
                                  조건
                                </span>
                              )}
                            </button>
                          </div>
                        </td>

                        {/* Delete Row */}
                        <td className="py-2 px-2 text-right">
                          <button
                            type="button"
                            onClick={() => onDeleteStudent(student.id)}
                            title={`${formatName(student.name)} 삭제`}
                            className="p-1 text-slate-400 hover:text-rose-600 rounded transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </section>

        {/* RIGHT PANEL: Real-time Class Ranking SEPARATED by Gender (Boys / Girls) with Tied Candy-Bar & Drag/Arrow Reordering */}
        <section className="xl:col-span-5 2xl:col-span-4 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  2. 실시간 반 내 순위표 (남·여 구분)
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                  학습 {config.weights.learning} · 생활 {config.weights.behavior} · 사회 {config.weights.social} · {activeHomeroom.classNumber}반 기준 남 1위→
                  <strong className="text-sky-800">
                    {getClassDisplayName(
                      rotationPreview.boysTable.startClassNumber,
                      useKoreanNames
                    )}
                  </strong>{' '}
                  / 여 1위→
                  <strong className="text-rose-800">
                    {getClassDisplayName(
                      rotationPreview.girlsTable.startClassNumber,
                      useKoreanNames
                    )}
                  </strong>
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0 text-[11px] font-bold">
                <span className="text-slate-700 px-2 py-0.5 bg-white border border-slate-200 rounded whitespace-nowrap">
                  편성 예정 반
                </span>
                <span className="text-indigo-700 whitespace-nowrap">
                  실시간 연동
                </span>
              </div>
            </div>

            {/* Gender View Switcher */}
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1 p-0.5 bg-slate-200/75 rounded-lg">
                {(
                  [
                    {
                      key: 'both',
                      label: `남·여 구분 전체 (${classStats.male}/${classStats.female})`,
                    },
                    { key: 'M', label: `남학생 (${classStats.male})` },
                    { key: 'F', label: `여학생 (${classStats.female})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setRankingGenderTab(tab.key)}
                    className={`px-2.5 py-1 text-[11px] font-bold rounded-md transition-colors whitespace-nowrap tabular-nums ${
                      rankingGenderTab === tab.key
                        ? tab.key === 'M'
                          ? 'bg-sky-600 text-white shadow-2xs'
                          : tab.key === 'F'
                          ? 'bg-rose-600 text-white shadow-2xs'
                          : 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              {totalTieGroupCount > 0 && (
                <span className="text-[11px] font-bold text-violet-800 bg-violet-100 px-2 py-0.5 rounded-full whitespace-nowrap tabular-nums">
                  동점 {totalTieGroupCount}건
                </span>
              )}
            </div>
          </div>

          {totalTieGroupCount > 0 && (
            <div className="px-4 py-1.5 bg-violet-50/90 border-b border-violet-200 flex flex-wrap items-center justify-between gap-2 text-[11px] text-violet-900">
              <span className="font-semibold">
                동점 캔디바 안 학생을 드래그하거나 ▲▼ 화살표로 성별 내 순위 조정
              </span>
              <span className="text-violet-700 font-medium">상단 편성표 즉시 반영</span>
            </div>
          )}

          {/* Separated Boy & Girl Ranking Sections */}
          <div className="divide-y-2 divide-slate-200">
            {(
              [
                {
                  gender: 'M' as const,
                  visible: rankingGenderTab === 'both' || rankingGenderTab === 'M',
                  label: '남학생 순위표',
                  count: rotationPreview.rankedBoys.length,
                  tieCount: boyTieGroupCount,
                  startClassNum: rotationPreview.boysTable.startClassNumber,
                  blocks: boyRankedBlocks,
                  headerClass: 'bg-sky-50/95 border-b border-sky-200 text-sky-950',
                  startBadgeClass: 'bg-sky-600 text-white',
                  tieStripBg: 'bg-gradient-to-r from-sky-100/90 via-violet-50/90 to-indigo-100/80',
                  pillClass: 'bg-gradient-to-r from-sky-100 to-indigo-100 text-sky-950 border-sky-300',
                  rowBg: 'bg-sky-50/45 hover:bg-sky-100/55',
                  nameColor: 'text-sky-950',
                  genderBadgeClass: 'bg-sky-100 text-sky-900 border-sky-300',
                  predictedBadgeClass: 'bg-white text-sky-900 border-sky-300',
                },
                {
                  gender: 'F' as const,
                  visible: rankingGenderTab === 'both' || rankingGenderTab === 'F',
                  label: '여학생 순위표',
                  count: rotationPreview.rankedGirls.length,
                  tieCount: girlTieGroupCount,
                  startClassNum: rotationPreview.girlsTable.startClassNumber,
                  blocks: girlRankedBlocks,
                  headerClass: 'bg-rose-50/95 border-b border-rose-200 text-rose-950',
                  startBadgeClass: 'bg-rose-600 text-white',
                  tieStripBg: 'bg-gradient-to-r from-rose-100/90 via-fuchsia-50/90 to-violet-100/80',
                  pillClass: 'bg-gradient-to-r from-rose-100 to-fuchsia-100 text-rose-950 border-rose-300',
                  rowBg: 'bg-rose-50/45 hover:bg-rose-100/55',
                  nameColor: 'text-rose-950',
                  genderBadgeClass: 'bg-rose-100 text-rose-900 border-rose-300',
                  predictedBadgeClass: 'bg-white text-rose-900 border-rose-300',
                },
              ]
            )
              .filter((sec) => sec.visible)
              .map((sec) => {
                const startClassLabel = getClassDisplayName(
                  sec.startClassNum,
                  useKoreanNames
                );
                const listMaxHeight =
                  rankingGenderTab === 'both' ? 'max-h-[360px]' : 'max-h-[700px]';

                return (
                  <div key={sec.gender} className="flex flex-col">
                    {/* Gender Section Subheader */}
                    <div
                      className={`px-4 py-2 flex items-center justify-between gap-2 ${sec.headerClass}`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-xs font-extrabold whitespace-nowrap">
                          {sec.label} ({sec.count}명)
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold whitespace-nowrap ${sec.startBadgeClass}`}
                        >
                          1위 → {startClassLabel} &lt;기준&gt;
                        </span>
                      </div>
                      <span className="text-[10px] font-semibold opacity-80 whitespace-nowrap">
                        {sec.tieCount > 0 ? `동점 ${sec.tieCount}건` : '동점 없음'}
                      </span>
                    </div>

                    {/* Gender Ranked List */}
                    <div
                      className={`divide-y divide-slate-200 ${listMaxHeight} overflow-y-auto`}
                    >
                      {sec.blocks.length === 0 ? (
                        <div className="py-8 px-4 text-center text-xs text-slate-400">
                          등록된 {sec.gender === 'M' ? '남학생' : '여학생'}이 없습니다.
                        </div>
                      ) : (
                        sec.blocks.map((block) => {
                          // TIED GROUP within this gender: Candy-Bar container + Drag/Arrow Reordering
                          if (block.isTied && block.entries.length > 1) {
                            return (
                              <div
                                key={`tie-group-${block.scopedTieKey}`}
                                className="bg-violet-50/45 border-y border-violet-200/90"
                              >
                                {/* Tied Group Candy-Bar Summary Header */}
                                <div
                                  className={`px-3.5 py-2 border-b border-violet-200/80 space-y-1.5 ${sec.tieStripBg}`}
                                >
                                  <div className="flex items-center justify-between gap-2 text-[11px]">
                                    <span className="font-extrabold text-violet-950 tabular-nums">
                                      {sec.gender === 'M' ? '남' : '여'} 공동 {block.rank}위 · 동점{' '}
                                      {block.entries.length}명 (종합{' '}
                                      {block.compositeScore.toFixed(2)}점)
                                    </span>
                                    <span className="text-[10px] font-semibold text-violet-700">
                                      드래그 · ▲▼ 순위 조정
                                    </span>
                                  </div>
                                  {/* Candy-Bar Pill Strip */}
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {block.entries.map((entry, idx) => {
                                      const liveCls =
                                        rotationPreview.predictedClassByStudentId.get(
                                          entry.student.id
                                        ) ?? entry.student.assignedClassNumber;
                                      return (
                                        <span
                                          key={entry.student.id}
                                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border shadow-2xs tabular-nums ${sec.pillClass}`}
                                        >
                                          <span className="text-[10px] opacity-75">
                                            {block.rank}-{idx + 1}
                                          </span>
                                          <span>
                                            {entry.student.name
                                              ? formatName(entry.student.name)
                                              : '(미입력)'}
                                          </span>
                                          <span className="text-[10px] opacity-85">
                                            ({getClassDisplayName(liveCls, useKoreanNames)})
                                          </span>
                                        </span>
                                      );
                                    })}
                                  </div>
                                </div>

                                {/* Reorderable Tied Student Rows */}
                                <div className="divide-y divide-violet-200/70">
                                  {block.entries.map((entry, idx) => {
                                    const {
                                      student,
                                      compositeScore,
                                      tierLabel,
                                      priorityTag,
                                    } = entry;
                                    const isBoth =
                                      student.traits.adhd && student.traits.violence;
                                    const isSpecial = student.traits.specialClass;
                                    const academicLabels =
                                      getAcademicTraitLabels(student);
                                    const adj = student.scoreAdjustment ?? null;
                                    const liveClassNum =
                                      rotationPreview.predictedClassByStudentId.get(
                                        student.id
                                      ) ?? student.assignedClassNumber;
                                    const predictedClassLabel = getClassDisplayName(
                                      liveClassNum,
                                      useKoreanNames
                                    );
                                    const prevEntry =
                                      idx > 0 ? block.entries[idx - 1] : null;
                                    const nextEntry =
                                      idx < block.entries.length - 1
                                        ? block.entries[idx + 1]
                                        : null;
                                    const isDraggingThis =
                                      draggingTieId === student.id;
                                    const isDragOverThis =
                                      dragOverTieId === student.id &&
                                      draggingTieKey === block.scopedTieKey;

                                    return (
                                      <div
                                        key={student.id}
                                        draggable
                                        onDragStart={(e) => {
                                          setDraggingTieId(student.id);
                                          setDraggingTieKey(block.scopedTieKey);
                                          e.dataTransfer.setData(
                                            'text/plain',
                                            student.id
                                          );
                                          e.dataTransfer.effectAllowed = 'move';
                                        }}
                                        onDragOver={(e) => {
                                          if (
                                            draggingTieKey !== block.scopedTieKey ||
                                            draggingTieId === student.id
                                          ) {
                                            return;
                                          }
                                          e.preventDefault();
                                          e.dataTransfer.dropEffect = 'move';
                                          if (dragOverTieId !== student.id) {
                                            setDragOverTieId(student.id);
                                          }
                                        }}
                                        onDragLeave={() => {
                                          if (dragOverTieId === student.id) {
                                            setDragOverTieId(null);
                                          }
                                        }}
                                        onDrop={(e) => {
                                          e.preventDefault();
                                          const sourceId =
                                            e.dataTransfer.getData('text/plain') ||
                                            draggingTieId;
                                          const activeKey = draggingTieKey;
                                          setDraggingTieId(null);
                                          setDraggingTieKey(null);
                                          setDragOverTieId(null);
                                          if (
                                            sourceId &&
                                            sourceId !== student.id &&
                                            activeKey === block.scopedTieKey
                                          ) {
                                            onReorderTiedStudent(
                                              activeHomeroom.id,
                                              sourceId,
                                              student.id
                                            );
                                          }
                                        }}
                                        onDragEnd={() => {
                                          setDraggingTieId(null);
                                          setDraggingTieKey(null);
                                          setDragOverTieId(null);
                                        }}
                                        className={`px-3 py-2 flex items-center justify-between gap-2 transition-colors ${
                                          adj ? 'bg-amber-50/85' : sec.rowBg
                                        } ${isDraggingThis ? 'opacity-45' : ''} ${
                                          isDragOverThis
                                            ? 'ring-2 ring-inset ring-violet-500 bg-violet-100/70'
                                            : ''
                                        }`}
                                      >
                                        <div className="flex items-center gap-1.5 min-w-0">
                                          <span
                                            title="드래그하여 동점 학생 간 순서 변경"
                                            className="p-0.5 text-violet-400 hover:text-violet-700 cursor-grab active:cursor-grabbing shrink-0"
                                          >
                                            <GripVertical
                                              className="w-3.5 h-3.5"
                                              aria-hidden="true"
                                            />
                                          </span>

                                          <div className="flex flex-col shrink-0">
                                            <button
                                              type="button"
                                              disabled={!prevEntry}
                                              onClick={() => {
                                                if (prevEntry) {
                                                  onReorderTiedStudent(
                                                    activeHomeroom.id,
                                                    student.id,
                                                    prevEntry.student.id
                                                  );
                                                }
                                              }}
                                              title="동점 그룹 내 위로 순위 올리기"
                                              aria-label={`${student.name} 동점 순위 위로`}
                                              className="p-0 text-violet-500 hover:text-violet-900 disabled:opacity-25 leading-none"
                                            >
                                              <ChevronUp
                                                className="w-3.5 h-3.5"
                                                aria-hidden="true"
                                              />
                                            </button>
                                            <button
                                              type="button"
                                              disabled={!nextEntry}
                                              onClick={() => {
                                                if (nextEntry) {
                                                  onReorderTiedStudent(
                                                    activeHomeroom.id,
                                                    student.id,
                                                    nextEntry.student.id
                                                  );
                                                }
                                              }}
                                              title="동점 그룹 내 아래로 순위 내리기"
                                              aria-label={`${student.name} 동점 순위 아래로`}
                                              className="p-0 text-violet-500 hover:text-violet-900 disabled:opacity-25 leading-none"
                                            >
                                              <ChevronDown
                                                className="w-3.5 h-3.5"
                                                aria-hidden="true"
                                              />
                                            </button>
                                          </div>

                                          <button
                                            type="button"
                                            onClick={() =>
                                              handleFocusStudentRow(student.id)
                                            }
                                            className="flex items-center gap-2 min-w-0 text-left"
                                          >
                                            <span className="px-1.5 py-0.5 rounded-full bg-violet-100 border border-violet-300 font-mono text-[10px] font-extrabold text-violet-900 tabular-nums shrink-0">
                                              {block.rank}-{idx + 1}
                                            </span>

                                            <div className="min-w-0">
                                              <div className="flex items-center gap-1.5 flex-wrap">
                                                <span
                                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold border truncate ${sec.genderBadgeClass}`}
                                                >
                                                  <span>
                                                    {student.name
                                                      ? formatName(student.name)
                                                      : '(이름 미입력)'}
                                                  </span>
                                                </span>
                                                {adj && (
                                                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-200/90 text-amber-950 border border-amber-400 text-[10px] font-bold">
                                                    <ArrowLeftRight
                                                      className="w-2.5 h-2.5"
                                                      aria-hidden="true"
                                                    />
                                                    점수조정
                                                  </span>
                                                )}
                                              </div>

                                              <div className="text-[11px] text-slate-600 mt-0.5 truncate tabular-nums">
                                                <span>
                                                  종합 {compositeScore.toFixed(2)}
                                                </span>
                                                {isBoth && (
                                                  <>
                                                    <span className="mx-1 text-slate-300">
                                                      ·
                                                    </span>
                                                    <span className="font-semibold text-rose-700">
                                                      ADHD+폭력
                                                    </span>
                                                  </>
                                                )}
                                                {!isBoth &&
                                                  student.traits.specialClass && (
                                                    <>
                                                      <span className="mx-1 text-slate-300">
                                                        ·
                                                      </span>
                                                      <span className="font-semibold text-purple-700">
                                                        특수학급
                                                      </span>
                                                    </>
                                                  )}
                                                {!isBoth &&
                                                  student.traits.violence && (
                                                    <>
                                                      <span className="mx-1 text-slate-300">
                                                        ·
                                                      </span>
                                                      <span className="font-semibold text-rose-700">
                                                        폭력성
                                                      </span>
                                                    </>
                                                  )}
                                                {!isBoth && student.traits.adhd && (
                                                  <>
                                                    <span className="mx-1 text-slate-300">
                                                      ·
                                                    </span>
                                                    <span className="font-semibold text-amber-800">
                                                      ADHD
                                                    </span>
                                                  </>
                                                )}
                                                {academicLabels.length > 0 && (
                                                  <>
                                                    <span className="mx-1 text-slate-300">
                                                      ·
                                                    </span>
                                                    <span className="font-semibold text-teal-800">
                                                      {academicLabels.join(', ')}
                                                    </span>
                                                  </>
                                                )}
                                              </div>
                                            </div>
                                          </button>
                                        </div>

                                        <div className="flex items-center gap-2.5 shrink-0">
                                          <span
                                            title={`동점 순위(${block.rank}-${idx + 1}) 반영 편성 예정 반: ${predictedClassLabel}`}
                                            className={`inline-flex items-center justify-center min-w-[44px] px-2 py-0.5 rounded-md text-xs font-bold border tabular-nums ${
                                              adj
                                                ? 'bg-amber-200/90 text-amber-950 border-amber-400'
                                                : 'bg-white text-violet-900 border-violet-300'
                                            }`}
                                          >
                                            {predictedClassLabel}
                                          </span>

                                          <div className="w-14 text-right">
                                            {priorityTag ? (
                                              <span
                                                className={`text-xs font-bold whitespace-nowrap ${
                                                  isBoth
                                                    ? 'text-rose-700'
                                                    : isSpecial
                                                    ? 'text-purple-700'
                                                    : priorityTag === '학력 분산'
                                                    ? 'text-teal-800'
                                                    : 'text-amber-800'
                                                }`}
                                              >
                                                {priorityTag}
                                              </span>
                                            ) : (
                                              <span
                                                className={`text-xs font-semibold whitespace-nowrap ${
                                                  tierLabel === '상위권'
                                                    ? 'text-indigo-700'
                                                    : 'text-slate-500'
                                                }`}
                                              >
                                                {tierLabel}
                                              </span>
                                            )}
                                          </div>
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          }

                          // SINGLE (NON-TIED) STUDENT ROW within this gender
                          const entry = block.entries[0];
                          const {
                            student,
                            compositeScore,
                            rank,
                            tierLabel,
                            priorityTag,
                          } = entry;
                          const isBoth =
                            student.traits.adhd && student.traits.violence;
                          const isSpecial = student.traits.specialClass;
                          const academicLabels = getAcademicTraitLabels(student);
                          const adj = student.scoreAdjustment ?? null;
                          const liveClassNum =
                            rotationPreview.predictedClassByStudentId.get(
                              student.id
                            ) ?? student.assignedClassNumber;
                          const predictedClassLabel = getClassDisplayName(
                            liveClassNum,
                            useKoreanNames
                          );

                          const rowKind = (highlightIndex.get(student.id) ?? [])[0];
                          const rowAccent = rowKind
                            ? `border-l-4 ${
                                rowKind === 'separation'
                                  ? 'border-red-500 bg-red-50 hover:bg-red-100/70'
                                  : rowKind === 'twin'
                                  ? 'border-blue-500 bg-blue-50 hover:bg-blue-100/70'
                                  : 'border-orange-500 bg-orange-50 hover:bg-orange-100/70'
                              }`
                            : adj
                            ? 'bg-indigo-50/80 hover:bg-indigo-100/60'
                            : student.transferPlanned
                            ? 'bg-slate-100/80 hover:bg-slate-200/60'
                            : sec.rowBg;

                          return (
                            <button
                              key={student.id}
                              type="button"
                              onClick={() => handleFocusStudentRow(student.id)}
                              className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left transition-colors ${rowAccent}`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span
                                  className={`w-8 text-right font-mono text-xs font-bold tabular-nums shrink-0 ${
                                    rank === 1
                                      ? sec.gender === 'M'
                                        ? 'text-sky-700'
                                        : 'text-rose-700'
                                      : rank <= 3
                                      ? 'text-indigo-700'
                                      : isBoth
                                      ? 'text-rose-700'
                                      : 'text-slate-500'
                                  }`}
                                >
                                  {rank}위
                                </span>

                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span
                                      className={`text-sm font-bold truncate ${sec.nameColor}`}
                                    >
                                      {student.name
                                        ? formatName(student.name)
                                        : '(이름 미입력)'}
                                    </span>
                                    {rank === 1 && (
                                      <span
                                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${sec.startBadgeClass}`}
                                      >
                                        기준 시작
                                      </span>
                                    )}
                                    {adj && (
                                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-200/90 text-amber-950 border border-amber-400 text-[10px] font-bold">
                                        <ArrowLeftRight
                                          className="w-2.5 h-2.5"
                                          aria-hidden="true"
                                        />
                                        점수조정
                                      </span>
                                    )}
                                    {student.transferPlanned && (
                                      <span className="text-[11px] font-bold text-slate-700">
                                        · 전출예정
                                      </span>
                                    )}
                                  </div>

                                  <div className="text-[11px] text-slate-600 mt-0.5 truncate tabular-nums">
                                    <span
                                      className={
                                        adj ? 'font-bold text-amber-900' : ''
                                      }
                                    >
                                      종합 {compositeScore.toFixed(2)}
                                      {adj
                                        ? ` (기존 ${adj.previousScore.toFixed(2)})`
                                        : ''}
                                    </span>
                                    {adj?.swappedWithName && (
                                      <>
                                        <span className="mx-1 text-slate-300">·</span>
                                        <span className="font-semibold text-amber-900">
                                          {formatName(adj.swappedWithName)} 맞교환
                                        </span>
                                      </>
                                    )}
                                    {isBoth && (
                                      <>
                                        <span className="mx-1 text-slate-300">·</span>
                                        <span className="font-semibold text-rose-700">
                                          ADHD+폭력
                                        </span>
                                      </>
                                    )}
                                    {!isBoth && student.traits.specialClass && (
                                      <>
                                        <span className="mx-1 text-slate-300">·</span>
                                        <span className="font-semibold text-purple-700">
                                          특수학급
                                        </span>
                                      </>
                                    )}
                                    {!isBoth && student.traits.violence && (
                                      <>
                                        <span className="mx-1 text-slate-300">·</span>
                                        <span className="font-semibold text-rose-700">
                                          폭력성
                                        </span>
                                      </>
                                    )}
                                    {!isBoth && student.traits.adhd && (
                                      <>
                                        <span className="mx-1 text-slate-300">·</span>
                                        <span className="font-semibold text-amber-800">
                                          ADHD
                                        </span>
                                      </>
                                    )}
                                    {academicLabels.length > 0 && (
                                      <>
                                        <span className="mx-1 text-slate-300">·</span>
                                        <span className="font-semibold text-teal-800">
                                          {academicLabels.join(', ')}
                                        </span>
                                      </>
                                    )}
                                    {student.relations.length > 0 && (
                                      <>
                                        <span className="mx-1 text-slate-300">·</span>
                                        <span className="text-slate-700">
                                          {student.relations
                                            .map(
                                              (r) =>
                                                `${RELATION_LABELS[r.type]}(${formatName(r.targetName)})`
                                            )
                                            .join(', ')}
                                        </span>
                                      </>
                                    )}
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center gap-2.5 shrink-0">
                                <span
                                  title={
                                    adj
                                      ? `${getClassDisplayName(adj.fromClassNumber, useKoreanNames)}에서 ${predictedClassLabel}으로 변경됨`
                                      : `${sec.gender === 'M' ? '남학생' : '여학생'} ${rank}위 → 편성 예정: ${predictedClassLabel}`
                                  }
                                  className={`inline-flex items-center justify-center min-w-[44px] px-2 py-0.5 rounded-md text-xs font-bold border tabular-nums ${
                                    adj
                                      ? 'bg-amber-200/90 text-amber-950 border-amber-400'
                                      : rank === 1
                                      ? sec.startBadgeClass + ' border-transparent'
                                      : sec.predictedBadgeClass
                                  }`}
                                >
                                  {predictedClassLabel}
                                </span>

                                <div className="w-14 text-right">
                                  {priorityTag ? (
                                    <span
                                      className={`text-xs font-bold whitespace-nowrap ${
                                        isBoth
                                          ? 'text-rose-700'
                                          : isSpecial
                                          ? 'text-purple-700'
                                          : priorityTag === '학력 분산'
                                          ? 'text-teal-800'
                                          : 'text-amber-800'
                                      }`}
                                    >
                                      {priorityTag}
                                    </span>
                                  ) : (
                                    <span
                                      className={`text-xs font-semibold whitespace-nowrap ${
                                        tierLabel === '상위권'
                                          ? 'text-indigo-700'
                                          : 'text-slate-500'
                                      }`}
                                    >
                                      {tierLabel}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })}
          </div>
        </section>
      </div>

      {/* Relation & Memo Modal */}
      {relationModalStudent && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="relation-modal-title"
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-5 shadow-lg">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
              <div>
                <h3
                  id="relation-modal-title"
                  className="text-base font-bold text-slate-900"
                >
                  {formatName(relationModalStudent.name)} · 분리·쌍생아 조건 및 비고
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  쌍생아는 학부모(보호자) 사전 확인 의견에 따라 동일/분리를 선택해 주세요.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRelationModalStudentId(null)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {/* Existing Relations */}
            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-700">등록된 조건 목록</p>
              {relationModalStudent.relations.length === 0 ? (
                <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5">
                  현재 등록된 분리·쌍생아 조건이 없습니다.
                </p>
              ) : (
                <ul className="divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
                  {relationModalStudent.relations.map((rel) => (
                    <li
                      key={rel.id}
                      className="px-3.5 py-2.5 bg-white flex items-center justify-between text-xs"
                    >
                      <span>
                        <strong className="font-semibold text-slate-900">
                          {RELATION_LABELS[rel.type]}
                        </strong>
                        <span className="mx-1.5 text-slate-300">·</span>
                        <span className="text-slate-700">
                          대상 학생: {formatName(rel.targetName)}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onRemoveRelation(relationModalStudent.id, rel.id)
                        }
                        className="text-rose-600 hover:text-rose-800 font-medium"
                      >
                        삭제
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Add New Relation Form */}
            <form
              onSubmit={handleSaveRelation}
              className="space-y-3 pt-3 border-t border-slate-200"
            >
              <p className="text-xs font-semibold text-slate-700">새 조건 추가</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="rel-type"
                    className="block text-[11px] font-medium text-slate-600 mb-1"
                  >
                    조건 유형
                  </label>
                  <select
                    id="rel-type"
                    value={newRelType}
                    onChange={(e) => setNewRelType(e.target.value as RelationType)}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                  >
                    <option value="violence_sep">학폭분리 (0순위 절대 분리)</option>
                    <option value="conflict_sep">갈등분리 (우선 분리)</option>
                    <option value="twin_same">쌍생아 동일 반 (학부모 의견)</option>
                    <option value="twin_sep">쌍생아 분리 반 (학부모 의견)</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="rel-search"
                    className="block text-[11px] font-medium text-slate-600 mb-1"
                  >
                    대상 학생 검색 (전 학년)
                  </label>
                  <input
                    id="rel-search"
                    type="text"
                    value={targetSearch}
                    onChange={(e) => {
                      setTargetSearch(e.target.value);
                      setNewRelCustomName(e.target.value);
                      setNewRelTargetId('');
                    }}
                    placeholder="이름 또는 반 검색 (예: 박서준)"
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              {candidateTargets.length > 0 && (
                <div className="max-h-32 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
                  {candidateTargets.map((cand) => {
                    const hr = homeroomMap.get(cand.homeroomId);
                    const isPicked = newRelTargetId === cand.id;
                    return (
                      <button
                        key={cand.id}
                        type="button"
                        onClick={() => {
                          setNewRelTargetId(cand.id);
                          setTargetSearch(cand.name);
                          setNewRelCustomName(cand.name);
                        }}
                        className={`w-full px-3 py-1.5 text-left text-xs flex items-center justify-between transition-colors ${
                          isPicked
                            ? 'bg-indigo-50 text-indigo-800 font-semibold'
                            : 'hover:bg-slate-50 text-slate-700'
                        }`}
                      >
                        <span>
                          {formatName(cand.name)} ({cand.gender === 'M' ? '남' : '여'})
                        </span>
                        <span className="text-[11px] text-slate-500">
                          기존 {hr?.classNumber ?? '-'}반
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={!newRelTargetId && !newRelCustomName.trim()}
                  className="px-3.5 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 rounded-lg transition-colors"
                >
                  조건 추가
                </button>
              </div>
            </form>

            {/* Student Note */}
            <div className="space-y-1.5 pt-3 border-t border-slate-200">
              <label
                htmlFor="student-note"
                className="block text-xs font-semibold text-slate-700"
              >
                비고 (조정 사유 및 담임 전달 사항)
              </label>
              <textarea
                id="student-note"
                rows={2}
                value={relationModalStudent.note}
                onChange={(e) =>
                  onUpdateStudent(relationModalStudent.id, (prev) => ({
                    ...prev,
                    note: e.target.value,
                  }))
                }
                placeholder="조정 사유나 진급 담임교사에게 전달할 특이사항을 입력하세요."
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:border-indigo-500"
              />
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => setRelationModalStudentId(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
              >
                닫기
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Paste Modal */}
      {showBulkModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="bulk-modal-title"
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleBulkImportSubmit}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4 shadow-lg"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3
                  id="bulk-modal-title"
                  className="text-base font-bold text-slate-900"
                >
                  {activeHomeroom.classNumber}반 명단 일괄 붙여넣기
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  엑셀이나 나이스(NEIS)에서 복사한 명단을 한 줄에 한 명씩 입력하세요.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowBulkModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <textarea
              rows={7}
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              placeholder={'김민수 남\n박지은 여\n이서준 남'}
              className="w-full px-3.5 py-2.5 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg focus:bg-white focus:border-indigo-500"
            />

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowBulkModal(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
              >
                취소
              </button>
              <button
                type="submit"
                disabled={!bulkText.trim()}
                className="px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 rounded-lg"
              >
                명단 추가하기
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Clear Student Roster Confirmation Modal */}
      {showClearModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="clear-roster-modal-title"
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4 shadow-lg">
            <div className="flex items-start justify-between gap-2">
              <h3
                id="clear-roster-modal-title"
                className="text-base font-bold text-slate-900"
              >
                학생 명단 전체 삭제
              </h3>
              <button
                type="button"
                onClick={() => setShowClearModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              실제 학급 명단을 새로 입력하기 위해 기존 예시 학생 명단을 삭제합니다. 삭제 범위를 선택해 주세요. (담임 설정·인증번호·반편성 기준은 그대로 유지됩니다.)
            </p>

            <div className="space-y-2">
              <button
                type="button"
                disabled={classStudents.length === 0}
                onClick={() => {
                  onClearHomeroomStudents(activeHomeroom.id);
                  setShowClearModal(false);
                }}
                className="w-full px-4 py-2.5 text-left rounded-lg border border-rose-200 bg-rose-50/70 hover:bg-rose-100 disabled:opacity-40 transition-colors"
              >
                <span className="block text-xs font-bold text-rose-900">
                  현재 {activeHomeroom.classNumber}반 명단만 전체 삭제 ({classStudents.length}명)
                </span>
                <span className="block text-[11px] text-rose-700 mt-0.5">
                  다른 반 명단은 유지하고 {activeHomeroom.classNumber}반 학생만 모두 비웁니다.
                </span>
              </button>

              {isMainAdminUser && (
              <button
                type="button"
                disabled={students.length === 0}
                onClick={() => {
                  onClearAllStudents();
                  setShowClearModal(false);
                }}
                className="w-full px-4 py-2.5 text-left rounded-lg border border-rose-500 bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-40 transition-colors"
              >
                <span className="block text-xs font-bold">
                  전 학년 예시 명단 전체 삭제 ({students.length}명)
                </span>
                <span className="block text-[11px] text-rose-100 mt-0.5">
                  모든 반의 예시 학생 명단을 한 번에 비우고 처음부터 입력합니다.
                </span>
              </button>
              )}
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => setShowClearModal(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
              >
                취소
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
};
