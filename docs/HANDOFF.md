# 작업 기록 (2026-12-06 기준)

## 현재 상태 한눈에
- **할 일 앱 본체(US-001~007): 완료.** lint / typecheck / build 통과, 단위 테스트 235개, Playwright E2E 3개 통과.
- **GitHub OAuth 로그인: 시작만 됨, 미완료.** 코드 변경 0건. (아래 "진행 중" 참고)
- git 커밋은 하지 않았음. 이 폴더는 홈 디렉터리 git 저장소 안의 untracked 폴더라서 `git diff`로 변경을 볼 수 없음.

## 오늘 한 일
1. 목표 > 주간 계획 > 할 일 앱 구현 (칸반 드래그, 이월, 종료 주간 스냅샷, 대시보드, 삭제 옵션, README, E2E). 독립 리뷰어 승인 + deslop 완료.
2. `src/.env` → 루트 `.env.local` 로 이동 (Next.js 는 루트의 `.env*`만 읽음).
3. **M1 수정:** 목표 달성률이 `/goals` 와 `/dashboard` 에서 다르던 문제. 종료된 주는 스냅샷, 진행 중인 주는 실시간이라는 규칙을 `getEffectivePlanProgressMap` 한 함수로 통합.
4. **M2 수정:** 같은 주간 계획 안으로의 이월은 복제/`carried_over` 없이 마감일만 이동(응답에 `moved` 배열 추가). 다른 계획으로의 이월은 기존 동작 유지. `docs/PRD.md`, `docs/PLAN.md` 에 한 줄 반영.
5. **`/weeks` 에서 주간 계획 추가가 안 되던 문제 수정:** 추가 폼이 `/goals/[목표]` 에만 있었음. `/weeks` 상단에 상위 목표 선택 + 추가 폼 추가 (수정/삭제는 기존 목록에서 동작). `WeeksView.test.tsx` 5개 추가, `list-screen-states.test.tsx` 단언을 "나온 알림/상태 모두 같은 문구"로 조정.

## 완료: GitHub OAuth 로그인 (요구사항: `docs/LOGIN.md`)
- AUTH-001~005 구현 완료, 독립 리뷰어(architect) APPROVED, deslop 완료(변경 없음), 마이그레이션 CLI 포함.
  - 인증 코어: `/auth/github`, `/auth/github/callback`, `POST /auth/logout`, `GET /api/auth/me` (직접 구현, 새 의존성 없음, 세션은 MongoDB에 해시로 저장)
  - 소유권 격리: Goal/WeeklyPlan/Task 에 `userId`, Mongoose 플러그인 + AsyncLocalStorage 로 강제, 모든 `/api` 인증 필수(401), `src/lib/server/*` 는 변경 없음
  - 마이그레이션: `npm run migrate:user-id -- <github-username> [--dry-run]`
  - UI: `/login`, `src/proxy.ts` 리다이렉트, 내비의 username/avatar/로그아웃, 401 시 로그인 화면 이동
  - E2E: 목 GitHub 서버, 6개 통과(기존 3 + 인증 3)
- 상태: lint / typecheck / build 통과, 단위 테스트 623개, E2E 6개 통과.
- **검증되지 않은 것:** 실제 github.com 연동(목 서버만), 실DB 마이그레이션 실행, Safari/Firefox.
- 리뷰어가 남긴 미해결 항목: M1(프로덕션에서 GitHub 엔드포인트 오버라이드 env 무검증), L1~L9(인증 전 DB 연결 순서, no-store 헤더, 로그아웃 Origin 검사, 재로그인 시 이전 세션 미폐기, 동시 첫 로그인 E11000 재시도, 정적 가드 사각, 다중 탭 state 충돌 등).

## 사용자가 해야 할 일
1. GitHub OAuth App 생성 (Homepage `http://localhost:3000`, Callback `http://localhost:3000/auth/github/callback`) — `docs/GITHUB_OAUTH.md` 참고.
2. Client ID / Secret 을 루트 `.env.local` 에 설정 (커밋 금지).
3. `npm run dev` 로 직접 GitHub 로그인 한 번 확인.
4. 첫 로그인 후 `npm run migrate:user-id -- <본인 GitHub username> --dry-run`, 이어서 본 실행. 이 전에는 기존 데이터가 보이지 않음(의도).

## 알려진 한계 / 메모
- 대시보드 차트는 브라우저에서 눈으로 확인하지 못함(컴포넌트 테스트와 빌드로만 확인).
- 칸반 키보드 드래그는 화살표를 여러 번 눌러야 컬럼이 바뀜. 카드의 상태 select 가 대체 수단.
- 계획 기간이 7일보다 길면 "차주" 이월도 같은 계획 안이라 날짜 이동으로 처리됨.
- 상태 변경과 이월이 동시에 일어나는 경쟁 조건, cascade 삭제의 트랜잭션 부재는 미해결(범위 밖).
- `npm run test:e2e` / `npm run build` 는 `.next` 를 다시 빌드하므로 떠 있는 dev 서버(3000)가 이상해지면 재시작.
- dev 서버(PID 20160)가 localhost:3000 에서 아직 실행 중일 수 있음.
