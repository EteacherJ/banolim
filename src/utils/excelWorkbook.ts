import type { Cell, Feature, Row, Sheet } from 'write-excel-file/browser';
import type {
  ConflictAlert,
  HomeroomClass,
  NewClassStats,
  SchoolConfig,
  Student,
} from '../types/classAssignment';
import {
  calculateCompositeScore,
  CONFLICT_LABELS,
  getAcademicTraitLabels,
  getBehaviorTraitLabels,
  RELATION_LABELS,
} from './assignmentEngine';
import { buildHighlightIndex, HIGHLIGHT_STYLES, type HighlightKind } from './studentHighlight';

/**
 * 반편성 엑셀 통합 문서 만들기 (브라우저·테스트 공용).
 * - 모든 시트: A4 가로, 좁은 여백, 가운데 정렬, 표 테두리와 색상
 * - 반별 시트·요약 시트: 한 페이지에 꽉 차게 (행 높이를 학생 수에 맞춰 키우고 1×1 페이지 맞춤)
 * - 전체 명단: 가로 폭 1페이지, 여러 쪽이면 머리글 줄을 쪽마다 반복
 */

const BORDER = '#64748B';
const HEADER_FILL = '#1E293B';
const ZEBRA_FILL = '#F1F5F9';
const BEHAVIOR_FILL = '#EDE4FF';
const BEHAVIOR_TEXT = '#4C1D95';
const MALE_FILL = '#E0F2FE';
const FEMALE_FILL = '#FFE4EC';

// A4 가로 인쇄 가능 영역(pt): (8.27in − 위아래 여백) × 72, (11.69in − 좌우 여백) × 72
const PRINTABLE_HEIGHT_PT = 530;
const PRINTABLE_WIDTH_PT = 798;

/**
 * 페이지 맞춤(1×1)은 축소만 하므로, 표의 가로·세로 비율을 용지 비율에 맞춰야 한 장을 꽉 채운다.
 * 열 너비(글자 수)를 pt로 어림하고(맑은 고딕 ≈ 글자당 8~9px), 가로가 용지에 맞게 줄어드는 비율만큼
 * 세로로 쓸 수 있는 높이를 늘려 행 높이를 정한다.
 */
function heightBudgetPt(columnWidths: number[]): number {
  const tablePt = columnWidths.reduce((sum, w) => sum + (8.5 * w + 5) * 0.75, 0);
  const scale = Math.min(1, PRINTABLE_WIDTH_PT / tablePt);
  return (PRINTABLE_HEIGHT_PT / scale) * 0.97;
}

type PrintFit = 'page' | 'width';
interface PrintLayout {
  fit: PrintFit;
  /** 쪽마다 반복할 머리글 줄 (1부터) */
  repeatRows?: [number, number];
}

const bordered = (cell: Cell): Cell => ({
  borderColor: BORDER,
  borderStyle: 'thin',
  alignVertical: 'center',
  ...(cell as object),
}) as Cell;

function headerCell(value: string): Cell {
  return bordered({
    value,
    type: String,
    fontWeight: 'bold',
    backgroundColor: HEADER_FILL,
    textColor: '#FFFFFF',
    align: 'center',
    wrap: true,
  });
}

function bodyCell(value: string | number, extra: Partial<Record<string, unknown>> = {}): Cell {
  return bordered({
    value,
    type: typeof value === 'number' ? Number : String,
    align: typeof value === 'number' || value === '-' ? 'center' : 'left',
    wrap: true,
    ...extra,
  } as Cell);
}

function relationTexts(students: Student[]) {
  const byId = new Map(students.map((s) => [s.id, s]));
  const sep = new Map<string, string[]>();
  const twin = new Map<string, string[]>();
  const push = (m: Map<string, string[]>, id: string, text: string) => {
    if (!m.has(id)) m.set(id, []);
    const list = m.get(id)!;
    if (!list.includes(text)) list.push(text);
  };
  for (const s of students) {
    for (const r of s.relations ?? []) {
      const isTwin = r.type === 'twin_same' || r.type === 'twin_sep';
      const m = isTwin ? twin : sep;
      const label = RELATION_LABELS[r.type];
      push(m, s.id, `${label}: ${r.targetName}`);
      const target =
        (r.targetStudentId && byId.get(r.targetStudentId)) ||
        students.find((t) => t.id !== s.id && t.name.trim() === r.targetName.trim());
      if (target) push(m, target.id, `${label}: ${s.name}`);
    }
  }
  return { sep, twin };
}

function kindFill(kind: HighlightKind) {
  return { backgroundColor: HIGHLIGHT_STYLES[kind].excelFill, textColor: HIGHLIGHT_STYLES[kind].excelText };
}

function legendRows(span: number): Row[] {
  const items: Array<{ label: string; style: Record<string, unknown> }> = [
    { label: '색상 안내', style: { fontWeight: 'bold' } },
    { label: HIGHLIGHT_STYLES.academic.label, style: kindFill('academic') },
    { label: HIGHLIGHT_STYLES.separation.label, style: kindFill('separation') },
    { label: HIGHLIGHT_STYLES.twin.label, style: kindFill('twin') },
    { label: '특수·행동', style: { backgroundColor: BEHAVIOR_FILL, textColor: BEHAVIOR_TEXT } },
  ];
  const each = Math.max(1, Math.floor(span / items.length));
  const row: Row = [];
  items.forEach((it, i) => {
    const width = i === items.length - 1 ? span - each * (items.length - 1) : each;
    row.push({
      ...(bodyCell(it.label, { ...it.style, align: 'center', fontWeight: 'bold', wrap: false }) as object),
      columnSpan: width,
    } as Cell);
    for (let k = 1; k < width; k++) row.push(null);
  });
  const note: Row = [
    {
      value:
        '이름 칸은 위 색상 중 가장 중요한 한 가지(분리 → 쌍생아 → 학력) 색으로 칠했어요.  ·  초등 반올림 · TigerT. All rights reserved.',
      type: String,
      columnSpan: span,
      fontSize: 9,
      textColor: '#475569',
      alignVertical: 'center',
    } as Cell,
  ];
  for (let k = 1; k < span; k++) note.push(null);
  return [row, note];
}

function titleRow(text: string, span: number, height: number, fontSize: number): Row {
  const row: Row = [
    {
      value: text,
      type: String,
      fontWeight: 'bold',
      fontSize,
      align: 'center',
      alignVertical: 'center',
      columnSpan: span,
      height,
    } as Cell,
  ];
  for (let i = 1; i < span; i++) row.push(null);
  return row;
}

function withHeight(row: Row, height: number): Row {
  const first = row[0];
  if (first && typeof first === 'object') {
    row[0] = { ...(first as object), height } as Cell;
  }
  return row;
}

/** 인쇄 설정(가로·페이지 맞춤·여백·반복 머리글)을 넣는 write-excel-file 확장 */
function printSetupFeature(layouts: Map<string, PrintLayout>, sheetNames: string[]): Feature<any> {
  return {
    files: {
      transform: {
        'xl/worksheets/sheet{id}.xml': {
          transform: (xml: string, sheetOptions: { sheet?: string }) => {
            const layout = layouts.get(sheetOptions.sheet ?? '');
            if (!layout) return xml;
            const fitH = layout.fit === 'page' ? 1 : 0;
            // <sheetPr>는 worksheet의 첫 자식이어야 한다
            if (!/<sheetPr[\s>/]/.test(xml)) {
              xml = xml.replace(/(<worksheet[^>]*>)/, '$1<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>');
            }
            const margins =
              '<printOptions horizontalCentered="1"/>' +
              '<pageMargins left="0.3" right="0.3" top="0.4" bottom="0.4" header="0.2" footer="0.2"/>';
            xml = xml.replace(/<printOptions[^>]*\/>/, '');
            if (/<pageMargins[^>]*\/>/.test(xml)) {
              xml = xml.replace(/<pageMargins[^>]*\/>/, margins);
            }
            const setup = `<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="${fitH}"/>`;
            if (/<pageSetup[^>]*\/>/.test(xml)) {
              xml = xml.replace(/<pageSetup[^>]*\/>/, setup);
            }
            return xml;
          },
        },
        'xl/workbook.xml': {
          transform: (xml: string) => {
            const names: string[] = [];
            sheetNames.forEach((name, idx) => {
              const l = layouts.get(name);
              if (!l?.repeatRows) return;
              const safe = name.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/'/g, "''");
              names.push(
                `<definedName name="_xlnm.Print_Titles" localSheetId="${idx}">'${safe}'!$${l.repeatRows[0]}:$${l.repeatRows[1]}</definedName>`
              );
            });
            if (names.length === 0) return xml;
            const inner = names.join('');
            if (/<definedNames\s*\/>/.test(xml)) return xml.replace(/<definedNames\s*\/>/, `<definedNames>${inner}</definedNames>`);
            if (/<definedNames>/.test(xml)) return xml.replace(/<\/definedNames>/, `${inner}</definedNames>`);
            if (/<calcPr/.test(xml)) return xml.replace(/<calcPr/, `<definedNames>${inner}</definedNames><calcPr`);
            return xml.replace(/<\/workbook>/, `<definedNames>${inner}</definedNames></workbook>`);
          },
        },
      },
    },
  } as unknown as Feature<any>;
}

export interface AssignmentWorkbook {
  sheets: Sheet<any>[];
  options: { fontFamily: string; fontSize: number; features: Feature<any>[] };
  fileName: string;
}

export function buildAssignmentWorkbook(
  config: SchoolConfig,
  homerooms: HomeroomClass[],
  students: Student[],
  classStats: NewClassStats[],
  conflicts: ConflictAlert[],
  now: Date = new Date()
): AssignmentWorkbook {
  const homeroomMap = new Map(homerooms.map((h) => [h.id, h]));
  const highlight = buildHighlightIndex(students);
  const rel = relationTexts(students);
  const layouts = new Map<string, PrintLayout>();
  const sheets: Sheet<any>[] = [];
  const printedAt = now.toLocaleString('ko-KR');

  /** 학생 한 줄 (반별 시트·전체 명단 공통 색상 규칙) */
  const studentCells = (student: Student, zebra: boolean) => {
    const kinds = highlight.get(student.id) ?? [];
    const base = zebra ? { backgroundColor: ZEBRA_FILL } : {};
    const behavior = getBehaviorTraitLabels(student).join(', ');
    const academic = getAcademicTraitLabels(student).join(', ');
    const sepText = (rel.sep.get(student.id) ?? []).join('\n');
    const twinText = (rel.twin.get(student.id) ?? []).join('\n');
    const hr = homeroomMap.get(student.homeroomId);
    return {
      name: bodyCell(student.name, {
        ...(kinds[0] ? kindFill(kinds[0]) : base),
        fontWeight: 'bold',
        align: 'center',
      }),
      gender: bodyCell(student.gender === 'M' ? '남' : '여', {
        backgroundColor: student.gender === 'M' ? MALE_FILL : FEMALE_FILL,
        align: 'center',
      }),
      origin: bodyCell(hr ? `${hr.classNumber}반${hr.teacherName ? ` (${hr.teacherName})` : ''}` : '-', {
        ...base,
        align: 'center',
      }),
      originShort: bodyCell(hr ? `${hr.classNumber}반` : '-', { ...base, align: 'center' }),
      teacher: bodyCell(hr?.teacherName || '-', { ...base, align: 'center' }),
      score: bodyCell(Number(calculateCompositeScore(student, config.weights).toFixed(2)), base),
      behavior: bodyCell(behavior || '-', behavior ? { backgroundColor: BEHAVIOR_FILL, textColor: BEHAVIOR_TEXT, fontWeight: 'bold' } : base),
      academic: bodyCell(academic || '-', academic ? { ...kindFill('academic'), fontWeight: 'bold' } : base),
      sep: bodyCell(sepText || '-', sepText || kinds.includes('separation') ? { ...kindFill('separation'), fontWeight: 'bold' } : base),
      twin: bodyCell(twinText || '-', twinText || kinds.includes('twin') ? { ...kindFill('twin'), fontWeight: 'bold' } : base),
      transfer: bodyCell(
        student.transferPlanned ? `전출예정(기존 ${hr?.classNumber ?? '-'}반)` : '-',
        student.transferPlanned ? { backgroundColor: '#E2E8F0', fontWeight: 'bold', align: 'center' } : { ...base, align: 'center' }
      ),
      note: bodyCell(student.note || '', { ...base, fontSize: 10 }),
      learning: bodyCell(student.learning, base),
      behaviorScore: bodyCell(student.behavior, base),
      social: bodyCell(student.social, base),
    };
  };

  // ── 시트 1: 반편성 요약 ─────────────────────────────────────────────
  const SUMMARY_COLUMNS = [14, 12, 13, 11, 11, 11, 12, 11, 16, 15, 11];
  {
    const span = 11;
    const rows: Row[] = [
      titleRow(`${config.schoolName} ${config.gradeLabel} 최종 반편성 요약 (임시 학급명)`, span, 34, 18),
      titleRow(
        `출력 ${printedAt} · 현재 ${config.currentClassCount}반 → 편성예정 ${config.classCount}반 · 재적 ${students.length}명 · 전출예정 ${students.filter((s) => s.transferPlanned).length}명 · 조건 위반 ${conflicts.length}건`,
        span,
        22,
        11
      ),
      withHeight(
        [
          '임시 학급명',
          '재적 총원',
          '실인원\n(전출제외)',
          '전출예정',
          '남학생',
          '여학생',
          '평균\n종합점수',
          '특수학급',
          '생활·행동\n(ADHD/폭력)',
          '학력특이사항',
          '조건 위반',
        ].map(headerCell),
        34
      ),
    ];
    const n = classStats.length + 1;
    const fixed = 34 + 22 + 34 + 24 + 18 + (conflicts.length > 0 ? 24 + Math.min(conflicts.length, 12) * 20 : 0);
    const rowH = Math.max(22, Math.min(48, Math.floor((heightBudgetPt(SUMMARY_COLUMNS) - fixed) / n)));
    classStats.forEach((stat, i) => {
      const z = i % 2 === 1 ? { backgroundColor: ZEBRA_FILL } : {};
      const behaviorCount = stat.adhdViolenceCount + stat.adhdCount + stat.violenceCount;
      rows.push(
        withHeight(
          [
            bodyCell(stat.classLabel, { ...z, fontWeight: 'bold', align: 'center' }),
            bodyCell(stat.total, z),
            bodyCell(stat.effectiveTotal, z),
            bodyCell(stat.transferPlannedCount, z),
            bodyCell(stat.maleCount, { backgroundColor: MALE_FILL, fontWeight: 'bold' }),
            bodyCell(stat.femaleCount, { backgroundColor: FEMALE_FILL, fontWeight: 'bold' }),
            bodyCell(stat.averageScore, z),
            bodyCell(stat.specialClassCount, stat.specialClassCount ? { backgroundColor: BEHAVIOR_FILL } : z),
            bodyCell(behaviorCount, behaviorCount ? { backgroundColor: BEHAVIOR_FILL } : z),
            bodyCell(stat.academicSpecialCount, stat.academicSpecialCount ? kindFill('academic') : z),
            bodyCell(stat.conflictCount, stat.conflictCount ? kindFill('separation') : z),
          ],
          rowH
        )
      );
    });
    const sum = (f: (c: NewClassStats) => number) => classStats.reduce((a, c) => a + f(c), 0);
    const avgAll =
      students.length > 0
        ? Number((students.reduce((a, st) => a + calculateCompositeScore(st, config.weights), 0) / students.length).toFixed(2))
        : 0;
    const totalStyle = { fontWeight: 'bold', backgroundColor: '#CBD5E1' };
    rows.push(
      withHeight(
        [
          bodyCell('합계 / 평균', { ...totalStyle, align: 'center' }),
          bodyCell(students.length, totalStyle),
          bodyCell(sum((c) => c.effectiveTotal), totalStyle),
          bodyCell(sum((c) => c.transferPlannedCount), totalStyle),
          bodyCell(sum((c) => c.maleCount), totalStyle),
          bodyCell(sum((c) => c.femaleCount), totalStyle),
          bodyCell(avgAll, totalStyle),
          bodyCell(sum((c) => c.specialClassCount), totalStyle),
          bodyCell(sum((c) => c.adhdViolenceCount + c.adhdCount + c.violenceCount), totalStyle),
          bodyCell(sum((c) => c.academicSpecialCount), totalStyle),
          bodyCell(conflicts.length, totalStyle),
        ],
        rowH
      )
    );
    if (conflicts.length > 0) {
      rows.push(titleRow('[주의] 미해결 제약조건', span, 24, 12));
      conflicts.forEach((c, idx) => {
        const row: Row = [
          bodyCell(idx + 1, kindFill('separation')),
          bodyCell(CONFLICT_LABELS[c.type], { ...kindFill('separation'), fontWeight: 'bold' }),
          { ...bodyCell(c.message), columnSpan: span - 2, height: 20 } as Cell,
        ];
        for (let i = 3; i < span; i++) row.push(null);
        rows.push(row);
      });
    }
    const [lg1, lg2] = legendRows(span);
    rows.push(withHeight(lg1, 24), withHeight(lg2, 18));
    sheets.push({
      sheet: '반편성 요약',
      orientation: 'landscape',
      data: rows,
      columns: SUMMARY_COLUMNS.map((width) => ({ width })),
    });
    layouts.set('반편성 요약', { fit: 'page' });
  }

  // ── 시트 2: 전체 명단 ────────────────────────────────────────────────
  {
    const rows: Row[] = [
      withHeight(
        [
          '임시 학급',
          '번호',
          '이름',
          '성별',
          '기존 반',
          '기존 담임',
          '종합점수',
          '학습',
          '생활',
          '사회성',
          '특수·행동',
          '학력특이사항',
          '갈등·학폭 분리',
          '쌍생아',
          '전출여부',
          '비고(조정 사유)',
        ].map(headerCell),
        28
      ),
    ];
    let z = false;
    for (const stat of classStats) {
      stat.students.forEach((student, idx) => {
        const c = studentCells(student, z);
        const base = z ? { backgroundColor: ZEBRA_FILL } : {};
        rows.push(
          withHeight(
            [
              bodyCell(stat.classLabel, { ...base, fontWeight: 'bold', align: 'center' }),
              bodyCell(idx + 1, base),
              c.name,
              c.gender,
              c.originShort,
              c.teacher,
              c.score,
              c.learning,
              c.behaviorScore,
              c.social,
              c.behavior,
              c.academic,
              c.sep,
              c.twin,
              c.transfer,
              c.note,
            ],
            Math.max(
              20,
              Math.max((rel.sep.get(student.id) ?? []).length, (rel.twin.get(student.id) ?? []).length) * 15
            )
          )
        );
      });
      z = !z; // 반이 바뀔 때마다 줄무늬를 바꿔 반 구분
    }
    const [lg1, lg2] = legendRows(16);
    rows.push(withHeight(lg1, 22), withHeight(lg2, 18));
    sheets.push({
      sheet: '전체 명단',
      orientation: 'landscape',
      data: rows,
      columns: [9, 6, 11, 6, 8, 10, 9, 6, 6, 7, 14, 15, 20, 17, 15, 28].map((width) => ({ width })),
      stickyRowsCount: 1,
    });
    layouts.set('전체 명단', { fit: 'width', repeatRows: [1, 1] });
  }

  // ── 반별 시트 (가반, 나반 …): 한 페이지 꽉 차게 ─────────────────────
  const CLASS_COLUMNS = [6, 13, 6, 15, 9, 15, 16, 21, 17, 14, 26];
  for (const stat of classStats) {
    const span = 11;
    const n = Math.max(stat.students.length, 1);
    const fixed = 34 + 24 + 30 + 26 + 18;
    const rowH = Math.max(18, Math.min(40, Math.floor((heightBudgetPt(CLASS_COLUMNS) - fixed) / n)));
    const fontSize = rowH >= 26 ? 13 : 12;
    const rows: Row[] = [
      titleRow(`${config.schoolName} ${config.gradeLabel}  ${stat.classLabel} 명단`, span, 34, 20),
      titleRow(
        `재적 ${stat.total}명 · 실인원 ${stat.effectiveTotal}명 · 남 ${stat.maleCount}명 · 여 ${stat.femaleCount}명 · 평균 ${stat.averageScore}점 · 특수·행동 ${
          stat.specialClassCount + stat.adhdViolenceCount + stat.adhdCount + stat.violenceCount
        }명 · 학력특이 ${stat.academicSpecialCount}명 · 출력 ${printedAt}`,
        span,
        24,
        11
      ),
      withHeight(
        ['번호', '이름', '성별', '기존 반 (담임)', '종합점수', '특수·행동', '학력특이사항', '갈등·학폭 분리', '쌍생아', '전출여부', '비고(조정 사유)'].map(headerCell),
        30
      ),
    ];
    stat.students.forEach((student, idx) => {
      const zebra = idx % 2 === 1;
      const c = studentCells(student, zebra);
      const base = zebra ? { backgroundColor: ZEBRA_FILL } : {};
      const row: Row = [
        bodyCell(idx + 1, base),
        c.name,
        c.gender,
        c.origin,
        c.score,
        c.behavior,
        c.academic,
        c.sep,
        c.twin,
        c.transfer,
        c.note,
      ].map((cell, i) => (i < 10 ? ({ ...(cell as object), fontSize } as Cell) : cell));
      const lines = Math.max(
        (rel.sep.get(student.id) ?? []).length,
        (rel.twin.get(student.id) ?? []).length,
        1
      );
      rows.push(withHeight(row, Math.max(rowH, lines * (fontSize + 4))));
    });
    const [lg1, lg2] = legendRows(span);
    rows.push(withHeight(lg1, 26), withHeight(lg2, 18));
    sheets.push({
      sheet: stat.classLabel,
      orientation: 'landscape',
      data: rows,
      columns: CLASS_COLUMNS.map((width) => ({ width })),
    });
    layouts.set(stat.classLabel, { fit: 'page' });
  }

  const sheetNames = sheets.map((s) => s.sheet ?? '');
  const dateStamp = now.toISOString().slice(0, 10);
  const safeSchool = config.schoolName.replace(/[/\\?%*:|"<>]/g, '').trim() || '학교';
  return {
    sheets,
    options: {
      fontFamily: 'Malgun Gothic',
      fontSize: 11,
      features: [printSetupFeature(layouts, sheetNames)],
    },
    fileName: `${safeSchool}_반편성표_${dateStamp}.xlsx`,
  };
}
