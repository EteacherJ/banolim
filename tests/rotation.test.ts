import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInitialSeedData } from '../src/data/seedData';
import {
  computeHomeroomRotationPreview,
  planHomeroomRotation,
  runBalancedAssignment,
} from '../src/utils/assignmentEngine';
import type { Student } from '../src/types/classAssignment';

function seed() {
  const d = createInitialSeedData();
  return { d, students: d.students.map((s) => ({ ...s, relations: [], scoreAdjustment: null })) as Student[] };
}

/** 같은 반 안에서 같은 성별 1등과 꼴등을 쌍생아(같은 반)로 묶는다 */
function addTwins(students: Student[], d: ReturnType<typeof seed>['d'], mixedGender: boolean) {
  const hr = students.filter((s) => s.homeroomId === 'class-1');
  const plan = planHomeroomRotation(hr, 1, d.config.classCount, d.config.weights, d.config.planRules);
  const a = plan.rankedBoys[0].student;
  const b = mixedGender
    ? plan.rankedGirls[plan.rankedGirls.length - 1].student
    : plan.rankedBoys[plan.rankedBoys.length - 1].student;
  return students.map((s) => {
    if (s.id === a.id) return { ...s, relations: [{ id: 'r1', type: 'twin_same' as const, targetName: b.name, targetStudentId: b.id }] };
    if (s.id === b.id) return { ...s, relations: [{ id: 'r2', type: 'twin_same' as const, targetName: a.name, targetStudentId: a.id }] };
    return s;
  });
}

for (const mixed of [false, true]) {
  test(`쌍생아(같은 반)는 담임 순위 화면에서 같은 반으로 고정된다 (${mixed ? '남녀' : '같은 성별'})`, () => {
    const { d, students } = seed();
    const withTwins = addTwins(students, d, mixed);
    const hr = withTwins.filter((s) => s.homeroomId === 'class-1');
    const plan = planHomeroomRotation(hr, 1, d.config.classCount, d.config.weights, d.config.planRules);
    const twins = hr.filter((s) => s.relations.length > 0);
    assert.equal(twins.length, 2);
    assert.equal(plan.classById.get(twins[0].id), plan.classById.get(twins[1].id));
    assert.equal(plan.twinPinnedIds.size, 1);

    // 반별 인원 분포는 쌍생아 고정 전 S자 배치와 같아야 한다 (같은 성별일 때)
    if (!mixed) {
      const base = planHomeroomRotation(students.filter((s) => s.homeroomId === 'class-1'), 1, d.config.classCount, d.config.weights, d.config.planRules);
      const count = (m: Map<string, number>) => {
        const c = new Map<number, number>();
        m.forEach((v) => c.set(v, (c.get(v) ?? 0) + 1));
        return [...c.entries()].sort((x, y) => x[0] - y[0]);
      };
      assert.deepEqual(count(plan.classById), count(base.classById));
    }

    // 미리보기 표와 학년 엔진이 쌍생아를 같은 반에 둔다
    const preview = computeHomeroomRotationPreview(hr, 1, d.config.classCount, d.config.weights, d.config.planRules);
    assert.equal(
      preview.predictedClassByStudentId.get(twins[0].id),
      preview.predictedClassByStudentId.get(twins[1].id)
    );
    const graded = runBalancedAssignment(withTwins, d.config.classCount, d.config.weights, d.config.planRules);
    const g = (id: string) => graded.find((s) => s.id === id)!.assignedClassNumber;
    assert.equal(g(twins[0].id), g(twins[1].id));
    assert.equal(g(twins[0].id), preview.predictedClassByStudentId.get(twins[0].id));
  });
}

test('관리자 화면은 학년 편성 결과(조건·균형 보정 포함)를 담임 순위 표에 그대로 보여 준다', () => {
  const { d, students } = seed();
  const graded = runBalancedAssignment(students, d.config.classCount, d.config.weights, d.config.planRules);
  for (let h = 1; h <= d.config.currentClassCount; h++) {
    const hr = graded.filter((s) => s.homeroomId === `class-${h}`);
    const preview = computeHomeroomRotationPreview(hr, h, d.config.classCount, d.config.weights, d.config.planRules, {
      useGradeAssignment: true,
    });
    for (const s of hr) {
      assert.equal(preview.predictedClassByStudentId.get(s.id), s.assignedClassNumber, s.name);
    }
    // 표 안에 모든 학생이 정확히 한 번씩, 맞는 열에 들어간다
    const cells = [...preview.boysTable.rows.flat(), ...preview.girlsTable.rows.flat()].filter(Boolean);
    assert.equal(cells.length, hr.length);
    for (const table of [preview.boysTable, preview.girlsTable]) {
      table.rows.forEach((row) =>
        row.forEach((cell, col) => {
          if (cell) assert.equal(cell.classNumber, col + 1);
        })
      );
    }
  }
});
