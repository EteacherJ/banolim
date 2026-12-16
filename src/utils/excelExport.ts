import writeXlsxFile from 'write-excel-file/browser';
import type {
  ConflictAlert,
  HomeroomClass,
  NewClassStats,
  SchoolConfig,
  Student,
} from '../types/classAssignment';
import { buildAssignmentWorkbook } from './excelWorkbook';

export async function exportAssignmentToExcel(
  config: SchoolConfig,
  homerooms: HomeroomClass[],
  students: Student[],
  classStats: NewClassStats[],
  conflicts: ConflictAlert[]
): Promise<void> {
  const wb = buildAssignmentWorkbook(config, homerooms, students, classStats, conflicts);
  await writeXlsxFile(wb.sheets, wb.options).toFile(wb.fileName);
}
