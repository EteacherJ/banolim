import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3, ChevronDown, ChevronUp } from 'lucide-react';
import { NewClassStats } from '../types/classAssignment';

interface SpecialTraitsChartPanelProps {
  classStats: NewClassStats[];
}

type ChartScope = 'all' | 'academic' | 'behavior';

interface TraitSeriesConfig {
  key:
    | 'specialClass'
    | 'adhd'
    | 'violence'
    | 'basicLearning'
    | 'dyslexia'
    | 'underachiever';
  label: string;
  color: string;
  group: 'behavior' | 'academic';
}

const TRAIT_SERIES: TraitSeriesConfig[] = [
  { key: 'specialClass', label: '특수학급', color: '#7C3AED', group: 'behavior' },
  { key: 'adhd', label: 'ADHD', color: '#D97706', group: 'behavior' },
  { key: 'violence', label: '폭력성', color: '#E11D48', group: 'behavior' },
  { key: 'basicLearning', label: '기초학력부진', color: '#0D9488', group: 'academic' },
  { key: 'dyslexia', label: '난독증', color: '#0284C7', group: 'academic' },
  { key: 'underachiever', label: '학습부진', color: '#2563EB', group: 'academic' },
];

interface ClassChartDatum {
  classLabel: string;
  distinctStudents: number;
  specialClass: number;
  adhd: number;
  violence: number;
  basicLearning: number;
  dyslexia: number;
  underachiever: number;
}

export const SpecialTraitsChartPanel: React.FC<SpecialTraitsChartPanelProps> = ({
  classStats,
}) => {
  const [isExpanded, setIsExpanded] = useState(true);
  const [scope, setScope] = useState<ChartScope>('all');

  const activeSeries = useMemo(() => {
    if (scope === 'academic') {
      return TRAIT_SERIES.filter((s) => s.group === 'academic');
    }
    if (scope === 'behavior') {
      return TRAIT_SERIES.filter((s) => s.group === 'behavior');
    }
    return TRAIT_SERIES;
  }, [scope]);

  const barData = useMemo<ClassChartDatum[]>(() => {
    return classStats.map((stat) => {
      let specialClass = 0;
      let adhd = 0;
      let violence = 0;
      let basicLearning = 0;
      let dyslexia = 0;
      let underachiever = 0;

      for (const s of stat.students) {
        if (s.traits.specialClass) specialClass++;
        if (s.traits.adhd) adhd++;
        if (s.traits.violence) violence++;
        if (s.academicTraits?.basicLearning) basicLearning++;
        if (s.academicTraits?.dyslexia) dyslexia++;
        if (s.academicTraits?.underachiever) underachiever++;
      }

      return {
        classLabel: stat.classLabel,
        distinctStudents: stat.specialNeedsTotal,
        specialClass,
        adhd,
        violence,
        basicLearning,
        dyslexia,
        underachiever,
      };
    });
  }, [classStats]);

  const donutData = useMemo(() => {
    return activeSeries.map((series) => {
      const value = barData.reduce((sum, row) => sum + row[series.key], 0);
      return {
        key: series.key,
        name: series.label,
        value,
        color: series.color,
      };
    });
  }, [activeSeries, barData]);

  const totalInstances = useMemo(
    () => donutData.reduce((sum, item) => sum + item.value, 0),
    [donutData]
  );

  const nonZeroDonutData = useMemo(
    () => donutData.filter((item) => item.value > 0),
    [donutData]
  );

  return (
    <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      {/* Header Strip */}
      <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200">
        <div className="flex items-center gap-2.5 min-w-0">
          <BarChart3
            className="w-4 h-4 text-indigo-600 shrink-0"
            aria-hidden="true"
          />
          <h2 className="text-sm font-bold text-slate-900 whitespace-nowrap">
            반별 특이사항 분포 현황
          </h2>
          <span className="hidden sm:inline text-xs text-slate-500 truncate">
            특수학급 · ADHD · 폭력성 · 기초학력부진 · 난독증 · 학습부진 실시간 연동
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {isExpanded && (
            <div
              role="group"
              aria-label="차트 표시 범위 선택"
              className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg"
            >
              {(
                [
                  { key: 'all', label: '전체 특이사항' },
                  { key: 'academic', label: '학력특이사항' },
                  { key: 'behavior', label: '특수·행동' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setScope(tab.key)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    scope === tab.key
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={() => setIsExpanded((prev) => !prev)}
            aria-expanded={isExpanded}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap"
          >
            {isExpanded ? (
              <>
                접기
                <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
              </>
            ) : (
              <>
                분포 차트 펼치기
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
              </>
            )}
          </button>
        </div>
      </div>

      {/* Charts Body */}
      {isExpanded && (
        <div className="p-4 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          {/* Left: Stacked Bar Chart per Class (7 cols) */}
          <div className="lg:col-span-7 flex flex-col">
            <div className="flex items-baseline justify-between mb-2">
              <p className="text-xs font-semibold text-slate-700">
                학급별 항목 분포 (누적 막대)
              </p>
              <span className="text-[11px] text-slate-500 tabular-nums">
                드래그 이동 시 즉시 갱신
              </span>
            </div>

            <div className="w-full h-[220px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={barData}
                  margin={{ top: 8, right: 12, left: -18, bottom: 0 }}
                  barSize={28}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    vertical={false}
                    stroke="#E2E8F0"
                  />
                  <XAxis
                    dataKey="classLabel"
                    tick={{ fontSize: 12, fill: '#334155', fontWeight: 600 }}
                    axisLine={{ stroke: '#CBD5E1' }}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: '#F1F5F9' }}
                    content={({ active, payload, label }) => {
                      if (!active || !payload || payload.length === 0) return null;
                      const row = payload[0]?.payload as ClassChartDatum | undefined;
                      const activeItems = payload.filter(
                        (entry) => Number(entry.value ?? 0) > 0
                      );
                      return (
                        <div className="bg-white border border-slate-200 rounded-lg px-3 py-2.5 shadow-md text-xs space-y-1.5 min-w-[150px]">
                          <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-1">
                            <span className="font-bold text-slate-900">{label}</span>
                            <span className="text-[11px] text-slate-500 tabular-nums">
                              특이학생 {row?.distinctStudents ?? 0}명
                            </span>
                          </div>
                          {activeItems.length === 0 ? (
                            <p className="text-[11px] text-slate-400">
                              해당 항목 없음
                            </p>
                          ) : (
                            <ul className="space-y-1">
                              {activeItems.map((item) => (
                                <li
                                  key={String(item.dataKey)}
                                  className="flex items-center justify-between gap-4 tabular-nums"
                                >
                                  <span className="flex items-center gap-1.5 text-slate-700">
                                    <span
                                      className="w-2 h-2 rounded-xs shrink-0"
                                      style={{ backgroundColor: item.color }}
                                    />
                                    {item.name}
                                  </span>
                                  <span className="font-semibold text-slate-900">
                                    {item.value}명
                                  </span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      );
                    }}
                  />
                  {activeSeries.map((series, idx) => (
                    <Bar
                      key={series.key}
                      dataKey={series.key}
                      name={series.label}
                      stackId="traits"
                      fill={series.color}
                      radius={
                        idx === activeSeries.length - 1 ? [4, 4, 0, 0] : [0, 0, 0, 0]
                      }
                    />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Right: Donut Chart + Tabular Breakdown (5 cols) */}
          <div className="lg:col-span-5 lg:border-l lg:border-slate-200 lg:pl-6 flex flex-col">
            <div className="flex items-baseline justify-between mb-2">
              <p className="text-xs font-semibold text-slate-700">
                학년 전체 항목 비중 (도넛)
              </p>
              <span className="text-[11px] text-slate-500 tabular-nums">
                총 {totalInstances}건 (복수 선택 포함)
              </span>
            </div>

            {totalInstances === 0 ? (
              <div className="h-[220px] flex items-center justify-center text-xs text-slate-400 bg-slate-50 rounded-lg border border-dashed border-slate-200">
                선택된 범위에 해당하는 특이사항 학생이 없습니다.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center h-auto sm:h-[220px]">
                <div className="sm:col-span-6 h-[190px] relative">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={nonZeroDonutData}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={48}
                        outerRadius={76}
                        paddingAngle={2}
                        stroke="#FFFFFF"
                        strokeWidth={2}
                      >
                        {nonZeroDonutData.map((entry) => (
                          <Cell key={entry.key} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip
                        formatter={(value: unknown, name: unknown) => [
                          `${value}건`,
                          String(name),
                        ]}
                        contentStyle={{
                          borderRadius: '8px',
                          borderColor: '#E2E8F0',
                          fontSize: '12px',
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                    <span className="text-[10px] text-slate-500">합계</span>
                    <span className="text-lg font-bold text-slate-900 tabular-nums">
                      {totalInstances}건
                    </span>
                  </div>
                </div>

                {/* Clean Tabular Legend */}
                <ul className="sm:col-span-6 divide-y divide-slate-100 text-xs">
                  {donutData.map((item) => {
                    const pct =
                      totalInstances > 0
                        ? Math.round((item.value / totalInstances) * 100)
                        : 0;
                    return (
                      <li
                        key={item.key}
                        className="py-1.5 flex items-center justify-between gap-2 tabular-nums"
                      >
                        <span className="flex items-center gap-2 text-slate-700 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-xs shrink-0"
                            style={{ backgroundColor: item.color }}
                            aria-hidden="true"
                          />
                          <span className="truncate font-medium">{item.name}</span>
                        </span>
                        <span className="font-mono text-[11px] text-slate-900 font-semibold shrink-0">
                          {item.value}명{' '}
                          <span className="text-slate-400 font-normal">
                            ({pct}%)
                          </span>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
