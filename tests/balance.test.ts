import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInitialSeedData } from '../src/data/seedData';
import { runBalancedAssignment, getClassDisplayName } from '../src/utils/assignmentEngine';
import {
  DEFAULT_BURDEN_WEIGHTS,
  computeClassBalance,
  findBalanceIssues,
  proposeMinimalSwaps,
  proposeSpecialFirst,
  recommendSwapPartners,
  TRAIT_KEYS,
  studentBurden,
} from '../src/utils/balanceAdvisor';
import type { Student } from '../src/types/classAssignment';

function setup() {
  const d = createInitialSeedData();
  const classCount = d.config.classCount;
  let students = runBalancedAssignment(d.students, classCount, d.config.weights, d.config.planRules);
  // 쏠림 상황 만들기: 1반(가반)에 배정된 학생 일부에게 특이사항 몰아주기
  let n = 0;
  students = students.map((s) => {
    if (s.assignedClassNumber === 1 && n < 6) {
      n++;
      return {
        ...s,
        traits: { ...s.traits, adhd: n <= 3 },
        academicTraits: { ...s.academicTraits, basicLearning: n > 3, underachiever: n === 6 },
      } as Student;
    }
    return s;
  });
  const ctx = {
    classCount,
    weights: d.config.weights,
    rules: d.config.planRules,
    bw: DEFAULT_BURDEN_WEIGHTS,
    labelOf: (c: number) => getClassDisplayName(c, true),
  };
  return { students, ctx, classCount };
}

test('부담 지수: ADHD+폭력은 5점, 분리 조건은 건당 0.5점', () => {
  const s = createInitialSeedData().students[0];
  const st = { ...s, traits: { adhd: true, violence: true, specialClass: false }, academicTraits: { basicLearning: false, dyslexia: false, underachiever: false }, relations: [{ id: 'r', type: 'conflict_sep' as const, targetName: 'x' }] };
  assert.equal(studentBurden(st), 5.5);
});

test('쏠림 진단이 가반 ADHD·기초학력 몰림을 찾아낸다', () => {
  const { students, ctx, classCount } = setup();
  const issues = findBalanceIssues(computeClassBalance(students, classCount, ctx.weights), ctx.labelOf);
  assert.ok(issues.some((i) => i.message.includes('ADHD') && i.overClasses.includes(1)));
});

test('제안 1: 소수 교환으로 쏠림을 줄이고 조건 충돌을 늘리지 않는다', () => {
  const { students, ctx } = setup();
  const t = Date.now();
  const p = proposeMinimalSwaps(students, ctx);
  const ms = Date.now() - t;
  assert.ok(ms < 4000, `too slow ${ms}ms`);
  assert.ok(p.issuesAfter < p.issuesBefore, `${p.issuesBefore} -> ${p.issuesAfter}`);
  assert.ok(p.conflictsAfter <= p.conflictsBefore);
  assert.ok(p.moves.length > 0 && p.moves.length <= 24);
  // 맞교환이므로 반별 인원·성별 수는 그대로
  p.before.forEach((b, i) => {
    assert.equal(p.after[i].total, b.total);
    assert.equal(p.after[i].male, b.male);
  });
});

test('제안 2: 유형별 반 간 차이 1명 이내, 인원 차 1명 이내', () => {
  const { students, ctx } = setup();
  const t = Date.now();
  const p = proposeSpecialFirst(students, ctx);
  assert.ok(Date.now() - t < 6000);
  for (const k of TRAIT_KEYS) {
    const vals = p.after.map((b) => b.counts[k]);
    assert.ok(Math.max(...vals) - Math.min(...vals) <= 1, `${k}: ${vals}`);
  }
  const sizes = p.after.map((b) => b.total);
  assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1, `sizes ${sizes}`);
  assert.ok(p.conflictsAfter <= p.conflictsBefore);
});

test('교환 상대 추천은 동성이고 균형이 좋아지는 학생만 제안', () => {
  const { students, ctx } = setup();
  const adhd = students.find((s) => s.assignedClassNumber === 1 && s.traits.adhd)!;
  const recs = recommendSwapPartners(students, adhd.id, ctx);
  assert.ok(recs.length > 0);
  recs.forEach((r) => {
    assert.equal(r.partner.gender, adhd.gender);
    assert.notEqual(r.partner.assignedClassNumber, 1);
    assert.ok(r.gain > 0);
  });
});

test('분리 조건이 있는 학생은 제안 후에도 같은 반이 되지 않는다', () => {
  const { students, ctx } = setup();
  const adhd = students.filter((s) => s.assignedClassNumber === 1 && s.traits.adhd);
  const other = students.find((s) => s.assignedClassNumber === 2 && s.gender === adhd[0].gender)!;
  const withRel = students.map((s) =>
    s.id === adhd[0].id
      ? { ...s, relations: [...s.relations, { id: 'sep1', type: 'violence_sep' as const, targetName: other.name, targetStudentId: other.id }] }
      : s
  );
  for (const p of [proposeMinimalSwaps(withRel, ctx), proposeSpecialFirst(withRel, ctx)]) {
    const a = p.students.find((s) => s.id === adhd[0].id)!;
    const b = p.students.find((s) => s.id === other.id)!;
    assert.notEqual(a.assignedClassNumber, b.assignedClassNumber, p.id);
  }
});

test('특수학급 학생이 있는 반은 최소 인원 규칙을 지킨다', () => {
  const { students, ctx } = setup();
  for (const p of [proposeMinimalSwaps(students, ctx), proposeSpecialFirst(students, ctx)]) {
    const totals = p.after.map((b) => b.total);
    if (Math.max(...totals) === Math.min(...totals)) continue;
    const floor = Math.floor(totals.reduce((a, b) => a + b, 0) / totals.length);
    p.after
      .filter((b) => b.counts.specialClass > 0)
      .forEach((b) => assert.ok(b.total <= floor, `${p.id} class ${b.classNumber}: ${b.total} > ${floor}`));
  }
});

test('담임 화면 진단: 같은 예정 반에 특이 학생 2명 이상이면 경고', async () => {
  const { diagnoseHomeroomPreview } = await import('../src/utils/balanceAdvisor');
  const base = createInitialSeedData().students.filter((s) => s.homeroomId === 'class-1').slice(0, 4);
  const st = base.map((s, i) => ({
    ...s,
    traits: { adhd: i < 2, violence: false, specialClass: false },
    academicTraits: { basicLearning: i >= 2, dyslexia: false, underachiever: false },
  }));
  const pred = new Map(st.map((s) => [s.id, 3]));
  const out = diagnoseHomeroomPreview(st, pred, (n) => `${n}반`);
  assert.equal(out.length, 2);
  assert.ok(out[0].message.includes('특수·행동') || out[1].message.includes('특수·행동'));
});
