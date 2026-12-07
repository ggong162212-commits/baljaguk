-- ============================================================
--  fix-33 — 「내가 투표했다고 알려 주기」 (2026-12-07)
--  ------------------------------------------------------------
--  선고은님: 「내 거 누가 투표했는지 본인만 볼 수 있게」
--  익명 투표라 몰래 보여 줄 수는 없다. 대신 **투표한 사람이 스스로** 누르면
--  그 작품 주인에게만 이름이 알려진다.
--    · contest_votes.revealed — 누른 표만 true
--    · contest_vote_reveal(작품) — 내가 표를 준 작품에만. 한 번 누르면 끝(되돌리기 없음)
--      작품 주인에게 폰 알림(「칭찬·축하」 칸) + 새 소식 한 줄
--    · contest_board — 내 작품에는 알려 준 사람 이름(fans), 남의 작품에는 내가 알렸는지(revealed)
--  알리지 않은 표는 지금처럼 아무에게도 안 보인다. 두 번 Run 해도 괜찮다
-- ============================================================

alter table contest_votes add column if not exists revealed    boolean not null default false;
alter table contest_votes add column if not exists revealed_at timestamptz;

create or replace function contest_vote_reveal(p_entry uuid)
returns json
language plpgsql security definer
set search_path = public
as $fn$
declare me uuid; e_ contest_entries%rowtype; nm text; n int;
begin
  me := my_member_id();
  if me is null then return json_build_object('ok', false, 'why', 'notmember'); end if;
  if contest_phase() not in ('vote', 'result') then return json_build_object('ok', false, 'why', 'notvote'); end if;
  select * into e_ from contest_entries where id = p_entry;
  if not found then return json_build_object('ok', false, 'why', 'noentry'); end if;

  update contest_votes set revealed = true, revealed_at = now()
   where entry_id = p_entry and member_id = me and not revealed;
  get diagnostics n = row_count;
  if n = 0 then
    if exists (select 1 from contest_votes where entry_id = p_entry and member_id = me) then
      return json_build_object('ok', true, 'already', true);
    end if;
    return json_build_object('ok', false, 'why', 'notvoted');
  end if;

  select name into nm from members where id = me;
  insert into push_outbox (member_id, kind, title, body, url, actor_id, dedupe_key)
  values (e_.member_id, 'praise',
          '💜 ' || coalesce(nm, '누군가') || '님이 내 작품에 투표했대요!',
          '「' || left(e_.title, 20) || '」', 'me.html#contest=1', me,
          'cvreveal:' || p_entry || ':' || me)
  on conflict (dedupe_key) do nothing;
  insert into member_notices (created_at, member_id, kind, body, actor_id)
  values (clock_timestamp(), e_.member_id, 'cvote_named', '「' || left(e_.title, 20) || '」', me);
  return json_build_object('ok', true);
end;
$fn$;
revoke all on function contest_vote_reveal(uuid) from public, anon;
grant execute on function contest_vote_reveal(uuid) to authenticated;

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
    'reveal_until', case when res and c_.reveal_until > now() then c_.reveal_until end,
    'max_votes',   2,
    'my_votes',    (select count(*) from contest_votes v join contest_entries e on e.id = v.entry_id
                     where e.contest_id = c_.id and v.member_id = me),
    /* 운영진에게만 — 합계 (누가 누구에게는 없다) */
    'tally', case when adm or res then json_build_object(
               'votes',  (select count(*) from contest_votes v join contest_entries e on e.id = v.entry_id
                           where e.contest_id = c_.id),
               'voters', (select count(distinct v.member_id) from contest_votes v
                            join contest_entries e on e.id = v.entry_id where e.contest_id = c_.id),
               /* 투표율 — 분모 둘: 앱에 연결된 부원 / 명부 전체 (졸업·탈퇴 제외) */
               'members_app', (select count(*) from members m where m.status <> 'left' and m.auth_user_id is not null),
               'members_all', (select count(*) from members m where m.status <> 'left'),
               /* 2표 중 1표만 쓴 사람 — 누가 는 없다 */
               'one_vote', (select count(*) from (select v.member_id from contest_votes v
                              join contest_entries e on e.id = v.entry_id where e.contest_id = c_.id
                             group by v.member_id having count(*) = 1) z))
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
                 /* 내가 이 작품 주인에게 「투표했어요」를 알렸는가 (fix-33) */
                 'revealed',    exists (select 1 from contest_votes v where v.entry_id = e.id and v.member_id = me and v.revealed),
                 /* 내 작품일 때만 — 스스로 알려 준 사람들 이름 (fix-33) */
                 'fans',        case when e.member_id = me then
                                  (select json_agg(fm.name order by v.revealed_at)
                                     from contest_votes v join members fm on fm.id = v.member_id
                                    where v.entry_id = e.id and v.revealed) end,
                 'comments',    (select count(*) from contest_comments k where k.entry_id = e.id),
                 'author',      case when e.member_id = me or (res and c_.reveal_until is not null and now() < c_.reveal_until)
                                  then m.name end,   -- 내 것 + 운영진이 정한 공개 시간 동안만 (fix-32)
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
