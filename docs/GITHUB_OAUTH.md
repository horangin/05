# GitHub OAuth 로그인 설정 가이드

이 앱은 외부 인증 라이브러리 없이 GitHub OAuth Web flow 를 직접 구현한다. 로그인하려면 GitHub OAuth App 을 만들고 Client ID / Client Secret 을 환경변수로 설정해야 한다.

## 1. GitHub OAuth App 만들기

1. GitHub 에 로그인한 뒤 **Settings > Developer settings > OAuth Apps > New OAuth App** 으로 이동한다.
   (조직 소유로 만들려면 조직의 Settings > Developer settings > OAuth Apps)
2. 다음 값을 입력한다.

   | 항목 | 로컬 개발 값 |
   | --- | --- |
   | Application name | 자유 (예: `goal-planner (local)`) |
   | Homepage URL | `http://localhost:3000` |
   | Authorization callback URL | `http://localhost:3000/auth/github/callback` |

3. **Register application** 을 누른다.
4. 생성된 앱 화면에서 **Client ID** 를 복사하고, **Generate a new client secret** 으로 Client Secret 을 발급해 복사한다. Secret 은 이 화면에서 한 번만 보이므로 바로 저장한다.

## 2. `.env.local` 설정

프로젝트 루트(`package.json` 옆)의 `.env.local` 에 값을 넣는다. `.env.example` 을 복사해 시작하면 된다. `.env*` 파일은 `.gitignore` 에 포함되어 있으므로 커밋되지 않는다.

```bash
GITHUB_CLIENT_ID=<복사한 Client ID>
GITHUB_CLIENT_SECRET=<복사한 Client Secret>
APP_BASE_URL=http://localhost:3000
```

- `APP_BASE_URL` 은 OAuth `redirect_uri`(`${APP_BASE_URL}/auth/github/callback`) 를 만드는 데 쓰인다. 비워 두면 요청 URL 의 origin 을 사용한다. GitHub 에 등록한 Authorization callback URL 과 정확히 일치해야 한다.
- `SESSION_TTL_DAYS`(선택) 로 세션 수명을 조정할 수 있다. 기본 7일.
- `GITHUB_OAUTH_BASE_URL`, `GITHUB_API_BASE_URL`(선택) 은 테스트/E2E 에서 목 서버를 가리킬 때만 쓴다. 기본값은 `https://github.com`, `https://api.github.com`.
- 환경변수를 바꾼 뒤에는 개발 서버를 재시작한다.

Client ID/Secret 이 설정되지 않은 상태에서 `/auth/github` 에 접근하면 503 과 함께 이 문서를 안내하는 오류가 반환된다.

## 3. 동작 확인

1. `npm run dev` 로 서버를 띄운다.
2. 브라우저에서 `http://localhost:3000/auth/github` 로 이동하면 GitHub 승인 화면으로 이동한다 (요청 scope: `read:user`).
3. 승인 후 `/auth/github/callback` 을 거쳐 앱(`/`)으로 돌아오고, `GET /api/auth/me` 가 `{ id, username, avatarUrl }` 를 반환한다.
4. 로그아웃은 `POST /auth/logout` 이다. 서버의 세션 문서가 삭제되고 세션 쿠키가 만료된다.

로그인 후 특정 페이지로 돌아가려면 `/auth/github?next=/weeks` 처럼 같은 오리진의 상대 경로를 넘긴다. 외부 URL(`https://...`, `//...`) 은 무시되고 `/` 로 이동한다.

## 4. 프로덕션 배포

- 배포 도메인용 OAuth App 을 따로 만들거나 기존 앱의 URL 을 교체한다.
  - Homepage URL: `https://<배포 도메인>`
  - Authorization callback URL: `https://<배포 도메인>/auth/github/callback`
- 배포 환경의 환경변수에 `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `APP_BASE_URL=https://<배포 도메인>` 을 설정한다.
- 프로덕션(`NODE_ENV=production`) 에서는 세션 쿠키에 `Secure` 속성이 붙으므로 HTTPS 로 서비스해야 한다.

## 보안 메모

- Client Secret 은 코드나 문서에 적지 않고 환경변수로만 주입한다. 유출되면 GitHub 에서 즉시 재발급한다.
- GitHub access token 은 사용자 정보 조회에만 쓰고 저장하지 않는다.
- 세션 쿠키에는 무작위 토큰만 있고 DB 에는 그 sha256 해시만 저장된다. 세션은 만료 시각이 지나면 TTL 인덱스로 자동 삭제된다.
