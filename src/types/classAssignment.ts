export type ViewKey = 'setup' | 'login' | 'eval' | 'grade';

export type Gender = 'M' | 'F';

export type RelationType =
  | 'violence_sep'
  | 'conflict_sep'
  | 'twin_same'
  | 'twin_sep';

export type ConflictType = RelationType | 'same_name';

export interface RelationCondition {
  id: string;
  type: RelationType;
  targetName: string;
  targetStudentId?: string;
}

export interface SpecialTraits {
  specialClass: boolean; // 특수학급
  adhd: boolean;         // ADHD
  violence: boolean;     // 폭력성
}

export interface AcademicTraits {
  basicLearning: boolean; // 기초학력부진
  dyslexia: boolean;      // 난독증
  underachiever: boolean; // 학습부진
}

export interface ScoreAdjustmentMeta {
  originalLearning: number;
  originalBehavior: number;
  originalSocial: number;
  previousScore: number;
  newScore: number;
  fromClassNumber: number;
  toClassNumber: number;
  swappedWithName?: string;
  mode: 'swap_sync' | 'solo_calibrate' | 'balance_auto';
  reason: string;
  adjustedAt: string;
}

export interface Student {
  id: string;
  homeroomId: string;    // 기존 반 ID (e.g., 'class-1')
  number: number;        // 반 내 출석 번호
  name: string;
  gender: Gender;
  learning: number;      // 학습 (1~5)
  behavior: number;      // 생활 (1~5)
  social: number;        // 사회성 (1~5)
  traits: SpecialTraits;
  academicTraits: AcademicTraits;
  transferPlanned: boolean; // 전출이 확실한 전출 예정 학생
  relations: RelationCondition[];
  note: string;
  assignedClassNumber: number | null; // 배정된 새 반 번호 (1..N)
  tieOrder?: number; // 동점자 간 수동 순위 조정 순서 (작을수록 우선)
  scoreAdjustment?: ScoreAdjustmentMeta | null; // 학년 편성 변경에 따른 근거 점수 조정 내역
}

export type ClassSubmissionStatus = 'submitted' | 'in_progress' | 'pending';

export interface HomeroomClass {
  id: string;
  classNumber: number;   // 1, 2, 3, ...
  teacherName: string;
  authCode: string;      // 6-digit numeric string
  status: ClassSubmissionStatus;
  submittedAt?: string;
}

export interface ScoreWeights {
  learning: number;      // default 35 (%)
  behavior: number;      // default 35 (%)
  social: number;        // default 30 (%)
}

export interface AssignmentPlanRules {
  genderOffsetRotation: boolean;        // 1) 남: 자기반 가나다순 시작, 여: +1반 시작
  separateSameName: boolean;            // 2) 동명이인 분리
  respectTwinPreference: boolean;       // 3) 쌍생아 학부모 의견 존중
  balanceAcademicAndBehavior: boolean;  // 4) 학습부진·학력특이·생활지도 균등 배정
  recordAdjustmentNote: boolean;        // 4) 조정 사유 비고란 자동 기록
  koreanClassNames: boolean;            // 5) 임시 학급명 가, 나, 다, 라, 마, 바 순
  transferPlannedAtBottom: boolean;     // 6) 전출 예정 학생 반 표기 후 맨 마지막 기재
  compensateTransferHeadcount: boolean; // 7) 전출 예정자 재적 포함 + 빠질 것 예상해 인원 추가 배정
  specialClassMinHeadcount: boolean;    // 특수학급 포함 반 최소 인원 배정 (전 학급 동일 인원 시 제외)
  planSourceName: string;               // 적용된 계획 출처명
  summaryBullets: string[];             // 파악된 계획 핵심 요약
  customNotes: string;                  // 기타 특이사항
}

export type UserRole = 'admin' | 'teacher';

export type AutoLockMinutes = 5 | 10 | 20;

export interface NeisSchoolInfo {
  schoolCode: string;      // 행정표준코드 (SD_SCHUL_CODE, 7자리)
  eduOfficeCode: string;   // 시도교육청코드 (ATPT_OFCDC_SC_CODE)
  eduOfficeName: string;   // 시도교육청명 (ATPT_OFCDC_SC_NM)
  schoolName: string;      // 학교명 (SCHUL_NM)
  roadAddress: string;     // 도로명주소 (ORG_RDNMA)
}

export interface SchoolConfig {
  schoolName: string;
  schoolCode?: string;         // NEIS 행정표준코드 (SD_SCHUL_CODE) - 타 학교 데이터 격리 키
  eduOfficeCode?: string;      // NEIS 시도교육청코드
  eduOfficeName?: string;      // 시도교육청명
  schoolRoadAddress?: string;  // 도로명주소
  schoolVerified?: boolean;    // NEIS 초등학교 인증 완료 여부
  gradeLabel: string;
  currentClassCount: number; // 현재 학급 수 (기존 반 담임·인증번호 수, 2~12)
  classCount: number;        // 편성예정 학급 수 (가, 나, 다... 목표 학급 수, 2~12)
  mainAdminHomeroomId: string | null; // 메인 관리자(학년부장/편성 총괄) 지정 학급 ID
  autoLockMinutes: AutoLockMinutes;   // 자동 화면 잠금 시간 (5 | 10 | 20분)
  weights: ScoreWeights;
  planRules: AssignmentPlanRules;
  /** 특이사항 지도 부담 점수 (균형 점검·자동 조정 제안용) */
  burdenWeights?: {
    comboAV: number;
    specialClass: number;
    violence: number;
    adhd: number;
    basicLearning: number;
    underachiever: number;
    dyslexia: number;
    relation: number;
  };
}

export interface ConflictAlert {
  id: string;
  severity: 'critical' | 'warning';
  type: ConflictType;
  classNumber: number;
  studentAName: string;
  studentBName: string;
  studentAId: string;
  studentBId: string;
  message: string;
}

export interface RankedStudent {
  student: Student;
  compositeScore: number;
  rank: number;          // 동점자 동일 공동 순위 (예: 1, 2, 2, 4)
  orderIndex: number;    // 1..N 실제 편성 순번 (동점자 수동 순서 반영)
  isTied: boolean;       // 동점 여부
  tieGroupSize: number;  // 같은 점수를 가진 학생 수
  tieGroupIndex: number; // 동점 그룹 내 순번 (0-based)
  tieGroupKey: string;   // 점수 키 (e.g., "3.65")
  tierLabel: string;
  priorityTag: string | null;
}

export interface NewClassStats {
  classNumber: number;
  classLabel: string;            // e.g., '가반', '나반', ...
  students: Student[];
  total: number;                 // 재적 총원 (전출예정 포함)
  effectiveTotal: number;        // 실인원 (전출예정 제외)
  transferPlannedCount: number;  // 전출예정 인원
  maleCount: number;
  femaleCount: number;
  specialNeedsTotal: number;     // 특수·행동 + 학력특이 학생 수 (중복 제외)
  specialClassCount: number;
  adhdCount: number;
  violenceCount: number;
  adhdViolenceCount: number;
  academicSpecialCount: number;  // 기초학력부진·난독증·학습부진 학생 수
  averageScore: number;
  conflictCount: number;
}
