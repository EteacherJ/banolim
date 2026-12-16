import type { Student } from '../types/classAssignment';
import { hasAcademicSpecial } from './assignmentEngine';

/**
 * 학생 셀 색상 구분 (담임 순위 표 · 학년 전체 편성 카드 · 엑셀 공통)
 * - 갈등·학폭 분리: 붉은색
 * - 쌍생아 관련(같은 반/다른 반): 파란색
 * - 학력특이사항(기초학력부진·난독증·학습부진): 주황색
 * 여러 가지에 해당하면 위 순서대로 배경색을 정하고, 나머지는 작은 점으로 함께 표시한다.
 */
export type HighlightKind = 'separation' | 'twin' | 'academic';

export const HIGHLIGHT_ORDER: HighlightKind[] = ['separation', 'twin', 'academic'];

export const HIGHLIGHT_STYLES: Record<
  HighlightKind,
  {
    label: string;
    /** 셀 배경·테두리·글자 (Tailwind) */
    cell: string;
    /** 범례·보조 점 */
    dot: string;
    chip: string;
    /** 엑셀 채우기·글자색 */
    excelFill: string;
    excelText: string;
  }
> = {
  separation: {
    label: '갈등·학폭 분리',
    cell: 'bg-red-100 border-red-500 text-red-950 hover:bg-red-200',
    dot: 'bg-red-500',
    chip: 'bg-red-100 text-red-900 border-red-400',
    excelFill: '#FBD5D5',
    excelText: '#7F1D1D',
  },
  twin: {
    label: '쌍생아',
    cell: 'bg-blue-100 border-blue-500 text-blue-950 hover:bg-blue-200',
    dot: 'bg-blue-500',
    chip: 'bg-blue-100 text-blue-900 border-blue-400',
    excelFill: '#D6E4FF',
    excelText: '#1E3A8A',
  },
  academic: {
    label: '학력특이사항',
    cell: 'bg-orange-100 border-orange-500 text-orange-950 hover:bg-orange-200',
    dot: 'bg-orange-500',
    chip: 'bg-orange-100 text-orange-900 border-orange-400',
    excelFill: '#FFE1C2',
    excelText: '#7C2D12',
  },
};

/**
 * 학생별 색상 구분 목록. 관계 조건은 한쪽에만 적혀 있어도 양쪽 학생 모두 표시한다.
 */
export function buildHighlightIndex(students: Student[]): Map<string, HighlightKind[]> {
  const byId = new Map(students.map((s) => [s.id, s]));
  const byName = new Map<string, Student[]>();
  for (const s of students) {
    const key = s.name.trim();
    if (!key) continue;
    if (!byName.has(key)) byName.set(key, []);
    byName.get(key)!.push(s);
  }
  const kinds = new Map<string, Set<HighlightKind>>();
  const add = (id: string, k: HighlightKind) => {
    if (!kinds.has(id)) kinds.set(id, new Set());
    kinds.get(id)!.add(k);
  };

  for (const s of students) {
    if (hasAcademicSpecial(s)) add(s.id, 'academic');
    for (const rel of s.relations ?? []) {
      const k: HighlightKind =
        rel.type === 'twin_same' || rel.type === 'twin_sep' ? 'twin' : 'separation';
      add(s.id, k);
      const target =
        (rel.targetStudentId && byId.get(rel.targetStudentId)) ||
        (byName.get(rel.targetName.trim()) ?? []).find((t) => t.id !== s.id);
      if (target) add(target.id, k);
    }
  }

  const out = new Map<string, HighlightKind[]>();
  kinds.forEach((set, id) => out.set(id, HIGHLIGHT_ORDER.filter((k) => set.has(k))));
  return out;
}
