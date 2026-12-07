-- =====================================================================
-- 머문 시간 · 사람/자동 검사 구분 · 열림 확인 · 일부 차단 감지 — 한 번만 실행
-- Supabase 대시보드 → SQL Editor → New query 에 붙여넣고 Run
-- (기존 방문 기록은 그대로 남고, 칸만 추가돼요. 여러 번 실행해도 괜찮아요)
--
-- type 'leave'   : 첫 화면에 머문 시간(dur, 초) · 스크롤 · 마우스 · 키 조작 횟수(act) · 자동화 브라우저 표시(auto)
--                  · 열리는 화면(LOADING)이 끝나고 첫 화면이 뜬 시각(ready, ms. 비어 있으면 끝내 안 뜬 것)
-- type 'blocked' : 열리지 않은 것 (target: 'youtube' · 'pdf' · 'hero-photo' · 'hero-text' · 'file:파일 이름' · 'error:오류 내용')
-- =====================================================================

-- 체류 시간 칸 (analytics-dwell.sql을 안 돌렸어도 되게 함께 만듦)
alter table public.events add column if not exists dur   int check (dur between 0 and 7200);
alter table public.events add column if not exists page  int check (page between 0 and 5000);
alter table public.events add column if not exists pages int check (pages between 0 and 5000);

alter table public.events add column if not exists act  int check (act between 0 and 10000);   -- 조작 횟수 (0.5초에 한 번까지만 셈)
alter table public.events add column if not exists auto boolean;                              -- 자동화 브라우저(navigator.webdriver)
alter table public.events add column if not exists ready int check (ready between 0 and 600000); -- 첫 화면이 뜬 시각(ms)

alter table public.events drop constraint if exists events_type_check;
alter table public.events add constraint events_type_check check (type in ('view', 'section', 'click', 'pdf', 'read', 'leave', 'blocked'));
