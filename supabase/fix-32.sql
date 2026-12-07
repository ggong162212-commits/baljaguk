-- ============================================================
--  fix-32 — 찍은 사람 이름을 정해진 시간 동안만 공개 (2026-12-07)
--  ------------------------------------------------------------
--  선고은님: 「전체 공개 잠깐 한 시간 동안 하자」
--  contests.reveal_until 이 지금보다 뒤면, 결과 화면에 모든 작품의 찍은 사람을 보여 준다.
--  시간이 지나면 저절로 다시 숨는다 (fix-31 상태로). 누가 투표했는지는 여전히 안 나온다.
--  다시 열려면:  update contests set reveal_until = now() + interval '1 hour';
--  바로 닫으려면: update contests set reveal_until = null;
-- ============================================================

alter table contests add column if not exists reveal_until timestamptz;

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

-- 지금부터 한 시간 공개
update contests set reveal_until = now() + interval '1 hour' where one;
