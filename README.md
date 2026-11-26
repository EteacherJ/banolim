# 스마트 반편성 (Smart Class Assignment)

초등학교 학년 진급 반편성을 동학년 담임교사들이 함께 진행하는 웹앱입니다.
메인 관리자(학년부장)가 학교·학급·인증번호를 설정하고, 각 담임은 **6자리 인증번호**로 자기 반만 입력·제출합니다.
모든 반이 제출되면 학년 전체 자동 편성 → 드래그 앤 드롭 미세 조정 → 엑셀(.xlsx) 출력 → 데이터 완전 삭제까지 한 흐름으로 진행됩니다.

---

## 1. 전체 흐름

| 단계 | 누가 | 하는 일 |
|---|---|---|
| 1. 학교·담임 설정 | 메인 관리자 | 잠금 비밀번호 설정 → 나이스 학교 검색·인증 → 학급 수·담임명·6자리 인증번호 → **공동작업 방 만들기(관리자 비밀번호)** → 담임 접속 링크 전달 |
| 2. 담임 인증 | 담임교사 | 링크 접속 → 6자리 인증번호 입력 (자기 반 데이터만 받음) |
| 3. 담임 평가·순위 | 담임교사 | 학생 추가·수정, 성별, 학습·생활·사회성 점수, 특수학급·ADHD·폭력성(복수 선택), 학폭·교우 갈등 분리, 쌍생아 동일/분리 → 실시간 반 내 순위 → **최종 반영(제출)** |
| 4. 학년 전체 편성 | 메인 관리자 | 고위험군 우선 분산 → 성별·순위 S자 배치 → 제약조건 자동 스왑 → 편집모드 드래그 앤 드롭(반별 인원·성비·특이사항 집계, 충돌 경고) → 엑셀 출력 |
| 5. 반편성 종료 | 메인 관리자 | **백업 파일 보관 여부 선택** → (예) 암호화 백업 다운로드 → 서버 데이터 삭제 → 이 브라우저의 프로그램 데이터 전체 삭제 |

---

## 2. 개인정보 보호 설계

- **서버(Supabase) 저장 데이터 암호화**: 학생 명단·점수·특성은 Vercel 서버에서 AES-256-GCM으로 암호화한 뒤 저장합니다. Supabase 대시보드에서도 내용을 읽을 수 없습니다.
- **DB 직접 접근 차단**: 테이블에 RLS를 켜고 정책을 두지 않아 브라우저용 키로는 접근할 수 없습니다. DB 키는 Vercel 서버 환경 변수에만 있습니다.
- **반별 접근 제한**: 담임은 자기 반 학생 정보만 받습니다. 다른 반은 분리 조건을 걸 때 필요한 이름·번호만 보이고, 점수·특성·메모는 전달되지 않습니다. 학년 전체 편성 화면은 메인 관리자만 사용합니다.
- **6자리 번호 대입 방지**: 연속 5회 틀리면 5분부터 잠금이 걸리고, 누적 30회가 되면 메인 관리자가 인증번호를 다시 발급하기 전까지 그 방의 담임 로그인이 차단됩니다. 인증번호를 다시 발급하면 기존 담임 세션도 바로 끊깁니다.
- **세션**: 서명된 토큰(관리자 12시간, 담임 8시간)은 화면 메모리에만 보관합니다. 관리자는 비밀번호로 어느 PC에서든 다시 연결할 수 있습니다.
- **관리자 PC 저장 데이터 암호화**: 잠금 비밀번호(8자 이상, 영문+숫자)에서 만든 키로 암호화합니다. 초기 비밀번호 `0000`으로는 아무것도 저장하지 않습니다.
- **자동 파기**: 서버 데이터는 마지막 수정 후 14일(임시 보관을 선택하면 24시간)이 지나면 자동 삭제됩니다.
- **완전 삭제**: 반편성 종료 시 서버의 방을 삭제한 뒤, `Clear-Site-Data` 헤더와 직접 삭제를 함께 써서 이 사이트가 브라우저에 남긴 저장소·캐시·쿠키·잠금 정보를 모두 지웁니다.
  ※ 다운로드 폴더에 저장된 **엑셀·백업 파일은 웹 프로그램이 지울 수 없으므로** 직접 삭제해야 합니다.
- **보안 헤더**: CSP, X-Frame-Options, Referrer-Policy(no-referrer), 검색엔진 노출 차단(noindex)을 적용했습니다.

---

## 3. 배포 방법 (GitHub → Supabase → Vercel)

### 3-1. Supabase 준비 (약 5분)
1. <https://supabase.com> 에서 새 프로젝트를 만듭니다. 리전은 **Northeast Asia (Seoul)** 을 권장합니다.
2. 왼쪽 메뉴 **SQL Editor**에서 [`supabase/schema.sql`](supabase/schema.sql) 내용을 전부 붙여넣고 **Run**을 누릅니다.
3. **Project Settings → API (API Keys)** 에서 다음 두 값을 복사해 둡니다.
   - Project URL → `SUPABASE_URL`
   - **secret key**(`sb_secret_...`) 또는 기존 **service_role** 키 → `SUPABASE_SECRET_KEY`
   - ⚠️ `anon`/`publishable` 키는 사용하지 않습니다.

### 3-2. 암호화 키 만들기
터미널에서 한 번 실행하고, 나온 값을 `DATA_ENCRYPTION_KEY`로 사용합니다. **이 값은 바꾸거나 잃어버리면 안 됩니다.**
```bash
# 맥 터미널 (가장 간단)
openssl rand -base64 32
# 또는 Node.js가 있으면
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

### 3-3. GitHub 업로드
```bash
cd smart-class-assignment-final
git init
git add .
git commit -m "스마트 반편성 최종본"
git branch -M main
git remote add origin https://github.com/<아이디>/<저장소이름>.git
git push -u origin main
```
`.env` 파일은 `.gitignore`에 들어 있어 업로드되지 않습니다. 저장소는 **Private**으로 만드는 것을 권장합니다.

### 3-4. Vercel 배포
1. Vercel → **Add New → Project** → 방금 올린 저장소 **Import**
2. Framework Preset: **Vite** (자동 인식), Build Command `npm run build`, Output `dist`
3. **Environment Variables**에 아래 값을 등록합니다.

| 이름 | 필수 | 값 |
|---|---|---|
| `SUPABASE_URL` | ✅ | Supabase Project URL |
| `SUPABASE_SECRET_KEY` | ✅ | Supabase secret(service_role) 키 |
| `DATA_ENCRYPTION_KEY` | ✅ | 3-2에서 만든 값 |
| `GEMINI_API_KEY` | 선택 | 계획서 AI 분석을 쓸 때만 |
| `GEMINI_MODEL` | 선택 | 기본값 `gemini-3.5-flash` |
| `NEIS_API_KEY` | 선택 | 나이스 학교 검색 결과를 늘릴 때 (없으면 최대 5건) |

4. **Deploy** (이미 배포했다면 환경 변수 등록 후 **Deployments → ⋯ → Redeploy** 필수) → 배포 주소로 접속해 잠금 비밀번호를 설정하면 바로 사용할 수 있습니다.
   - 서버 함수는 `vercel.json`에서 **서울 리전(icn1)** 으로 고정되어 있어 나이스(NEIS)와 Supabase(서울)에 빠르게 연결됩니다.
5. 앱의 [1. 학교·담임 설정] 화면에 **서버 설정 점검** 패널이 나타나면 ❌ 항목의 안내대로 고친 뒤 [설정 다시 확인]을 누르세요. 모두 통과하면 패널이 사라지고 담임 접속 링크를 만들 수 있습니다.
6. (권장) Vercel **Settings → Deployment Protection**에서 Preview 배포 보호를 켜 두세요.

> **학교 검색이 안 될 때:** 서버 → 나이스 연결이 실패하면 브라우저에서 나이스를 직접 조회하고, 그래도 안 되면 [학교 직접 입력]으로 진행할 수 있습니다. 공동작업 방은 무작위 코드로 분리되므로 직접 입력해도 보안에는 영향이 없습니다.

> 환경 변수에 `VITE_`를 붙이면 브라우저 코드에 노출되므로 절대 붙이지 마세요.

---

## 4. 로컬 실행·검증

```bash
npm install
cp .env.example .env   # Supabase 값을 비워 두면 로컬 메모리 저장소로 동작
npm run dev            # http://localhost:3000
npm run lint           # 타입 검사
npm test               # 보안·권한·학교검색 자동 테스트 (23개)
npm run build          # 배포용 빌드
```

---

## 5. 프로젝트 구조

```text
api/                 Vercel 서버 함수 (workspace·wipe·schools·analyze-plan·health)
server/
  securityCore.ts    암호화·서명 토큰·비밀번호 해시
  roomRepository.ts  Supabase 저장소 (로컬 개발 시 메모리)
  workspaceStore.ts  공동작업 방 권한·병합·잠금 로직
  httpHandlers.ts    API 공통 처리기, 사이트 데이터 삭제 헤더
supabase/schema.sql  테이블·RLS·잠금 함수
src/
  components/        화면 (설정·로그인·평가·학년 편성·종료 모달 등)
  utils/             편성 엔진, 엑셀 출력, 잠금·암호화 보관함, 백업 암호화
tests/               서버 보안·권한 테스트
server.ts            로컬 개발/자체 호스팅용 Express 서버
vercel.json          보안 헤더·라우팅
```

---

© 2026 TigerT. All rights reserved. · MIT License
