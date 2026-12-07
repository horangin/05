현재 할 일 앱에 github OAuthh 로그인을 추가해줘.

## 완료 조건 ( Acceptance Criteria)

-[ ] Github OAuth App 설정 가인드 또는 .env.example 제공 -[ ] /auth/github, /auth/github/callback 라우트 동작 -[ ] 로그인 후 GitHub username, avatar_url 을 DB에 저장 -[ ] 로그인 하지 않는 사용자는 할 일 목록에 접근 불가 (401 또는 리디이렉트) -[ ] 로그인 사용자는 본인의 할 일만 조회/수정/삭제 가능 -[ ] 로그아웃 시 세션 완전 삭제 -[ ] 기존 할 일 데이터 스키마에 user_id 컬럼 추가 및 마이그레이션

## 하지 말아야 할 것

- 기존 할 일 CRUD 로직 변경 금지
- 하드코딩된 CLIENT_SECRET 금지
- 미완성 상태로 "완료" 라고 보고하지 말 것
