import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import writeXlsxFile from 'write-excel-file/node';
import { createInitialSeedData } from '../src/data/seedData';
import {
  computeNewClassStats,
  runBalancedAssignment,
  validateAssignments,
} from '../src/utils/assignmentEngine';
import { buildAssignmentWorkbook } from '../src/utils/excelWorkbook';

test('엑셀: 모든 시트가 A4 가로, 반별·요약 시트는 1페이지 맞춤, 전체 명단은 머리글 반복', async () => {
  const d = createInitialSeedData();
  let st = runBalancedAssignment(d.students, d.config.classCount, d.config.weights, d.config.planRules);
  st = st.map((s, i) =>
    i === 0
      ? { ...s, relations: [{ id: 'x', type: 'conflict_sep' as const, targetName: st[5].name, targetStudentId: st[5].id }] }
      : s
  );
  const conflicts = validateAssignments(st, d.config.planRules);
  const stats = computeNewClassStats(st, d.config.classCount, d.config.weights, conflicts, d.config.planRules);
  const wb = buildAssignmentWorkbook(d.config, d.homerooms, st, stats, conflicts);
  assert.equal(wb.sheets.length, 2 + stats.length);

  const dir = mkdtempSync(join(tmpdir(), 'xl-'));
  const file = join(dir, 'out.xlsx');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await writeXlsxFile(wb.sheets as any, wb.options as any).toFile(file);
  execFileSync('unzip', ['-q', file, '-d', join(dir, 'x')]);
  for (let i = 1; i <= wb.sheets.length; i++) {
    const xml = readFileSync(join(dir, 'x', 'xl', 'worksheets', `sheet${i}.xml`), 'utf8');
    assert.match(xml, /<worksheet[^>]*><sheetPr><pageSetUpPr fitToPage="1"\/><\/sheetPr>/);
    assert.match(xml, /orientation="landscape"/);
    assert.match(xml, /fitToWidth="1"/);
    assert.match(xml, i === 2 ? /fitToHeight="0"/ : /fitToHeight="1"/);
    assert.match(xml, /<printOptions horizontalCentered="1"\/><pageMargins /);
  }
  const workbook = readFileSync(join(dir, 'x', 'xl', 'workbook.xml'), 'utf8');
  assert.match(workbook, /_xlnm\.Print_Titles" localSheetId="1">'전체 명단'!\$1:\$1/);
  const styles = readFileSync(join(dir, 'x', 'xl', 'styles.xml'), 'utf8');
  // 분리(빨강)·학력(주황) 색 채우기가 들어 있다
  assert.match(styles, /FFFBD5D5/i);
  assert.match(styles, /FFFFE1C2/i);
});
