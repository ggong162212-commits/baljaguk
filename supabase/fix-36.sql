-- ============================================================
--  fix-36 — 마니또 보이는 기간 (2026-12-08)
--  선고은님: 「마니또는 12월 31일까지 보이게 해 줘」
--  manito_rounds.visible_until 이 지나면 manito_me() 가 null → 홈의 「내 마니또 보기」가 사라진다.
--  짝 기록은 지우지 않는다. 기간을 바꾸려면 아래 update 의 날짜만 고쳐 다시 Run.
--  두 번 Run 해도 괜찮다 (다시 뽑지 않는다)
-- ============================================================

alter table manito_rounds add column if not exists visible_until timestamptz;
update manito_rounds set visible_until = '2026-12-31 23:59:59+09' where form = 'mt2701';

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
      'until', r.visible_until,
      'name',  m.name,
      'photo', m.photo_path)
      from manito_pairs p
      join members m on m.id = p.receiver
      left join meetups mt on mt.form = p.form
      left join manito_rounds r on r.form = p.form
     where p.giver = my_member_id()
       and (r.visible_until is null or now() <= r.visible_until)
     order by p.created_at desc
     limit 1) end;
$$;
revoke all on function manito_me() from public, anon;
grant execute on function manito_me() to authenticated;

select form, round, n, to_char(visible_until at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI') as 보이는_마지막
  from manito_rounds;
