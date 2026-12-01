-- ============================================================
--  fix-30 — 운영진에게 콘테스트 투표율 (2026-12-01)
--  ------------------------------------------------------------
--  선고은님: 「운영진들한테 투표율도 볼 수 있게 할 수 있어?」
--  contest_board 의 tally(운영진·결과 때만 주는 합계)에 칸을 더한다.
--    members_app  앱에 연결된 부원 수 (졸업·탈퇴 제외)
--    members_all  명부 전체 부원 수 (졸업·탈퇴 제외)
--    one_vote     2표 중 1표만 쓴 사람 수
--  누가 투표했는지·누구에게 줬는지는 여전히 어디에도 안 나온다.
--  (fix-28 의 contest_board 를 그대로 옮기고 tally 만 바꿨다) 두 번 Run 해도 괜찮다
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
