# 목표 플래너 (goal-planner)

1년 목표 > 주간 계획 > 일일 할 일을 계층으로 연결하고, 칸반 보드에서 드래그 앤 드롭으로 할 일 상태(`Todo` → `Doing` → `Done`)를 바꾸면 주간 진행률과 1년 목표 달성률이 즉시 다시 계산되는 개인 생산성 앱입니다.

- 1년 목표 / 주간 계획 / 할 일 CRUD (하위 항목이 있는 상위 항목은 안내 메시지와 함께 삭제 차단, 일괄 삭제·이동 옵션 제공)
- 할 일 마감일은 상위 주간 계획 기간 안에서만 선택 가능 (폼 min/max + 클라이언트 검증 + API 검증)
- 진행률 = Done 수 / 전체 수 × 100, 분모가 0이면 "할 일 없음"
- 미완료 할 일 이월(다음 날 / 차주), 달성률 대시보드

요구사항은 [docs/PRD.md](docs/PRD.md), 구현 계획은 [docs/PLAN.md](docs/PLAN.md) 를 참고하세요.

## 기술 스택

Next.js 16 (App Router) · TypeScript · MongoDB + Mongoose 9 · TanStack Query v5 · dnd-kit · zod · Vitest + Testing Library · Playwright · mongodb-memory-server

## 설치

필요: Node.js 20 이상 (마이그레이션 스크립트는 22.18 이상), npm, MongoDB (로컬 또는 Atlas)

```bash
npm install
```

## MONGODB_URI 설정

앱은 `MONGODB_URI` 환경변수 하나로 DB 에 연결합니다. Next.js 는 **프로젝트 루트**(`package.json` 이 있는 디렉토리)의
`.env.local` / `.env` 만 읽습니다. `src/` 등 하위 디렉토리에 둔 `.env` 는 읽히지 않으니 주의하세요.

```bash
cp .env.example .env.local   # 프로젝트 루트에 생성 (.env* 는 .gitignore 대상, 커밋되지 않음)
```

`.env.local` 의 값을 사용하는 DB 에 맞게 바꿉니다.

- **로컬 MongoDB**

  ```bash
  # 예: Homebrew 로 설치한 경우
  brew services start mongodb-community
  ```

  ```dotenv
  MONGODB_URI=mongodb://127.0.0.1:27017/goal-planner
  ```

- **MongoDB Atlas**: Atlas 콘솔에서 클러스터 생성 → Database Access 에서 사용자 생성 → Network Access 에 접속 IP 허용 → Connect › Drivers 의 연결 문자열을 복사하고 경로에 DB 이름을 붙입니다.

  ```dotenv
  MONGODB_URI=mongodb+srv://<user>:<password>@<cluster>.mongodb.net/goal-planner?retryWrites=true&w=majority
  ```

`MONGODB_URI` 가 없으면 API 호출 시 "MONGODB_URI 환경변수가 설정되지 않았습니다" 오류가 납니다.
단위 테스트와 E2E 는 `mongodb-memory-server` 를 쓰므로 `MONGODB_URI` 없이 실행되며, 설정해 둔 실제 DB 에는 접근하지 않습니다.

## 인증 (GitHub OAuth 로그인)

모든 화면과 API 는 로그인이 필요하며, 각 사용자는 **본인의 목표 / 주간 계획 / 할 일만** 조회·수정·삭제할 수 있습니다.
외부 인증 라이브러리 없이 GitHub OAuth Web flow 를 직접 구현했습니다.

### 설정

1. GitHub 에서 OAuth App 을 만듭니다 (Homepage `http://localhost:3000`,
   Authorization callback URL `http://localhost:3000/auth/github/callback`). 자세한 절차는 [docs/GITHUB_OAUTH.md](docs/GITHUB_OAUTH.md).
2. 프로젝트 루트 `.env.local` 에 값을 넣습니다 (`.env.example` 참고, `.env*` 는 커밋되지 않음).

   ```dotenv
   GITHUB_CLIENT_ID=<Client ID>
   GITHUB_CLIENT_SECRET=<Client Secret>
   APP_BASE_URL=http://localhost:3000
   ```

   - `APP_BASE_URL` 로 `redirect_uri`(`${APP_BASE_URL}/auth/github/callback`) 를 만듭니다. GitHub 에 등록한 callback URL 과,
     브라우저에서 실제로 여는 주소와 정확히 같아야 합니다 (`localhost` 와 `127.0.0.1` 은 서로 다른 origin 입니다).
   - 선택: `SESSION_TTL_DAYS`(기본 7일). `GITHUB_OAUTH_BASE_URL` / `GITHUB_API_BASE_URL` 은 테스트용 목 서버 지정에만 씁니다.
   - Client Secret 은 코드·문서에 적지 말고 환경변수로만 주입합니다. 값이 없으면 로그인 화면에 설정 안내가 표시됩니다.
3. 환경변수를 바꾼 뒤에는 개발 서버를 재시작합니다.

### 로그인 흐름

1. 로그인하지 않고 보호된 화면(`/`, `/goals`, `/weeks`, `/today`, `/dashboard`)에 접근하면 `/login?next=<원래 경로>` 로 이동합니다.
   API 는 세션이 없거나 유효하지 않으면 `401 UNAUTHORIZED` 를 반환합니다.
2. **GitHub 로 로그인** → `GET /auth/github`: 무작위 `state` 를 httpOnly 쿠키에 저장하고 GitHub 승인 화면(scope `read:user`)으로 보냅니다.
3. GitHub 가 `GET /auth/github/callback?code&state` 로 돌려보내면 `state` 를 쿠키와 비교하고(불일치 시 `/login?error=invalid_state`),
   code 를 access token 으로 교환해 `GET /user` 로 사용자 정보를 받아 username · avatar_url 을 DB(User)에 저장합니다.
   access token 은 저장하지 않습니다.
4. 세션을 만들고 `gp_session` 쿠키(httpOnly, SameSite=Lax, 프로덕션은 Secure)를 설정한 뒤 `next` 경로(같은 오리진 상대 경로만 허용)로 이동합니다.
   DB 에는 세션 토큰의 sha256 해시만 저장됩니다.
5. 상단 메뉴에 username 과 avatar 가 표시됩니다. **로그아웃**(`POST /auth/logout`)은 DB 의 세션 문서를 삭제하고 쿠키를 만료시키므로,
   이전 쿠키 값을 다시 보내도 401 입니다.

### 실제 GitHub 연동: 자동 검증되지 않음

**실제 github.com 과의 라이브 연동은 이 저장소의 자동 테스트로 검증되지 않았습니다.** 단위 테스트는 GitHub 호출을 목으로 대체하고,
E2E 는 로컬 목 GitHub 서버(`e2e/mock-github.mjs`)만 사용합니다 (실제 OAuth App 자격증명이 필요하기 때문). 처음 사용할 때 직접 해야 할 일:

1. GitHub OAuth App 생성 (위 "설정" 1).
2. `.env.local` 에 `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `APP_BASE_URL`, `MONGODB_URI` 설정.
3. `npm run dev` 후 브라우저로 **직접 한 번 로그인**해 GitHub 승인 → `/goals` 복귀 → 상단 username/avatar 표시 → 로그아웃까지 확인.
4. 로그인 전 데이터가 있었다면 첫 로그인 후 아래 "기존 데이터 마이그레이션" 을 실행 (실행 전에는 기존 데이터가 보이지 않는 것이 정상).

## 실행 / 스크립트

| 명령 | 설명 |
| --- | --- |
| `npm run dev` | 개발 서버 (http://localhost:3000) |
| `npm run build` | 프로덕션 빌드 |
| `npm start` | 빌드 결과 실행 (`npm run build` 후) |
| `npm test` | Vitest 단위·API·컴포넌트 테스트 (`src/**/*.test.ts(x)`, `scripts/**/*.test.ts`, 인메모리 MongoDB) |
| `npm run test:e2e` | Playwright E2E (`e2e/`) |
| `npm run lint` | ESLint |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run migrate:user-id -- <github-username> [--dry-run]` | 기존 데이터에 소유자(userId) 부여 (아래 "기존 데이터 마이그레이션") |

### E2E 테스트

처음 한 번 브라우저를 설치합니다.

```bash
npx playwright install chromium
```

`npm run test:e2e` 는 `e2e/server.mjs` 를 웹 서버로 띄웁니다. 이 스크립트는 mongodb-memory-server 로 임시 MongoDB 를 시작하고,
**목 GitHub 서버**(`e2e/mock-github.mjs`, `127.0.0.1:3101`)를 띄운 뒤 `next build` → `next start -p 3100` 을 실행합니다.
앱에는 `MONGODB_URI`(인메모리 DB), `GITHUB_OAUTH_BASE_URL` / `GITHUB_API_BASE_URL`(목 서버), 더미 `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET`,
`APP_BASE_URL=http://127.0.0.1:3100` 을 환경변수로 주입합니다. 환경변수가 `.env*` 파일보다 우선하므로 `.env.local` 의 실제 DB 와
실제 GitHub 자격증명은 사용되지 않으며, 이 값들이 `127.0.0.1` 이 아니면 서버가 시작을 거부합니다. 테스트는 브라우저가
`127.0.0.1` 밖으로 요청하면 실패합니다 (github.com 호출 없음). 이미 떠 있는 서버는 재사용하지 않습니다.

목 GitHub 는 `GET /login/oauth/authorize`(일회용 code 발급 후 `redirect_uri` 로 302), `POST /login/oauth/access_token`
(code·client_id·secret·redirect_uri 검증), `GET /user`(Bearer 토큰)를 흉내 냅니다. 테스트는 `POST /__test__/next-user` 로 다음에 로그인할
사용자(alice / bob)를 지정합니다 (`e2e/helpers.ts` 의 `loginAs`).

- 포트 변경: `E2E_PORT=3200 E2E_MOCK_GITHUB_PORT=3201 npm run test:e2e`
- 방금 빌드했다면 빌드 생략: `E2E_SKIP_BUILD=1 npm run test:e2e`

검증 시나리오 `e2e/core-flow.spec.ts` (각각 alice 로 로그인한 뒤 시작):

1. 목표 생성 → 주간 계획 생성 → 할 일 2개 생성 → 하나를 Done 컬럼으로 실제 마우스 드래그 → 주간 진행률 50%, 목표 달성률 50%
2. 주간 계획 기간 밖 마감일 입력 거부 (min/max, 검증 메시지, API 400)
3. 주간 계획이 있는 목표 삭제가 안내 메시지와 함께 차단

`e2e/auth.spec.ts`:

1. 미로그인 `/goals` → `/login?next=%2Fgoals` → GitHub 로 로그인(목) → 콜백 → `/goals` + username/avatar 표시 → 목표 생성 →
   로그아웃 → `/goals` 접근 시 다시 `/login`, 이전 세션 쿠키로 `/api/goals` 401
2. bob 으로 로그인하면 alice 의 목표가 목록·API 에 없고 alice 의 목표 id 로 조회/수정/삭제가 404, alice 로 다시 로그인하면 bob 의 데이터가 보이지 않음
3. 콜백을 변조한 state 로 호출하면 `/login?error=invalid_state` 이고 로그인되지 않음

## 기존 데이터 마이그레이션 (userId 부여)

로그인 기능 도입 전에 저장한 목표 / 주간 계획 / 할 일에는 소유자(`userId`)가 없습니다. 앱은 소유자가 없는 데이터를
**어떤 사용자에게도 보여 주지 않으므로**(fail closed), 아래 마이그레이션을 실행하기 전까지 기존 데이터는 화면과 API 에
나타나지 않습니다. 데이터가 사라진 것이 아니라 아직 주인이 정해지지 않은 상태입니다.

순서:

1. GitHub OAuth App 을 만들고 프로젝트 루트 `.env.local` 에 `MONGODB_URI`, GitHub Client ID / Secret 을 설정합니다
   ([docs/GITHUB_OAUTH.md](docs/GITHUB_OAUTH.md)).
2. 앱(`npm run dev`)에서 **GitHub 로 한 번 로그인**합니다. 이때 DB 에 사용자가 만들어집니다.
   사용자가 없으면 마이그레이션은 "먼저 GitHub 로 한 번 로그인" 안내와 함께 아무것도 바꾸지 않고 실패(exit code 1)합니다.
3. 바뀔 건수를 먼저 확인합니다 (쓰기 없음).

   ```bash
   npm run migrate:user-id -- <github-username> --dry-run
   ```

4. 실제로 실행합니다.

   ```bash
   npm run migrate:user-id -- <github-username>
   ```

동작:

- `MONGODB_URI` 는 환경변수, 없으면 현재 디렉터리(프로젝트 루트)의 `.env.local` 에서 읽습니다. 출력에는 DB 호스트만 표시하고 자격 증명은 출력하지 않습니다.
- username 은 대소문자를 구분하지 않고 정확히 일치하는 사용자를 찾습니다(GitHub username 은 대소문자 비구분).
  대소문자만 다른 사용자가 여럿이면 모호하므로 아무것도 바꾸지 않고 실패합니다.
- `userId` 가 없거나 `null` 인 Goal / WeeklyPlan / Task 에만 그 사용자의 id 를 넣습니다. 이미 `userId` 가 있는 문서(다른 사용자 포함)는 바꾸지 않습니다.
- 멱등입니다. 다시 실행하면 0건 변경이고, 중간에 끊겨도 그대로 다시 실행하면 됩니다(컬렉션마다 독립된 필터라 실행 순서와 무관하게 결과가 같음).
- 실행 후 무결성 점검을 출력합니다: 주간 계획과 상위 목표, 할 일과 상위 주간 계획의 소유자가 다른 건수. 다른 사용자의 목표/계획 밑에 있던 레거시 데이터는 고치지 않고 경고만 합니다.
- 구현: `scripts/migrate-user-id.mts`(CLI) → `scripts/lib/assign-user-id.mts`(로직). 추가 의존성 없이 Node 의 TypeScript 실행(type stripping, Node 22.18+ / 23.6+)으로 동작합니다.
  사용자 격리 플러그인을 우회하는 유일한 파일은 `scripts/lib/assign-user-id.mts` 이며 ESLint 와 `src/lib/auth/scope-guard.test.ts` 가 이를 강제합니다.

되돌리기 (필요할 때만 mongosh 에서 직접 실행합니다. 코드로는 제공하지 않습니다). 마이그레이션 전부터 그 사용자 소유였던 데이터까지
지우지 않도록, **실행 전에** 레거시 문서의 `_id` 를 저장해 두고 그 목록으로만 되돌리세요.

```js
// mongosh "<MONGODB_URI>"  — 마이그레이션 실행 전
const legacy = {
  goals: db.goals.find({ userId: null }, { _id: 1 }).toArray().map((d) => d._id),
  weeklyplans: db.weeklyplans.find({ userId: null }, { _id: 1 }).toArray().map((d) => d._id),
  tasks: db.tasks.find({ userId: null }, { _id: 1 }).toArray().map((d) => d._id),
};
// 되돌릴 때 (같은 셸 세션, 또는 저장해 둔 목록으로)
for (const name of ["goals", "weeklyplans", "tasks"]) {
  db[name].updateMany({ _id: { $in: legacy[name] } }, { $unset: { userId: "" } });
}
```

되돌리면 그 데이터는 다시 아무에게도 보이지 않습니다.

## 디렉토리 구조

```text
.
├── docs/                 PRD, 구현 계획
├── e2e/                  Playwright E2E (server.mjs: 인메모리 DB + 목 GitHub + 앱 실행, mock-github.mjs, helpers.ts, *.spec.ts)
├── scripts/              운영 스크립트 (migrate-user-id.mts: 기존 데이터 userId 마이그레이션)
├── playwright.config.ts
├── vitest.config.mts     Vitest (src/**/*.test.ts(x), scripts/**/*.test.ts)
└── src/
    ├── app/              App Router 페이지와 API 라우트
    │   ├── api/          goals, weekly-plans, tasks(/status, /carry-over), dashboard
    │   ├── goals/        /goals, /goals/[goalId]
    │   ├── weeks/        /weeks, /weeks/[weekId] (칸반)
    │   ├── today/        /today (일일 칸반)
    │   └── dashboard/    /dashboard
    ├── components/       공용 UI (ProgressBar, Modal, Loading, ErrorMessage, EmptyState …)
    ├── features/         기능별 UI·훅·API 클라이언트 (goal, weekly-plan, task, kanban, carry-over, dashboard)
    ├── lib/              DB 연결, 날짜·검증·진행률 계산, 서버 서비스(lib/server)
    ├── models/           Mongoose 모델 (Goal, WeeklyPlan, Task)
    ├── test/             테스트 헬퍼 (인메모리 MongoDB, 렌더 헬퍼)
    └── types/            공용 타입
```
