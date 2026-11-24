# 스마트 반편성 (Smart Class Assignment)

초등학교 학년 진급 반편성을 공정하고 체계적으로 진행할 수 있는 웹 애플리케이션입니다.  
학교·담임 설정부터 6자리 인증 입력, 실시간 2분할 평가·순위 산출, 학년 전체 자동 반편성 및 드래그 앤 드롭 미세 조정, 엑셀(`.xlsx`) 출력까지 하나의 흐름으로 지원합니다.

---

## 주요 기능

1. **1단계 · 학교·담임 설정 & 관리자 보안**
   - 메인 관리자 초기 잠금화면(초기 비밀번호 `0000`, 잠금화면 내 개인 비밀번호 즉시 설정) 및 자동 잠금 시간(5분·10분·20분) 설정
   - 현재 학급 수와 편성예정 학급 수(2~12반) 개별 설정 및 메인 관리자(학년부장) 지정
   - 담임교사별 6자리 인증번호 관리(메인 관리자는 전체 열람, 일반 담임교사는 본인 학급만 열람) 및 **담임교사 공동작업 접속 링크 생성**
   - 학교 반편성 계획서 텍스트 입력 또는 PDF 업로드를 통한 기준 자동 분석 및 규칙 적용
2. **2단계 · 담임 인증**
   - 일반 담임교사 접속 시 6자리 인증 로그인 창만 표시되어 본인 담당 학급 화면으로 안전하게 진입
3. **3단계 · 담임 평가·순위**
   - 상단 요약 바 + 남학생(자기반 시작) · 여학생(+1반 시작) 실시간 편성 현황표 화면 고정·플로팅 지원
   - 학습·생활·사회성 가중치 반영 실시간 순위표(남/여 분리) 및 동점자 드래그/화살표 순위 조정
   - 특수학급, ADHD, 폭력성, 기초학력부진, 난독증, 학습부진, 전출 예정, 분리/합반(쌍생아) 조건 관리
4. **4단계 · 학년 전체 편성**
   - 상단 제어·필터 바 화면 고정 및 가~마반별 실시간 남·여 배치 현황·기존 반별(남/여) 인원 표시
   - 충돌·성비 편차·인원 편차·특수학급 최소인원·특이사항 과밀 감지 시 **개별 수정 알림창** 자동 안내
   - 기존 반별 필터(`선택 반만 보기` / `전체 중 강조 보기`), 드래그 앤 드롭 이동·맞교환, 근거 점수 자동 보정, 되돌리기(Undo)
   - `recharts` 기반 학급별 특이사항 분포 시각화 및 최종 반편성표 엑셀(`.xlsx`) 출력

---

## 기술 스택

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Recharts, Lucide React
- **Excel Export**: `write-excel-file`
- **Backend / Serverless API**: Express (로컬 개발·자체 호스팅) & Vercel Serverless Functions (`/api/analyze-plan`, `/api/health`)
- **AI Plan Analysis**: Google GenAI SDK (`@google/genai`, 서버 전용)

---

## 로컬 실행 방법

### 1. 의존성 설치

```bash
npm install
```

### 2. 환경 변수 설정

`.env.example`을 복사하여 `.env` 파일을 생성한 뒤 서버 전용 API 키를 입력합니다.

```bash
cp .env.example .env
```

```env
GEMINI_API_KEY="여기에_본인의_API_키를_입력"
```

> **주의**: `GEMINI_API_KEY`는 반드시 서버 전용 환경 변수로만 사용하며, 절대 `VITE_` 접두사를 붙이거나 `.env` 파일을 GitHub에 커밋하지 마세요.

### 3. 개발 서버 실행

```bash
npm run dev
```

브라우저에서 `http://localhost:3000`으로 접속합니다.

### 4. 타입 검사 및 프로덕션 빌드

```bash
npm run lint
npm run build
```

---

## GitHub 업로드 방법

다운로드한 ZIP 파일의 압축을 푼 폴더(`smart-class-assignment`)에서 아래 명령어를 순서대로 실행하세요.

```bash
git init
git add .
git commit -m "feat: 스마트 반편성 웹앱 초기 업로드"
git branch -M main
git remote add origin https://github.com/<본인_깃허브_아이디>/<저장소_이름>.git
git push -u origin main
```

---

## Vercel 웹앱 배포 방법

1. [Vercel](https://vercel.com)에 로그인한 뒤 **Add New → Project**를 클릭합니다.
2. GitHub에 업로드한 저장소를 선택하고 **Import**합니다.
3. **Environment Variables** 항목에 아래 환경 변수를 추가합니다.
   - **Name**: `GEMINI_API_KEY`
   - **Value**: 발급받은 Gemini API 키 *(반편성 계획서 PDF/텍스트 AI 분석 기능 사용 시 필수)*
4. **Deploy**를 클릭하면 `vercel.json` 설정에 따라 자동으로 빌드 및 배포됩니다.

---

## 보안 및 개인정보 보호 설계

- **API 키 서버 격리**: 모든 외부 AI API 호출은 서버 프록시(`/api/analyze-plan`)를 통해서만 수행되며 클라이언트 번들에 키가 포함되지 않습니다.
- **민감 파일 커밋 방지**: `.gitignore`에 `.env`, `.env.*`, `*.key`, `*.pem` 등이 기본 제외되어 있습니다.
- **HTTP 보안 헤더**: `vercel.json` 및 `server.ts`에 `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, API `Cache-Control: no-store`가 적용되어 있습니다.
- **요청 속도 제한 및 파일 검증**: PDF 업로드 시 크기 제한(10MB)과 매직 헤더(`%PDF-`) 검증, IP 기준 요청 속도 제한이 적용되어 있습니다.

---

## 프로젝트 구조

```text
smart-class-assignment/
├── .github/workflows/ci.yml   # GitHub Actions 자동 타입검사·빌드 CI
├── api/
│   ├── analyze-plan.ts        # Vercel Serverless 반편성 계획 분석 API
│   ├── health.ts              # Vercel Serverless 헬스체크 API
│   └── workspace.ts           # Vercel Serverless 담임교사 공동작업 방 API
├── public/
│   └── favicon.svg            # 웹앱 파비콘
├── server/
│   ├── githubPackager.ts      # GitHub 배포용 ZIP 패키저
│   ├── planAnalyzer.ts        # 서버 전용 계획서 분석 로직
│   └── workspaceStore.ts      # 담임교사 공동작업 방·인증 저장소
├── src/
│   ├── components/            # 4단계 화면 및 모달 컴포넌트
│   ├── data/                  # 초기 샘플 데이터
│   ├── types/                 # TypeScript 도메인 타입
│   ├── utils/                 # 반편성 알고리즘 엔진 및 엑셀 출력
│   ├── App.tsx                # 메인 애플리케이션 상태 및 흐름
│   └── main.tsx               # React 진입점
├── server.ts                  # 로컬·프로덕션 Express 서버
├── vercel.json                # Vercel 배포·보안헤더·라우팅 설정
├── vite.config.ts             # Vite 빌드 설정
├── .env.example               # 환경 변수 템플릿
├── .gitignore                 # Git 제외 규칙
└── package.json               # 패키지 및 스크립트 설정
```

## License

MIT License
