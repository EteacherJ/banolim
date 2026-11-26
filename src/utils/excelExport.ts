import writeXlsxFile, { type Cell, type Row, type Sheet } from 'write-excel-file/browser';
import {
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

function headerCell(value: string): Cell {
  return {
    value,
    fontWeight: 'bold',
    backgroundColor: '#F1F5F9',
    align: 'center',
  };
}

function titleCell(value: string): Cell {
  return {
    value,
    fontWeight: 'bold',
    fontSize: 12,
  };
}

function textCell(value: string): Cell {
  return { value, type: String };
}

function numCell(value: number): Cell {
  return { value, type: Number, align: 'right' };
}

export async function exportAssignmentToExcel(
  config: SchoolConfig,
  homerooms: HomeroomClass[],
  students: Student[],
  classStats: NewClassStats[],
  conflicts: ConflictAlert[]
): Promise<void> {
  const homeroomMap = new Map<string, HomeroomClass>();
  homerooms.forEach((h) => homeroomMap.set(h.id, h));

  const sheets: Sheet<Blob>[] = [];

  // Sheet 1: 반편성 요약
  const summaryRows: Row[] = [
    [titleCell(`${config.schoolName} · ${config.gradeLabel} 최종 반편성 요약 (임시 학급명)`)],
    [
      textCell('출력 일시'),
      textCell(new Date().toLocaleString('ko-KR')),
      textCell('학급 수 (현재→편성예정)'),
      textCell(`현재 ${config.currentClassCount}반 → 편성예정 ${config.classCount}반`),
      textCell('재적 학생 수'),
      textCell(`${students.length}명`),
      textCell('전출 예정'),
      textCell(`${students.filter((s) => s.transferPlanned).length}명`),
      textCell('조건 위반'),
      textCell(`${conflicts.length}건`),
    ],
    [],
    [
      headerCell('임시 학급명'),
      headerCell('재적 총원'),
      headerCell('실인원(전출제외)'),
      headerCell('전출예정'),
      headerCell('남학생'),
      headerCell('여학생'),
      headerCell('평균 종합점수'),
      headerCell('특수학급'),
      headerCell('생활·행동(ADHD/폭력)'),
      headerCell('학력특이사항'),
      headerCell('조건 위반'),
    ],
  ];

  for (const stat of classStats) {
    const behaviorNonSpecial =
      stat.adhdViolenceCount + stat.adhdCount + stat.violenceCount;
    summaryRows.push([
      textCell(stat.classLabel),
      numCell(stat.total),
      numCell(stat.effectiveTotal),
      numCell(stat.transferPlannedCount),
      numCell(stat.maleCount),
      numCell(stat.femaleCount),
      numCell(stat.averageScore),
      numCell(stat.specialClassCount),
      numCell(behaviorNonSpecial),
      numCell(stat.academicSpecialCount),
      numCell(stat.conflictCount),
    ]);
  }

  const totalEffective = classStats.reduce((s, c) => s + c.effectiveTotal, 0);
  const totalTransfer = classStats.reduce((s, c) => s + c.transferPlannedCount, 0);
  const totalBoys = classStats.reduce((s, c) => s + c.maleCount, 0);
  const totalGirls = classStats.reduce((s, c) => s + c.femaleCount, 0);
  const avgAll =
    students.length > 0
      ? Number(
          (
            students.reduce(
              (acc, st) => acc + calculateCompositeScore(st, config.weights),
              0
            ) / students.length
          ).toFixed(2)
        )
      : 0;

  summaryRows.push([
    { value: '합계 / 평균', fontWeight: 'bold' },
    { value: students.length, type: Number, fontWeight: 'bold', align: 'right' },
    { value: totalEffective, type: Number, fontWeight: 'bold', align: 'right' },
    { value: totalTransfer, type: Number, fontWeight: 'bold', align: 'right' },
    { value: totalBoys, type: Number, fontWeight: 'bold', align: 'right' },
    { value: totalGirls, type: Number, fontWeight: 'bold', align: 'right' },
    { value: avgAll, type: Number, fontWeight: 'bold', align: 'right' },
    {
      value: classStats.reduce((s, c) => s + c.specialClassCount, 0),
      type: Number,
      fontWeight: 'bold',
      align: 'right',
    },
    {
      value: classStats.reduce(
        (s, c) => s + c.adhdViolenceCount + c.adhdCount + c.violenceCount,
        0
      ),
      type: Number,
      fontWeight: 'bold',
      align: 'right',
    },
    {
      value: classStats.reduce((s, c) => s + c.academicSpecialCount, 0),
      type: Number,
      fontWeight: 'bold',
      align: 'right',
    },
    { value: conflicts.length, type: Number, fontWeight: 'bold', align: 'right' },
  ]);

  if (conflicts.length > 0) {
    summaryRows.push([], [titleCell('[주의] 미해결 제약조건 목록')]);
    conflicts.forEach((c, idx) => {
      summaryRows.push([
        numCell(idx + 1),
        textCell(CONFLICT_LABELS[c.type]),
        textCell(c.message),
      ]);
    });
  }

  summaryRows.push([], [textCell('스마트 반편성 · © 2026 TigerT. All rights reserved.')]);

  sheets.push({
    sheet: '반편성 요약',
    data: summaryRows,
    columns: [
      { width: 15 },
      { width: 11 },
      { width: 15 },
      { width: 10 },
      { width: 9 },
      { width: 9 },
      { width: 14 },
      { width: 10 },
      { width: 20 },
      { width: 13 },
      { width: 11 },
    ],
  });

  // Sheet 2: 전체 명단 (가, 나, 다 반순 & 각 반 가나다순, 전출예정 맨 마지막)
  const allRows: Row[] = [
    [
      headerCell('임시 학급'),
      headerCell('번호'),
      headerCell('이름'),
      headerCell('성별'),
      headerCell('기존 반'),
      headerCell('기존 담임'),
      headerCell('종합점수'),
      headerCell('학습'),
      headerCell('생활'),
      headerCell('사회성'),
      headerCell('특수·행동'),
      headerCell('학력특이사항'),
      headerCell('전출여부'),
      headerCell('분리·쌍생아 조건'),
      headerCell('비고(조정 사유)'),
    ],
  ];

  for (const stat of classStats) {
    stat.students.forEach((student, idx) => {
      const hr = homeroomMap.get(student.homeroomId);
      const behaviorStr = getBehaviorTraitLabels(student).join(', ') || '-';
      const academicStr = getAcademicTraitLabels(student).join(', ') || '-';
      const relStr =
        student.relations
          .map((r) => `${RELATION_LABELS[r.type]}: ${r.targetName}`)
          .join(' / ') || '-';
      allRows.push([
        textCell(stat.classLabel),
        numCell(idx + 1),
        textCell(student.name),
        textCell(student.gender === 'M' ? '남' : '여'),
        textCell(hr ? `${hr.classNumber}반` : '-'),
        textCell(hr ? hr.teacherName : '-'),
        numCell(calculateCompositeScore(student, config.weights)),
        numCell(student.learning),
        numCell(student.behavior),
        numCell(student.social),
        textCell(behaviorStr),
        textCell(academicStr),
        textCell(
          student.transferPlanned ? `전출예정(기존 ${hr?.classNumber ?? '-'}반)` : '-'
        ),
        textCell(relStr),
        textCell(student.note || ''),
      ]);
    });
  }

  sheets.push({
    sheet: '전체 명단',
    data: allRows,
    columns: [
      { width: 11 },
      { width: 7 },
      { width: 11 },
      { width: 7 },
      { width: 9 },
      { width: 11 },
      { width: 10 },
      { width: 7 },
      { width: 7 },
      { width: 8 },
      { width: 16 },
      { width: 18 },
      { width: 18 },
      { width: 24 },
      { width: 32 },
    ],
  });

  // Individual Sheets: 가반, 나반, 다반, 라반, 마반, 바반...
  for (const stat of classStats) {
    const rows: Row[] = [
      [
        titleCell(
          `${config.schoolName} ${config.gradeLabel} - ${stat.classLabel} 명단 (재적 ${stat.total}명 / 실인원 ${stat.effectiveTotal}명 / 남 ${stat.maleCount} · 여 ${stat.femaleCount} / 평균 ${stat.averageScore})`
        ),
      ],
      [],
      [
        headerCell('번호'),
        headerCell('이름'),
        headerCell('성별'),
        headerCell('기존 반'),
        headerCell('종합점수'),
        headerCell('특수·행동'),
        headerCell('학력특이사항'),
        headerCell('전출여부'),
        headerCell('분리·쌍생아'),
        headerCell('비고(조정 사유)'),
      ],
    ];

    stat.students.forEach((student, idx) => {
      const hr = homeroomMap.get(student.homeroomId);
      rows.push([
        numCell(idx + 1),
        textCell(student.name),
        textCell(student.gender === 'M' ? '남' : '여'),
        textCell(hr ? `${hr.classNumber}반 (${hr.teacherName})` : '-'),
        numCell(calculateCompositeScore(student, config.weights)),
        textCell(getBehaviorTraitLabels(student).join(', ') || '-'),
        textCell(getAcademicTraitLabels(student).join(', ') || '-'),
        textCell(
          student.transferPlanned ? `전출예정(기존 ${hr?.classNumber ?? '-'}반)` : '-'
        ),
        textCell(
          student.relations
            .map((r) => `${RELATION_LABELS[r.type]}: ${r.targetName}`)
            .join(', ') || '-'
        ),
        textCell(student.note || ''),
      ]);
    });

    sheets.push({
      sheet: stat.classLabel,
      data: rows,
      columns: [
        { width: 7 },
        { width: 11 },
        { width: 7 },
        { width: 16 },
        { width: 10 },
        { width: 16 },
        { width: 18 },
        { width: 18 },
        { width: 24 },
        { width: 32 },
      ],
    });
  }

  const dateStamp = new Date().toISOString().slice(0, 10);
  const safeSchool =
    config.schoolName.replace(/[/\\?%*:|"<>]/g, '').trim() || '학교';
  await writeXlsxFile(sheets).toFile(`${safeSchool}_반편성표_${dateStamp}.xlsx`);
}
