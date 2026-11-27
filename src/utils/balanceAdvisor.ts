import type {
  AssignmentPlanRules,
  ScoreWeights,
  Student,
} from '../types/classAssignment';
import { calculateCompositeScore, validateAssignments } from './assignmentEngine';

/**
 * 특이사항 균등 배분 도우미
 * - 지도 부담 지수(학생별 점수 → 반별 합계)
 * - 반별 균형 점검표 / 쏠림 진단
 * - 자동 조정 제안 1(순위 존중 + 최소 교환), 제안 2(특이사항 우선 분산)
 * 분리·쌍생아 조건은 절대 새로 어기지 않습니다.
 */

export type TraitKey =
  | 'comboAV'
  | 'specialClass'
  | 'violence'
  | 'adhd'
  | 'basicLearning'
  | 'underachiever'
  | 'dyslexia';

export interface BurdenWeights {
  comboAV: number;
  specialClass: number;
  violence: number;
  adhd: number;
  basicLearning: number;
  underachiever: number;
  dyslexia: number;
  relation: number;
}

export const DEFAULT_BURDEN_WEIGHTS: BurdenWeights = {
  comboAV: 5,
  specialClass: 4,
  violence: 3,
  adhd: 2,
  basicLearning: 1.5,
  underachiever: 1,
  dyslexia: 1,
  relation: 0.5,
};

export const TRAIT_KEYS: TraitKey[] = [
  'comboAV',
  'specialClass',
  'violence',
  'adhd',
  'basicLearning',
  'underachiever',
  'dyslexia',
];

export const TRAIT_LABELS: Record<TraitKey, string> = {
  comboAV: 'ADHD+폭력',
  specialClass: '특수',
  violence: '폭력성',
  adhd: 'ADHD',
  basicLearning: '기초학력',
  underachiever: '학습부진',
  dyslexia: '난독증',
};

/** 학생이 해당하는 유형 (ADHD+폭력성은 comboAV 하나로 셈) */
export function studentTraitKeys(s: Student): TraitKey[] {
  const keys: TraitKey[] = [];
  const combo = s.traits.adhd && s.traits.violence;
  if (combo) keys.push('comboAV');
  if (s.traits.specialClass) keys.push('specialClass');
  if (!combo && s.traits.violence) keys.push('violence');
  if (!combo && s.traits.adhd) keys.push('adhd');
  if (s.academicTraits?.basicLearning) keys.push('basicLearning');
  if (s.academicTraits?.underachiever) keys.push('underachiever');
  if (s.academicTraits?.dyslexia) keys.push('dyslexia');
  return keys;
}

export function isAcademicKey(k: TraitKey): boolean {
  return k === 'basicLearning' || k === 'underachiever' || k === 'dyslexia';
}

export function studentBurden(s: Student, w: BurdenWeights = DEFAULT_BURDEN_WEIGHTS): number {
  const traitSum = studentTraitKeys(s).reduce((sum, k) => sum + (w[k] ?? 0), 0);
  const relationCount = s.relations.filter(
    (r) => r.type === 'violence_sep' || r.type === 'conflict_sep'
  ).length;
  return Math.round((traitSum + relationCount * w.relation) * 10) / 10;
}

export function isBalanceTarget(s: Student): boolean {
  return studentTraitKeys(s).length > 0;
}

export interface ClassBalance {
  classNumber: number;
  total: number;
  male: number;
  female: number;
  avgScore: number;
  burden: number;
  counts: Record<TraitKey, number>;
  /** 특이 학생 수 (한 명이 여러 유형이어도 1명) */
  targetStudents: number;
  /** 행동·특수 유형 학생 수 */
  behaviorTotal: number;
  /** 학력 유형 학생 수 */
  academicTotal: number;
  /** 종합 점수 합계 (평균 계산용) */
  scoreSum: number;
}

function emptyCounts(): Record<TraitKey, number> {
  return {
    comboAV: 0,
    specialClass: 0,
    violence: 0,
    adhd: 0,
    basicLearning: 0,
    underachiever: 0,
    dyslexia: 0,
  };
}

export function computeClassBalance(
  students: Student[],
  classCount: number,
  scoreWeights: ScoreWeights,
  bw: BurdenWeights = DEFAULT_BURDEN_WEIGHTS
): ClassBalance[] {
  const list: ClassBalance[] = Array.from({ length: classCount }, (_, i) => ({
    classNumber: i + 1,
    total: 0,
    male: 0,
    female: 0,
    avgScore: 0,
    burden: 0,
    counts: emptyCounts(),
    targetStudents: 0,
    behaviorTotal: 0,
    academicTotal: 0,
    scoreSum: 0,
  }));
  const scoreSums = new Array(classCount).fill(0);
  for (const s of students) {
    const c = s.assignedClassNumber;
    if (!c || c < 1 || c > classCount) continue;
    const b = list[c - 1];
    b.total++;
    if (s.gender === 'M') b.male++;
    else b.female++;
    scoreSums[c - 1] += calculateCompositeScore(s, scoreWeights);
    const keys = studentTraitKeys(s);
    keys.forEach((k) => {
      b.counts[k]++;
    });
    if (keys.length > 0) b.targetStudents++;
    if (keys.some((k) => !isAcademicKey(k))) b.behaviorTotal++;
    if (keys.some(isAcademicKey)) b.academicTotal++;
    b.burden += studentBurden(s, bw);
  }
  list.forEach((b, i) => {
    b.scoreSum = scoreSums[i];
    b.avgScore = b.total ? Math.round((scoreSums[i] / b.total) * 100) / 100 : 0;
    b.burden = Math.round(b.burden * 10) / 10;
  });
  return list;
}

/** 반별 부담 지수 차이 허용 범위 (폭력성 학생 1명분 정도) */
export function burdenTolerance(bw: BurdenWeights = DEFAULT_BURDEN_WEIGHTS): number {
  return Math.max(3, bw.violence);
}

export interface BalanceIssue {
  key: TraitKey | 'burden' | 'academicTotal' | 'size' | 'gender';
  message: string;
  /** 너무 많은 반 번호 목록 */
  overClasses: number[];
}

function spread(values: number[]): number {
  return values.length ? Math.max(...values) - Math.min(...values) : 0;
}

export function findBalanceIssues(
  balances: ClassBalance[],
  labelOf: (n: number) => string,
  bw: BurdenWeights = DEFAULT_BURDEN_WEIGHTS
): BalanceIssue[] {
  const issues: BalanceIssue[] = [];
  if (balances.length < 2) return issues;

  for (const k of TRAIT_KEYS) {
    const vals = balances.map((b) => b.counts[k]);
    const max = Math.max(...vals);
    const over = balances.filter((b) => b.counts[k] === max).map((b) => b.classNumber);
    if (k === 'comboAV' && max > 1) {
      issues.push({
        key: k,
        message: `ADHD+폭력성 학생이 ${over.map(labelOf).join('·')}에 ${max}명 있습니다 (반마다 최대 1명 권장).`,
        overClasses: over,
      });
    } else if (spread(vals) > 1) {
      issues.push({
        key: k,
        message: `${TRAIT_LABELS[k]} 학생이 ${over.map(labelOf).join('·')}에 ${max}명으로 몰렸습니다 (반별 차이 ${spread(vals)}명).`,
        overClasses: over,
      });
    }
  }
  const acad = balances.map((b) => b.academicTotal);
  if (spread(acad) > 1) {
    const max = Math.max(...acad);
    const over = balances.filter((b) => b.academicTotal === max).map((b) => b.classNumber);
    issues.push({
      key: 'academicTotal',
      message: `학력 특이(기초학력·학습부진·난독) 학생이 ${over.map(labelOf).join('·')}에 ${max}명으로 몰렸습니다.`,
      overClasses: over,
    });
  }
  const burdens = balances.map((b) => b.burden);
  const allowed = burdenTolerance(bw);
  if (spread(burdens) > allowed) {
    const max = Math.max(...burdens);
    const over = balances.filter((b) => b.burden === max).map((b) => b.classNumber);
    issues.push({
      key: 'burden',
      message: `지도 부담 지수 차이가 ${spread(burdens).toFixed(1)}점입니다 (${over.map(labelOf).join('·')} ${max.toFixed(1)}점).`,
      overClasses: over,
    });
  }
  const sizes = balances.map((b) => b.total);
  if (spread(sizes) > 1) {
    issues.push({
      key: 'size',
      message: `반별 인원 차이가 ${spread(sizes)}명입니다.`,
      overClasses: balances.filter((b) => b.total === Math.max(...sizes)).map((b) => b.classNumber),
    });
  }
  const males = balances.map((b) => b.male);
  if (spread(males) > 2) {
    issues.push({
      key: 'gender',
      message: `반별 남학생 수 차이가 ${spread(males)}명입니다.`,
      overClasses: balances.filter((b) => b.male === Math.max(...males)).map((b) => b.classNumber),
    });
  }
  return issues;
}

/** 낮을수록 균형이 좋음 */
export function balanceObjective(
  balances: ClassBalance[],
  opts: { specialClassMinHeadcount?: boolean } = {}
): number {
  if (balances.length < 2) return 0;
  let score = 0;
  if (opts.specialClassMinHeadcount) {
    // 특수학급 학생이 있는 반은 가장 적은 인원으로 (전 학급 인원이 같으면 해당 없음)
    const totals = balances.map((b) => b.total);
    if (Math.max(...totals) !== Math.min(...totals)) {
      const floor = Math.floor(totals.reduce((a, b) => a + b, 0) / totals.length);
      balances.forEach((b) => {
        if (b.counts.specialClass > 0 && b.total > floor) score += 3000;
      });
    }
  }
  const traitImportance: Record<TraitKey, number> = {
    comboAV: 6,
    specialClass: 5,
    violence: 4,
    adhd: 3,
    basicLearning: 3,
    underachiever: 2.5,
    dyslexia: 1.5,
  };
  for (const k of TRAIT_KEYS) {
    const vals = balances.map((b) => b.counts[k]);
    const sp = spread(vals);
    if (sp > 1) score += (sp - 1) * (sp - 1) * 100 * traitImportance[k];
    if (k === 'comboAV') {
      vals.forEach((v) => {
        if (v > 1) score += (v - 1) * 800;
      });
    }
    // 같은 차이라도 분산이 작을수록 좋게 (미세 균형)
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    score += vals.reduce((a, v) => a + (v - mean) ** 2, 0) * traitImportance[k] * 2;
  }
  const acad = balances.map((b) => b.academicTotal);
  const acadSp = spread(acad);
  if (acadSp > 1) score += (acadSp - 1) ** 2 * 250;
  const tgt = balances.map((b) => b.targetStudents);
  const tgtSp = spread(tgt);
  if (tgtSp > 1) score += (tgtSp - 1) ** 2 * 300;

  const burdens = balances.map((b) => b.burden);
  const bMean = burdens.reduce((a, b) => a + b, 0) / burdens.length;
  score += burdens.reduce((a, v) => a + (v - bMean) ** 2, 0) * 12;

  const sizes = balances.map((b) => b.total);
  const sizeSp = spread(sizes);
  if (sizeSp > 1) score += (sizeSp - 1) * 2000;
  const males = balances.map((b) => b.male);
  const mSp = spread(males);
  if (mSp > 1) score += (mSp - 1) ** 2 * 80;

  const avgs = balances.map((b) => b.avgScore);
  const aMean = avgs.reduce((a, b) => a + b, 0) / avgs.length;
  score += avgs.reduce((a, v) => a + (v - aMean) ** 2, 0) * 400;
  return score;
}

function objectiveFor(balances: ClassBalance[], ctx: { rules: AssignmentPlanRules }): number {
  return balanceObjective(balances, { specialClassMinHeadcount: ctx.rules.specialClassMinHeadcount });
}

function hardConflictCount(students: Student[], rules: AssignmentPlanRules): number {
  return validateAssignments(students, rules).filter((c) => c.type !== 'same_name').length;
}

export interface BalanceMove {
  studentId: string;
  name: string;
  gender: 'M' | 'F';
  fromClass: number;
  toClass: number;
  swappedWithId?: string;
  swappedWithName?: string;
  reason: string;
}

export interface BalanceProposal {
  id: 'minimal' | 'special_first';
  title: string;
  summary: string;
  students: Student[];
  moves: BalanceMove[];
  before: ClassBalance[];
  after: ClassBalance[];
  issuesBefore: number;
  issuesAfter: number;
  conflictsBefore: number;
  conflictsAfter: number;
}

interface AdvisorContext {
  classCount: number;
  weights: ScoreWeights;
  rules: AssignmentPlanRules;
  bw: BurdenWeights;
  labelOf: (n: number) => string;
}

function withClass(students: Student[], id: string, cls: number): Student[] {
  return students.map((s) => (s.id === id ? { ...s, assignedClassNumber: cls } : s));
}

function swapClasses(students: Student[], aId: string, bId: string): Student[] {
  const a = students.find((s) => s.id === aId)!;
  const b = students.find((s) => s.id === bId)!;
  const ac = a.assignedClassNumber;
  const bc = b.assignedClassNumber;
  return students.map((s) =>
    s.id === aId ? { ...s, assignedClassNumber: bc } : s.id === bId ? { ...s, assignedClassNumber: ac } : s
  );
}

function evaluate(students: Student[], ctx: AdvisorContext) {
  const balances = computeClassBalance(students, ctx.classCount, ctx.weights, ctx.bw);
  return { balances, objective: objectiveFor(balances, ctx), conflicts: hardConflictCount(students, ctx.rules) };
}

function twinSameIds(s: Student): string[] {
  return s.relations
    .filter((r) => r.type === 'twin_same' && r.targetStudentId)
    .map((r) => r.targetStudentId as string);
}

/** 학생 한 명을 위한 맞교환 상대 추천 (균형이 좋아지는 순) */
export function recommendSwapPartners(
  students: Student[],
  studentId: string,
  ctx: AdvisorContext,
  limit = 3
): Array<{ partner: Student; gain: number; afterIssue: string }> {
  const me = students.find((s) => s.id === studentId);
  if (!me || !me.assignedClassNumber || me.transferPlanned) return [];
  const base = evaluate(students, ctx);
  const myScore = calculateCompositeScore(me, ctx.weights);
  const results: Array<{ partner: Student; gain: number; afterIssue: string }> = [];
  for (const other of students) {
    if (
      other.id === me.id ||
      !other.assignedClassNumber ||
      other.assignedClassNumber === me.assignedClassNumber ||
      other.gender !== me.gender ||
      other.transferPlanned
    ) {
      continue;
    }
    if (twinSameIds(me).length || twinSameIds(other).length) continue;
    const diff = Math.abs(calculateCompositeScore(other, ctx.weights) - myScore);
    if (diff > 0.6) continue;
    const next = swapClasses(students, me.id, other.id);
    const ev = evaluate(next, ctx);
    if (ev.conflicts > base.conflicts) continue;
    const gain = base.objective - ev.objective - diff * 20;
    if (gain <= 0) continue;
    results.push({
      partner: other,
      gain,
      afterIssue: `${ctx.labelOf(me.assignedClassNumber)} 부담 ${
        base.balances[me.assignedClassNumber - 1].burden
      }→${ev.balances[me.assignedClassNumber - 1].burden}, ${ctx.labelOf(other.assignedClassNumber)} 부담 ${
        base.balances[other.assignedClassNumber - 1].burden
      }→${ev.balances[other.assignedClassNumber - 1].burden}`,
    });
  }
  return results.sort((a, b) => b.gain - a.gain).slice(0, limit);
}

function addStudentToBalance(
  b: ClassBalance,
  s: Student,
  sign: 1 | -1,
  ctx: AdvisorContext
): void {
  b.total += sign;
  if (s.gender === 'M') b.male += sign;
  else b.female += sign;
  b.scoreSum += sign * calculateCompositeScore(s, ctx.weights);
  const keys = studentTraitKeys(s);
  keys.forEach((k) => {
    b.counts[k] += sign;
  });
  if (keys.length > 0) b.targetStudents += sign;
  if (keys.some((k) => !isAcademicKey(k))) b.behaviorTotal += sign;
  if (keys.some(isAcademicKey)) b.academicTotal += sign;
  b.burden = Math.round((b.burden + sign * studentBurden(s, ctx.bw)) * 10) / 10;
  b.avgScore = b.total ? Math.round((b.scoreSum / b.total) * 100) / 100 : 0;
}

function cloneBalance(b: ClassBalance): ClassBalance {
  return { ...b, counts: { ...b.counts } };
}

/** 두 학생 자리 바꾸기를 반별 집계에만 반영 (빠른 계산용) */
function swapInBalances(
  balances: ClassBalance[],
  a: Student,
  b: Student,
  ctx: AdvisorContext
): ClassBalance[] {
  const ca = a.assignedClassNumber! - 1;
  const cb = b.assignedClassNumber! - 1;
  const next = balances.slice();
  next[ca] = cloneBalance(balances[ca]);
  next[cb] = cloneBalance(balances[cb]);
  addStudentToBalance(next[ca], a, -1, ctx);
  addStudentToBalance(next[ca], b, 1, ctx);
  addStudentToBalance(next[cb], b, -1, ctx);
  addStudentToBalance(next[cb], a, 1, ctx);
  return next;
}

/** 분리·쌍생아 조건에 걸려 있는(양방향) 학생 id */
function relationLinkedIds(students: Student[]): Set<string> {
  const ids = new Set<string>();
  for (const s of students) {
    for (const r of s.relations) {
      ids.add(s.id);
      if (r.targetStudentId) ids.add(r.targetStudentId);
    }
  }
  return ids;
}

/** 균형을 개선하는 동성·비슷한 점수 맞교환을 반복 (언덕 오르기) */
function improveBySwaps(
  start: Student[],
  ctx: AdvisorContext,
  opts: {
    tolerances: number[];
    maxSwaps: number;
    onlyTargets: boolean;
    lockedIds?: Set<string>;
    minGain?: number;
  }
): { students: Student[]; swaps: Array<{ aId: string; bId: string }> } {
  const minGain = opts.minGain ?? 1;
  let current = start;
  let balances = computeClassBalance(current, ctx.classCount, ctx.weights, ctx.bw);
  let objective = objectiveFor(balances, ctx);
  let conflicts = hardConflictCount(current, ctx.rules);
  const linked = relationLinkedIds(start);
  const swaps: Array<{ aId: string; bId: string }> = [];
  const movable = (s: Student) =>
    Boolean(s.assignedClassNumber) &&
    !s.transferPlanned &&
    twinSameIds(s).length === 0 &&
    !opts.lockedIds?.has(s.id);
  const scores = new Map(start.map((s) => [s.id, calculateCompositeScore(s, ctx.weights)]));

  for (const tol of opts.tolerances) {
    while (swaps.length < opts.maxSwaps) {
      let best: { a: Student; b: Student; bal: ClassBalance[]; obj: number } | null = null;
      const pool = current.filter(movable);
      const firsts = opts.onlyTargets ? pool.filter(isBalanceTarget) : pool;
      for (const a of firsts) {
        for (const b of pool) {
          if (a.id === b.id || a.gender !== b.gender) continue;
          if (a.assignedClassNumber === b.assignedClassNumber) continue;
          // 같은 쌍을 두 번 보지 않도록 (전체 탐색일 때)
          if (!opts.onlyTargets && a.id > b.id) continue;
          if (opts.onlyTargets === false && (isBalanceTarget(a) || isBalanceTarget(b))) continue;
          const diff = Math.abs((scores.get(a.id) ?? 0) - (scores.get(b.id) ?? 0));
          if (diff > tol) continue;
          const bal = swapInBalances(balances, a, b, ctx);
          const obj = objectiveFor(bal, ctx) + diff * 15;
          if (obj < objective - minGain && (!best || obj < best.obj)) {
            if (linked.has(a.id) || linked.has(b.id)) {
              const next = swapClasses(current, a.id, b.id);
              if (hardConflictCount(next, ctx.rules) > conflicts) continue;
            }
            best = { a, b, bal, obj };
          }
        }
      }
      if (!best) break;
      current = swapClasses(current, best.a.id, best.b.id);
      balances = best.bal;
      objective = objectiveFor(balances, ctx);
      conflicts = hardConflictCount(current, ctx.rules);
      swaps.push({ aId: best.a.id, bId: best.b.id });
    }
  }
  return { students: current, swaps };
}

function buildMoves(
  before: Student[],
  after: Student[],
  ctx: AdvisorContext,
  swapPairs: Array<{ aId: string; bId: string }>,
  defaultReason: string
): BalanceMove[] {
  const partnerOf = new Map<string, string>();
  swapPairs.forEach(({ aId, bId }) => {
    partnerOf.set(aId, bId);
    partnerOf.set(bId, aId);
  });
  const beforeMap = new Map(before.map((s) => [s.id, s]));
  const moves: BalanceMove[] = [];
  for (const s of after) {
    const prev = beforeMap.get(s.id);
    if (!prev || !prev.assignedClassNumber || !s.assignedClassNumber) continue;
    if (prev.assignedClassNumber === s.assignedClassNumber) continue;
    const partnerId = partnerOf.get(s.id);
    const partner = partnerId ? after.find((x) => x.id === partnerId) : undefined;
    const traits = studentTraitKeys(s).map((k) => TRAIT_LABELS[k]);
    moves.push({
      studentId: s.id,
      name: s.name,
      gender: s.gender,
      fromClass: prev.assignedClassNumber,
      toClass: s.assignedClassNumber,
      swappedWithId: partner?.id,
      swappedWithName: partner?.name,
      reason: traits.length
        ? `${traits.join('·')} 분산`
        : partner
        ? `${partner.name} 학생과 자리 교환 (인원·성비 유지)`
        : defaultReason,
    });
  }
  return moves.sort((a, b) => a.fromClass - b.fromClass || a.name.localeCompare(b.name, 'ko'));
}

function finalize(
  id: BalanceProposal['id'],
  title: string,
  summary: string,
  original: Student[],
  result: Student[],
  moves: BalanceMove[],
  ctx: AdvisorContext
): BalanceProposal {
  const before = computeClassBalance(original, ctx.classCount, ctx.weights, ctx.bw);
  const after = computeClassBalance(result, ctx.classCount, ctx.weights, ctx.bw);
  return {
    id,
    title,
    summary,
    students: result,
    moves,
    before,
    after,
    issuesBefore: findBalanceIssues(before, ctx.labelOf, ctx.bw).length,
    issuesAfter: findBalanceIssues(after, ctx.labelOf, ctx.bw).length,
    conflictsBefore: hardConflictCount(original, ctx.rules),
    conflictsAfter: hardConflictCount(result, ctx.rules),
  };
}

/** 제안 1: 지금 편성을 최대한 유지하고, 동성·비슷한 점수 학생끼리 최소한으로 맞교환 */
export function proposeMinimalSwaps(students: Student[], ctx: AdvisorContext): BalanceProposal {
  const { students: result, swaps } = improveBySwaps(students, ctx, {
    tolerances: [0.3, 0.6],
    maxSwaps: 12,
    onlyTargets: true,
    minGain: 10,
  });
  return finalize(
    'minimal',
    '자동 조정 제안 1 · 순위 존중 + 최소 교환',
    '담임 순위로 정해진 지금 편성을 그대로 두고, 같은 성별에 점수 차이 0.3점(부족하면 0.6점) 이내인 학생끼리만 맞바꿔 특이사항 쏠림을 줄입니다.',
    students,
    result,
    buildMoves(students, result, ctx, swaps, '균형 조정'),
    ctx
  );
}

/** 제안 2: 부담 점수가 큰 학생부터 반마다 고르게 먼저 배치한 뒤 나머지로 인원·성비·점수를 맞춤 */
export function proposeSpecialFirst(students: Student[], ctx: AdvisorContext): BalanceProposal {
  const n = ctx.classCount;
  const byId = new Map(students.map((s) => [s.id, s]));
  const placed = new Map<string, number>();
  const movable = (s: Student) => Boolean(s.assignedClassNumber) && !s.transferPlanned;

  // 쌍생아(동일 반)는 한 묶음으로
  const groupOf = new Map<string, string[]>();
  for (const s of students) {
    const twins = twinSameIds(s).filter((id) => byId.has(id));
    if (twins.length) groupOf.set(s.id, [s.id, ...twins]);
  }

  const targets = students
    .filter((s) => movable(s) && isBalanceTarget(s))
    .sort(
      (a, b) =>
        studentBurden(b, ctx.bw) - studentBurden(a, ctx.bw) ||
        calculateCompositeScore(a, ctx.weights) - calculateCompositeScore(b, ctx.weights)
    );
  const targetIds = new Set(targets.map((s) => s.id));

  // 특이 학생이 아닌 학생은 우선 지금 반에 고정
  for (const s of students) {
    if (!targetIds.has(s.id) && s.assignedClassNumber) placed.set(s.id, s.assignedClassNumber);
  }

  const counts = Array.from({ length: n }, () => emptyCounts());
  const burden = new Array(n).fill(0);
  const size = new Array(n).fill(0);
  const male = new Array(n).fill(0);
  const tally = (s: Student, cls: number) => {
    studentTraitKeys(s).forEach((k) => counts[cls - 1][k]++);
    burden[cls - 1] += studentBurden(s, ctx.bw);
    size[cls - 1]++;
    if (s.gender === 'M') male[cls - 1]++;
  };
  for (const [id, cls] of placed) tally(byId.get(id)!, cls);

  const conflictsWith = (s: Student, cls: number) =>
    s.relations.some((r) => {
      if (!r.targetStudentId) return false;
      const other = placed.get(r.targetStudentId);
      if (other === undefined) return false;
      if (r.type === 'violence_sep' || r.type === 'conflict_sep' || r.type === 'twin_sep') {
        return other === cls;
      }
      return false;
    }) ||
    // 상대 쪽에서 건 분리 조건도 확인
    students.some(
      (o) =>
        placed.get(o.id) === cls &&
        o.relations.some(
          (r) =>
            r.targetStudentId === s.id &&
            (r.type === 'violence_sep' || r.type === 'conflict_sep' || r.type === 'twin_sep')
        )
    );

  for (const s of targets) {
    if (placed.has(s.id)) continue;
    const group = (groupOf.get(s.id) ?? [s.id]).map((id) => byId.get(id)!).filter(Boolean);
    let bestCls = s.assignedClassNumber ?? 1;
    let bestCost = Infinity;
    for (let cls = 1; cls <= n; cls++) {
      if (group.some((g) => conflictsWith(g, cls))) continue;
      let cost = 0;
      for (const g of group) {
        for (const k of studentTraitKeys(g)) cost += counts[cls - 1][k] * 1000;
      }
      cost += burden[cls - 1] * 15 + size[cls - 1] * 4 + (s.gender === 'M' ? male[cls - 1] : size[cls - 1] - male[cls - 1]) * 3;
      if (cls === s.assignedClassNumber) cost -= 2; // 같은 조건이면 원래 반 유지
      if (cost < bestCost) {
        bestCost = cost;
        bestCls = cls;
      }
    }
    for (const g of group) {
      if (placed.has(g.id)) continue;
      placed.set(g.id, bestCls);
      tally(g, bestCls);
    }
  }

  let result = students.map((s) =>
    placed.has(s.id) ? { ...s, assignedClassNumber: placed.get(s.id)! } : s
  );

  // 인원 맞추기: 많은 반 → 적은 반으로 일반 학생 이동 (분리 조건 지키며)
  for (let guard = 0; guard < 60; guard++) {
    const bal = computeClassBalance(result, n, ctx.weights, ctx.bw);
    const sizes = bal.map((b) => b.total);
    if (Math.max(...sizes) - Math.min(...sizes) <= 1) break;
    const big = bal.reduce((a, b) => (b.total > a.total ? b : a));
    const small = bal.reduce((a, b) => (b.total < a.total ? b : a));
    const needGender: 'M' | 'F' = big.male - small.male >= big.female - small.female ? 'M' : 'F';
    const baseConf = hardConflictCount(result, ctx.rules);
    const candidates = result
      .filter(
        (s) =>
          s.assignedClassNumber === big.classNumber &&
          !isBalanceTarget(s) &&
          !s.transferPlanned &&
          twinSameIds(s).length === 0
      )
      .sort((a, b) => {
        const ga = a.gender === needGender ? 0 : 1;
        const gb = b.gender === needGender ? 0 : 1;
        if (ga !== gb) return ga - gb;
        return (
          Math.abs(calculateCompositeScore(a, ctx.weights) - small.avgScore) -
          Math.abs(calculateCompositeScore(b, ctx.weights) - small.avgScore)
        );
      });
    let moved = false;
    for (const c of candidates) {
      const next = withClass(result, c.id, small.classNumber);
      if (hardConflictCount(next, ctx.rules) <= baseConf) {
        result = next;
        moved = true;
        break;
      }
    }
    if (!moved) break;
  }

  // 특수학급 학생이 있는 반은 최소 인원으로: 그 반의 일반 학생을 특수 없는 반으로 이동
  if (ctx.rules.specialClassMinHeadcount) {
    for (let guard = 0; guard < 30; guard++) {
      const bal = computeClassBalance(result, n, ctx.weights, ctx.bw);
      const totals = bal.map((b) => b.total);
      if (Math.max(...totals) === Math.min(...totals)) break;
      const floor = Math.floor(totals.reduce((a, b) => a + b, 0) / n);
      const over = bal.find((b) => b.counts.specialClass > 0 && b.total > floor);
      const under = bal
        .filter((b) => b.counts.specialClass === 0 && b.total <= floor)
        .sort((a, b) => a.total - b.total)[0];
      if (!over || !under) break;
      const baseConf = hardConflictCount(result, ctx.rules);
      const needGender: 'M' | 'F' = over.male > under.male ? 'M' : 'F';
      const cand = result
        .filter(
          (s) =>
            s.assignedClassNumber === over.classNumber &&
            !isBalanceTarget(s) &&
            !s.transferPlanned &&
            twinSameIds(s).length === 0
        )
        .sort((a, b) => (a.gender === needGender ? 0 : 1) - (b.gender === needGender ? 0 : 1));
      let moved = false;
      for (const c of cand) {
        const next = withClass(result, c.id, under.classNumber);
        if (hardConflictCount(next, ctx.rules) <= baseConf) {
          result = next;
          moved = true;
          break;
        }
      }
      if (!moved) break;
    }
  }

  // 특이 학생끼리·특이↔일반 맞교환으로 유형·부담 지수 다듬기
  const targetPolish = improveBySwaps(result, ctx, {
    tolerances: [0.5, 1.0],
    maxSwaps: 15,
    onlyTargets: true,
    minGain: 5,
  });
  result = targetPolish.students;

  // 일반 학생끼리 맞교환으로 성비·평균 점수 다듬기 (특이 학생 배치는 고정)
  const lockedIds = new Set(targets.map((t) => t.id));
  const polished = improveBySwaps(result, ctx, {
    tolerances: [0.4, 0.8],
    maxSwaps: 20,
    onlyTargets: false,
    lockedIds,
  });
  result = polished.students;

  return finalize(
    'special_first',
    '자동 조정 제안 2 · 특이사항 우선 분산',
    '부담 점수가 큰 학생부터 해당 유형이 가장 적은 반에 한 명씩 먼저 배치하고, 나머지 학생으로 인원·성비·평균 점수를 다시 맞춥니다.',
    students,
    result,
    buildMoves(students, result, ctx, [...targetPolish.swaps, ...polished.swaps], '인원·성비 맞춤 이동'),
    ctx
  );
}

/**
 * 담임 평가 화면용: 이 반 학생들의 예정 반 미리보기에서 특이 학생 쏠림 진단
 * previewClassOf: 학생 id → 예정 반 번호
 */
export function diagnoseHomeroomPreview(
  homeroomStudents: Student[],
  previewClassOf: Map<string, number>,
  labelOf: (n: number) => string
): Array<{ classNumber: number; message: string; studentIds: string[] }> {
  const byClass = new Map<number, Student[]>();
  for (const s of homeroomStudents) {
    const c = previewClassOf.get(s.id);
    if (!c) continue;
    if (!byClass.has(c)) byClass.set(c, []);
    byClass.get(c)!.push(s);
  }
  const out: Array<{ classNumber: number; message: string; studentIds: string[] }> = [];
  for (const [c, list] of byClass) {
    const behavior = list.filter((s) => studentTraitKeys(s).some((k) => !isAcademicKey(k)));
    const academic = list.filter((s) => studentTraitKeys(s).some(isAcademicKey));
    if (behavior.length >= 2) {
      out.push({
        classNumber: c,
        message: `${labelOf(c)}에 특수·행동 특이 학생 ${behavior.length}명(${behavior.map((s) => s.name).join(', ')})이 함께 배정될 예정입니다.`,
        studentIds: behavior.map((s) => s.id),
      });
    }
    if (academic.length >= 2) {
      out.push({
        classNumber: c,
        message: `${labelOf(c)}에 학력 특이 학생 ${academic.length}명(${academic.map((s) => s.name).join(', ')})이 함께 배정될 예정입니다.`,
        studentIds: academic.map((s) => s.id),
      });
    }
  }
  return out.sort((a, b) => a.classNumber - b.classNumber);
}

export type { AdvisorContext };
