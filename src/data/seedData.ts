import { HomeroomClass, SchoolConfig, Student } from '../types/classAssignment';
import {
  DEFAULT_PLAN_RULES,
  generateAuthCode,
  runBalancedAssignment,
} from '../utils/assignmentEngine';

export const DEFAULT_SCHOOL_CONFIG: SchoolConfig = {
  schoolName: '샘플초등학교',
  schoolCode: '',
  eduOfficeCode: '',
  eduOfficeName: '',
  schoolRoadAddress: '',
  schoolVerified: false,
  gradeLabel: '3학년 (진급 반편성)',
  currentClassCount: 6,
  classCount: 6,
  mainAdminHomeroomId: 'class-1',
  autoLockMinutes: 10,
  weights: {
    learning: 35,
    behavior: 35,
    social: 30,
  },
  planRules: {
    ...DEFAULT_PLAN_RULES,
    summaryBullets: [...DEFAULT_PLAN_RULES.summaryBullets],
  },
};

export const DEFAULT_HOMEROOMS: HomeroomClass[] = [
  {
    id: 'class-1',
    classNumber: 1,
    teacherName: '김하늘',
    authCode: '482910',
    status: 'submitted',
    submittedAt: '2026-11-23 14:10',
  },
  {
    id: 'class-2',
    classNumber: 2,
    teacherName: '이바다',
    authCode: '739104',
    status: 'submitted',
    submittedAt: '2026-11-23 14:25',
  },
  {
    id: 'class-3',
    classNumber: 3,
    teacherName: '박구름',
    authCode: '195827',
    status: 'submitted',
    submittedAt: '2026-11-23 15:02',
  },
  {
    id: 'class-4',
    classNumber: 4,
    teacherName: '최노을',
    authCode: '604218',
    status: 'submitted',
    submittedAt: '2026-11-23 15:18',
  },
  {
    id: 'class-5',
    classNumber: 5,
    teacherName: '정햇살',
    authCode: '851392',
    status: 'in_progress',
  },
  {
    id: 'class-6',
    classNumber: 6,
    teacherName: '한별',
    authCode: '317649',
    status: 'submitted',
    submittedAt: '2026-11-23 15:40',
  },
];

interface SeedStudentSpec {
  homeroomIndex: number; // 1..6
  name: string;
  gender: 'M' | 'F';
  learning: number;
  behavior: number;
  social: number;
  specialClass?: boolean;
  adhd?: boolean;
  violence?: boolean;
  basicLearning?: boolean;
  dyslexia?: boolean;
  underachiever?: boolean;
  transferPlanned?: boolean;
  note?: string;
  relations?: Array<{
    type: 'violence_sep' | 'conflict_sep' | 'twin_same' | 'twin_sep';
    targetName: string;
  }>;
}

const FEATURED_STUDENTS: SeedStudentSpec[] = [
  // 1반 featured
  {
    homeroomIndex: 1,
    name: '김도윤',
    gender: 'M',
    learning: 2,
    behavior: 2,
    social: 2,
    adhd: true,
    violence: true,
    underachiever: true,
    note: '감정 조절 지도 필요, 학폭위 조치 반영',
    relations: [{ type: 'violence_sep', targetName: '박서준' }],
  },
  {
    homeroomIndex: 1,
    name: '최서연',
    gender: 'F',
    learning: 5,
    behavior: 5,
    social: 4,
    note: '학급 리더십 우수',
    relations: [{ type: 'conflict_sep', targetName: '정하윤' }],
  },
  {
    homeroomIndex: 1,
    name: '강하준',
    gender: 'M',
    learning: 2,
    behavior: 4,
    social: 3,
    specialClass: true,
    basicLearning: true,
    note: '특수학급 통합지원 대상',
  },
  {
    homeroomIndex: 1,
    name: '이지우',
    gender: 'F',
    learning: 4,
    behavior: 4,
    social: 4,
    note: '학부모 전화 확인(쌍생아 동일 반 희망)',
    relations: [{ type: 'twin_same', targetName: '이지안' }],
  },
  {
    homeroomIndex: 1,
    name: '한지민',
    gender: 'M',
    learning: 4,
    behavior: 4,
    social: 5,
  },
  {
    homeroomIndex: 1,
    name: '김서아',
    gender: 'F',
    learning: 4,
    behavior: 5,
    social: 4,
    note: '동명이인(4반 김서아) 분리 대상',
  },
  // 2반 featured
  {
    homeroomIndex: 2,
    name: '박서준',
    gender: 'M',
    learning: 3,
    behavior: 2,
    social: 3,
    adhd: true,
    note: '집중 시간 짧으나 규칙 이해 가능',
    relations: [{ type: 'violence_sep', targetName: '김도윤' }],
  },
  {
    homeroomIndex: 2,
    name: '이지안',
    gender: 'F',
    learning: 4,
    behavior: 5,
    social: 4,
    note: '쌍생아 자매(이지우, 학부모 확인 완료)',
    relations: [{ type: 'twin_same', targetName: '이지우' }],
  },
  {
    homeroomIndex: 2,
    name: '송민재',
    gender: 'M',
    learning: 2,
    behavior: 3,
    social: 3,
    specialClass: true,
    note: '도움반 주 4시간 이용',
  },
  {
    homeroomIndex: 2,
    name: '남우빈',
    gender: 'M',
    learning: 2,
    behavior: 4,
    social: 4,
    dyslexia: true,
    note: '읽기 보충 및 난독 지원 필요',
  },
  {
    homeroomIndex: 2,
    name: '표하늘',
    gender: 'F',
    learning: 4,
    behavior: 4,
    social: 4,
    transferPlanned: true,
    note: '3월 초 타지역 전출 확정 (재적 포함, 명단 맨 마지막 기재)',
  },
  // 3반 featured
  {
    homeroomIndex: 3,
    name: '정하윤',
    gender: 'F',
    learning: 5,
    behavior: 4,
    social: 4,
    relations: [{ type: 'conflict_sep', targetName: '최서연' }],
  },
  {
    homeroomIndex: 3,
    name: '윤태양',
    gender: 'M',
    learning: 3,
    behavior: 2,
    social: 2,
    violence: true,
    note: '다툼 시 신체적 표현 주의 필요',
    relations: [{ type: 'conflict_sep', targetName: '배시우' }],
  },
  {
    homeroomIndex: 3,
    name: '권예준',
    gender: 'M',
    learning: 4,
    behavior: 4,
    social: 4,
    note: '학부모 확인(쌍생아 분리 희망)',
    relations: [{ type: 'twin_sep', targetName: '권예원' }],
  },
  {
    homeroomIndex: 3,
    name: '진서율',
    gender: 'F',
    learning: 2,
    behavior: 4,
    social: 3,
    basicLearning: true,
    note: '기초학력 보정 지도 대상',
  },
  // 4반 featured
  {
    homeroomIndex: 4,
    name: '권예원',
    gender: 'F',
    learning: 5,
    behavior: 4,
    social: 5,
    note: '학부모 확인(쌍생아 분리 희망)',
    relations: [{ type: 'twin_sep', targetName: '권예준' }],
  },
  {
    homeroomIndex: 4,
    name: '배시우',
    gender: 'M',
    learning: 3,
    behavior: 3,
    social: 3,
    relations: [{ type: 'conflict_sep', targetName: '윤태양' }],
  },
  {
    homeroomIndex: 4,
    name: '조유찬',
    gender: 'M',
    learning: 2,
    behavior: 2,
    social: 2,
    adhd: true,
    violence: true,
    note: '충동성 강함, 개별 좌석 배려 권장',
  },
  {
    homeroomIndex: 4,
    name: '김서아',
    gender: 'F',
    learning: 4,
    behavior: 4,
    social: 5,
    note: '동명이인(1반 김서아) 분리 대상',
  },
  {
    homeroomIndex: 4,
    name: '고태윤',
    gender: 'M',
    learning: 2,
    behavior: 3,
    social: 3,
    underachiever: true,
    note: '수학·국어 학습부진 보충 대상',
  },
  // 5반 featured
  {
    homeroomIndex: 5,
    name: '오수아',
    gender: 'F',
    learning: 4,
    behavior: 5,
    social: 5,
  },
  {
    homeroomIndex: 5,
    name: '장도현',
    gender: 'M',
    learning: 3,
    behavior: 2,
    social: 3,
    adhd: true,
  },
  {
    homeroomIndex: 5,
    name: '신지아',
    gender: 'F',
    learning: 2,
    behavior: 4,
    social: 3,
    specialClass: true,
    note: '특수학급 통합지원 대상',
  },
  {
    homeroomIndex: 5,
    name: '도현성',
    gender: 'M',
    learning: 2,
    behavior: 3,
    social: 4,
    dyslexia: true,
    note: '음운 인식·읽기 지원 필요',
  },
  // 6반 featured
  {
    homeroomIndex: 6,
    name: '임건우',
    gender: 'M',
    learning: 3,
    behavior: 2,
    social: 2,
    violence: true,
  },
  {
    homeroomIndex: 6,
    name: '문채원',
    gender: 'F',
    learning: 5,
    behavior: 5,
    social: 5,
    note: '배려심 깊고 학급 분위기 안정에 기여',
  },
  {
    homeroomIndex: 6,
    name: '황은우',
    gender: 'M',
    learning: 3,
    behavior: 3,
    social: 2,
    adhd: true,
  },
  {
    homeroomIndex: 6,
    name: '추민서',
    gender: 'F',
    learning: 2,
    behavior: 4,
    social: 4,
    basicLearning: true,
    underachiever: true,
    note: '기초학력 협력강사 지원 대상',
  },
];

const EXTRA_BOYS = [
  '김민준', '이서진', '박주원', '최시윤', '정현우', '강유준', '조은성', '윤건희',
  '장우진', '임선우', '한도경', '오승민', '서지호', '신재윤', '권태현', '황준서',
  '안민성', '송하율', '전시현', '홍연우', '유정우', '고승현', '문준혁', '양지후',
  '손민호', '배은호', '조하람', '백지환', '허준영', '남태윤', '심현준', '노시온',
  '하민규', '곽도훈', '성예성', '차윤호', '주서우', '우태민', '구지안', '신우주',
  '민재현', '김이든', '이로운', '박시환', '최도원', '정유안', '강서율', '윤지성',
  '장하진', '임주안', '한시혁', '오준우', '서태오', '권민찬', '황지율',
];

const EXTRA_GIRLS = [
  '이하은', '박지유', '최윤서', '정채은', '강다은', '조수빈', '윤예린', '장소율',
  '임하린', '한지안', '오서현', '서유진', '신아린', '권나윤', '황지아', '안서윤',
  '송예나', '전채린', '홍수민', '유다인', '고은서', '문하율', '양지효', '손유나',
  '배소은', '조아윤', '백서영', '허민서', '남가은', '심예서', '노지혜', '하윤아',
  '곽서진', '성채아', '차다현', '주연서', '우하영', '구예은', '신소민', '민서희',
  '김보민', '이유주', '박시은', '최아영', '정세아', '강민지', '윤채윤', '장해인',
  '임소윤', '한예진', '오나은', '서지안', '김예나',
];

// Total 129 students = 128 active + 1 전출예정 => 4 classes of 21 active (including all 3 특수학급 classes!) + 2 classes of 22 active
const TARGET_PER_HOMEROOM = [22, 22, 22, 21, 21, 21];

function seededScore(index: number, offset: number): number {
  const val = ((index * 37 + offset * 17) % 100) / 100;
  if (val < 0.12) return 2;
  if (val < 0.42) return 3;
  if (val < 0.78) return 4;
  return 5;
}

export function createInitialSeedData(): {
  config: SchoolConfig;
  homerooms: HomeroomClass[];
  students: Student[];
} {
  const rawStudents: Student[] = [];
  let boyIdx = 0;
  let girlIdx = 0;

  for (let classNum = 1; classNum <= 6; classNum++) {
    const homeroomId = `class-${classNum}`;
    const targetCount = TARGET_PER_HOMEROOM[classNum - 1];
    const featured = FEATURED_STUDENTS.filter((f) => f.homeroomIndex === classNum);
    let numCounter = 1;

    let boysInClass = 0;
    let girlsInClass = 0;

    for (const f of featured) {
      if (f.gender === 'M') boysInClass++;
      else girlsInClass++;

      rawStudents.push({
        id: `stu-${classNum}-${numCounter}`,
        homeroomId,
        number: numCounter,
        name: f.name,
        gender: f.gender,
        learning: f.learning,
        behavior: f.behavior,
        social: f.social,
        traits: {
          specialClass: Boolean(f.specialClass),
          adhd: Boolean(f.adhd),
          violence: Boolean(f.violence),
        },
        academicTraits: {
          basicLearning: Boolean(f.basicLearning),
          dyslexia: Boolean(f.dyslexia),
          underachiever: Boolean(f.underachiever),
        },
        transferPlanned: Boolean(f.transferPlanned),
        relations: (f.relations ?? []).map((r, rIdx) => ({
          id: `rel-${classNum}-${numCounter}-${rIdx}`,
          type: r.type,
          targetName: r.targetName,
        })),
        note: f.note ?? '',
        assignedClassNumber: null,
      });
      numCounter++;
    }

    const targetBoys =
      Math.floor(targetCount / 2) +
      (classNum % 2 === 1 && targetCount % 2 === 1 ? 1 : 0);

    while (numCounter <= targetCount) {
      const needBoy = boysInClass < targetBoys && boyIdx < EXTRA_BOYS.length;
      const gender: 'M' | 'F' = needBoy
        ? 'M'
        : girlIdx < EXTRA_GIRLS.length
        ? 'F'
        : 'M';

      const name =
        gender === 'M' ? EXTRA_BOYS[boyIdx++] : EXTRA_GIRLS[girlIdx++];

      if (gender === 'M') boysInClass++;
      else girlsInClass++;

      const seedKey = classNum * 31 + numCounter;
      rawStudents.push({
        id: `stu-${classNum}-${numCounter}`,
        homeroomId,
        number: numCounter,
        name,
        gender,
        learning: seededScore(seedKey, 1),
        behavior: seededScore(seedKey, 2),
        social: seededScore(seedKey, 3),
        traits: {
          specialClass: false,
          adhd: false,
          violence: false,
        },
        academicTraits: {
          basicLearning: false,
          dyslexia: false,
          underachiever: false,
        },
        transferPlanned: false,
        relations: [],
        note: '',
        assignedClassNumber: null,
      });
      numCounter++;
    }
  }

  // Link targetStudentId for non-duplicate names
  const nameCounts = new Map<string, number>();
  rawStudents.forEach((s) =>
    nameCounts.set(s.name, (nameCounts.get(s.name) ?? 0) + 1)
  );
  const uniqueNameToId = new Map<string, string>();
  rawStudents.forEach((s) => {
    if (nameCounts.get(s.name) === 1) {
      uniqueNameToId.set(s.name, s.id);
    }
  });

  const linkedStudents = rawStudents.map((s) => ({
    ...s,
    relations: s.relations.map((r) => ({
      ...r,
      targetStudentId: uniqueNameToId.get(r.targetName),
    })),
  }));

  const assignedStudents = runBalancedAssignment(
    linkedStudents,
    DEFAULT_SCHOOL_CONFIG.classCount,
    DEFAULT_SCHOOL_CONFIG.weights,
    DEFAULT_SCHOOL_CONFIG.planRules
  );

  // Dynamically generate cryptographically secure 6-digit auth codes on every fresh load
  const usedCodes = new Set<string>();
  const dynamicHomerooms: HomeroomClass[] = DEFAULT_HOMEROOMS.map((h) => {
    const dynamicCode = generateAuthCode(usedCodes);
    usedCodes.add(dynamicCode);
    return {
      ...h,
      authCode: dynamicCode,
    };
  });

  return {
    config: {
      ...DEFAULT_SCHOOL_CONFIG,
      weights: { ...DEFAULT_SCHOOL_CONFIG.weights },
      planRules: {
        ...DEFAULT_SCHOOL_CONFIG.planRules,
        summaryBullets: [...DEFAULT_SCHOOL_CONFIG.planRules.summaryBullets],
      },
    },
    homerooms: dynamicHomerooms,
    students: assignedStudents,
  };
}
