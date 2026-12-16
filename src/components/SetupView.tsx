import React, { useRef, useState } from 'react';
import { ServerSetupPanel } from './ServerSetupPanel';
import {
  AlertCircle,
  ArrowRight,
  Check,
  Clock,
  Copy,
  Eye,
  FileLock2,
  FileText,
  FileUp,
  KeyRound,
  Link2,
  Loader2,
  Lock,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Users,
  X,
  BookmarkCheck,
} from 'lucide-react';
import {
  AssignmentPlanRules,
  AutoLockMinutes,
  HomeroomClass,
  NeisSchoolInfo,
  SchoolConfig,
  ScoreWeights,
  Student,
} from '../types/classAssignment';
import { SchoolSearchPanel } from './SchoolSearchPanel';

interface AnalyzedPlanResponse {
  plan?: {
    genderOffsetRotation: boolean;
    separateSameName: boolean;
    respectTwinPreference: boolean;
    balanceAcademicAndBehavior: boolean;
    recordAdjustmentNote: boolean;
    koreanClassNames: boolean;
    transferPlannedAtBottom: boolean;
    compensateTransferHeadcount: boolean;
    specialClassMinHeadcount: boolean;
    detectedClassCount: number | null;
    summaryBullets: string[];
    customNotes: string;
  };
  error?: string;
}

interface SetupViewProps {
  config: SchoolConfig;
  homerooms: HomeroomClass[];
  students: Student[];
  isMainAdminUser: boolean;
  authenticatedHomeroomId: string | null;
  roomId: string | null;
  roomInviteUrl: string | null;
  roomAdminUrl: string | null;
  isRoomConnected: boolean;
  /** 링크 없이 다시 들어올 때 쓰는 8자리 방 코드 */
  roomCode?: string | null;
  onReconnectRoom: () => void;
  isCreatingRoom: boolean;
  isSyncingRoom: boolean;
  lastSyncedAt: string | null;
  onUpdateConfig: (next: Partial<SchoolConfig>) => void;
  onSelectSchool: (school: NeisSchoolInfo) => void;
  onOpenRestoreBackup: () => void;
  onUpdatePlanRules: (next: Partial<AssignmentPlanRules>, reapply?: boolean) => void;
  onApplyAnalyzedPlan: (
    nextRules: AssignmentPlanRules,
    detectedClassCount: number | null
  ) => void;
  onChangeCurrentClassCount: (count: number) => void;
  onChangeTargetClassCount: (count: number) => void;
  onUpdateTeacherName: (homeroomId: string, name: string) => void;
  onSetMainAdmin: (homeroomId: string) => void;
  onRegenerateCode: (homeroomId: string) => void;
  onRegenerateAllCodes: () => void;
  onCreateInviteLink: () => void;
  onSyncRoomNow: () => void;
  onPreviewTeacherMode: () => void;
  onLockScreenNow: () => void;
  onResetSampleData: () => void;
  onClearAllStudents: () => void;
  onGoToLogin: (prefillClassId?: string) => void;
  onQuickEnterClass: (homeroomId: string) => void;
  onNotify: (message: string) => void;
}

const SAMPLE_PLAN_TEXT = `다. 편성방법
1) 남학생은 자기 반(가나다순)에서 시작하되, 여학생은 +1반에서 시작하여 편성한다.
2) 동명이인(同名異人)은 같은 학급에 편성하지 않도록 한다.
3) 쌍생아는 학부모(보호자)의 의견을 존중하여 편성한다.(미리 전화로 확인)
4) 학습부진아(기초학력부진, 난독증, 학습부진) 및 생활지도에 어려움이 있는 학생들이 고르게 배정되도록 조정한다. 조정한 어린이는 조정 사유를 비고란에 표시한다.
5) 임시 학급명은 가, 나, 다, 라, 마, 바 순으로 하며 차후 추첨에 의해 담임을 배정한다.
6) 전출이 확실한 전출 예정 학생은 반을 표기하여 각 명단 맨 마지막에 기재한다.
7) 전출이 확실한 전출 예정자는 재적에 포함시키되 학급 인원 조정 시 빠질 것을 예상하여 해당 학급에 인원수를 더 배정할 수 있다.
8) 특수학급 대상 학생이 포함된 반은 전 학급 인원수가 동일한 경우를 제외하고 가장 인원수가 작은 반으로 편성한다.`;

const RULE_TOGGLE_ITEMS: Array<{
  key: keyof Pick<
    AssignmentPlanRules,
    | 'genderOffsetRotation'
    | 'separateSameName'
    | 'respectTwinPreference'
    | 'balanceAcademicAndBehavior'
    | 'recordAdjustmentNote'
    | 'koreanClassNames'
    | 'transferPlannedAtBottom'
    | 'compensateTransferHeadcount'
    | 'specialClassMinHeadcount'
  >;
  title: string;
  desc: string;
}> = [
  {
    key: 'genderOffsetRotation',
    title: '남학생 자기반 / 여학생 +1반 가나다 순환',
    desc: '기존 반 기준 남학생은 자기 반, 여학생은 +1반부터 가나다순 순환 배정',
  },
  {
    key: 'separateSameName',
    title: '동명이인 자동 분리',
    desc: '이름이 같은 학생이 동일 학급에 배정되지 않도록 분리 및 충돌 경고',
  },
  {
    key: 'respectTwinPreference',
    title: '쌍생아 학부모 의견 반영',
    desc: '사전 확인된 학부모 희망(동일 반 / 분리 반) 우선 적용',
  },
  {
    key: 'balanceAcademicAndBehavior',
    title: '학력·생활지도 고른 분산',
    desc: '특수학급·ADHD·폭력성 및 기초학력부진·난독증·학습부진 균등 배정',
  },
  {
    key: 'specialClassMinHeadcount',
    title: '특수학급 포함 반 최소 인원 배정',
    desc: '전 학급 동일 인원인 경우를 제외하고 특수학급 대상 반을 최소 인원으로 편성',
  },
  {
    key: 'koreanClassNames',
    title: '임시 학급명 가·나·다 순 한글 표기',
    desc: '가반, 나반, 다반, 라반, 마반, 바반 순으로 표기 (추후 담임 추첨)',
  },
  {
    key: 'transferPlannedAtBottom',
    title: '전출 예정자 명단 맨 마지막 기재',
    desc: '확실한 전출 예정 학생은 기존 반 표기 후 각 반 명단 최하단 배치',
  },
  {
    key: 'compensateTransferHeadcount',
    title: '전출 예정 반 인원 보정 배정',
    desc: '전출 예정자를 재적에 포함하되 빠질 것을 예상해 실인원 기준 보정',
  },
  {
    key: 'recordAdjustmentNote',
    title: '조정 사유 비고란 자동 표시',
    desc: '편집모드 이동·맞교환 시 조정 사유를 비고란에 기록',
  },
];

const MAX_PDF_SIZE_BYTES = 3 * 1024 * 1024;

export const SetupView: React.FC<SetupViewProps> = ({
  config,
  homerooms,
  students,
  isMainAdminUser,
  authenticatedHomeroomId,
  roomId,
  roomInviteUrl,
  roomAdminUrl,
  isRoomConnected,
  roomCode = null,
  onReconnectRoom,
  isCreatingRoom,
  isSyncingRoom,
  lastSyncedAt,
  onUpdateConfig,
  onSelectSchool,
  onOpenRestoreBackup,
  onUpdatePlanRules,
  onApplyAnalyzedPlan,
  onChangeCurrentClassCount,
  onChangeTargetClassCount,
  onUpdateTeacherName,
  onSetMainAdmin,
  onRegenerateCode,
  onRegenerateAllCodes,
  onCreateInviteLink,
  onSyncRoomNow,
  onPreviewTeacherMode,
  onLockScreenNow,
  onResetSampleData,
  onClearAllStudents,
  onGoToLogin,
  onQuickEnterClass,
  onNotify,
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedAllCodes, setCopiedAllCodes] = useState(false);
  const [copiedInviteUrl, setCopiedInviteUrl] = useState(false);
  const [copiedAdminUrl, setCopiedAdminUrl] = useState(false);
  const [serverReady, setServerReady] = useState<boolean | null>(null);
  const [showWeights, setShowWeights] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  // School Plan Analyzer state (Text + PDF upload)
  const [planTextInput, setPlanTextInput] = useState('');
  const [selectedPdfFile, setSelectedPdfFile] = useState<{
    name: string;
    size: number;
    base64: string;
  } | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const submittedCount = homerooms.filter((h) => h.status === 'submitted').length;
  const totalStudents = students.length;
  const transferCount = students.filter((s) => s.transferPlanned).length;
  const totalWeight =
    config.weights.learning + config.weights.behavior + config.weights.social;
  const mainAdminHomeroom =
    homerooms.find((h) => h.id === config.mainAdminHomeroomId) || null;

  const handleCopyCode = async (homeroom: HomeroomClass) => {
    try {
      await navigator.clipboard.writeText(homeroom.authCode);
      setCopiedId(homeroom.id);
      onNotify(
        `${homeroom.classNumber}반 (${homeroom.teacherName || '미입력'}) 인증번호 ${homeroom.authCode} 복사됨`
      );
      window.setTimeout(() => setCopiedId(null), 1600);
    } catch {
      onNotify(`인증번호: ${homeroom.authCode}`);
    }
  };

  const handleCopyAllCodes = async () => {
    const lines = [
      `[${config.schoolName} ${config.gradeLabel} 담임교사 6자리 인증번호]`,
      ...homerooms.map(
        (hr) =>
          `- ${hr.classNumber}반 (${hr.teacherName || '담임 미지정'}): ${hr.authCode}`
      ),
    ];
    if (roomInviteUrl) {
      lines.push(`공동작업 접속 링크: ${roomInviteUrl}`);
    }
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedAllCodes(true);
      onNotify('전체 학급 6자리 인증번호 목록을 클립보드에 복사했습니다.');
      window.setTimeout(() => setCopiedAllCodes(false), 1800);
    } catch {
      onNotify('인증번호 목록을 복사하지 못했습니다. 개별 복사 버튼을 이용해 주세요.');
    }
  };

  const handleCopyInviteLink = async () => {
    if (!roomInviteUrl) return;
    try {
      await navigator.clipboard.writeText(roomInviteUrl);
      setCopiedInviteUrl(true);
      onNotify('담임교사 공동작업 접속 링크를 클립보드에 복사했습니다.');
      window.setTimeout(() => setCopiedInviteUrl(false), 1800);
    } catch {
      onNotify('접속 링크를 직접 드래그하여 복사해 주세요.');
    }
  };

  const handleWeightChange = (key: keyof ScoreWeights, rawValue: string) => {
    const num = Math.max(0, Math.min(100, Number(rawValue) || 0));
    onUpdateConfig({
      weights: {
        ...config.weights,
        [key]: num,
      },
    });
  };

  const handlePdfSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    setAnalyzeError(null);
    const file = e.target.files?.[0];
    if (!file) return;

    const isPdf =
      file.type === 'application/pdf' ||
      file.name.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      setAnalyzeError('PDF(.pdf) 파일만 업로드할 수 있습니다.');
      e.target.value = '';
      return;
    }

    if (file.size > MAX_PDF_SIZE_BYTES) {
      setAnalyzeError('PDF 파일 크기는 3MB 이하만 업로드할 수 있습니다.');
      e.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      setSelectedPdfFile({
        name: file.name,
        size: file.size,
        base64,
      });
    };
    reader.onerror = () => {
      setAnalyzeError('PDF 파일을 읽는 중 오류가 발생했습니다.');
    };
    reader.readAsDataURL(file);
  };

  const handleAnalyzePlan = async () => {
    if (!planTextInput.trim() && !selectedPdfFile) {
      setAnalyzeError('반편성 계획 텍스트를 입력하거나 PDF 파일을 선택해 주세요.');
      return;
    }

    setIsAnalyzing(true);
    setAnalyzeError(null);

    try {
      const response = await fetch('/api/analyze-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          planText: planTextInput.trim() || undefined,
          pdfBase64: selectedPdfFile?.base64 || undefined,
          fileName: selectedPdfFile?.name || undefined,
        }),
      });

      const data = (await response.json()) as AnalyzedPlanResponse;
      if (!response.ok || !data.plan) {
        setAnalyzeError(
          data.error || '계획 분석 요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.'
        );
        return;
      }

      const sourceLabel = selectedPdfFile
        ? planTextInput.trim()
          ? `${selectedPdfFile.name} + 텍스트 입력`
          : selectedPdfFile.name
        : '직접 입력한 학교 반편성 계획';

      const nextRules: AssignmentPlanRules = {
        genderOffsetRotation: data.plan.genderOffsetRotation,
        separateSameName: data.plan.separateSameName,
        respectTwinPreference: data.plan.respectTwinPreference,
        balanceAcademicAndBehavior: data.plan.balanceAcademicAndBehavior,
        recordAdjustmentNote: data.plan.recordAdjustmentNote,
        koreanClassNames: data.plan.koreanClassNames,
        transferPlannedAtBottom: data.plan.transferPlannedAtBottom,
        compensateTransferHeadcount: data.plan.compensateTransferHeadcount,
        specialClassMinHeadcount: data.plan.specialClassMinHeadcount,
        planSourceName: sourceLabel,
        summaryBullets:
          data.plan.summaryBullets.length > 0
            ? data.plan.summaryBullets
            : config.planRules.summaryBullets,
        customNotes: data.plan.customNotes,
      };

      onApplyAnalyzedPlan(nextRules, data.plan.detectedClassCount);
    } catch {
      setAnalyzeError('서버와 통신하는 중 네트워크 오류가 발생했습니다.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  return (
    <main className="flex-1 max-w-[1760px] w-full mx-auto px-6 lg:px-8 py-8 space-y-6">
      {/* Context Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div className="space-y-1">
          <p className="text-xs font-medium text-slate-500">
            {config.schoolName} · {config.gradeLabel} · 현재 {config.currentClassCount}개 반 → 편성예정 {config.classCount}개 반
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 text-balance">
            학교 기본 정보 및 학급별 담임·인증번호 설정
          </h1>
          <p className="text-sm text-slate-600">
            학교별 반편성 계획을 텍스트 또는 PDF로 파악해 적용하고, 학급별 담임 6자리 인증번호를 관리합니다.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {isMainAdminUser && (
            <>
              <button
                type="button"
                onClick={onOpenRestoreBackup}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-indigo-800 bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 rounded-lg transition-colors whitespace-nowrap"
              >
                <FileLock2 className="w-3.5 h-3.5" aria-hidden="true" />
                암호화 백업 불러오기
              </button>
              <button
                type="button"
                disabled={totalStudents === 0}
                onClick={() => setConfirmClearAll(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-rose-700 bg-white border border-rose-200 hover:bg-rose-50 disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                예시 명단 전체 삭제
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 hover:text-slate-900 rounded-lg transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                샘플 데이터 복원
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => onGoToLogin()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors whitespace-nowrap"
          >
            담임 로그인 화면으로 이동
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Key Metrics Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 bg-white border border-slate-200 rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-slate-200 overflow-hidden">
        <div className="px-5 py-4 bg-indigo-50/70">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-indigo-700">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            메인 관리자 (총괄)
          </div>
          <p className="mt-1 text-base font-bold text-indigo-950 truncate">
            {mainAdminHomeroom
              ? `${mainAdminHomeroom.classNumber}반 ${mainAdminHomeroom.teacherName || '미입력'} 선생님`
              : '미지정'}
          </p>
        </div>
        <div className="px-5 py-4">
          <p className="text-xs text-slate-500">현재 / 편성예정 학급 수</p>
          <p className="mt-1 text-lg font-bold text-slate-900 tabular-nums">
            현재 {config.currentClassCount}반{' '}
            <span className="text-indigo-600">→ 예정 {config.classCount}반</span>
          </p>
        </div>
        <div className="px-5 py-4">
          <p className="text-xs text-slate-500">재적 학생 (실인원)</p>
          <p className="mt-1 text-xl font-bold text-slate-900 tabular-nums">
            {totalStudents}명{' '}
            <span className="text-xs font-medium text-slate-500">
              (실 {totalStudents - transferCount}명)
            </span>
          </p>
        </div>
        <div className="px-5 py-4">
          <p className="text-xs text-slate-500">담임 입력 반영 현황</p>
          <p className="mt-1 text-xl font-bold text-slate-900 tabular-nums">
            {submittedCount} / {homerooms.length}반 완료
          </p>
        </div>
        <div className="px-5 py-4 col-span-2 lg:col-span-1">
          <p className="text-xs text-slate-500">종합점수 평가 가중치</p>
          <p className="mt-1 text-sm font-semibold text-slate-800 tabular-nums pt-1">
            학습 {config.weights.learning}% · 생활 {config.weights.behavior}% · 사회성 {config.weights.social}%
          </p>
        </div>
      </div>

      {/* School Info Form */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-bold text-slate-900">기본 편성 정보</h2>
          <button
            type="button"
            onClick={() => setShowWeights((prev) => !prev)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-700 hover:text-indigo-800 whitespace-nowrap"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            {showWeights ? '평가 가중치 닫기' : '평가 가중치 조정'}
          </button>
        </div>

        {/* Mandatory NEIS Elementary School Search & Isolation Verification */}
        <SchoolSearchPanel
          config={config}
          canEdit={isMainAdminUser}
          onSelectSchool={onSelectSchool}
        />

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label
              htmlFor="school-name"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
            >
              인증된 학교명 {config.schoolCode ? `(코드 ${config.schoolCode})` : '(NEIS 검색 필수)'}
            </label>
            <input
              id="school-name"
              type="text"
              readOnly
              value={config.schoolName}
              placeholder="상단 교육부(NEIS) 검색에서 초등학교를 선택하세요"
              className="w-full px-3.5 py-2 text-sm font-semibold bg-slate-50 border border-slate-300 rounded-lg text-slate-800"
            />
          </div>

          <div>
            <label
              htmlFor="grade-label"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
            >
              대상 학년
            </label>
            <input
              id="grade-label"
              type="text"
              disabled={!isMainAdminUser}
              value={config.gradeLabel}
              onChange={(e) => onUpdateConfig({ gradeLabel: e.target.value })}
              placeholder="예: 3학년 (진급 반편성)"
              className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:border-indigo-500 disabled:bg-slate-50 disabled:text-slate-600 transition-colors"
            />
          </div>

          <div>
            <label
              htmlFor="current-class-count"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
            >
              편성학급수 (현재 학급 수)
            </label>
            <select
              id="current-class-count"
              disabled={!isMainAdminUser}
              value={config.currentClassCount}
              onChange={(e) => onChangeCurrentClassCount(Number(e.target.value))}
              className="w-full px-3.5 py-2 text-sm font-semibold bg-white border border-slate-300 rounded-lg text-slate-900 focus:border-indigo-500 disabled:bg-slate-50 disabled:text-slate-600 transition-colors tabular-nums"
            >
              {[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((num) => (
                <option key={num} value={num}>
                  현재 {num}개 반
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="target-class-count"
              className="block text-xs font-semibold text-indigo-800 mb-1.5"
            >
              편성예정 학급 수 (진급 목표 반)
            </label>
            <select
              id="target-class-count"
              value={config.classCount}
              disabled={!isMainAdminUser}
              onChange={(e) => onChangeTargetClassCount(Number(e.target.value))}
              className="w-full px-3.5 py-2 text-sm font-bold bg-indigo-50/70 border border-indigo-300 rounded-lg text-indigo-950 focus:border-indigo-600 disabled:opacity-60 transition-colors tabular-nums"
            >
              {[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((num) => (
                <option key={num} value={num}>
                  편성예정 {num}개 반 (가~{['가','나','다','라','마','바','사','아','자','차','카','타'][num - 1]}반)
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Auto-Lock Timeout Selector (5 / 10 / 20 minutes - Item 5) */}
        <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
              <Clock className="w-4 h-4 text-indigo-600" aria-hidden="true" />
              <span>자동 화면 잠금 시간</span>
            </div>
            <div
              role="radiogroup"
              aria-label="자동 화면 잠금 시간 선택"
              className="inline-flex items-center gap-1.5 bg-slate-100 p-1 rounded-lg border border-slate-200"
            >
              {([5, 10, 20] as AutoLockMinutes[]).map((mins) => {
                const selected = (config.autoLockMinutes ?? 10) === mins;
                return (
                  <button
                    key={mins}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    disabled={!isMainAdminUser}
                    onClick={() => onUpdateConfig({ autoLockMinutes: mins })}
                    className={`px-3 py-1.5 rounded-md text-xs font-bold transition-colors tabular-nums ${
                      selected
                        ? 'bg-indigo-600 text-white shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-white/80 disabled:opacity-50'
                    }`}
                  >
                    {mins}분
                  </button>
                );
              })}
            </div>
            <span className="text-xs text-slate-500">
              설정한 시간({config.autoLockMinutes ?? 10}분) 동안 입력이 없으면 학생 정보 보호를 위해 자동으로 잠금화면으로 전환됩니다.
            </span>
          </div>

          {isMainAdminUser && (
            <button
              type="button"
              onClick={onLockScreenNow}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
            >
              <Lock className="w-3.5 h-3.5 text-slate-600" aria-hidden="true" />
              지금 잠금 / 개인 비번 변경
            </button>
          )}
        </div>

        {showWeights && (
          <div className="pt-4 border-t border-slate-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-slate-700">
                항목별 반영 비율 (종합점수 및 반 내 순위 산출 기준)
              </p>
              <span
                className={`text-xs font-mono tabular-nums ${
                  totalWeight === 100
                    ? 'text-emerald-700 font-semibold'
                    : 'text-amber-700 font-semibold'
                }`}
              >
                합계: {totalWeight}% {totalWeight !== 100 ? '(자동 정규화 적용)' : ''}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {(
                [
                  { key: 'learning', label: '학습 영역 (%)' },
                  { key: 'behavior', label: '생활 영역 (%)' },
                  { key: 'social', label: '사회성 영역 (%)' },
                ] as const
              ).map(({ key, label }) => (
                <div
                  key={key}
                  className="flex items-center justify-between gap-3 bg-slate-50 px-3.5 py-2.5 rounded-lg border border-slate-200"
                >
                  <label
                    htmlFor={`weight-${key}`}
                    className="text-xs font-medium text-slate-700"
                  >
                    {label}
                  </label>
                  <input
                    id={`weight-${key}`}
                    type="number"
                    min={0}
                    max={100}
                    value={config.weights[key]}
                    onChange={(e) => handleWeightChange(key, e.target.value)}
                    className="w-20 px-2.5 py-1 text-right text-sm font-mono tabular-nums font-semibold bg-white border border-slate-300 rounded-md"
                  />
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* School-Specific Class Assignment Plan Parser (Text + PDF Upload) */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
          <div className="space-y-1">
            <h2 className="text-base font-bold text-slate-900">
              학교별 학급 반편성 기준 계획서 파악 및 적용
            </h2>
            <p className="text-xs text-slate-600">
              학교마다 다른 학급편성 계획(텍스트 입력 또는 PDF 문서)을 업로드하면 편성 기준을 자동으로 분석해 알고리즘에 반영합니다.
            </p>
          </div>
          <span className="text-xs font-medium text-indigo-700">
            적용 출처: {config.planRules.planSourceName}
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Text & PDF Input (5 cols) */}
          <div className="lg:col-span-5 space-y-3">
            <div className="flex items-center justify-between">
              <label
                htmlFor="school-plan-text"
                className="text-xs font-semibold text-slate-700"
              >
                반편성 계획 텍스트 입력
              </label>
              <button
                type="button"
                onClick={() => {
                  setPlanTextInput(SAMPLE_PLAN_TEXT);
                  setAnalyzeError(null);
                }}
                className="text-xs font-medium text-indigo-700 hover:underline"
              >
                예시 계획서 채우기
              </button>
            </div>

            <textarea
              id="school-plan-text"
              rows={6}
              value={planTextInput}
              onChange={(e) => {
                setPlanTextInput(e.target.value);
                setAnalyzeError(null);
              }}
              placeholder="우리 학교의 학급 반편성 기준을 붙여넣거나 아래에서 PDF 계획서를 업로드하세요."
              className="w-full px-3.5 py-2.5 text-xs leading-relaxed bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:bg-white focus:border-indigo-500"
            />

            {/* PDF File Upload Box */}
            <div className="space-y-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="application/pdf,.pdf"
                onChange={handlePdfSelect}
                className="hidden"
                aria-label="반편성 계획서 PDF 업로드"
              />

              {selectedPdfFile ? (
                <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 bg-indigo-50/70 border border-indigo-200 rounded-lg text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <FileText
                      className="w-4 h-4 text-indigo-700 shrink-0"
                      aria-hidden="true"
                    />
                    <span className="font-semibold text-indigo-900 truncate">
                      {selectedPdfFile.name}
                    </span>
                    <span className="text-slate-500 shrink-0 tabular-nums">
                      ({(selectedPdfFile.size / 1024).toFixed(0)} KB)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedPdfFile(null);
                      if (fileInputRef.current) fileInputRef.current.value = '';
                    }}
                    className="p-1 text-slate-500 hover:text-rose-700"
                    title="첨부 PDF 제거"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full px-4 py-3 border border-dashed border-slate-300 hover:border-indigo-400 hover:bg-indigo-50/30 rounded-lg text-xs font-medium text-slate-600 flex items-center justify-center gap-2 transition-colors"
                >
                  <FileUp className="w-4 h-4 text-slate-400" aria-hidden="true" />
                  반편성 계획서 PDF 파일 업로드 (최대 3MB)
                </button>
              )}
            </div>

            {analyzeError && (
              <div
                role="alert"
                className="flex items-start gap-2 px-3 py-2 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-700"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{analyzeError}</span>
              </div>
            )}

            <button
              type="button"
              disabled={isAnalyzing || (!planTextInput.trim() && !selectedPdfFile)}
              onClick={handleAnalyzePlan}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-45 rounded-lg transition-colors"
            >
              {isAnalyzing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  반편성 계획 분석 중...
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" aria-hidden="true" />
                  계획 분석 및 편성 기준 자동 적용
                </>
              )}
            </button>
          </div>

          {/* Right: Active Rules Checklist & Extracted Summary (7 cols) */}
          <div className="lg:col-span-7 space-y-4">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-slate-700">
                현재 적용 중인 반편성 규칙 (개별 항목 수동 ON/OFF 가능)
              </p>
              <span className="text-[11px] text-slate-500">
                변경 시 학년 전체 편성에 즉시 반영
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {RULE_TOGGLE_ITEMS.map((item) => {
                const enabled = config.planRules[item.key];
                return (
                  <button
                    key={item.key}
                    type="button"
                    role="switch"
                    aria-checked={enabled}
                    onClick={() =>
                      onUpdatePlanRules({ [item.key]: !enabled }, true)
                    }
                    className={`p-3 rounded-lg border text-left transition-colors flex items-start justify-between gap-2.5 ${
                      enabled
                        ? 'bg-indigo-50/50 border-indigo-200'
                        : 'bg-white border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <p
                        className={`text-xs font-semibold ${
                          enabled ? 'text-indigo-950' : 'text-slate-700'
                        }`}
                      >
                        {item.title}
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                        {item.desc}
                      </p>
                    </div>
                    <span
                      className={`text-[11px] font-bold shrink-0 mt-0.5 ${
                        enabled ? 'text-indigo-700' : 'text-slate-400'
                      }`}
                    >
                      {enabled ? '적용' : '해제'}
                    </span>
                  </button>
                );
              })}
            </div>

            {config.planRules.summaryBullets.length > 0 && (
              <div className="pt-3 border-t border-slate-200 space-y-1.5">
                <p className="text-xs font-semibold text-slate-700">
                  파악된 계획 핵심 요약
                </p>
                <ul className="space-y-1 text-xs text-slate-600 list-disc pl-4">
                  {config.planRules.summaryBullets.map((bullet, idx) => (
                    <li key={idx} className="leading-relaxed">
                      {bullet}
                    </li>
                  ))}
                </ul>
                {config.planRules.customNotes && (
                  <p className="text-xs text-slate-500 pt-1">
                    기타 협의 사항: {config.planRules.customNotes}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Homeroom Teacher & 6-Digit Auth Code Table + Collaborative Invite Link (Item 2) */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base font-bold text-slate-900">
                학급별 담임교사 및 6자리 인증번호
              </h2>
              {isMainAdminUser ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold text-indigo-800 bg-indigo-50 border border-indigo-200 rounded">
                  <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                  메인 관리자 권한 · 전체 인증번호 열람 가능
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded">
                  <Lock className="w-3 h-3" aria-hidden="true" />
                  담임교사 모드 · 본인 학급 인증번호만 표시
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              {isMainAdminUser
                ? '새 워크스페이스마다 암호학적으로 안전한 6자리 동적 인증번호가 자동 생성됩니다. 인증번호를 복사해 동학년 교사들에게 공유해 주세요.'
                : '보안을 위해 본인 담당 학급의 6자리 인증번호만 표시되며, 다른 반 인증번호는 비공개 처리됩니다.'}
            </p>
          </div>
          {isMainAdminUser && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCopyAllCodes}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors whitespace-nowrap"
              >
                {copiedAllCodes ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                    전체 인증번호 복사됨
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    전체 인증번호 복사
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={onPreviewTeacherMode}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-lg transition-colors whitespace-nowrap"
              >
                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                담임 화면 미리보기
              </button>
              <button
                type="button"
                onClick={onRegenerateAllCodes}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                전체 인증번호 재발급
              </button>
            </div>
          )}
        </div>

        {/* Collaborative Invite Link Generator Bar (Main Admin Only - Item 2) */}
        {isMainAdminUser && (
          <div className="px-6 py-4 bg-indigo-50/55 border-b border-indigo-100 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0 mt-0.5">
                  <Link2 className="w-4 h-4" aria-hidden="true" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-indigo-950 flex items-center gap-2 flex-wrap">
                    담임교사 공동작업 접속 링크 생성
                    {roomId && isRoomConnected && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold text-emerald-800 bg-emerald-100 border border-emerald-200 rounded-full">
                        <Users className="w-3 h-3" aria-hidden="true" />
                        공동작업 방 활성화됨{lastSyncedAt ? ` · 동기화 ${lastSyncedAt}` : ''}
                      </span>
                    )}
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    링크를 받은 다른 반 담임교사는 접속 시 <strong>6자리 인증 로그인 창</strong>만 보이며, 본인 반 명단·평가 입력 내용이 실시간으로 메인 관리자 화면에 함께 반영됩니다.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {(!roomId || !isRoomConnected) && (
                  <button
                    type="button"
                    onClick={onReconnectRoom}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-amber-900 bg-amber-100 border border-amber-300 hover:bg-amber-200 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    {roomId ? '관리자 비밀번호로 방 다시 연결' : '기존 방 불러오기'}
                  </button>
                )}
                {roomId && isRoomConnected && (
                  <button
                    type="button"
                    disabled={isSyncingRoom}
                    onClick={onSyncRoomNow}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-indigo-800 bg-white border border-indigo-200 hover:bg-indigo-50 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${isSyncingRoom ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    최신 내용 동기화
                  </button>
                )}
                <button
                  type="button"
                  disabled={
                    isCreatingRoom ||
                    !config.schoolVerified ||
                    !config.schoolCode ||
                    serverReady === false
                  }
                  title={
                    !config.schoolVerified
                      ? '먼저 상단에서 교육부(NEIS) 초등학교 검색 및 인증을 완료해 주세요.'
                      : '학교 행정표준코드가 결합된 격리 공동작업 링크 생성'
                  }
                  onClick={onCreateInviteLink}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 rounded-lg shadow-2xs transition-colors whitespace-nowrap"
                >
                  {isCreatingRoom ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      링크 생성 중...
                    </>
                  ) : !config.schoolVerified ? (
                    <>
                      <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                      학교 인증 후 링크 생성
                    </>
                  ) : (
                    <>
                      <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                      {roomId ? '새 접속 링크 다시 생성' : '담임교사 접속 링크 생성'}
                    </>
                  )}
                </button>
              </div>
            </div>

            <ServerSetupPanel onStatusChange={setServerReady} />
            {roomId && !isRoomConnected && (
              <p className="text-xs font-semibold text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                공동작업 방이 서버에 있지만 현재 연결이 끊긴 상태입니다. 담임 입력 내용을 받으려면 관리자 비밀번호로 다시 연결해 주세요.
              </p>
            )}
            {roomInviteUrl && isRoomConnected && (
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 bg-white border border-indigo-200 rounded-xl p-2.5">
                <input
                  type="text"
                  readOnly
                  value={roomInviteUrl}
                  aria-label="생성된 담임교사 공동작업 접속 링크"
                  onFocus={(e) => e.currentTarget.select()}
                  className="flex-1 px-3 py-1.5 text-xs font-mono text-indigo-950 bg-slate-50 border border-slate-200 rounded-lg select-all"
                />
                <button
                  type="button"
                  onClick={handleCopyInviteLink}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  {copiedInviteUrl ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                      접속 링크 복사됨
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      접속 링크 복사
                    </>
                  )}
                </button>
              </div>
            )}
            {roomCode && isRoomConnected && (
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 bg-emerald-50 border border-emerald-200 rounded-xl p-2.5">
                <div className="flex-1 min-w-0">
                  <p className="text-[11px] font-bold text-emerald-950 flex items-center gap-2 flex-wrap">
                    방 코드
                    <span className="font-mono text-base tracking-widest text-emerald-900 bg-white border border-emerald-200 rounded-md px-2 py-0.5">
                      {roomCode}
                    </span>
                  </p>
                  <p className="text-[10px] text-emerald-900/80 mt-0.5">
                    링크를 잃어버려도 첫 화면의 &lsquo;링크 없이 다시 들어가기&rsquo;에서 방 코드 + 6자리 인증번호(담임) 또는 관리자 비밀번호(관리자)로 들어올 수 있어요.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(roomCode).then(
                      () => onNotify(`방 코드 ${roomCode}를 복사했습니다.`),
                      () => onNotify('방 코드를 직접 적어 두세요.')
                    );
                  }}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-bold text-emerald-950 bg-white border border-emerald-300 hover:bg-emerald-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  방 코드 복사
                </button>
              </div>
            )}
            {roomAdminUrl && isRoomConnected && (
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 bg-amber-50 border border-amber-200 rounded-xl p-2.5">
                <div className="flex-1 min-w-0">
                  <p className="text-[11px] font-bold text-amber-950">
                    메인 관리자 전용 링크 (다른 PC에서 관리자 비밀번호만으로 바로 이어서 작업)
                  </p>
                  <p className="text-[10px] text-amber-900/80">
                    담임교사에게 보내지 마세요. 링크만으로는 열리지 않고 관리자 비밀번호가 꼭 필요합니다.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(roomAdminUrl).then(
                      () => {
                        setCopiedAdminUrl(true);
                        window.setTimeout(() => setCopiedAdminUrl(false), 2000);
                      },
                      () => undefined
                    );
                  }}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-bold text-amber-950 bg-white border border-amber-300 hover:bg-amber-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  {copiedAdminUrl ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                      관리자 링크 복사됨
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      관리자 링크 복사
                    </>
                  )}
                </button>
              </div>
            )}
            <div
              role="note"
              aria-label="접속 링크 보관 안내"
              className="flex items-start gap-2.5 bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-3"
            >
              <BookmarkCheck className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="text-xs text-rose-950 space-y-1">
                <p className="font-bold">
                  접속 링크는 반드시 별도의 보관 장소에 저장해 두세요.
                </p>
                <ul className="list-disc pl-4 space-y-0.5 text-rose-900/90">
                  <li>
                    <strong>같은 링크로 접속해야 같은 작업 방</strong>으로 들어가 이어서 작업할 수 있습니다. (방 번호가 링크 안에 들어 있어요)
                  </li>
                  <li>
                    담임교사 접속 링크와 메인 관리자 전용 링크를 복사해 <strong>메모장·학교 메신저 내게 쓰기·개인 문서</strong> 등 다시 찾을 수 있는 곳에 보관해 주세요.
                  </li>
                  <li>
                    브라우저 기록·캐시를 지우거나 다른 PC·다른 주소로 접속하면 이 화면의 링크가 보이지 않을 수 있습니다. 보관한 링크로 접속하면 됩니다.
                  </li>
                  <li>
                    <strong>'새 접속 링크 다시 생성'</strong>을 누르면 이전 링크와 인증번호는 더 이상 쓸 수 없고, 담임교사에게 새 링크를 다시 보내야 합니다.
                  </li>
                </ul>
              </div>
            </div>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <th className="py-3 px-6">학급</th>
                <th className="py-3 px-4">담임교사 성함</th>
                <th className="py-3 px-4">메인 관리자 지정</th>
                <th className="py-3 px-4">인증번호 (6자리)</th>
                <th className="py-3 px-4">입력 현황</th>
                <th className="py-3 px-4">반영 상태</th>
                <th className="py-3 px-6 text-right">작업</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {homerooms.map((hr) => {
                const classStudents = students.filter((s) => s.homeroomId === hr.id);
                const maleCount = classStudents.filter((s) => s.gender === 'M').length;
                const femaleCount = classStudents.length - maleCount;
                const isCopied = copiedId === hr.id;
                const isMainAdmin = config.mainAdminHomeroomId === hr.id;
                const isOwnClass = authenticatedHomeroomId === hr.id;
                const canSeeAuthCode = isMainAdminUser || isOwnClass;

                return (
                  <tr
                    key={hr.id}
                    className={`transition-colors ${
                      isMainAdmin
                        ? 'bg-indigo-50/60 hover:bg-indigo-50/90'
                        : isOwnClass
                        ? 'bg-emerald-50/50 hover:bg-emerald-50/80'
                        : 'hover:bg-slate-50/80'
                    }`}
                  >
                    <td className="py-3 px-6 font-semibold text-slate-900 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <span>{hr.classNumber}반</span>
                        {isMainAdmin && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold text-indigo-800 bg-indigo-100 border border-indigo-300 rounded-md">
                            <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                            메인 관리자
                          </span>
                        )}
                        {!isMainAdminUser && isOwnClass && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold text-emerald-800 bg-emerald-100 border border-emerald-300 rounded-md">
                            내 담당 반
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      {isMainAdminUser ? (
                        <input
                          type="text"
                          value={hr.teacherName}
                          onChange={(e) => onUpdateTeacherName(hr.id, e.target.value)}
                          placeholder="담임 성함 입력"
                          aria-label={`${hr.classNumber}반 담임교사 성함`}
                          className="w-36 px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg font-medium text-slate-900 focus:border-indigo-500"
                        />
                      ) : (
                        <span className="text-sm font-medium text-slate-800">
                          {hr.teacherName || '미입력'}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {isMainAdmin ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-bold text-white bg-indigo-600 rounded-md">
                          <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                          총괄 관리자 지정됨
                        </span>
                      ) : isMainAdminUser ? (
                        <button
                          type="button"
                          onClick={() => onSetMainAdmin(hr.id)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-300 hover:border-indigo-400 hover:text-indigo-700 hover:bg-indigo-50/50 rounded-md transition-colors"
                        >
                          <ShieldCheck className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                          메인 관리자 지정
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400">-</span>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      {canSeeAuthCode && hr.authCode ? (
                        <div className="inline-flex items-center gap-1.5">
                          <code className="font-mono text-sm font-bold tracking-[0.2em] text-indigo-700 bg-indigo-50/70 px-2.5 py-1 rounded-md tabular-nums">
                            {hr.authCode}
                          </code>
                          <button
                            type="button"
                            onClick={() => handleCopyCode(hr)}
                            title="인증번호 복사"
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-indigo-700 bg-white border border-indigo-200 hover:bg-indigo-50 rounded-md transition-colors whitespace-nowrap"
                          >
                            {isCopied ? (
                              <>
                                <Check
                                  className="w-3 h-3 text-emerald-600"
                                  aria-hidden="true"
                                />
                                복사됨
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" aria-hidden="true" />
                                인증번호 복사
                              </>
                            )}
                          </button>
                          {isMainAdminUser && (
                            <button
                              type="button"
                              onClick={() => onRegenerateCode(hr.id)}
                              title="인증번호 재발급"
                              className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors"
                            >
                              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold tracking-[0.2em] text-slate-400 bg-slate-100 px-2.5 py-1 rounded-md">
                          <Lock className="w-3 h-3" aria-hidden="true" />
                          ••••••
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700 tabular-nums whitespace-nowrap">
                      <span className="font-semibold text-slate-900">
                        {classStudents.length}명
                      </span>
                      <span className="mx-1.5 text-slate-300">·</span>
                      <span className="text-sky-700 font-semibold">남 {maleCount}</span>
                      <span className="mx-1 text-slate-300">/</span>
                      <span className="text-rose-700 font-semibold">여 {femaleCount}</span>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {hr.status === 'submitted' ? (
                        <span className="text-xs font-semibold text-emerald-700">
                          반영 완료
                        </span>
                      ) : hr.status === 'in_progress' ? (
                        <span className="text-xs font-semibold text-amber-700">
                          입력 중
                        </span>
                      ) : (
                        <span className="text-xs font-medium text-slate-500">
                          미입력
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-6 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        {isMainAdminUser ? (
                          <>
                            <button
                              type="button"
                              onClick={() => onGoToLogin(hr.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:text-indigo-700 hover:bg-indigo-50 rounded-md transition-colors"
                            >
                              <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                              인증 화면
                            </button>
                            <button
                              type="button"
                              onClick={() => onQuickEnterClass(hr.id)}
                              className="px-2.5 py-1.5 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-md transition-colors"
                            >
                              바로 입력
                            </button>
                          </>
                        ) : isOwnClass ? (
                          <button
                            type="button"
                            onClick={() => onQuickEnterClass(hr.id)}
                            className="px-2.5 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded-md transition-colors"
                          >
                            내 반 평가 이동
                          </button>
                        ) : (
                          <span className="text-xs text-slate-400">접근 제한</span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Safe Confirmation Modal for Reset */}
      {confirmReset && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-dialog-title"
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4 shadow-lg">
            <h3 id="reset-dialog-title" className="text-base font-bold text-slate-900">
              초기 샘플 데이터로 복원하시겠습니까?
            </h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              현재 수정된 학교 정보, 반편성 기준, 담임 설정 및 학생 평가 내역이 모두 초기화되고 샘플초등학교 3학년 6개 반(129명) 샘플 데이터로 되돌아갑니다.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
              >
                취소
              </button>
              <button
                type="button"
                onClick={() => {
                  onResetSampleData();
                  setConfirmReset(false);
                }}
                className="px-4 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg transition-colors"
              >
                초기 데이터 복원
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Safe Confirmation Modal for Clearing All Students */}
      {confirmClearAll && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="clear-all-dialog-title"
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4 shadow-lg">
            <h3
              id="clear-all-dialog-title"
              className="text-base font-bold text-slate-900"
            >
              전 학년 학생 명단({totalStudents}명)을 모두 삭제하시겠습니까?
            </h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              학교 기본 정보, 반편성 기준, 담임교사 성함과 6자리 인증번호는 유지되며 입력된 예시 학생 명단만 깨끗이 비워집니다. (필요 시 언제든 샘플 데이터 복원이 가능합니다.)
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmClearAll(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
              >
                취소
              </button>
              <button
                type="button"
                onClick={() => {
                  onClearAllStudents();
                  setConfirmClearAll(false);
                }}
                className="px-4 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg transition-colors"
              >
                전 학년 명단 전체 삭제
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
};
