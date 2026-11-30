-- ============================================================
--  fix-28 — 사진 콘테스트 투표 · 댓글 (2026-11-30)
--  ------------------------------------------------------------
--  선고은님: 「오늘까지 마감인데 이제 투표폼 만들어줄래? 기간은 이번주 일요일까지
--  투표는 익명투표고 총 2표씩 할 수 있어. 그리고 댓글도 달 수 있게 해줘.」
--
--  단계 (contest_phase)
--    hidden · soon · open(작품 받기) · vote(투표) · result(결과) · closed(투표 기간 미정)
--    작품 마감(end_at)이 지나면 vote, 투표 마감(vote_end_at)이 지나면 result
--
--  투표
--    · 한 사람 **2표**. 한 작품에는 한 표만. **내 작품에는 못 준다**
--    · 투표 기간 안에는 취소하고 다시 줄 수 있다
--    · 익명 — 누가 누구에게 줬는지는 어떤 화면에도 안 나온다 (운영진 화면 포함).
--      표는 contest_votes 에만 있고, 이 표는 앱에서 직접 읽을 수 없다(정책 없음).
--    · 투표 중에는 작품별 표 수와 **찍은 사람 이름을 가린다** (결과 때 공개)
--      운영진에게는 「몇 명이 몇 표를 줬는지」 합계만 보인다
--
--  댓글
--    · 투표·결과 기간에 구성원 누구나. 이름이 보인다. 200자
--    · 내 댓글은 내가, 남의 댓글은 운영진이 지울 수 있다
--    · 작품 주인에게 알림 (「댓글」 알림 칸을 따른다)
--
--  알림 (10분마다 도는 contest_open_tick 에 더한다)
--    · 투표 열림 — 작품 마감 뒤 **아침 9시부터** 한 번 (한밤중에 안 깨운다)
--    · 결과 — 투표 마감 뒤 아침 9시부터 한 번
--
--  두 번 Run 해도 괜찮다
-- ============================================================


-- ── 1) 투표 마감일
alter table contests add column if not exists vote_end_at timestamptz;
update contests set vote_end_at = '2026-12-06 23:59:59+09' where vote_end_at is null;


-- ── 2) 지금 단계 — 서버 어디서나 같은 규칙
create or replace function contest_phase_of(c contests)
returns text
language sql stable
as $$
  select case
    when c.start_at is null then 'hidden'
    when now() < c.start_at then 'soon'
    when c.end_at is null or now() <= c.end_at then 'open'
    when c.vote_end_at is null then 'closed'
    when now() <= c.vote_end_at then 'vote'
    else 'result'
  end;
$$;

create or replace function contest_phase()
returns text
language sql security definer stable
set search_path = public
as $$
  select coalesce((select contest_phase_of(c) from contests c order by c.created_at limit 1), 'hidden');
$$;
revoke all on function contest_phase() from public, anon;
grant execute on function contest_phase() to authenticated;


-- ── 3) 표 · 댓글
create table if not exists contest_votes (
  entry_id   uuid not null references contest_entries(id) on delete cascade,
  member_id  uuid not null references members(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (entry_id, member_id)
);
create index if not exists contest_votes_member_idx on contest_votes (member_id);
alter table contest_votes enable row level security;   -- 정책 없음 = 앱에서 직접 못 읽는다

create table if not exists contest_comments (
  id         uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  entry_id   uuid not null references contest_entries(id) on delete cascade,
  member_id  uuid not null references members(id) on delete cascade,
  body       text not null check (char_length(btrim(body)) between 1 and 200)
);
create index if not exists contest_comments_entry_idx on contest_comments (entry_id, created_at);
alter table contest_comments enable row level security;


-- ── 4) 상태 — contest_info 에 투표 칸을 더한다 (단계는 contest_phase_of 로)
create or replace function contest_info()
returns json
language sql security definer stable
set search_path = public
as $$
  select case when not is_member() then null else (
    select json_build_object(
      'id',          c.id,
      'title',       c.title,
      'subtitle',    c.subtitle,
      'start_at',    c.start_at,
      'end_at',      c.end_at,
      'vote_end_at', c.vote_end_at,
      'max_votes',   2,
      'max_entries', c.max_entries,
      'title_max',   c.title_max,
      'body_max',    c.body_max,
      'entry_count', (select count(*) from contest_entries e where e.contest_id = c.id),
      'mine_count',  (select count(*) from contest_entries e
                       where e.contest_id = c.id and e.member_id = my_member_id()),
      'my_votes',    (select count(*) from contest_votes v
                        join contest_entries e on e.id = v.entry_id
                       where e.contest_id = c.id and v.member_id = my_member_id()),
      'phase',       contest_phase_of(c),
      'preview',     is_admin())
      from contests c
     order by c.created_at
     limit 1) end;
$$;
revoke all on function contest_info() from public, anon;
grant execute on function contest_info() to authenticated;


-- ── 5) 투표판 — 작품 목록
--    투표 중: 표 수·찍은 사람은 가린다(내 작품만 「내 작품」 표시). 순서는 사람마다 섞는다
--    결과:   표 수·찍은 사람 공개, 표 많은 순
create or replace function contest_board()
returns json
language plpgsql security definer stable
set search_path = public
as $fn$
declare c_ contests%rowtype; ph text; me uuid; adm boolean; res boolean;
begin
  if not is_member() then return null; end if;
  select * into c_ from contests order by created_at limit 1;
  if not found then return json_build_object('phase', 'hidden', 'entries', '[]'::json); end if;
  ph := contest_phase_of(c_); me := my_member_id(); adm := is_admin();
  res := ph = 'result';
  if ph not in ('vote', 'result') and not (adm and ph = 'closed') then
    return json_build_object('phase', ph, 'entries', '[]'::json);
  end if;

  return json_build_object(
    'phase',       ph,
    'vote_end_at', c_.vote_end_at,
    'max_votes',   2,
    'my_votes',    (select count(*) from contest_votes v join contest_entries e on e.id = v.entry_id
                     where e.contest_id = c_.id and v.member_id = me),
    /* 운영진에게만 — 합계 (누가 누구에게는 없다) */
    'tally', case when adm or res then json_build_object(
               'votes',  (select count(*) from contest_votes v join contest_entries e on e.id = v.entry_id
                           where e.contest_id = c_.id),
               'voters', (select count(distinct v.member_id) from contest_votes v
                            join contest_entries e on e.id = v.entry_id where e.contest_id = c_.id))
             end,
    'entries', coalesce((
      select json_agg(z.x order by z.ord) from (
        select json_build_object(
                 'id',          e.id,
                 'title',       e.title,
                 'body',        e.body,
                 'media_path',  e.media_path,
                 'media_kind',  e.media_kind,
                 'poster_path', e.poster_path,
                 'shelter',     e.shelter,
                 'pet_names',   e.pet_names,
                 'mine',        e.member_id = me,
                 'voted',       exists (select 1 from contest_votes v where v.entry_id = e.id and v.member_id = me),
                 'comments',    (select count(*) from contest_comments k where k.entry_id = e.id),
                 'author',      case when res or e.member_id = me then m.name end,
                 'votes',       case when res then (select count(*) from contest_votes v where v.entry_id = e.id) end
               ) as x,
               case when res
                    then -(select count(*) from contest_votes v where v.entry_id = e.id) * 1e6
                         + extract(epoch from e.created_at) / 1e6
                    else ('x' || substr(md5(e.id::text || coalesce(me::text, '')), 1, 8))::bit(32)::int
               end as ord
          from contest_entries e
          join members m on m.id = e.member_id
         where e.contest_id = c_.id) z), '[]'::json));
end;
$fn$;
revoke all on function contest_board() from public, anon;
grant execute on function contest_board() to authenticated;


-- ── 6) 표 주기 · 취소
create or replace function contest_vote(p_entry uuid, p_on boolean)
returns json
language plpgsql security definer
set search_path = public
as $fn$
declare me uuid; c_ contests%rowtype; e_ contest_entries%rowtype; n int;
begin
  me := my_member_id();
  if me is null then return json_build_object('ok', false, 'why', 'notmember'); end if;
  select * into c_ from contests order by created_at limit 1;
  if not found or contest_phase_of(c_) <> 'vote' then
    return json_build_object('ok', false, 'why', 'notvote');
  end if;
  select * into e_ from contest_entries where id = p_entry and contest_id = c_.id;
  if not found then return json_build_object('ok', false, 'why', 'noentry'); end if;

  /* 같은 사람이 두 기기에서 동시에 눌러도 3표가 되지 않게 */
  perform pg_advisory_xact_lock(hashtext('baljaguk.cvote:' || me));

  if coalesce(p_on, true) then
    if e_.member_id = me then return json_build_object('ok', false, 'why', 'own'); end if;
    if exists (select 1 from contest_votes where entry_id = p_entry and member_id = me) then
      return json_build_object('ok', true, 'already', true);
    end if;
    select count(*) into n from contest_votes v join contest_entries e on e.id = v.entry_id
     where e.contest_id = c_.id and v.member_id = me;
    if n >= 2 then return json_build_object('ok', false, 'why', 'full'); end if;
    insert into contest_votes (entry_id, member_id) values (p_entry, me);
  else
    delete from contest_votes where entry_id = p_entry and member_id = me;
  end if;

  return json_build_object('ok', true,
    'my_votes', (select count(*) from contest_votes v join contest_entries e on e.id = v.entry_id
                  where e.contest_id = c_.id and v.member_id = me));
end;
$fn$;
revoke all on function contest_vote(uuid, boolean) from public, anon;
grant execute on function contest_vote(uuid, boolean) to authenticated;


-- ── 7) 댓글 — 보기 · 쓰기 · 지우기
create or replace function contest_comments(p_entry uuid)
returns json
language sql security definer stable
set search_path = public
as $$
  select case when not is_member()
                or (contest_phase() not in ('vote', 'result') and not is_admin()) then null else
    coalesce((
      select json_agg(json_build_object(
               'id',    k.id,
               'at',    k.created_at,
               'body',  k.body,
               'name',  m.name,
               'photo', m.photo_path,
               'mine',  k.member_id = my_member_id(),
               'can_del', k.member_id = my_member_id() or is_admin())
             order by k.created_at)
        from contest_comments k
        join members m on m.id = k.member_id
       where k.entry_id = p_entry), '[]'::json)
  end;
$$;
revoke all on function contest_comments(uuid) from public, anon;
grant execute on function contest_comments(uuid) to authenticated;

create or replace function contest_comment_add(p_entry uuid, p_body text)
returns json
language plpgsql security definer
set search_path = public
as $fn$
declare me uuid; b text; owner_ uuid; nm text; cid uuid;
begin
  me := my_member_id();
  if me is null then return json_build_object('ok', false, 'why', 'notmember'); end if;
  if contest_phase() not in ('vote', 'result') then
    return json_build_object('ok', false, 'why', 'notvote');
  end if;
  b := btrim(coalesce(p_body, ''));
  if b = '' then return json_build_object('ok', false, 'why', 'empty'); end if;
  if char_length(b) > 200 then return json_build_object('ok', false, 'why', 'long'); end if;
  select member_id into owner_ from contest_entries where id = p_entry;
  if owner_ is null then return json_build_object('ok', false, 'why', 'noentry'); end if;

  insert into contest_comments (entry_id, member_id, body) values (p_entry, me, b)
  returning id into cid;

  /* 작품 주인에게 — 내가 내 작품에 단 건 빼고. 「댓글」 알림 칸을 따른다 */
  if owner_ <> me then
    select name into nm from members where id = me;
    insert into push_outbox (member_id, kind, title, body, url, actor_id, dedupe_key)
    values (owner_, 'comment',
            coalesce(nm, '누군가') || '님이 내 콘테스트 작품에 댓글을 남겼어요',
            left(b, 40), 'me.html#contest=1', me, 'ccomment:' || cid)
    on conflict (dedupe_key) do nothing;
  end if;
  return json_build_object('ok', true, 'id', cid);
end;
$fn$;
revoke all on function contest_comment_add(uuid, text) from public, anon;
grant execute on function contest_comment_add(uuid, text) to authenticated;

create or replace function contest_comment_remove(p_id uuid)
returns json
language plpgsql security definer
set search_path = public
as $fn$
begin
  delete from contest_comments
   where id = p_id and (member_id = my_member_id() or is_admin());
  if not found then return json_build_object('ok', false, 'why', 'notmine'); end if;
  return json_build_object('ok', true);
end;
$fn$;
revoke all on function contest_comment_remove(uuid) from public, anon;
grant execute on function contest_comment_remove(uuid) to authenticated;


-- ── 8) 사진 보관함 — 투표·결과 기간에는 구성원 모두가 작품 사진·영상을 본다
--    (그 전에는 contest.sql 그대로: 낸 사람과 운영진만)
drop policy if exists "community read" on storage.objects;
create policy "community read" on storage.objects for select to authenticated
  using (bucket_id in ('community', 'avatars') and is_member()
         and (name not like 'contest/%'
              or owner = auth.uid()
              or (storage.foldername(name))[2] = auth.uid()::text
              or is_admin()
              or public.contest_phase() in ('vote', 'result')));


-- ── 9) 알림 — 10분마다 도는 contest_open_tick 에 「투표 열림」「결과」를 더한다
create or replace function contest_open_tick()
returns int
language plpgsql security definer
set search_path = public
as $fn$
declare n int := 0; k int; hr int;
begin
  /* 작품 받기가 열렸을 때 (fix-23 그대로) */
  insert into push_outbox (member_id, kind, title, body, url, dedupe_key)
  select null, 'post',
         '📸 사진 콘테스트가 열렸어요!',
         '봉사에서 찍은 사진·영상을 내 보세요',
         'me.html#contest=1',
         'contest-open:' || c.id
    from contests c
   where c.start_at is not null
     and now() >= c.start_at
     and (c.end_at is null or now() < c.end_at)
  on conflict (dedupe_key) do nothing;
  get diagnostics k = row_count; n := n + k;

  /* 아침 9시 ~ 밤 10시에만 — 한밤중에 깨우지 않는다 */
  hr := extract(hour from now() at time zone 'Asia/Seoul');
  if hr between 9 and 21 then
    insert into push_outbox (member_id, kind, title, body, url, dedupe_key)
    select null, 'post',
           '🗳️ 사진 콘테스트 투표가 열렸어요!',
           '마음에 드는 작품 2개에 익명으로 투표해 주세요 · '
             || to_char(c.vote_end_at at time zone 'Asia/Seoul', 'FMMM/FMDD') || '까지',
           'me.html#contest=1',
           'contest-vote:' || c.id
      from contests c
     where contest_phase_of(c) = 'vote'
    on conflict (dedupe_key) do nothing;
    get diagnostics k = row_count; n := n + k;

    insert into push_outbox (member_id, kind, title, body, url, dedupe_key)
    select null, 'post',
           '🏆 사진 콘테스트 투표가 끝났어요!',
           '누가 제일 잘나갔는지 확인해 보세요',
           'me.html#contest=1',
           'contest-result:' || c.id
      from contests c
     where contest_phase_of(c) = 'result'
       and now() < c.vote_end_at + interval '3 days'
    on conflict (dedupe_key) do nothing;
    get diagnostics k = row_count; n := n + k;
  end if;
  return n;
end;
$fn$;
revoke all on function contest_open_tick() from public, anon, authenticated;
