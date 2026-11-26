import { GoogleGenAI, Type } from '@google/genai';

export interface AnalyzedPlanResult {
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
}

export interface AnalyzePlanInput {
  planText?: unknown;
  pdfBase64?: unknown;
  fileName?: unknown;
}

const MAX_TEXT_LENGTH = 30000;
const MAX_PDF_BYTES = 3 * 1024 * 1024; // 3 MB (Vercel 함수 요청 한도 4.5MB 이내)

// Simple in-memory sliding-window rate limiter per client IP
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 15;
const MAX_TRACKED_CLIENTS = 5000;
const rateBuckets = new Map<string, number[]>();

export function checkRateLimit(
  clientKey: string,
  maxRequests: number = RATE_LIMIT_MAX_REQUESTS
): boolean {
  const now = Date.now();
  if (rateBuckets.size > MAX_TRACKED_CLIENTS) rateBuckets.clear();
  const timestamps = (rateBuckets.get(clientKey) ?? []).filter(
    (ts) => now - ts < RATE_LIMIT_WINDOW_MS
  );
  if (timestamps.length >= maxRequests) {
    rateBuckets.set(clientKey, timestamps);
    return false;
  }
  timestamps.push(now);
  rateBuckets.set(clientKey, timestamps);
  return true;
}

export class PlanAnalyzerError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

export async function analyzeClassAssignmentPlan(
  input: AnalyzePlanInput
): Promise<AnalyzedPlanResult> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new PlanAnalyzerError(
      '서버에 GEMINI_API_KEY 환경 변수가 설정되어 있지 않습니다. Vercel 프로젝트 Settings > Environment Variables에 GEMINI_API_KEY를 등록하면 AI 분석을 쓸 수 있습니다. (AI 분석 없이도 오른쪽 규칙을 직접 켜고 끌 수 있습니다)',
      503
    );
  }

  const hasText =
    typeof input.planText === 'string' && input.planText.trim().length > 0;
  const hasPdf =
    typeof input.pdfBase64 === 'string' && input.pdfBase64.trim().length > 0;

  if (!hasText && !hasPdf) {
    throw new PlanAnalyzerError(
      '분석할 반편성 계획 텍스트를 입력하거나 PDF 파일을 업로드해 주세요.',
      400
    );
  }

  const parts: Array<
    { text: string } | { inlineData: { mimeType: string; data: string } }
  > = [];

  if (hasPdf) {
    const rawBase64 = (input.pdfBase64 as string)
      .replace(/^data:application\/pdf;base64,/i, '')
      .replace(/\s+/g, '');

    if (!/^[A-Za-z0-9+/=]+$/.test(rawBase64)) {
      throw new PlanAnalyzerError('유효하지 않은 PDF 파일 데이터입니다.', 400);
    }

    const decodedBuffer = Buffer.from(rawBase64, 'base64');
    if (decodedBuffer.length === 0 || decodedBuffer.length > MAX_PDF_BYTES) {
      throw new PlanAnalyzerError(
        'PDF 파일 크기는 최대 3MB 이하만 업로드할 수 있습니다.',
        413
      );
    }

    // Verify PDF magic header (%PDF-)
    const headerAscii = decodedBuffer.subarray(0, 5).toString('ascii');
    if (headerAscii !== '%PDF-') {
      throw new PlanAnalyzerError(
        'PDF 형식(%PDF-)이 아닌 파일입니다. 정상적인 PDF 문서를 업로드해 주세요.',
        400
      );
    }

    parts.push({
      inlineData: {
        mimeType: 'application/pdf',
        data: rawBase64,
      },
    });
  }

  if (hasText) {
    const cleanText = (input.planText as string).trim();
    if (cleanText.length > MAX_TEXT_LENGTH) {
      throw new PlanAnalyzerError(
        `계획 텍스트는 최대 ${MAX_TEXT_LENGTH.toLocaleString()}자까지 입력할 수 있습니다.`,
        400
      );
    }
    parts.push({
      text: `[학교 반편성 계획 텍스트]\n${cleanText}`,
    });
  }

  parts.push({
    text: `위 초등학교 학급 반편성 계획 문서(텍스트 또는 PDF)를 정밀하게 분석하여 아래 JSON 스키마에 맞춰 기준 항목을 추출하세요.
- 문서에 명시되거나 취지에 부합하는 항목은 true, 명시적으로 금지하거나 반대로 적힌 경우 false로 판단하고, 언급이 없더라도 초등학교 표준 기본값(동명이인 분리, 쌍생아 의견 존중, 학습/생활 균등 배정 등)을 합리적으로 판단해 주세요.
- summaryBullets에는 문서에서 추출한 핵심 편성 원칙을 한국어 3~7개 문장으로 간결하게 정리해 주세요.
- detectedClassCount는 문서에 편성 학급 수(예: 5개 반, 6학급 등)가 명확히 적혀 있으면 2~12 사이의 정수로, 명시되어 있지 않으면 0으로 반환하세요.`,
  });

  const ai = new GoogleGenAI({
    apiKey,
  });

  const response = await ai.models.generateContent({
    model: process.env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash',
    contents: { parts },
    config: {
      systemInstruction:
        '당신은 대한민국 초등학교 학급 반편성 계획서를 분석하여 구조화된 편성 규칙 JSON으로 추출하는 전문가입니다. 반환된 JSON 외의 부가 설명을 출력하지 마세요.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          genderOffsetRotation: {
            type: Type.BOOLEAN,
            description:
              '남학생은 자기 반 가나다순 시작, 여학생은 +1반에서 시작하여 순환 편성하는 규칙 여부',
          },
          separateSameName: {
            type: Type.BOOLEAN,
            description: '동명이인은 같은 학급에 편성하지 않는 규칙 여부',
          },
          respectTwinPreference: {
            type: Type.BOOLEAN,
            description: '쌍생아는 학부모(보호자) 의견을 존중하여 동일/분리 배정 여부',
          },
          balanceAcademicAndBehavior: {
            type: Type.BOOLEAN,
            description:
              '학습부진아·기초학력부진·난독증 및 생활지도 어려움 학생 고른 배정 여부',
          },
          recordAdjustmentNote: {
            type: Type.BOOLEAN,
            description: '조정한 학생의 조정 사유를 비고란에 표시하는 규칙 여부',
          },
          koreanClassNames: {
            type: Type.BOOLEAN,
            description: '임시 학급명을 가, 나, 다, 라, 마, 바 순으로 표기하는 규칙 여부',
          },
          transferPlannedAtBottom: {
            type: Type.BOOLEAN,
            description:
              '전출이 확실한 전출 예정 학생은 반을 표기하여 명단 맨 마지막에 기재하는 규칙 여부',
          },
          compensateTransferHeadcount: {
            type: Type.BOOLEAN,
            description:
              '전출 예정자를 재적에 포함하되 빠질 것을 예상해 해당 학급에 인원수를 더 배정하는 규칙 여부',
          },
          specialClassMinHeadcount: {
            type: Type.BOOLEAN,
            description:
              '특수학급 대상 학생이 배정된 반은 전 학급 동일 인원인 경우를 제외하고 가장 적은 인원수로 배정하는 규칙 여부',
          },
          detectedClassCount: {
            type: Type.INTEGER,
            description: '문서에 명시된 학급 수(2~12). 명시되지 않았으면 0.',
          },
          summaryBullets: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: '문서에서 파악한 핵심 반편성 기준 요약 목록 (한국어)',
          },
          customNotes: {
            type: Type.STRING,
            description: '기타 학교별 특이사항 또는 동학년 협의 사항 요약',
          },
        },
        required: [
          'genderOffsetRotation',
          'separateSameName',
          'respectTwinPreference',
          'balanceAcademicAndBehavior',
          'recordAdjustmentNote',
          'koreanClassNames',
          'transferPlannedAtBottom',
          'compensateTransferHeadcount',
          'specialClassMinHeadcount',
          'detectedClassCount',
          'summaryBullets',
          'customNotes',
        ],
      },
    },
  });

  const rawJson = (response.text ?? '').trim();
  if (!rawJson) {
    throw new PlanAnalyzerError('AI 분석 결과를 생성하지 못했습니다. 다시 시도해 주세요.', 502);
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rawJson) as Record<string, unknown>;
  } catch {
    throw new PlanAnalyzerError('분석 결과 형식을 해석하지 못했습니다. 다시 시도해 주세요.', 502);
  }

  const rawCount = Number(parsed.detectedClassCount);
  const detectedClassCount =
    Number.isInteger(rawCount) && rawCount >= 2 && rawCount <= 12 ? rawCount : null;

  const summaryBullets = Array.isArray(parsed.summaryBullets)
    ? parsed.summaryBullets
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .slice(0, 10)
    : [];

  return {
    genderOffsetRotation: Boolean(parsed.genderOffsetRotation),
    separateSameName: Boolean(parsed.separateSameName),
    respectTwinPreference: Boolean(parsed.respectTwinPreference),
    balanceAcademicAndBehavior: Boolean(parsed.balanceAcademicAndBehavior),
    recordAdjustmentNote: Boolean(parsed.recordAdjustmentNote),
    koreanClassNames: Boolean(parsed.koreanClassNames),
    transferPlannedAtBottom: Boolean(parsed.transferPlannedAtBottom),
    compensateTransferHeadcount: Boolean(parsed.compensateTransferHeadcount),
    specialClassMinHeadcount: Boolean(parsed.specialClassMinHeadcount),
    detectedClassCount,
    summaryBullets,
    customNotes: typeof parsed.customNotes === 'string' ? parsed.customNotes.trim() : '',
  };
}
