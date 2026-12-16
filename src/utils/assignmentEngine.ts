import {
  AssignmentPlanRules,
  ConflictAlert,
  ConflictType,
  NewClassStats,
  RankedStudent,
  RelationType,
  ScoreWeights,
  Student,
} from '../types/classAssignment';

export const KOREAN_CLASS_LETTERS = [
  '가',
  '나',
  '다',
  '라',
  '마',
  '바',
  '사',
  '아',
  '자',
  '차',
  '카',
  '타',
];

export const DEFAULT_PLAN_RULES: AssignmentPlanRules = {
  genderOffsetRotation: true,
  separateSameName: true,
  respectTwinPreference: true,
  balanceAcademicAndBehavior: true,
  recordAdjustmentNote: true,
  koreanClassNames: true,
  transferPlannedAtBottom: true,
  compensateTransferHeadcount: true,
  specialClassMinHeadcount: true,
  planSourceName: '기본 초등학교 반편성 기준 (첨부 편성방법 반영)',
  summaryBullets: [
    '남학생은 자기 반(가나다순)에서 시작, 여학생은 +1반에서 시작하여 순환 편성',
    '동명이인(同名異人)은 같은 학급에 편성하지 않도록 자동 분리',
    '쌍생아는 학부모(보호자) 의견을 존중하여 동일 또는 분리 배정',
    '특수학급·생활지도(ADHD/폭력성)·학력특이(기초학력부진/난독증/학습부진) 고른 배정 및 조정 사유 비고 표시',
    '임시 학급명은 가, 나, 다, 라, 마, 바 순 한글 표기 (추후 추첨으로 담임 배정)',
    '전출 예정 학생은 재적 포함하되 인원 보정 배정 후 각 명단 맨 마지막에 기재',
    '특수학급 대상 학생이 포함된 반은 전 학급 동일 인원인 경우를 제외하고 최소 인원으로 배정',
    '모든 학급의 남학생·여학생 성비 편차를 최소(±1명 이내)로 균등 배분',
  ],
  customNotes: '원활한 학급 운영을 위해 필요자료 확인 및 동학년 협의를 통해 조정 가능',
};

export const RELATION_LABELS: Record<RelationType, string> = {
  violence_sep: '학폭분리',
  conflict_sep: '갈등분리',
  twin_same: '쌍생아 동일',
  twin_sep: '쌍생아 분리',
};

export const CONFLICT_LABELS: Record<ConflictType, string> = {
  ...RELATION_LABELS,
  same_name: '동명이인',
};

export function getClassDisplayName(
  classNumber: number | null | undefined,
  useKoreanNames = true
): string {
  if (!classNumber || classNumber < 1) return '-';
  if (useKoreanNames) {
    const letter = KOREAN_CLASS_LETTERS[classNumber - 1];
    return letter ? `${letter}반` : `${classNumber}반`;
  }
  return `새 ${classNumber}반`;
}

export function generateAuthCode(existingCodes: Set<string>): string {
  const range = 900000; // 100000..999999
  const maxUnbiased = Math.floor(0x100000000 / range) * range;
  const buf = new Uint32Array(1);
  const cryptoApi =
    typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;

  const nextSixDigit = (): string => {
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
    if (!existingCodes.has(code)) {
      return code;
    }
  }
  return nextSixDigit();
}

export function calculateCompositeScore(
  student: Pick<Student, 'learning' | 'behavior' | 'social'>,
  weights: ScoreWeights
): number {
  const totalWeight = weights.learning + weights.behavior + weights.social;
  if (totalWeight <= 0) {
    return Number(
      ((student.learning + student.behavior + student.social) / 3).toFixed(2)
    );
  }
  const weighted =
    (student.learning * weights.learning +
      student.behavior * weights.behavior +
      student.social * weights.social) /
    totalWeight;
  return Number(weighted.toFixed(2));
}

export function hasBehaviorSpecial(student: Student): boolean {
  return (
    student.traits.specialClass ||
    student.traits.adhd ||
    student.traits.violence
  );
}

export function hasAcademicSpecial(student: Student): boolean {
  const acad = student.academicTraits;
  if (!acad) return false;
  return acad.basicLearning || acad.dyslexia || acad.underachiever;
}

export function hasSpecialNeeds(student: Student): boolean {
  return hasBehaviorSpecial(student) || hasAcademicSpecial(student);
}

export function getBehaviorTraitLabels(student: Student): string[] {
  const labels: string[] = [];
  if (student.traits.specialClass) labels.push('특수학급');
  if (student.traits.adhd && student.traits.violence) {
    labels.push('ADHD+폭력성');
  } else {
    if (student.traits.adhd) labels.push('ADHD');
    if (student.traits.violence) labels.push('폭력성');
  }
  return labels;
}

export function getAcademicTraitLabels(student: Student): string[] {
  const acad = student.academicTraits;
  if (!acad) return [];
  const labels: string[] = [];
  if (acad.basicLearning) labels.push('기초학력부진');
  if (acad.dyslexia) labels.push('난독증');
  if (acad.underachiever) labels.push('학습부진');
  return labels;
}

export function getSpecialTraitLabels(student: Student): string[] {
  return [...getBehaviorTraitLabels(student), ...getAcademicTraitLabels(student)];
}

export function getDispersionPriorityTag(student: Student): string | null {
  if (student.traits.adhd && student.traits.violence) return '0순위 분산';
  if (student.traits.specialClass) return '특수 분산';
  if (student.traits.violence) return '폭력성 분산';
  if (student.traits.adhd) return 'ADHD 분산';
  if (hasAcademicSpecial(student)) return '학력 분산';
  return null;
}

export function getDispersionWeight(student: Student): number {
  if (student.traits.adhd && student.traits.violence) return 5;
  if (student.traits.specialClass) return 4;
  if (student.traits.violence) return 3;
  if (student.traits.adhd) return 2;
  if (hasAcademicSpecial(student)) return 1;
  return 0;
}

export function rankHomeroomStudents(
  students: Student[],
  weights: ScoreWeights
): RankedStudent[] {
  const scored = students.map((student) => ({
    student,
    compositeScore: calculateCompositeScore(student, weights),
  }));

  scored.sort((a, b) => {
    if (b.compositeScore !== a.compositeScore) {
      return b.compositeScore - a.compositeScore;
    }
    const tieA = a.student.tieOrder ?? 0;
    const tieB = b.student.tieOrder ?? 0;
    if (tieA !== tieB) {
      return tieA - tieB;
    }
    if (b.student.learning !== a.student.learning) {
      return b.student.learning - a.student.learning;
    }
    if (b.student.behavior !== a.student.behavior) {
      return b.student.behavior - a.student.behavior;
    }
    return a.student.name.localeCompare(b.student.name, 'ko');
  });

  // Group counts per exact compositeScore for tie-group metadata
  const groupCounts = new Map<string, number>();
  for (const item of scored) {
    const key = item.compositeScore.toFixed(2);
    groupCounts.set(key, (groupCounts.get(key) ?? 0) + 1);
  }

  const groupSeen = new Map<string, number>();
  const total = scored.length;
  let lastKey: string | null = null;
  let currentCompetitionRank = 1;

  return scored.map((entry, idx) => {
    const orderIndex = idx + 1;
    const key = entry.compositeScore.toFixed(2);
    if (key !== lastKey) {
      currentCompetitionRank = orderIndex;
      lastKey = key;
    }
    const tieGroupSize = groupCounts.get(key) ?? 1;
    const tieGroupIndex = groupSeen.get(key) ?? 0;
    groupSeen.set(key, tieGroupIndex + 1);

    const ratio = total > 0 ? orderIndex / total : 1;
    let tierLabel = '중위권';
    if (ratio <= 0.2) tierLabel = '상위권';
    else if (ratio <= 0.45) tierLabel = '중상위권';
    else if (ratio <= 0.7) tierLabel = '중위권';
    else if (ratio <= 0.85) tierLabel = '중하위권';
    else tierLabel = '하위권';

    return {
      student: entry.student,
      compositeScore: entry.compositeScore,
      rank: currentCompetitionRank,
      orderIndex,
      isTied: tieGroupSize > 1,
      tieGroupSize,
      tieGroupIndex,
      tieGroupKey: key,
      tierLabel,
      priorityTag: getDispersionPriorityTag(entry.student),
    };
  });
}

export interface HomeroomRotationPlan {
  rankedBoys: RankedStudent[];
  rankedGirls: RankedStudent[];
  boyStartIdx: number;
  girlStartIdx: number;
  /** 학생별 예정 반 (1..N) */
  classById: Map<string, number>;
  /** 학생별 성별 내 편성 칸 번호 (0부터). 쌍생아 고정 학생이 칸을 못 받으면 없음 */
  slotById: Map<string, number>;
  /** 쌍생아(같은 반) 조건 때문에 짝의 반으로 고정된 학생 */
  twinPinnedIds: Set<string>;
  /** 고정된 학생 → 기준이 된 짝 학생 ID */
  twinAnchorById: Map<string, string>;
}

/**
 * 담임 평가 순위(3단계)와 학년 전체 편성(4단계)이 같이 쓰는 반별 편성 계획.
 *
 * 1) 남·여를 따로 순위를 매기고, 남학생은 자기 반, 여학생은 +1반(규칙 켬)부터 S자로 칸을 돈다.
 * 2) 같은 반 안의 쌍생아(같은 반 희망) 조건이 있으면, 순위가 높은 학생(기준)의 반에
 *    나머지 쌍생아를 먼저 고정한다. 고정 학생은 그 반 칸 중 자기 순위와 가장 가까운 칸을 차지하고,
 *    나머지 학생은 남은 칸을 순위대로 채운다. 그래서 반별 인원 분포는 원래 S자 배치와 같다.
 */
export function planHomeroomRotation(
  homeroomStudents: Student[],
  homeroomNumber: number,
  targetClassCount: number,
  weights: ScoreWeights,
  rules: AssignmentPlanRules = DEFAULT_PLAN_RULES
): HomeroomRotationPlan {
  const numClasses = Math.max(2, Math.min(12, targetClassCount));
  const rankedBoys = rankHomeroomStudents(
    homeroomStudents.filter((s) => s.gender === 'M'),
    weights
  );
  const rankedGirls = rankHomeroomStudents(
    homeroomStudents.filter((s) => s.gender === 'F'),
    weights
  );
  const safeHomeroom = Math.max(1, homeroomNumber);
  const boyStartIdx = (safeHomeroom - 1) % numClasses;
  const girlStartIdx = rules.genderOffsetRotation
    ? safeHomeroom % numClasses
    : boyStartIdx;

  const slotClass = (start: number, k: number) => ((start + k) % numClasses) + 1;

  // 자연 순서(S자) 기준 반·칸
  const naturalClass = new Map<string, number>();
  const naturalIdx = new Map<string, number>();
  rankedBoys.forEach((e, i) => {
    naturalClass.set(e.student.id, slotClass(boyStartIdx, i));
    naturalIdx.set(e.student.id, i);
  });
  rankedGirls.forEach((e, i) => {
    naturalClass.set(e.student.id, slotClass(girlStartIdx, i));
    naturalIdx.set(e.student.id, i);
  });

  // 같은 반 안의 쌍생아(같은 반) 묶음 찾기
  const twinPinnedIds = new Set<string>();
  const twinAnchorById = new Map<string, string>();
  const pinnedClass = new Map<string, number>();
  if (rules.respectTwinPreference) {
    const parent = new Map<string, string>();
    homeroomStudents.forEach((s) => parent.set(s.id, s.id));
    const find = (id: string): string => {
      let cur = id;
      while (parent.get(cur) !== cur) cur = parent.get(cur)!;
      return cur;
    };
    for (const s of homeroomStudents) {
      for (const rel of s.relations) {
        if (rel.type !== 'twin_same') continue;
        const t = findMatchingStudent(homeroomStudents, rel.targetName, rel.targetStudentId, s.id);
        if (!t) continue;
        const ra = find(s.id);
        const rb = find(t.id);
        if (ra !== rb) parent.set(rb, ra);
      }
    }
    const groups = new Map<string, Student[]>();
    for (const s of homeroomStudents) {
      const r = find(s.id);
      if (!groups.has(r)) groups.set(r, []);
      groups.get(r)!.push(s);
    }
    for (const members of groups.values()) {
      if (members.length < 2) continue;
      // 기준(앵커): 성별 내 순위가 가장 높은 학생 → 동률이면 종합점수 높은 학생 → 이름순
      const anchor = [...members].sort((a, b) => {
        const d = (naturalIdx.get(a.id) ?? 999) - (naturalIdx.get(b.id) ?? 999);
        if (d !== 0) return d;
        const sd = calculateCompositeScore(b, weights) - calculateCompositeScore(a, weights);
        if (sd !== 0) return sd;
        return a.name.localeCompare(b.name, 'ko');
      })[0];
      const anchorCls = naturalClass.get(anchor.id)!;
      for (const m of members) {
        if (m.id === anchor.id) continue;
        twinPinnedIds.add(m.id);
        twinAnchorById.set(m.id, anchor.id);
        pinnedClass.set(m.id, anchorCls);
      }
    }
  }

  const classById = new Map<string, number>();
  const slotById = new Map<string, number>();

  const fill = (ranked: RankedStudent[], start: number) => {
    const n = ranked.length;
    const claimed = new Array<boolean>(n).fill(false);
    const unslottedPinned: string[] = [];
    // 1) 쌍생아 고정 학생이 먼저 짝의 반 칸을 차지 (자기 순위와 가장 가까운 칸)
    ranked.forEach((e, i) => {
      const target = pinnedClass.get(e.student.id);
      if (target === undefined) return;
      let best = -1;
      for (let k = 0; k < n; k++) {
        if (claimed[k] || slotClass(start, k) !== target) continue;
        if (best === -1 || Math.abs(k - i) < Math.abs(best - i)) best = k;
      }
      if (best >= 0) {
        claimed[best] = true;
        slotById.set(e.student.id, best);
      } else {
        unslottedPinned.push(e.student.id);
      }
      classById.set(e.student.id, target);
    });
    // 칸을 못 받은 고정 학생 수만큼 뒤쪽 칸을 비워 인원을 맞춘다
    let dropFromEnd = unslottedPinned.length;
    for (let k = n - 1; k >= 0 && dropFromEnd > 0; k--) {
      if (!claimed[k]) {
        claimed[k] = true;
        dropFromEnd--;
      }
    }
    // 2) 나머지 학생은 남은 칸을 순위대로 채움
    let k = 0;
    for (const e of ranked) {
      if (pinnedClass.has(e.student.id)) continue;
      while (k < n && claimed[k]) k++;
      const slot = k < n ? k : n - 1;
      claimed[slot] = true;
      slotById.set(e.student.id, slot);
      classById.set(e.student.id, slotClass(start, slot));
      k++;
    }
  };
  fill(rankedBoys, boyStartIdx);
  fill(rankedGirls, girlStartIdx);

  return {
    rankedBoys,
    rankedGirls,
    boyStartIdx,
    girlStartIdx,
    classById,
    slotById,
    twinPinnedIds,
    twinAnchorById,
  };
}

export interface LiveAssignmentCell {
  student: Student;
  seqOrder: number; // 성별 내 편성 순번 (1, 2, 3...)
  compositeScore: number;
  isTied: boolean;
  rank: number;
  classNumber: number;
  isManualOverride: boolean;
  /** 'manual': 학년 편성에서 직접 옮김, 'grade': 학년 편성(조건·균형 보정)으로 바뀜 */
  overrideKind: 'manual' | 'grade' | null;
  /** 담임 순위대로라면 갔을 반 (overrideKind가 있을 때 비교용) */
  plannedClassNumber: number;
  /** 쌍생아(같은 반) 조건으로 짝의 반에 고정됨 */
  isTwinPinned: boolean;
}

export interface LiveGenderRotationTable {
  startClassNumber: number;
  columns: Array<{ classNumber: number; shortLabel: string; fullLabel: string }>;
  rows: Array<Array<LiveAssignmentCell | null>>;
  totalCount: number;
}

export interface HomeroomRotationPreview {
  boysTable: LiveGenderRotationTable;
  girlsTable: LiveGenderRotationTable;
  rankedBoys: RankedStudent[];
  rankedGirls: RankedStudent[];
  predictedClassByStudentId: Map<string, number>;
  twinPinnedIds: Set<string>;
}

export interface RotationPreviewOptions {
  /**
   * true면 학년 전체 편성 결과(assignedClassNumber)를 그대로 보여 준다.
   * 메인 관리자처럼 학년 전체 자료가 있을 때만 켠다.
   */
  useGradeAssignment?: boolean;
}

/**
 * Computes real-time class assignment order tables (Boys & Girls separately) for a homeroom.
 * Boys start from their own class (자기반 <기준>) and Girls start from +1 class (+1반 <기준>),
 * flowing sequentially into 가/나/다/라/마... in per-gender real-time rank order (respecting manual tie-break order).
 * 쌍생아(같은 반) 조건은 planHomeroomRotation에서 먼저 고정된다.
 */
export function computeHomeroomRotationPreview(
  homeroomStudents: Student[],
  homeroomNumber: number,
  targetClassCount: number,
  weights: ScoreWeights,
  rules: AssignmentPlanRules = DEFAULT_PLAN_RULES,
  options: RotationPreviewOptions = {}
): HomeroomRotationPreview {
  const numClasses = Math.max(2, Math.min(12, targetClassCount));
  const useKorean = rules.koreanClassNames;
  const columns = Array.from({ length: numClasses }, (_, idx) => {
    const classNumber = idx + 1;
    const fullLabel = getClassDisplayName(classNumber, useKorean);
    const shortLabel = useKorean ? fullLabel.replace('반', '') : `${classNumber}반`;
    return { classNumber, shortLabel, fullLabel };
  });

  const plan = planHomeroomRotation(
    homeroomStudents,
    homeroomNumber,
    numClasses,
    weights,
    rules
  );
  const { rankedBoys, rankedGirls } = plan;

  const predictedClassByStudentId = new Map<string, number>();

  const buildGenderTable = (
    genderRanked: RankedStudent[],
    startZeroIdx: number
  ): LiveGenderRotationTable => {
    const rows: Array<Array<LiveAssignmentCell | null>> = [];

    const ensureRow = (r: number) => {
      while (rows.length <= r) {
        rows.push(Array.from({ length: numClasses }, () => null));
      }
    };

    const place = (cell: LiveAssignmentCell, preferredRow: number) => {
      const col = cell.classNumber - 1;
      let row = preferredRow;
      ensureRow(row);
      while (rows[row][col] !== null) {
        row += 1;
        ensureRow(row);
      }
      rows[row][col] = cell;
    };

    const deferred: Array<{ cell: LiveAssignmentCell; row: number }> = [];

    genderRanked.forEach((entry, idx) => {
      const s = entry.student;
      const plannedCls = plan.classById.get(s.id) ?? 1;
      const assigned = s.assignedClassNumber;
      const validAssigned =
        typeof assigned === 'number' && assigned >= 1 && assigned <= numClasses;
      let overrideKind: LiveAssignmentCell['overrideKind'] = null;
      let targetCls = plannedCls;
      if (validAssigned && s.scoreAdjustment) {
        targetCls = assigned!;
        overrideKind = 'manual';
      } else if (validAssigned && options.useGradeAssignment && assigned !== plannedCls) {
        targetCls = assigned!;
        overrideKind = 'grade';
      }
      predictedClassByStudentId.set(s.id, targetCls);

      const cell: LiveAssignmentCell = {
        student: s,
        seqOrder: idx + 1,
        compositeScore: entry.compositeScore,
        isTied: entry.isTied,
        rank: entry.rank,
        classNumber: targetCls,
        isManualOverride: overrideKind !== null,
        overrideKind,
        plannedClassNumber: plannedCls,
        isTwinPinned: plan.twinPinnedIds.has(s.id),
      };

      const slot = plan.slotById.get(s.id);
      if (overrideKind === null && slot !== undefined) {
        // 칸 번호 그대로: 1차 편성 줄의 <기준> 앞 칸은 비워 S자 흐름을 유지
        place(cell, Math.floor((startZeroIdx + slot) / numClasses));
      } else {
        // 옮겨진 학생은 나중에 해당 반 열의 빈 줄에 넣는다
        const baseRow = slot !== undefined ? Math.floor((startZeroIdx + slot) / numClasses) : 0;
        deferred.push({ cell, row: baseRow === 0 && targetCls - 1 < startZeroIdx ? 1 : baseRow });
      }
    });
    deferred.forEach(({ cell, row }) => place(cell, row));

    return {
      startClassNumber: startZeroIdx + 1,
      columns,
      rows,
      totalCount: genderRanked.length,
    };
  };

  const boysTable = buildGenderTable(rankedBoys, plan.boyStartIdx);
  const girlsTable = buildGenderTable(rankedGirls, plan.girlStartIdx);

  return {
    boysTable,
    girlsTable,
    rankedBoys,
    rankedGirls,
    predictedClassByStudentId,
    twinPinnedIds: plan.twinPinnedIds,
  };
}

function findMatchingStudent(
  allStudents: Student[],
  targetName: string,
  targetStudentId?: string,
  excludeId?: string
): Student | undefined {
  if (targetStudentId) {
    const byId = allStudents.find(
      (s) => s.id === targetStudentId && s.id !== excludeId
    );
    if (byId) return byId;
  }
  const normalized = targetName.trim();
  if (!normalized) return undefined;
  return allStudents.find(
    (s) => s.name.trim() === normalized && s.id !== excludeId
  );
}

function getHomeroomNumber(homeroomId: string): number {
  const parsed = Number(homeroomId.replace('class-', ''));
  return Number.isFinite(parsed) && parsed >= 1 ? parsed : 1;
}

/**
 * Finds the best swap partner in targetClassNumber when a teacher moves sourceStudent
 * to another class, prioritizing:
 * 1) Same origin homeroom + same gender (keeps homeroom mix, gender ratio, and total count 100% preserved)
 * 2) Same gender (preserves gender ratio and total count)
 * 3) Zero newly created separation/same-name conflicts
 * 4) Closest composite score to sourceStudent
 */
export function findBestSwapPartner(
  allStudents: Student[],
  sourceStudent: Student,
  targetClassNumber: number,
  weights: ScoreWeights,
  rules: AssignmentPlanRules = DEFAULT_PLAN_RULES
): Student | null {
  if (
    !sourceStudent.assignedClassNumber ||
    sourceStudent.assignedClassNumber === targetClassNumber
  ) {
    return null;
  }

  const sourceScore = calculateCompositeScore(sourceStudent, weights);
  const candidates = allStudents.filter(
    (s) =>
      s.id !== sourceStudent.id &&
      s.assignedClassNumber === targetClassNumber &&
      !s.transferPlanned &&
      !s.traits.specialClass &&
      !s.relations.some((r) => r.type === 'twin_same')
  );

  if (candidates.length === 0) return null;

  let best: Student | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const cand of candidates) {
    // Simulate swap and count conflicts
    const simulated = allStudents.map((s) => {
      if (s.id === sourceStudent.id) {
        return { ...s, assignedClassNumber: targetClassNumber };
      }
      if (s.id === cand.id) {
        return { ...s, assignedClassNumber: sourceStudent.assignedClassNumber };
      }
      return s;
    });
    const newConflicts = validateAssignments(simulated, rules).length;

    let cost = newConflicts * 10000;
    // Strongly prefer same gender to preserve strict gender fairness
    if (cand.gender !== sourceStudent.gender) cost += 5000;
    // Prefer same origin homeroom so homeroom rank-to-class evidence matches cleanly
    if (cand.homeroomId !== sourceStudent.homeroomId) cost += 400;
    // Avoid swapping with high-dispersion special-needs students unless source is also special
    if (hasSpecialNeeds(cand) && !hasSpecialNeeds(sourceStudent)) cost += 800;
    // Closest composite score
    const candScore = calculateCompositeScore(cand, weights);
    cost += Math.abs(candScore - sourceScore) * 50;

    if (cost < bestScore) {
      bestScore = cost;
      best = cand;
    }
  }

  return best;
}

/**
 * Calibrates integer (1~5) learning/behavior/social scores so a solo-moved student's
 * composite score matches the target class's representative score band (preserving rank evidence).
 */
export function computeCalibratedScoresForTargetClass(
  allStudents: Student[],
  sourceStudent: Student,
  targetClassNumber: number,
  weights: ScoreWeights
): { learning: number; behavior: number; social: number; composite: number } {
  const sameHomeroomInTarget = allStudents.filter(
    (s) =>
      s.id !== sourceStudent.id &&
      s.assignedClassNumber === targetClassNumber &&
      s.homeroomId === sourceStudent.homeroomId &&
      s.gender === sourceStudent.gender
  );

  const sameGenderInTarget = allStudents.filter(
    (s) =>
      s.id !== sourceStudent.id &&
      s.assignedClassNumber === targetClassNumber &&
      s.gender === sourceStudent.gender
  );

  const pool =
    sameHomeroomInTarget.length > 0
      ? sameHomeroomInTarget
      : sameGenderInTarget.length > 0
      ? sameGenderInTarget
      : allStudents.filter(
          (s) =>
            s.id !== sourceStudent.id &&
            s.assignedClassNumber === targetClassNumber
        );

  if (pool.length === 0) {
    return {
      learning: sourceStudent.learning,
      behavior: sourceStudent.behavior,
      social: sourceStudent.social,
      composite: calculateCompositeScore(sourceStudent, weights),
    };
  }

  // Pick target average score (or closest representative in same homeroom)
  const sourceScore = calculateCompositeScore(sourceStudent, weights);
  let targetScore: number;

  if (sameHomeroomInTarget.length > 0) {
    // Use the exact score of the closest same-homeroom peer already placed in that class
    const closest = [...sameHomeroomInTarget].sort(
      (a, b) =>
        Math.abs(calculateCompositeScore(a, weights) - sourceScore) -
        Math.abs(calculateCompositeScore(b, weights) - sourceScore)
    )[0];
    return {
      learning: closest.learning,
      behavior: closest.behavior,
      social: closest.social,
      composite: calculateCompositeScore(closest, weights),
    };
  } else {
    targetScore =
      pool.reduce((sum, s) => sum + calculateCompositeScore(s, weights), 0) /
      pool.length;
  }

  // Find integer triple (l, b, s) in [1..5]^3 closest to targetScore and minimal delta from original
  let bestTriple = {
    learning: sourceStudent.learning,
    behavior: sourceStudent.behavior,
    social: sourceStudent.social,
    composite: sourceScore,
  };
  let bestErr = Number.POSITIVE_INFINITY;

  for (let l = 1; l <= 5; l++) {
    for (let b = 1; b <= 5; b++) {
      for (let s = 1; s <= 5; s++) {
        const comp = calculateCompositeScore(
          { learning: l, behavior: b, social: s },
          weights
        );
        const scoreDiff = Math.abs(comp - targetScore);
        const editDist =
          Math.abs(l - sourceStudent.learning) +
          Math.abs(b - sourceStudent.behavior) +
          Math.abs(s - sourceStudent.social);
        const err = scoreDiff * 100 + editDist * 0.5;
        if (err < bestErr) {
          bestErr = err;
          bestTriple = { learning: l, behavior: b, social: s, composite: comp };
        }
      }
    }
  }

  return bestTriple;
}

/**
 * Constraint-aware balanced class assignment engine implementing all school plan rules
 * AND strict gender parity across all classes (max difference <= 1 boy & <= 1 girl).
 */
export function runBalancedAssignment(
  students: Student[],
  targetClassCount: number,
  weights: ScoreWeights,
  rules: AssignmentPlanRules = DEFAULT_PLAN_RULES
): Student[] {
  const numClasses = Math.max(2, Math.min(12, targetClassCount));
  if (students.length === 0) return [];

  // 1. Compute Rule-1 preferred class & gender rank for every student
  // 남학생: 자기반 시작(1반→가, 2반→나, 3반→다...) / 여학생: +1반 시작(1반→나, 2반→다, 3반→라...)
  const preferredClassMap = new Map<string, number>();
  const genderRankMap = new Map<string, number>();
  const preferredMaleDemand = new Map<number, number>();
  const preferredTotalDemand = new Map<number, number>();

  const byHomeroom = new Map<string, Student[]>();
  for (const s of students) {
    if (!byHomeroom.has(s.homeroomId)) byHomeroom.set(s.homeroomId, []);
    byHomeroom.get(s.homeroomId)!.push(s);
  }
  for (const [hrId, hrStudents] of byHomeroom.entries()) {
    const hrNum = getHomeroomNumber(hrId);
    // 3단계(담임 평가 순위) 화면과 같은 계획을 써서 두 화면이 1:1로 맞도록 한다.
    const plan = planHomeroomRotation(hrStudents, hrNum, numClasses, weights, rules);
    const register = (entry: RankedStudent, idx: number) => {
      const targetCls = plan.classById.get(entry.student.id) ?? 1;
      preferredClassMap.set(entry.student.id, targetCls);
      genderRankMap.set(entry.student.id, idx + 1);
      if (!rules.compensateTransferHeadcount || !entry.student.transferPlanned) {
        if (entry.student.gender === 'M') {
          preferredMaleDemand.set(targetCls, (preferredMaleDemand.get(targetCls) ?? 0) + 1);
        }
        preferredTotalDemand.set(targetCls, (preferredTotalDemand.get(targetCls) ?? 0) + 1);
      }
    };
    plan.rankedBoys.forEach(register);
    plan.rankedGirls.forEach(register);
  }

  // Build Union-Find for twin_same clusters
  const parent = new Map<string, string>();
  students.forEach((s) => parent.set(s.id, s.id));
  const find = (id: string): string => {
    let curr = id;
    while (parent.get(curr) !== curr) {
      curr = parent.get(curr)!;
    }
    return curr;
  };
  const union = (a: string, b: string) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(rb, ra);
  };

  // Separation constraints map
  const sepMap = new Map<string, Map<string, RelationType>>();
  const addSep = (a: string, b: string, type: RelationType) => {
    if (a === b) return;
    if (!sepMap.has(a)) sepMap.set(a, new Map());
    if (!sepMap.has(b)) sepMap.set(b, new Map());
    const existing = sepMap.get(a)!.get(b);
    if (!existing || type === 'violence_sep') {
      sepMap.get(a)!.set(b, type);
      sepMap.get(b)!.set(a, type);
    }
  };

  for (const s of students) {
    for (const rel of s.relations) {
      const target = findMatchingStudent(
        students,
        rel.targetName,
        rel.targetStudentId,
        s.id
      );
      if (!target) continue;
      if (rel.type === 'twin_same' && rules.respectTwinPreference) {
        union(s.id, target.id);
      } else if (rel.type === 'twin_sep' && rules.respectTwinPreference) {
        addSep(s.id, target.id, rel.type);
      } else if (rel.type === 'violence_sep' || rel.type === 'conflict_sep') {
        addSep(s.id, target.id, rel.type);
      }
    }
  }

  // =========================================================================
  // ROTATION-FIRST MINIMAL-REPAIR ENGINE (when genderOffsetRotation is ON)
  // Starts directly from Step 3's exact per-homeroom Boy/Girl rotation so
  // GradeBoard (Step 4) matches Evaluation (Step 3) 1-to-1, only repairing
  // actual hard conflicts, special-needs stacking, or headcount/gender spread > 1.
  // =========================================================================
  if (rules.genderOffsetRotation) {
    const assignedMap = new Map<string, number>();
    for (const s of students) {
      assignedMap.set(s.id, preferredClassMap.get(s.id) ?? 1);
    }

    const twinRoots = new Map<string, Student[]>();
    for (const s of students) {
      const root = find(s.id);
      if (!twinRoots.has(root)) twinRoots.set(root, []);
      twinRoots.get(root)!.push(s);
    }

    const isTwinSameMember = (id: string) => (twinRoots.get(find(id))?.length ?? 1) > 1;
    const isActiveCounted = (s: Student) =>
      !rules.compensateTransferHeadcount || !s.transferPlanned;

    const getClassMembers = (cls: number) =>
      students.filter((s) => assignedMap.get(s.id) === cls);

    const hasHardConflictInClass = (
      student: Student,
      cls: number,
      excludeIds: Set<string> = new Set()
    ): boolean => {
      const members = getClassMembers(cls);
      const seps = sepMap.get(student.id);
      const normName = student.name.trim();
      for (const other of members) {
        if (other.id === student.id || excludeIds.has(other.id)) continue;
        if (seps?.has(other.id)) return true;
        if (rules.separateSameName && normName && other.name.trim() === normName) {
          return true;
        }
      }
      return false;
    };

    const getRank = (id: string) => genderRankMap.get(id) ?? 999;

    const trySwapWithClass = (
      student: Student,
      targetCls: number,
      requireNoSpecialPartner = false
    ): boolean => {
      const fromCls = assignedMap.get(student.id)!;
      if (fromCls === targetCls) return false;
      const partners = getClassMembers(targetCls).filter(
        (p) =>
          p.id !== student.id &&
          p.gender === student.gender &&
          !p.transferPlanned &&
          !isTwinSameMember(p.id) &&
          (!requireNoSpecialPartner || (!p.traits.specialClass && !hasSpecialNeeds(p))) &&
          (!p.traits.specialClass || student.traits.specialClass)
      );

      let bestPartner: Student | null = null;
      let bestCost = Number.POSITIVE_INFINITY;
      const studentScore = calculateCompositeScore(student, weights);

      for (const partner of partners) {
        const excl = new Set<string>([student.id, partner.id]);
        if (hasHardConflictInClass(student, targetCls, excl)) continue;
        if (hasHardConflictInClass(partner, fromCls, excl)) continue;

        // Prefer swapping partners that are lower-ranked and closer in composite score
        const partnerRank = getRank(partner.id);
        const rankCost = partnerRank <= 3 ? 2000 : Math.max(0, 100 - partnerRank * 4);
        const sameHomeroomBonus = partner.homeroomId === student.homeroomId ? -30 : 0;
        const scoreDiff = Math.abs(
          calculateCompositeScore(partner, weights) - studentScore
        );
        const cost = rankCost + sameHomeroomBonus + scoreDiff * 15;
        if (cost < bestCost) {
          bestCost = cost;
          bestPartner = partner;
        }
      }

      if (!bestPartner) return false;
      assignedMap.set(student.id, targetCls);
      assignedMap.set(bestPartner.id, fromCls);
      return true;
    };

    // Repair 1: Unite twin_same clusters into the highest-ranked twin's class
    for (const members of twinRoots.values()) {
      if (members.length <= 1) continue;
      const sorted = [...members].sort((a, b) => getRank(a.id) - getRank(b.id));
      const anchorCls = assignedMap.get(sorted[0].id)!;
      for (let i = 1; i < sorted.length; i++) {
        const m = sorted[i];
        const curCls = assignedMap.get(m.id)!;
        if (curCls === anchorCls) continue;
        // Prefer same-gender swap so gender counts remain balanced
        if (!trySwapWithClass(m, anchorCls, false)) {
          assignedMap.set(m.id, anchorCls);
        }
      }
    }

    // Repair 2: Resolve hard conflicts (violence_sep, conflict_sep, twin_sep, same_name)
    for (let pass = 0; pass < 30; pass++) {
      const snapshot = students.map((s) => ({
        ...s,
        assignedClassNumber: assignedMap.get(s.id) ?? 1,
      }));
      const conflicts = validateAssignments(snapshot, rules).filter(
        (c) => c.type !== 'twin_same'
      );
      if (conflicts.length === 0) break;

      let fixedAny = false;
      for (const c of conflicts) {
        const stuA = students.find((s) => s.id === c.studentAId);
        const stuB = students.find((s) => s.id === c.studentBId);
        if (!stuA || !stuB) continue;
        // Prefer moving the lower-ranked (higher rank number) non-twin student
        const candidatesToMove = [stuA, stuB]
          .filter((s) => !isTwinSameMember(s.id))
          .sort((a, b) => getRank(b.id) - getRank(a.id));

        for (const mover of candidatesToMove) {
          const curCls = assignedMap.get(mover.id)!;
          // Try swapping with nearest target classes (curCls + 1, curCls + 2, ...)
          const candidateClasses = Array.from({ length: numClasses }, (_, i) => ((curCls + i) % numClasses) + 1)
            .filter((cls) => cls !== curCls);

          for (const targetCls of candidateClasses) {
            if (trySwapWithClass(mover, targetCls, false)) {
              fixedAny = true;
              break;
            }
          }
          if (fixedAny) break;

          // Fallback: direct move if no same-gender swap exists
          for (const targetCls of candidateClasses) {
            if (!hasHardConflictInClass(mover, targetCls)) {
              assignedMap.set(mover.id, targetCls);
              fixedAny = true;
              break;
            }
          }
          if (fixedAny) break;
        }
      }
      if (!fixedAny) break;
    }

    // Repair 3: Disperse 특수학급 & behavior/academic special traits ONLY when spread > 1
    if (rules.balanceAcademicAndBehavior) {
      const traitCheckers: Array<(s: Student) => boolean> = [
        (s) => s.traits.specialClass,
        (s) => s.traits.adhd && s.traits.violence,
        (s) => s.traits.violence,
        (s) => s.traits.adhd,
        (s) => Boolean(s.academicTraits?.basicLearning),
        (s) => Boolean(s.academicTraits?.dyslexia),
        (s) => Boolean(s.academicTraits?.underachiever),
      ];

      for (const predicate of traitCheckers) {
        for (let iter = 0; iter < 20; iter++) {
          const counts = Array.from({ length: numClasses }, (_, idx) => {
            const cls = idx + 1;
            const list = getClassMembers(cls).filter(predicate);
            return { cls, count: list.length, list };
          });
          const maxC = [...counts].sort((a, b) => b.count - a.count)[0];
          const minC = [...counts].sort((a, b) => a.count - b.count)[0];
          if (maxC.count - minC.count <= 1) break;

          const movers = [...maxC.list]
            .filter((s) => !isTwinSameMember(s.id) && !s.transferPlanned)
            .sort((a, b) => getRank(b.id) - getRank(a.id));

          let swapped = false;
          for (const mover of movers) {
            if (trySwapWithClass(mover, minC.cls, true)) {
              swapped = true;
              break;
            }
          }
          if (!swapped) break;
        }
      }
    }

    // Repair 4: Enforce strict gender parity (spread <= 1) & active headcount parity (spread <= 1)
    // AND specialClassMinHeadcount, moving ONLY the lowest-ranked non-special students when strictly needed
    const getClassStats = () =>
      Array.from({ length: numClasses }, (_, idx) => {
        const cls = idx + 1;
        const active = getClassMembers(cls).filter(isActiveCounted);
        const males = active.filter((s) => s.gender === 'M');
        const females = active.filter((s) => s.gender === 'F');
        const specialCount = active.filter((s) => s.traits.specialClass).length;
        return {
          cls,
          total: active.length,
          m: males.length,
          f: females.length,
          males,
          females,
          specialCount,
        };
      });

    const pickLowestRankMover = (
      pool: Student[],
      targetCls: number
    ): Student | null => {
      const sorted = [...pool]
        .filter(
          (s) =>
            !s.transferPlanned &&
            !s.traits.specialClass &&
            !isTwinSameMember(s.id) &&
            !hasHardConflictInClass(s, targetCls)
        )
        .sort((a, b) => {
          // Prefer non-special-needs first, then lowest rank (largest rank number)
          const specDiff = Number(hasSpecialNeeds(a)) - Number(hasSpecialNeeds(b));
          if (specDiff !== 0) return specDiff;
          return getRank(b.id) - getRank(a.id);
        });
      return sorted[0] ?? null;
    };

    // 4a. Balance male spread <= 1 and female spread <= 1
    for (let iter = 0; iter < 50; iter++) {
      const stats = getClassStats();
      const maxM = [...stats].sort((a, b) => b.m - a.m || a.f - b.f || b.total - a.total)[0];
      const minM = [...stats].sort((a, b) => a.m - b.m || b.f - a.f || a.total - b.total)[0];
      const maxF = [...stats].sort((a, b) => b.f - a.f || a.m - b.m || b.total - a.total)[0];
      const minF = [...stats].sort((a, b) => a.f - b.f || b.m - a.m || a.total - b.total)[0];

      if (maxM.m - minM.m > 1) {
        const mover = pickLowestRankMover(maxM.males, minM.cls);
        if (mover) {
          assignedMap.set(mover.id, minM.cls);
          continue;
        }
      }
      if (maxF.f - minF.f > 1) {
        const mover = pickLowestRankMover(maxF.females, minF.cls);
        if (mover) {
          assignedMap.set(mover.id, minF.cls);
          continue;
        }
      }
      break;
    }

    // 4b. Balance total active headcount spread <= 1 without breaking gender parity
    for (let iter = 0; iter < 50; iter++) {
      const stats = getClassStats();
      const maxT = [...stats].sort((a, b) => b.total - a.total)[0];
      const minT = [...stats].sort((a, b) => a.total - b.total)[0];
      if (maxT.total - minT.total <= 1) break;

      const genderOrder: Array<'M' | 'F'> =
        maxT.m - minT.m >= maxT.f - minT.f ? ['M', 'F'] : ['F', 'M'];

      let moved = false;
      for (const g of genderOrder) {
        const pool = g === 'M' ? maxT.males : maxT.females;
        const mover = pickLowestRankMover(pool, minT.cls);
        if (mover) {
          assignedMap.set(mover.id, minT.cls);
          moved = true;
          break;
        }
      }
      if (!moved) break;
    }

    // 4c. Special-class minimum headcount rule (when remainder > 0)
    const totalActiveCount = students.filter(isActiveCounted).length;
    const remActive = totalActiveCount % numClasses;
    if (rules.specialClassMinHeadcount && remActive > 0) {
      const floorActive = Math.floor(totalActiveCount / numClasses);
      for (let iter = 0; iter < 25; iter++) {
        const stats = getClassStats();
        const overSpecial = stats.find(
          (st) => st.specialCount > 0 && st.total > floorActive
        );
        const underNormal = stats.find(
          (st) => st.specialCount === 0 && st.total <= floorActive
        );
        if (!overSpecial || !underNormal) break;

        const genderOrder: Array<'M' | 'F'> =
          overSpecial.m - underNormal.m >= overSpecial.f - underNormal.f
            ? ['M', 'F']
            : ['F', 'M'];
        let moved = false;
        for (const g of genderOrder) {
          const pool = g === 'M' ? overSpecial.males : overSpecial.females;
          const mover = pickLowestRankMover(pool, underNormal.cls);
          if (mover) {
            assignedMap.set(mover.id, underNormal.cls);
            moved = true;
            break;
          }
        }
        if (!moved) break;
      }
    }

    // 4d. Strict inter-class gender parity check via opposite-gender swap (keeps exact class totals)
    for (let iter = 0; iter < 40; iter++) {
      const stats = getClassStats();
      const maxM = [...stats].sort((a, b) => b.m - a.m || a.f - b.f)[0];
      const minM = [...stats].sort((a, b) => a.m - b.m || b.f - a.f)[0];
      const maxF = [...stats].sort((a, b) => b.f - a.f || a.m - b.m)[0];
      const minF = [...stats].sort((a, b) => a.f - b.f || b.m - a.m)[0];
      if (maxM.m - minM.m <= 1 && maxF.f - minF.f <= 1) break;

      const fromCls = maxM.m - minM.m > 1 ? maxM.cls : minF.cls;
      const toCls = maxM.m - minM.m > 1 ? minM.cls : maxF.cls;
      if (fromCls === toCls) break;

      const fromSt = stats.find((s) => s.cls === fromCls)!;
      const toSt = stats.find((s) => s.cls === toCls)!;
      const boy = pickLowestRankMover(fromSt.males, toCls);
      const girl = pickLowestRankMover(toSt.females, fromCls);
      if (!boy || !girl) break;

      assignedMap.set(boy.id, toCls);
      assignedMap.set(girl.id, fromCls);
    }

    // 4e. Intra-class gender ratio equalizer:
    // Eliminates opposite skews (e.g. one class 13M/10F while another is 11M/12F)
    // so every class matches the grade-wide gender ratio within ±1 student.
    for (let iter = 0; iter < 40; iter++) {
      const stats = getClassStats();
      const sortedByDiff = [...stats].sort((a, b) => (b.m - b.f) - (a.m - a.f));
      const mostBoyHeavy = sortedByDiff[0];
      const mostGirlHeavy = sortedByDiff[sortedByDiff.length - 1];
      const diffGap = (mostBoyHeavy.m - mostBoyHeavy.f) - (mostGirlHeavy.m - mostGirlHeavy.f);
      if (diffGap < 2) break;

      // Ensure swapping 1 boy (mostBoyHeavy -> mostGirlHeavy) with 1 girl (mostGirlHeavy -> mostBoyHeavy)
      // does not worsen inter-class maleSpread or femaleSpread beyond 1
      const simMales = stats.map((st) =>
        st.cls === mostBoyHeavy.cls
          ? st.m - 1
          : st.cls === mostGirlHeavy.cls
          ? st.m + 1
          : st.m
      );
      const simFemales = stats.map((st) =>
        st.cls === mostBoyHeavy.cls
          ? st.f + 1
          : st.cls === mostGirlHeavy.cls
          ? st.f - 1
          : st.f
      );
      const nextMaleSpread = Math.max(...simMales) - Math.min(...simMales);
      const nextFemaleSpread = Math.max(...simFemales) - Math.min(...simFemales);
      if (nextMaleSpread > 1 || nextFemaleSpread > 1) break;

      const boy = pickLowestRankMover(mostBoyHeavy.males, mostGirlHeavy.cls);
      const girl = pickLowestRankMover(mostGirlHeavy.females, mostBoyHeavy.cls);
      if (!boy || !girl) break;

      assignedMap.set(boy.id, mostGirlHeavy.cls);
      assignedMap.set(girl.id, mostBoyHeavy.cls);
    }

    return students.map((s) => ({
      ...s,
      assignedClassNumber: assignedMap.get(s.id) ?? 1,
    }));
  }

  // Group into units
  const unitMap = new Map<string, Student[]>();
  for (const s of students) {
    const root = find(s.id);
    if (!unitMap.has(root)) unitMap.set(root, []);
    unitMap.get(root)!.push(s);
  }

  interface PlacementUnit {
    members: Student[];
    hasSpecialClass: boolean;
    isTransferOnly: boolean;
    activeSize: number;
    maxDispersion: number;
    hasAcademic: boolean;
    hasViolenceSep: boolean;
    hasAnySep: boolean;
    avgScore: number;
    minGenderRank: number;
    minHomeroomNumber: number;
    size: number;
    primaryName: string;
  }

  const allUnits: PlacementUnit[] = Array.from(unitMap.values()).map((members) => {
    const activeSize = rules.compensateTransferHeadcount
      ? members.filter((m) => !m.transferPlanned).length
      : members.length;
    return {
      members,
      hasSpecialClass: members.some((m) => m.traits.specialClass),
      isTransferOnly:
        rules.compensateTransferHeadcount && members.every((m) => m.transferPlanned),
      activeSize,
      maxDispersion: Math.max(...members.map(getDispersionWeight)),
      hasAcademic: members.some(hasAcademicSpecial),
      hasViolenceSep: members.some((m) =>
        Array.from(sepMap.get(m.id)?.values() ?? []).includes('violence_sep')
      ),
      hasAnySep: members.some((m) => (sepMap.get(m.id)?.size ?? 0) > 0),
      avgScore:
        members.reduce((sum, m) => sum + calculateCompositeScore(m, weights), 0) /
        members.length,
      minGenderRank: Math.min(
        ...members.map((m) => genderRankMap.get(m.id) ?? 999)
      ),
      minHomeroomNumber: Math.min(
        ...members.map((m) => getHomeroomNumber(m.homeroomId))
      ),
      size: members.length,
      primaryName: members[0].name,
    };
  });

  // Bucket structure with exact integer male & female quotas
  interface Bucket {
    classNumber: number;
    members: Student[];
    memberIds: Set<string>;
    nameCounts: Map<string, number>;
    activeCount: number;
    transferCount: number;
    maleCount: number;
    femaleCount: number;
    scoreSum: number;
    specialClassCount: number;
    adhdViolenceCount: number;
    violenceCount: number;
    adhdCount: number;
    basicLearningCount: number;
    dyslexiaCount: number;
    underachieverCount: number;
    academicTotal: number;
    specialTotal: number;
    homeroomCounts: Map<string, number>;
    targetActiveQuota: number;
    targetMaleQuota: number;
    targetFemaleQuota: number;
  }

  const activeStudentsPool = rules.compensateTransferHeadcount
    ? students.filter((s) => !s.transferPlanned)
    : students;

  const totalEffective = activeStudentsPool.length;
  const totalActiveMales = activeStudentsPool.filter((s) => s.gender === 'M').length;
  const totalActiveFemales = totalEffective - totalActiveMales;

  const floorQuota = Math.floor(totalEffective / numClasses);
  const remainder = totalEffective % numClasses;

  const buckets: Bucket[] = Array.from({ length: numClasses }, (_, idx) => ({
    classNumber: idx + 1,
    members: [],
    memberIds: new Set<string>(),
    nameCounts: new Map<string, number>(),
    activeCount: 0,
    transferCount: 0,
    maleCount: 0,
    femaleCount: 0,
    scoreSum: 0,
    specialClassCount: 0,
    adhdViolenceCount: 0,
    violenceCount: 0,
    adhdCount: 0,
    basicLearningCount: 0,
    dyslexiaCount: 0,
    underachieverCount: 0,
    academicTotal: 0,
    specialTotal: 0,
    homeroomCounts: new Map<string, number>(),
    targetActiveQuota: floorQuota + (idx < remainder ? 1 : 0),
    targetMaleQuota: Math.floor(totalActiveMales / numClasses),
    targetFemaleQuota: Math.floor(totalActiveFemales / numClasses),
  }));

  const placeUnitIntoBucket = (unit: PlacementUnit, bucket: Bucket) => {
    for (const m of unit.members) {
      bucket.members.push(m);
      bucket.memberIds.add(m.id);
      const normName = m.name.trim();
      bucket.nameCounts.set(normName, (bucket.nameCounts.get(normName) ?? 0) + 1);
      if (m.transferPlanned) {
        bucket.transferCount++;
        if (!rules.compensateTransferHeadcount) {
          bucket.activeCount++;
          if (m.gender === 'M') bucket.maleCount++;
          else bucket.femaleCount++;
        }
      } else {
        bucket.activeCount++;
        if (m.gender === 'M') bucket.maleCount++;
        else bucket.femaleCount++;
      }
      bucket.scoreSum += calculateCompositeScore(m, weights);
      if (m.traits.specialClass) bucket.specialClassCount++;
      if (m.traits.adhd && m.traits.violence) bucket.adhdViolenceCount++;
      else if (m.traits.violence) bucket.violenceCount++;
      else if (m.traits.adhd) bucket.adhdCount++;
      if (m.academicTraits?.basicLearning) bucket.basicLearningCount++;
      if (m.academicTraits?.dyslexia) bucket.dyslexiaCount++;
      if (m.academicTraits?.underachiever) bucket.underachieverCount++;
      if (hasAcademicSpecial(m)) bucket.academicTotal++;
      if (hasSpecialNeeds(m)) bucket.specialTotal++;
      bucket.homeroomCounts.set(
        m.homeroomId,
        (bucket.homeroomCounts.get(m.homeroomId) ?? 0) + 1
      );
    }
  };

  const globalAvgScore =
    students.reduce((acc, s) => acc + calculateCompositeScore(s, weights), 0) /
    students.length;

  const evaluatePenalty = (
    unit: PlacementUnit,
    bucket: Bucket,
    enforceStrictQuota: boolean
  ): number => {
    let penalty = 0;

    // 1. Hard separation constraints
    for (const m of unit.members) {
      const seps = sepMap.get(m.id);
      if (seps) {
        for (const [otherId, relType] of seps.entries()) {
          if (bucket.memberIds.has(otherId)) {
            if (relType === 'violence_sep') penalty += 150000;
            else if (relType === 'twin_sep') penalty += 90000;
            else penalty += 55000;
          }
        }
      }
      if (rules.separateSameName) {
        const sameNameCount = bucket.nameCounts.get(m.name.trim()) ?? 0;
        if (sameNameCount > 0) {
          penalty += 85000 * sameNameCount;
        }
      }
    }

    // 2. Strict Headcount + Strict Integer Gender Quota
    if (enforceStrictQuota && !unit.isTransferOnly) {
      const nextActive = bucket.activeCount + unit.activeSize;
      if (nextActive > bucket.targetActiveQuota) {
        penalty += (nextActive - bucket.targetActiveQuota) * 35000;
      }

      const unitMales = unit.members.filter(
        (m) =>
          m.gender === 'M' &&
          (!rules.compensateTransferHeadcount || !m.transferPlanned)
      ).length;
      const unitFemales = unit.activeSize - unitMales;

      if (unitMales > 0) {
        const nextMales = bucket.maleCount + unitMales;
        if (nextMales > bucket.targetMaleQuota) {
          penalty += (nextMales - bucket.targetMaleQuota) * 24000;
        }
        const remainingMaleSlots = bucket.targetMaleQuota - bucket.maleCount;
        penalty -= remainingMaleSlots * 90;
      }

      if (unitFemales > 0) {
        const nextFemales = bucket.femaleCount + unitFemales;
        if (nextFemales > bucket.targetFemaleQuota) {
          penalty += (nextFemales - bucket.targetFemaleQuota) * 24000;
        }
        const remainingFemaleSlots = bucket.targetFemaleQuota - bucket.femaleCount;
        penalty -= remainingFemaleSlots * 90;
      }

      const remainingSlots = bucket.targetActiveQuota - bucket.activeCount;
      penalty -= remainingSlots * 40;
    } else if (unit.isTransferOnly) {
      const totalMalesInBucket = bucket.members.filter((m) => m.gender === 'M').length;
      const totalFemalesInBucket = bucket.members.length - totalMalesInBucket;
      const unitAllMales = unit.members.filter((m) => m.gender === 'M').length;
      const unitAllFemales = unit.members.length - unitAllMales;
      penalty +=
        bucket.transferCount * 4000 +
        (totalMalesInBucket + unitAllMales) * (unitAllMales > 0 ? 1200 : 0) +
        (totalFemalesInBucket + unitAllFemales) * (unitAllFemales > 0 ? 1200 : 0) +
        bucket.members.length * 500;
    }

    // 3. Special-needs & Academic traits dispersion
    if (rules.balanceAcademicAndBehavior) {
      for (const m of unit.members) {
        if (m.traits.specialClass) {
          penalty += bucket.specialClassCount * 12000 + bucket.specialTotal * 400;
        }
        if (m.traits.adhd && m.traits.violence) {
          penalty += bucket.adhdViolenceCount * 9000 + bucket.specialTotal * 450;
        } else if (m.traits.violence) {
          penalty +=
            (bucket.violenceCount + bucket.adhdViolenceCount) * 4500 +
            bucket.specialTotal * 260;
        } else if (m.traits.adhd) {
          penalty +=
            (bucket.adhdCount + bucket.adhdViolenceCount) * 3500 +
            bucket.specialTotal * 220;
        }
        if (m.academicTraits?.basicLearning) {
          penalty += bucket.basicLearningCount * 3200 + bucket.academicTotal * 320;
        }
        if (m.academicTraits?.dyslexia) {
          penalty += bucket.dyslexiaCount * 3200 + bucket.academicTotal * 320;
        }
        if (m.academicTraits?.underachiever) {
          penalty += bucket.underachieverCount * 2400 + bucket.academicTotal * 260;
        }
      }
    }

    // 4. Rule 1: Preferred class bonus (남: 자기반 시작, 여: +1반 시작 순위 순환)
    // Strong enough to reliably honor exact rotation (1반 남1위→가, 여1위→나 등) while
    // yielding to hard conflicts (55k+), strict quotas (24k+), and special-needs dispersion.
    if (rules.genderOffsetRotation) {
      const basePrefBonus = unit.maxDispersion > 0 ? 1800 : 4800;
      for (const m of unit.members) {
        const pref = preferredClassMap.get(m.id);
        if (pref === bucket.classNumber) {
          const rankBoost = Math.max(0, 10 - (genderRankMap.get(m.id) ?? 10)) * 25;
          penalty -= basePrefBonus + rankBoost;
        }
      }
    }

    // 5. Composite score balance
    const nextTotalMembers = bucket.members.length + unit.size;
    const unitScoreSum = unit.members.reduce(
      (acc, m) => acc + calculateCompositeScore(m, weights),
      0
    );
    const projectedAvg = (bucket.scoreSum + unitScoreSum) / nextTotalMembers;
    penalty += Math.abs(projectedAvg - globalAvgScore) * 160;

    // 6. Mix previous homerooms evenly
    for (const m of unit.members) {
      const prevCount = bucket.homeroomCounts.get(m.homeroomId) ?? 0;
      penalty += prevCount * 18;
    }

    return penalty;
  };

  // Phase 1: Place 특수학급 units FIRST to evenly distribute them across classes
  const specialClassUnits = allUnits.filter(
    (u) => u.hasSpecialClass && !u.isTransferOnly
  );
  const transferOnlyUnits = allUnits.filter((u) => u.isTransferOnly);
  const remainingActiveUnits = allUnits.filter(
    (u) => !u.hasSpecialClass && !u.isTransferOnly
  );

  for (const unit of specialClassUnits) {
    let bestBucket = buckets[0];
    let bestPenalty = Number.POSITIVE_INFINITY;
    for (const bucket of buckets) {
      const p = evaluatePenalty(unit, bucket, false);
      if (p < bestPenalty) {
        bestPenalty = p;
        bestBucket = bucket;
      }
    }
    placeUnitIntoBucket(unit, bestBucket);
  }

  // Phase 2: Assign exact targetActiveQuota AND exact integer targetMaleQuota/targetFemaleQuota
  if (remainder > 0) {
    const numFloorClasses = numClasses - remainder;
    if (rules.specialClassMinHeadcount) {
      const rankedForFloor = [...buckets].sort((a, b) => {
        if (b.specialClassCount !== a.specialClassCount) {
          return b.specialClassCount - a.specialClassCount;
        }
        // Among non-special classes, give floor (smaller) quota to classes with lower preferred demand
        const demA = preferredTotalDemand.get(a.classNumber) ?? 0;
        const demB = preferredTotalDemand.get(b.classNumber) ?? 0;
        if (demA !== demB) return demA - demB;
        return a.classNumber - b.classNumber;
      });
      rankedForFloor.forEach((bucket, idx) => {
        bucket.targetActiveQuota = idx < numFloorClasses ? floorQuota : floorQuota + 1;
      });
    } else {
      const rankedForExtra = [...buckets].sort((a, b) => {
        const demA = preferredTotalDemand.get(a.classNumber) ?? 0;
        const demB = preferredTotalDemand.get(b.classNumber) ?? 0;
        if (demB !== demA) return demB - demA;
        return a.classNumber - b.classNumber;
      });
      rankedForExtra.forEach((bucket, idx) => {
        bucket.targetActiveQuota = idx < remainder ? floorQuota + 1 : floorQuota;
      });
    }
  } else {
    buckets.forEach((bucket) => {
      bucket.targetActiveQuota = floorQuota;
    });
  }

  // Compute mathematically fair integer male & female quotas for every class:
  // max(maleQuota) - min(maleQuota) <= 1 AND max(femaleQuota) - min(femaleQuota) <= 1
  // AND maleQuota[c] + femaleQuota[c] === targetActiveQuota[c]
  const maleFloor = Math.floor(totalActiveMales / numClasses);
  const maleRem = totalActiveMales % numClasses;
  const femaleFloor = Math.floor(totalActiveFemales / numClasses);

  buckets.forEach((b) => {
    b.targetMaleQuota = maleFloor;
    b.targetFemaleQuota = femaleFloor;
  });

  // Assign +1 male to maleRem classes (preferring higher targetActiveQuota, then higher preferred male demand)
  const maleOrder = [...buckets].sort((a, b) => {
    const capDiff =
      b.targetActiveQuota -
      (b.targetMaleQuota + b.targetFemaleQuota) -
      (a.targetActiveQuota - (a.targetMaleQuota + a.targetFemaleQuota));
    if (capDiff !== 0) return capDiff;
    const prefDiff =
      (preferredMaleDemand.get(b.classNumber) ?? 0) -
      (preferredMaleDemand.get(a.classNumber) ?? 0);
    if (prefDiff !== 0) return prefDiff;
    if (b.maleCount !== a.maleCount) return b.maleCount - a.maleCount;
    return a.classNumber - b.classNumber;
  });
  for (let i = 0; i < maleRem; i++) {
    maleOrder[i].targetMaleQuota += 1;
  }

  buckets.forEach((b) => {
    b.targetFemaleQuota = Math.max(0, b.targetActiveQuota - b.targetMaleQuota);
  });

  // Phase 3: Sort remaining active units by priority (dispersion/constraints first, then gender rank 1위→2위→3위...)
  remainingActiveUnits.sort((a, b) => {
    if (b.maxDispersion !== a.maxDispersion) return b.maxDispersion - a.maxDispersion;
    if (b.size !== a.size) return b.size - a.size;
    if (a.hasViolenceSep !== b.hasViolenceSep) return a.hasViolenceSep ? -1 : 1;
    if (a.hasAnySep !== b.hasAnySep) return a.hasAnySep ? -1 : 1;
    if (a.hasAcademic !== b.hasAcademic) return a.hasAcademic ? -1 : 1;
    if (rules.genderOffsetRotation) {
      if (a.minGenderRank !== b.minGenderRank) {
        return a.minGenderRank - b.minGenderRank;
      }
      if (a.minHomeroomNumber !== b.minHomeroomNumber) {
        return a.minHomeroomNumber - b.minHomeroomNumber;
      }
      return a.primaryName.localeCompare(b.primaryName, 'ko');
    }
    return b.avgScore - a.avgScore;
  });

  for (const unit of remainingActiveUnits) {
    let bestBucket = buckets[0];
    let bestPenalty = Number.POSITIVE_INFINITY;
    for (const bucket of buckets) {
      const p = evaluatePenalty(unit, bucket, true);
      if (p < bestPenalty) {
        bestPenalty = p;
        bestBucket = bucket;
      }
    }
    placeUnitIntoBucket(unit, bestBucket);
  }

  // Phase 4: Place outgoing transfer-planned units
  for (const unit of transferOnlyUnits) {
    let bestBucket = buckets[0];
    let bestPenalty = Number.POSITIVE_INFINITY;
    for (const bucket of buckets) {
      const p = evaluatePenalty(unit, bucket, false);
      if (p < bestPenalty) {
        bestPenalty = p;
        bestBucket = bucket;
      }
    }
    placeUnitIntoBucket(unit, bestBucket);
  }

  // Phase 5: Build initial assignment map
  const assignmentMap = new Map<string, number>();
  for (const bucket of buckets) {
    for (const m of bucket.members) {
      assignmentMap.set(m.id, bucket.classNumber);
    }
  }

  let result = students.map((s) => ({
    ...s,
    assignedClassNumber: assignmentMap.get(s.id) ?? 1,
  }));

  // Phase 6: Post-Assignment Strict Gender Parity Swap Optimizer
  // Ensures max(maleCount) - min(maleCount) <= 1 AND max(femaleCount) - min(femaleCount) <= 1
  // without breaking any constraint or special-class headcount!
  const isSwappable = (s: Student) =>
    !s.transferPlanned &&
    !s.traits.specialClass &&
    !s.relations.some((r) => r.type === 'twin_same');

  for (let iter = 0; iter < 40; iter++) {
    const counts = Array.from({ length: numClasses }, (_, idx) => {
      const cls = idx + 1;
      const active = result.filter(
        (s) =>
          s.assignedClassNumber === cls &&
          (!rules.compensateTransferHeadcount || !s.transferPlanned)
      );
      const m = active.filter((s) => s.gender === 'M').length;
      const f = active.length - m;
      return { cls, m, f };
    });

    const maxMaleClass = [...counts].sort((a, b) => b.m - a.m)[0];
    const minMaleClass = [...counts].sort((a, b) => a.m - b.m)[0];
    const maxFemaleClass = [...counts].sort((a, b) => b.f - a.f)[0];
    const minFemaleClass = [...counts].sort((a, b) => a.f - b.f)[0];

    const maleSpread = maxMaleClass.m - minMaleClass.m;
    const femaleSpread = maxFemaleClass.f - minFemaleClass.f;

    if (maleSpread <= 1 && femaleSpread <= 1) {
      break;
    }

    const fromMaleCls = maleSpread > 1 ? maxMaleClass.cls : minFemaleClass.cls;
    const toMaleCls = maleSpread > 1 ? minMaleClass.cls : maxFemaleClass.cls;
    if (fromMaleCls === toMaleCls) break;

    const boysInFrom = result.filter(
      (s) => s.assignedClassNumber === fromMaleCls && s.gender === 'M' && isSwappable(s)
    );
    const girlsInTo = result.filter(
      (s) => s.assignedClassNumber === toMaleCls && s.gender === 'F' && isSwappable(s)
    );

    const baseConflicts = validateAssignments(result, rules).length;
    let bestSwap: { boyId: string; girlId: string; scoreDiff: number } | null = null;

    for (const boy of boysInFrom) {
      for (const girl of girlsInTo) {
        if (hasSpecialNeeds(boy) !== hasSpecialNeeds(girl)) continue;
        const candidate = result.map((s) => {
          if (s.id === boy.id) return { ...s, assignedClassNumber: toMaleCls };
          if (s.id === girl.id) return { ...s, assignedClassNumber: fromMaleCls };
          return s;
        });
        if (validateAssignments(candidate, rules).length > baseConflicts) {
          continue;
        }
        const scoreDiff = Math.abs(
          calculateCompositeScore(boy, weights) -
            calculateCompositeScore(girl, weights)
        );
        // Strongly avoid disturbing students who are already in their preferred rotation class (especially top ranks)
        let prefCost = 0;
        if (rules.genderOffsetRotation) {
          if (preferredClassMap.get(boy.id) === fromMaleCls) {
            prefCost += (genderRankMap.get(boy.id) ?? 99) <= 2 ? 100 : 20;
          }
          if (preferredClassMap.get(girl.id) === toMaleCls) {
            prefCost += (genderRankMap.get(girl.id) ?? 99) <= 2 ? 100 : 20;
          }
          if (preferredClassMap.get(boy.id) === toMaleCls) prefCost -= 15;
          if (preferredClassMap.get(girl.id) === fromMaleCls) prefCost -= 15;
        }
        const totalSwapCost = prefCost + scoreDiff;
        if (!bestSwap || totalSwapCost < bestSwap.scoreDiff) {
          bestSwap = { boyId: boy.id, girlId: girl.id, scoreDiff: totalSwapCost };
        }
      }
    }

    if (!bestSwap) break;

    result = result.map((s) => {
      if (s.id === bestSwap!.boyId) return { ...s, assignedClassNumber: toMaleCls };
      if (s.id === bestSwap!.girlId) return { ...s, assignedClassNumber: fromMaleCls };
      return s;
    });
  }

  return result;
}

/**
 * Validates all separation, twin, and same-name (동명이인) constraints across assigned classes.
 */
export function validateAssignments(
  students: Student[],
  rules: AssignmentPlanRules = DEFAULT_PLAN_RULES
): ConflictAlert[] {
  const alerts: ConflictAlert[] = [];
  const seenPairs = new Set<string>();

  for (const s of students) {
    if (!s.assignedClassNumber) continue;
    const classLabel = getClassDisplayName(
      s.assignedClassNumber,
      rules.koreanClassNames
    );

    for (const rel of s.relations) {
      const target = findMatchingStudent(
        students,
        rel.targetName,
        rel.targetStudentId,
        s.id
      );
      if (!target || !target.assignedClassNumber) continue;

      const pairKey = [s.id, target.id].sort().join('::') + '::' + rel.type;
      if (seenPairs.has(pairKey)) continue;
      seenPairs.add(pairKey);

      const sameClass = s.assignedClassNumber === target.assignedClassNumber;

      if (rel.type === 'violence_sep' && sameClass) {
        alerts.push({
          id: pairKey,
          severity: 'critical',
          type: 'violence_sep',
          classNumber: s.assignedClassNumber,
          studentAName: s.name,
          studentBName: target.name,
          studentAId: s.id,
          studentBId: target.id,
          message: `${classLabel}에 학폭분리 대상(${s.name} ↔ ${target.name})이 함께 배정되었습니다.`,
        });
      } else if (rel.type === 'conflict_sep' && sameClass) {
        alerts.push({
          id: pairKey,
          severity: 'warning',
          type: 'conflict_sep',
          classNumber: s.assignedClassNumber,
          studentAName: s.name,
          studentBName: target.name,
          studentAId: s.id,
          studentBId: target.id,
          message: `${classLabel}에 갈등분리 대상(${s.name} ↔ ${target.name})이 함께 배정되었습니다.`,
        });
      } else if (rel.type === 'twin_sep' && sameClass) {
        alerts.push({
          id: pairKey,
          severity: 'warning',
          type: 'twin_sep',
          classNumber: s.assignedClassNumber,
          studentAName: s.name,
          studentBName: target.name,
          studentAId: s.id,
          studentBId: target.id,
          message: `${classLabel}에 쌍생아 분리 대상(${s.name} ↔ ${target.name})이 함께 배정되었습니다.`,
        });
      } else if (rel.type === 'twin_same' && !sameClass) {
        const targetLabel = getClassDisplayName(
          target.assignedClassNumber,
          rules.koreanClassNames
        );
        alerts.push({
          id: pairKey,
          severity: 'warning',
          type: 'twin_same',
          classNumber: s.assignedClassNumber,
          studentAName: s.name,
          studentBName: target.name,
          studentAId: s.id,
          studentBId: target.id,
          message: `쌍생아 동일 배정 대상(${s.name}: ${classLabel}, ${target.name}: ${targetLabel})이 분리되었습니다.`,
        });
      }
    }
  }

  // Rule 2: Same-name (동명이인) validation
  if (rules.separateSameName) {
    for (let i = 0; i < students.length; i++) {
      const a = students[i];
      if (!a.assignedClassNumber || !a.name.trim()) continue;
      for (let j = i + 1; j < students.length; j++) {
        const b = students[j];
        if (!b.assignedClassNumber) continue;
        if (
          a.assignedClassNumber === b.assignedClassNumber &&
          a.name.trim() === b.name.trim()
        ) {
          const pairKey = [a.id, b.id].sort().join('::') + '::same_name';
          if (seenPairs.has(pairKey)) continue;
          seenPairs.add(pairKey);
          const classLabel = getClassDisplayName(
            a.assignedClassNumber,
            rules.koreanClassNames
          );
          alerts.push({
            id: pairKey,
            severity: 'warning',
            type: 'same_name',
            classNumber: a.assignedClassNumber,
            studentAName: a.name,
            studentBName: b.name,
            studentAId: a.id,
            studentBId: b.id,
            message: `${classLabel}에 동명이인(${a.name}) 학생 2명이 함께 배정되었습니다.`,
          });
        }
      }
    }
  }

  return alerts;
}

export function computeNewClassStats(
  students: Student[],
  classCount: number,
  weights: ScoreWeights,
  conflicts: ConflictAlert[],
  rules: AssignmentPlanRules = DEFAULT_PLAN_RULES
): NewClassStats[] {
  const statsList: NewClassStats[] = [];

  for (let c = 1; c <= classCount; c++) {
    // Sort strictly by 가나다순 (with 전출예정 students at the bottom per Rule 6)
    const classStudents = students
      .filter((s) => s.assignedClassNumber === c)
      .sort((a, b) => {
        if (rules.transferPlannedAtBottom && a.transferPlanned !== b.transferPlanned) {
          return a.transferPlanned ? 1 : -1;
        }
        return a.name.localeCompare(b.name, 'ko');
      });

    const total = classStudents.length;
    const transferPlannedCount = classStudents.filter((s) => s.transferPlanned).length;
    const effectiveTotal = total - transferPlannedCount;
    const maleCount = classStudents.filter((s) => s.gender === 'M').length;
    const femaleCount = total - maleCount;
    const specialClassCount = classStudents.filter((s) => s.traits.specialClass).length;
    const adhdViolenceCount = classStudents.filter(
      (s) => s.traits.adhd && s.traits.violence
    ).length;
    const adhdCount = classStudents.filter(
      (s) => s.traits.adhd && !s.traits.violence
    ).length;
    const violenceCount = classStudents.filter(
      (s) => !s.traits.adhd && s.traits.violence
    ).length;
    const academicSpecialCount = classStudents.filter(hasAcademicSpecial).length;
    const specialNeedsTotal = classStudents.filter(hasSpecialNeeds).length;
    const averageScore =
      total > 0
        ? Number(
            (
              classStudents.reduce(
                (acc, s) => acc + calculateCompositeScore(s, weights),
                0
              ) / total
            ).toFixed(2)
          )
        : 0;

    const conflictCount = conflicts.filter(
      (alert) =>
        alert.classNumber === c ||
        (alert.type === 'twin_same' &&
          classStudents.some(
            (s) => s.id === alert.studentAId || s.id === alert.studentBId
          ))
    ).length;

    statsList.push({
      classNumber: c,
      classLabel: getClassDisplayName(c, rules.koreanClassNames),
      students: classStudents,
      total,
      effectiveTotal,
      transferPlannedCount,
      maleCount,
      femaleCount,
      specialNeedsTotal,
      specialClassCount,
      adhdCount,
      violenceCount,
      adhdViolenceCount,
      academicSpecialCount,
      averageScore,
      conflictCount,
    });
  }

  return statsList;
}
