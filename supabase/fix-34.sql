-- ============================================================
--  fix-34 — 1월 엠티 마니또 (2026-12-08)
--  ------------------------------------------------------------
--  선고은님: 「참가는 엠티 구성원 · 따로 신청 없음」 「나도 몰라야 돼」
--            「전체 짝은 안 올려도 돼, 그날 현장에서 공개」
--            「홈 상단 공지 위에 『내 마니또 보기』, 누르면 이름」 「뽑는 건 지금 해 줘」
--
--  · 참가자 = 1월 엠티 조사(mt2701)에 「참석」한 구성원 (졸업·탈퇴 제외)
--  · 한 줄로 이어 뽑는다: 섞은 순서대로 A→B→C→…→A (자기 자신은 절대 안 나온다)
--  · 짝 표(manito_pairs)는 앱에서 **아무도** 직접 못 읽는다 — 정책 없음.
--    각자 manito_me() 로 **자기 짝 한 명만** 받는다. 운영진 화면에도 없다.
--  · 뽑기(manito_draw)는 결과를 돌려주지 않는다 — 몇 명이 참가했는지 숫자만.
--  · 뽑으면 참가자에게 알림 한 번 (「공지」 칸) + 새 소식 한 줄 — 이름은 안 싣는다
--    (잠금 화면에 뜨는 알림이라)
--  · 다시 뽑으려면: select manito_draw('mt2701');  → 전부 새로, 알림 「다시 정해졌어요」
--  두 번 Run 하면 **다시 뽑힌다** — 맨 아래 한 줄을 빼고 돌릴 것
-- ============================================================

create table if not exists manito_pairs (
  form       text not null,
  giver      uuid not null references members(id) on delete cascade,
  receiver   uuid not null references members(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (form, giver)
);
alter table manito_pairs enable row level security;   -- 정책 없음 = 앱에서 아무도 못 읽는다

create table if not exists manito_rounds (
  form     text primary key,
  round    int not null default 0,
  drawn_at timestamptz,
  n        int not null default 0
);
alter table manito_rounds enable row level security;


-- ── 뽑기 — 운영진(앱) 또는 SQL 편집기에서. 결과는 돌려주지 않는다
create or replace function manito_draw(p_form text default 'mt2701')
returns json
language plpgsql security definer
set search_path = public
as $fn$
declare ids uuid[]; n int; i int; rnd int; ttl text;
begin
  if current_user = 'authenticated' and not is_admin() then
    return json_build_object('ok', false, 'why', 'notadmin');
  end if;

  select array_agg(a.member_id order by random()) into ids
    from meetup_answers a join members m on m.id = a.member_id
   where a.form = p_form and a.attend = 'yes' and m.status <> 'left';
  n := coalesce(array_length(ids, 1), 0);
  if n < 3 then return json_build_object('ok', false, 'why', 'few', 'n', n); end if;

  perform pg_advisory_xact_lock(hashtext('baljaguk.manito:' || p_form));
  delete from manito_pairs where form = p_form;
  for i in 1..n loop
    insert into manito_pairs (form, giver, receiver)
    values (p_form, ids[i], ids[(i % n) + 1]);
  end loop;

  insert into manito_rounds (form, round, drawn_at, n) values (p_form, 1, now(), n)
  on conflict (form) do update set round = manito_rounds.round + 1, drawn_at = now(), n = excluded.n
  returning round into rnd;

  select coalesce(title, '엠티') into ttl from meetups where form = p_form;
  insert into push_outbox (member_id, kind, title, body, url, dedupe_key)
  select x, 'notice',
         case when rnd > 1 then '🎁 마니또가 다시 정해졌어요!' else '🎁 마니또가 정해졌어요!' end,
         '앱 홈 맨 위 「내 마니또 보기」를 눌러 보세요 · 아무에게도 말하면 안 돼요 🤫',
         'me.html', 'manito:' || p_form || ':' || rnd || ':' || x
    from unnest(ids) x
  on conflict (dedupe_key) do nothing;
  insert into member_notices (created_at, member_id, kind, body)
  select clock_timestamp(), x, 'manito', '🎁 ' || coalesce(ttl, '엠티') || ' 마니또가 정해졌어요 — 홈 맨 위에서 확인해 보세요'
    from unnest(ids) x;

  return json_build_object('ok', true, 'n', n, 'round', rnd);
end;
$fn$;
revoke all on function manito_draw(text) from public, anon;
grant execute on function manito_draw(text) to authenticated;


-- ── 내 짝 한 명만 — 참가자가 아니면 null
create or replace function manito_me()
returns json
language sql security definer stable
set search_path = public
as $$
  select case when not is_member() then null else (
    select json_build_object(
      'form',  p.form,
      'title', coalesce(mt.title, '엠티'),
      'round', r.round,
      'name',  m.name,
      'photo', m.photo_path)
      from manito_pairs p
      join members m on m.id = p.receiver
      left join meetups mt on mt.form = p.form
      left join manito_rounds r on r.form = p.form
     where p.giver = my_member_id()
     order by p.created_at desc
     limit 1) end;
$$;
revoke all on function manito_me() from public, anon;
grant execute on function manito_me() to authenticated;


-- ── 지금 뽑는다 (결과는 숫자만)
select manito_draw('mt2701');
