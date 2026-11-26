-- =====================================================================
-- 스마트 반편성 · Supabase 스키마
-- Supabase 대시보드 > SQL Editor 에 전체를 붙여넣고 [Run] 하세요. (여러 번 실행해도 안전)
--
-- 보안 설계
--  * 학생 데이터(payload_enc)는 서버에서 AES-256-GCM으로 암호화된 문자열로만 저장됩니다.
--    Supabase 대시보드에서도 이름·점수·특성을 읽을 수 없습니다.
--  * RLS(행 수준 보안)를 켜고 정책을 하나도 만들지 않아, 브라우저용 anon/publishable 키로는
--    이 테이블을 읽거나 쓸 수 없습니다. Vercel 서버의 secret(service_role) 키만 접근합니다.
-- =====================================================================

create table if not exists public.class_rooms (
  room_id             text primary key,
  school_code         text        not null,
  admin_pw_hash       text        not null,
  payload_enc         text        not null,
  version             integer     not null default 1,
  homeroom_revs       jsonb       not null default '{}'::jsonb,
  auth_fail_count     integer     not null default 0,
  auth_fail_total     integer     not null default 0,
  auth_locked_until   timestamptz,
  admin_fail_count    integer     not null default 0,
  admin_locked_until  timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  expires_at          timestamptz not null,
  hard_expiry         boolean     not null default false
);

create index if not exists class_rooms_expires_at_idx on public.class_rooms (expires_at);

alter table public.class_rooms enable row level security;
alter table public.class_rooms force row level security;
revoke all on table public.class_rooms from anon, authenticated;
-- 서버(secret/service_role 키)만 접근 허용 – 'API 자동 권한 부여'를 꺼 둔 프로젝트에서도 동작
grant select, insert, update, delete on table public.class_rooms to service_role;

-- ---------------------------------------------------------------------
-- 인증 시도 원자적 처리 (6자리 번호 무차별 대입 방지)
--  teacher: 연속 5회 실패마다 5·10·15…분(최대 60분) 잠금, 누적 30회 실패 시 관리자 재발급 전까지 차단
--  admin  : 연속 5회 실패마다 5·10·15…분(최대 60분) 잠금
-- ---------------------------------------------------------------------
create or replace function public.class_rooms_begin_auth(p_room_id text, p_kind text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.class_rooms%rowtype;
  next_count integer;
begin
  select * into r from public.class_rooms where room_id = p_room_id for update;
  if not found then
    return 'not_found';
  end if;

  if p_kind = 'teacher' then
    if r.auth_fail_total >= 30 then
      return 'hard_locked';
    end if;
    if r.auth_locked_until is not null and r.auth_locked_until > now() then
      return 'locked';
    end if;
    next_count := r.auth_fail_count + 1;
    update public.class_rooms
       set auth_fail_count = next_count,
           auth_fail_total = auth_fail_total + 1,
           auth_locked_until = case
             when next_count % 5 = 0 then now() + make_interval(mins => least(60, 5 * (next_count / 5)))
             else auth_locked_until end
     where room_id = p_room_id;
  else
    if r.admin_locked_until is not null and r.admin_locked_until > now() then
      return 'locked';
    end if;
    next_count := r.admin_fail_count + 1;
    update public.class_rooms
       set admin_fail_count = next_count,
           admin_locked_until = case
             when next_count % 5 = 0 then now() + make_interval(mins => least(60, 5 * (next_count / 5)))
             else admin_locked_until end
     where room_id = p_room_id;
  end if;
  return 'ok';
end;
$$;

create or replace function public.class_rooms_auth_success(p_room_id text, p_kind text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_kind = 'teacher' then
    update public.class_rooms
       set auth_fail_count = 0,
           auth_fail_total = greatest(0, auth_fail_total - 1),
           auth_locked_until = null
     where room_id = p_room_id;
  else
    update public.class_rooms
       set admin_fail_count = 0,
           admin_locked_until = null
     where room_id = p_room_id;
  end if;
end;
$$;

revoke all on function public.class_rooms_begin_auth(text, text) from public, anon, authenticated;
revoke all on function public.class_rooms_auth_success(text, text) from public, anon, authenticated;
grant execute on function public.class_rooms_begin_auth(text, text) to service_role;
grant execute on function public.class_rooms_auth_success(text, text) to service_role;

-- ---------------------------------------------------------------------
-- (선택) 만료된 방 자동 삭제 – 앱도 요청 시마다 만료 데이터를 지우지만,
-- 아무도 접속하지 않는 기간에도 지우려면 Database > Extensions 에서 pg_cron 을 켠 뒤 아래 실행
-- ---------------------------------------------------------------------
-- select cron.schedule('class_rooms_purge', '17 * * * *',
--   $$ delete from public.class_rooms where expires_at < now() $$);
