-- ============================================================
--  fix-31 — 찍은 사람 이름은 결과 발표 뒤에도 비밀 (2026-12-01)
--  ------------------------------------------------------------
--  선고은님: 「누가 찍었는지는 발표되고도 보이면 안 돼」
--  contest_board 의 author 를 **내 작품일 때만** 준다 (투표 중·결과 모두).
--  표 수·등수는 결과 때 그대로 공개된다.
--  운영진이 상을 줄 때 필요한 이름은 운영진 전용 contest_all() 에만 있다.
--  (fix-30 의 contest_board 를 그대로 옮기고 author 한 줄만 바꿨다) 두 번 Run 해도 괜찮다
-- ============================================================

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
                 'comments',    (select count(*) from contest_comments k where k.entry_id = e.id),
                 'author',      case when e.member_id = me then m.name end,   -- 내 것만. 결과 때도 남의 이름은 없다 (fix-31)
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
