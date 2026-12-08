-- ============================================================
--  fix-35 — 마니또에서 한 사람 빼기 (2026-12-08)
--  ------------------------------------------------------------
--  선고은님: 「서민규 안 가는데 빼야 돼」
--  다시 뽑지 않고 **이어 붙인다**: A → (뺄 사람) → B  ⇒  A → B
--    · 바뀌는 사람은 A 한 명뿐 — A 에게만 「마니또가 바뀌었어요」 알림
--    · A 가 누구인지는 돌려주지 않는다 (운영진도 모른다)
--  다음에도 쓰게 함수로 둔다:  select manito_remove('mt2701', '<이름>');
-- ============================================================

create or replace function manito_remove(p_form text, p_name text)
returns json
language plpgsql security definer
set search_path = public
as $fn$
declare who uuid; g uuid; r uuid; ttl text; left_n int;
begin
  if current_user = 'authenticated' and not is_admin() then
    return json_build_object('ok', false, 'why', 'notadmin');
  end if;
  select id into who from members where name = p_name and status <> 'left' limit 1;
  if who is null then return json_build_object('ok', false, 'why', 'noname'); end if;

  perform pg_advisory_xact_lock(hashtext('baljaguk.manito:' || p_form));

  /* 엠티 조사에서도 불참으로 */
  update meetup_answers set attend = 'no', car = null, seats = null, area = null, updated_at = now(),
         note = trim(coalesce(note, '') || ' 마니또에서 빠짐 · 불참으로 변경 (운영진, ' || to_char(now() at time zone 'Asia/Seoul', 'MM/DD') || ')')
   where form = p_form and member_id = who and attend = 'yes';

  select receiver into r from manito_pairs where form = p_form and giver = who;
  select giver into g from manito_pairs where form = p_form and receiver = who;
  if r is null or g is null then
    return json_build_object('ok', false, 'why', 'notin');
  end if;

  delete from manito_pairs where form = p_form and giver = who;
  update manito_pairs set receiver = r, created_at = now() where form = p_form and giver = g;
  update manito_rounds set n = n - 1 where form = p_form returning n into left_n;

  select coalesce(title, '엠티') into ttl from meetups where form = p_form;
  insert into push_outbox (member_id, kind, title, body, url, dedupe_key)
  values (g, 'notice', '🎁 내 마니또가 바뀌었어요!',
          '참석자가 바뀌어서 새로 정해졌어요 · 앱 홈 맨 위에서 확인해 보세요 🤫',
          'me.html', 'manito-chg:' || p_form || ':' || g || ':' || extract(epoch from now())::bigint)
  on conflict (dedupe_key) do nothing;
  insert into member_notices (created_at, member_id, kind, body)
  values (clock_timestamp(), g, 'manito', '🎁 ' || coalesce(ttl, '엠티') || ' 마니또가 바뀌었어요 — 홈 맨 위에서 확인해 보세요');

  return json_build_object('ok', true, 'removed', p_name, 'n', left_n, 'changed', 1);
end;
$fn$;
revoke all on function manito_remove(text, text) from public, anon;
grant execute on function manito_remove(text, text) to authenticated;

-- 서민규 빼기
select manito_remove('mt2701', '서민규');
