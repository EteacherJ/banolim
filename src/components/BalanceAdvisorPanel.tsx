import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Hand,
  Loader2,
  Scale,
  Settings2,
  Sparkles,
  Wand2,
} from 'lucide-react';
import type { SchoolConfig, Student } from '../types/classAssignment';
import {
  DEFAULT_BURDEN_WEIGHTS,
  TRAIT_KEYS,
  TRAIT_LABELS,
  burdenTolerance,
  computeClassBalance,
  findBalanceIssues,
  proposeMinimalSwaps,
  proposeSpecialFirst,
  type BalanceProposal,
  type BurdenWeights,
  type ClassBalance,
} from '../utils/balanceAdvisor';

interface BalanceAdvisorPanelProps {
  config: SchoolConfig;
  students: Student[];
  labelOf: (classNumber: number) => string;
  formatName: (name: string) => string;
  editMode: boolean;
  onEnableEditMode: () => void;
  onApplyMoves: (
    moves: Array<{ studentId: string; toClass: number; reason: string; swappedWithName?: string }>,
    label: string
  ) => void;
  onUpdateBurdenWeights: (next: BurdenWeights) => void;
}

const WEIGHT_FIELDS: Array<{ key: keyof BurdenWeights; label: string }> = [
  { key: 'comboAV', label: 'ADHD+폭력성' },
  { key: 'specialClass', label: '특수학급' },
  { key: 'violence', label: '폭력성' },
  { key: 'adhd', label: 'ADHD' },
  { key: 'basicLearning', label: '기초학력부진' },
  { key: 'underachiever', label: '학습부진' },
  { key: 'dyslexia', label: '난독증' },
  { key: 'relation', label: '분리 조건 1건' },
];

function spreadOf(list: ClassBalance[], pick: (b: ClassBalance) => number): number {
  const v = list.map(pick);
  return v.length ? Math.max(...v) - Math.min(...v) : 0;
}

function BalanceTable({
  balances,
  labelOf,
  compareTo,
  burdenLimit,
}: {
  balances: ClassBalance[];
  labelOf: (n: number) => string;
  compareTo?: ClassBalance[];
  burdenLimit: number;
}) {
  const hot = (pick: (b: ClassBalance) => number, b: ClassBalance, limit = 1) => {
    const vals = balances.map(pick);
    const max = Math.max(...vals);
    return max - Math.min(...vals) > limit && pick(b) === max;
  };
  const cell = (value: number, isHot: boolean, prev?: number, digits = 0) => (
    <td
      className={`px-2 py-1.5 text-center tabular-nums ${
        isHot ? 'bg-rose-100 text-rose-800 font-bold' : value > 0 ? 'text-slate-800' : 'text-slate-300'
      }`}
    >
      {value.toFixed(digits)}
      {prev !== undefined && prev !== value && (
        <span className="ml-0.5 text-[9px] font-semibold text-slate-400">({prev.toFixed(digits)})</span>
      )}
    </td>
  );
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200">
      <table className="w-full text-[11px]">
        <thead className="bg-slate-50 text-slate-600">
          <tr>
            <th className="px-2 py-1.5 text-left font-semibold">반</th>
            <th className="px-2 py-1.5 font-semibold">인원</th>
            <th className="px-2 py-1.5 font-semibold">남/여</th>
            <th className="px-2 py-1.5 font-semibold">평균</th>
            <th className="px-2 py-1.5 font-semibold text-indigo-700">부담 지수</th>
            {TRAIT_KEYS.map((k) => (
              <th key={k} className="px-2 py-1.5 font-semibold whitespace-nowrap">
                {TRAIT_LABELS[k]}
              </th>
            ))}
            <th className="px-2 py-1.5 font-semibold whitespace-nowrap">학력 합계</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {balances.map((b, i) => {
            const p = compareTo?.[i];
            return (
              <tr key={b.classNumber}>
                <td className="px-2 py-1.5 font-bold text-slate-900 whitespace-nowrap">{labelOf(b.classNumber)}</td>
                {cell(b.total, hot((x) => x.total, b), p?.total)}
                <td className="px-2 py-1.5 text-center tabular-nums text-slate-700 whitespace-nowrap">
                  <span className="text-sky-700">{b.male}</span>/<span className="text-rose-600">{b.female}</span>
                </td>
                {cell(b.avgScore, false, p?.avgScore, 2)}
                {cell(b.burden, hot((x) => x.burden, b, burdenLimit), p?.burden, 1)}
                {TRAIT_KEYS.map((k) => (
                  <React.Fragment key={k}>
                    {cell(
                      b.counts[k],
                      k === 'comboAV' ? b.counts[k] > 1 : hot((x) => x.counts[k], b),
                      p?.counts[k]
                    )}
                  </React.Fragment>
                ))}
                {cell(b.academicTotal, hot((x) => x.academicTotal, b), p?.academicTotal)}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export const BalanceAdvisorPanel: React.FC<BalanceAdvisorPanelProps> = ({
  config,
  students,
  labelOf,
  formatName,
  editMode,
  onEnableEditMode,
  onApplyMoves,
  onUpdateBurdenWeights,
}) => {
  const bw: BurdenWeights = { ...DEFAULT_BURDEN_WEIGHTS, ...(config.burdenWeights ?? {}) };
  const [open, setOpen] = useState(true);
  const [showWeights, setShowWeights] = useState(false);
  const [proposals, setProposals] = useState<{ sig: string; list: BalanceProposal[] } | null>(null);
  const [computing, setComputing] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);

  const classCount = config.classCount;
  const balances = useMemo(
    () => computeClassBalance(students, classCount, config.weights, bw),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [students, classCount, config.weights, JSON.stringify(bw)]
  );
  const issues = useMemo(() => findBalanceIssues(balances, labelOf, bw), [balances, labelOf, bw]);

  const signature = useMemo(
    () =>
      JSON.stringify([
        students.map((s) => [s.id, s.assignedClassNumber]),
        bw,
        classCount,
      ]),
    [students, bw, classCount]
  );
  const currentProposals = proposals && proposals.sig === signature ? proposals.list : null;

  const handleCompute = () => {
    setComputing(true);
    // 화면이 먼저 '계산 중'을 그리도록 한 박자 늦게 계산
    window.setTimeout(() => {
      const ctx = {
        classCount,
        weights: config.weights,
        rules: config.planRules,
        bw,
        labelOf,
      };
      try {
        setProposals({
          sig: signature,
          list: [proposeMinimalSwaps(students, ctx), proposeSpecialFirst(students, ctx)],
        });
      } finally {
        setComputing(false);
      }
    }, 30);
  };

  const assignedCount = students.filter((s) => s.assignedClassNumber).length;
  if (assignedCount === 0) return null;

  return (
    <section className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between gap-3 px-4 py-3 bg-slate-50 hover:bg-slate-100 text-left"
        aria-expanded={open}
      >
        <span className="flex items-center gap-2 min-w-0">
          <Scale className="w-4 h-4 text-indigo-600 shrink-0" aria-hidden="true" />
          <span className="text-sm font-bold text-slate-900">특이사항 균형 점검 · 자동 조정 제안</span>
          {issues.length > 0 ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold text-rose-800 bg-rose-100 rounded-md">
              <AlertTriangle className="w-3 h-3" aria-hidden="true" /> 쏠림 {issues.length}건
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold text-emerald-800 bg-emerald-100 rounded-md">
              <CheckCircle2 className="w-3 h-3" aria-hidden="true" /> 균형 양호
            </span>
          )}
        </span>
        {open ? (
          <ChevronUp className="w-4 h-4 text-slate-500" aria-hidden="true" />
        ) : (
          <ChevronDown className="w-4 h-4 text-slate-500" aria-hidden="true" />
        )}
      </button>

      {open && (
        <div className="p-4 space-y-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-slate-600">
                반별 유형 인원과 <b>지도 부담 지수</b>(학생별 부담 점수 합계)입니다. 반 사이 차이가 기준(유형별 1명, 부담 지수{' '}
                {burdenTolerance(bw)}점)을 넘는 칸은 <span className="font-bold text-rose-700">빨간색</span>으로 표시됩니다.
              </p>
              <button
                type="button"
                onClick={() => setShowWeights((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
              >
                <Settings2 className="w-3.5 h-3.5" aria-hidden="true" /> 부담 점수 설정
              </button>
            </div>
            {showWeights && (
              <div className="flex flex-wrap items-end gap-2 p-3 bg-slate-50 border border-slate-200 rounded-lg">
                {WEIGHT_FIELDS.map((f) => (
                  <label key={f.key} className="flex flex-col text-[11px] text-slate-600">
                    {f.label}
                    <input
                      type="number"
                      min={0}
                      max={10}
                      step={0.5}
                      value={bw[f.key]}
                      onChange={(e) => {
                        const v = Math.max(0, Math.min(10, Number(e.target.value) || 0));
                        onUpdateBurdenWeights({ ...bw, [f.key]: v });
                      }}
                      className="w-20 mt-0.5 px-2 py-1 text-xs border border-slate-300 rounded-md bg-white"
                    />
                  </label>
                ))}
                <button
                  type="button"
                  onClick={() => onUpdateBurdenWeights({ ...DEFAULT_BURDEN_WEIGHTS })}
                  className="px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 underline"
                >
                  기본값으로
                </button>
              </div>
            )}
            <BalanceTable balances={balances} labelOf={labelOf} burdenLimit={burdenTolerance(bw)} />
            {issues.length > 0 && (
              <ul className="space-y-1">
                {issues.map((i, idx) => (
                  <li key={idx} className="flex items-start gap-1.5 text-xs text-rose-800">
                    <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" />
                    {i.message}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            {(currentProposals ?? [null, null]).map((p, idx) => {
              const title =
                idx === 0 ? '자동 조정 제안 1 · 순위 존중 + 최소 교환' : '자동 조정 제안 2 · 특이사항 우선 분산';
              const desc =
                idx === 0
                  ? '지금 편성(담임 순위 S자 배치)을 유지하고, 같은 성별·비슷한 점수(±0.3, 부족하면 ±0.6) 학생끼리만 맞바꿔 쏠림을 줄입니다. 반별 인원·성비는 그대로입니다.'
                  : '부담 점수가 큰 학생부터 해당 유형이 가장 적은 반에 먼저 배치하고, 나머지 학생으로 인원·성비·평균을 다시 맞춥니다. 가장 고르게 나뉘지만 이동 학생이 많습니다.';
              return (
                <div
                  key={idx}
                  className={`flex flex-col rounded-xl border-2 p-3.5 space-y-2.5 ${
                    idx === 0 ? 'border-indigo-200 bg-indigo-50/40' : 'border-violet-200 bg-violet-50/40'
                  }`}
                >
                  <div className="flex items-center gap-1.5">
                    {idx === 0 ? (
                      <Sparkles className="w-4 h-4 text-indigo-600" aria-hidden="true" />
                    ) : (
                      <Wand2 className="w-4 h-4 text-violet-600" aria-hidden="true" />
                    )}
                    <h3 className="text-sm font-bold text-slate-900">{title}</h3>
                  </div>
                  <p className="text-[11px] text-slate-600 leading-relaxed">{desc}</p>
                  {!p ? (
                    <button
                      type="button"
                      onClick={handleCompute}
                      disabled={computing}
                      className="mt-auto inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold text-white bg-slate-800 hover:bg-slate-900 disabled:opacity-60 rounded-lg"
                    >
                      {computing && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                      {computing ? '계산 중...' : '제안 결과 미리보기'}
                    </button>
                  ) : (
                    <>
                      <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
                        <dt className="text-slate-500">쏠림 경고</dt>
                        <dd className="font-bold text-slate-900 tabular-nums">
                          {p.issuesBefore}건 → <span className={p.issuesAfter < p.issuesBefore ? 'text-emerald-700' : ''}>{p.issuesAfter}건</span>
                        </dd>
                        <dt className="text-slate-500">부담 지수 차이</dt>
                        <dd className="font-bold text-slate-900 tabular-nums">
                          {spreadOf(p.before, (b) => b.burden).toFixed(1)} → {spreadOf(p.after, (b) => b.burden).toFixed(1)}
                        </dd>
                        <dt className="text-slate-500">특이 학생 차이</dt>
                        <dd className="font-bold text-slate-900 tabular-nums">
                          {spreadOf(p.before, (b) => b.targetStudents)}명 → {spreadOf(p.after, (b) => b.targetStudents)}명
                        </dd>
                        <dt className="text-slate-500">이동 학생</dt>
                        <dd className="font-bold text-slate-900 tabular-nums">{p.moves.length}명</dd>
                        <dt className="text-slate-500">분리 조건 충돌</dt>
                        <dd className="font-bold text-slate-900 tabular-nums">
                          {p.conflictsBefore}건 → {p.conflictsAfter}건
                        </dd>
                      </dl>
                      <button
                        type="button"
                        onClick={() => setExpanded(expanded === p.id ? null : p.id)}
                        className="text-[11px] font-semibold text-indigo-700 underline text-left"
                      >
                        {expanded === p.id ? '변경 내용 접기' : '변경 내용·반별 결과 보기'}
                      </button>
                      <button
                        type="button"
                        disabled={p.moves.length === 0}
                        onClick={() => {
                          if (
                            window.confirm(
                              `${p.title}\n\n${p.moves.length}명의 반 배정을 변경합니다. 평가 점수는 바뀌지 않으며, [되돌리기]로 취소할 수 있습니다. 적용할까요?`
                            )
                          ) {
                            onApplyMoves(
                              p.moves.map((m) => ({
                                studentId: m.studentId,
                                toClass: m.toClass,
                                reason: m.reason,
                                swappedWithName: m.swappedWithName,
                              })),
                              idx === 0 ? '자동 조정 제안 1' : '자동 조정 제안 2'
                            );
                          }
                        }}
                        className={`mt-auto inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold text-white rounded-lg disabled:opacity-40 ${
                          idx === 0 ? 'bg-indigo-600 hover:bg-indigo-700' : 'bg-violet-600 hover:bg-violet-700'
                        }`}
                      >
                        {p.moves.length === 0 ? '바꿀 학생이 없습니다' : '이 제안 적용'}
                      </button>
                    </>
                  )}
                </div>
              );
            })}

            <div className="flex flex-col rounded-xl border-2 border-emerald-200 bg-emerald-50/40 p-3.5 space-y-2.5">
              <div className="flex items-center gap-1.5">
                <Hand className="w-4 h-4 text-emerald-600" aria-hidden="true" />
                <h3 className="text-sm font-bold text-slate-900">수동 편성</h3>
              </div>
              <ul className="text-[11px] text-slate-600 leading-relaxed list-disc list-inside space-y-1">
                <li>편집모드에서 학생 카드를 다른 반으로 끌면, 반 머리글에 <b>부담 지수 변화</b>가 미리 표시됩니다.</li>
                <li>학생 카드를 누르면 <b>균형 추천 교환 상대</b> 3명을 보여 주고 바로 맞바꿀 수 있습니다.</li>
                <li>위 점검표의 빨간 칸이 사라질 때까지 조정하세요.</li>
              </ul>
              <button
                type="button"
                onClick={onEnableEditMode}
                disabled={editMode}
                className="mt-auto inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-lg"
              >
                {editMode ? '편집모드 사용 중' : '편집모드 켜고 직접 조정'}
              </button>
            </div>
          </div>

          {currentProposals &&
            currentProposals
              .filter((p) => p.id === expanded)
              .map((p) => (
                <div key={p.id} className="space-y-2 rounded-lg border border-slate-200 p-3">
                  <h4 className="text-xs font-bold text-slate-900">{p.title} · 적용 후 반별 결과 (괄호: 현재)</h4>
                  <BalanceTable balances={p.after} compareTo={p.before} labelOf={labelOf} burdenLimit={burdenTolerance(bw)} />
                  <h4 className="text-xs font-bold text-slate-900 pt-1">이동 학생 {p.moves.length}명</h4>
                  <ul className="grid grid-cols-1 md:grid-cols-2 gap-1 text-[11px] text-slate-700">
                    {p.moves.map((m) => (
                      <li key={m.studentId} className="flex items-center gap-1.5">
                        <span className={m.gender === 'M' ? 'text-sky-700 font-bold' : 'text-rose-600 font-bold'}>
                          {formatName(m.name)}
                        </span>
                        <span className="tabular-nums">
                          {labelOf(m.fromClass)} → <b>{labelOf(m.toClass)}</b>
                        </span>
                        <span className="text-slate-500 truncate">· {m.reason}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
        </div>
      )}
    </section>
  );
};
