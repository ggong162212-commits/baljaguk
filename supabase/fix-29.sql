-- ============================================================
--  fix-29 — 콘테스트 작품 주인에게 알림 (2026-12-01)
--  ------------------------------------------------------------
--  선고은님: 「본인 거에 투표 달리거나 댓글 달렸을 때
--  내 거에 누가 좋아요 눌렀다, 내 거에 OO이가 댓글 달았다 알림 가게」
--
--  · 댓글 — 폰 알림은 fix-28 부터 갔다. 「새 소식」에도 한 줄 남긴다
--           (알림을 안 켠 사람도 앱 안에서 본다)
--  · 투표 — 익명 투표라 **누가** 는 말하지 않는다.
--           표 수가 짐작되지 않게 **작품마다 첫 표 때 한 번만** 보낸다.
--           (취소했다 다시 줘도 다시 안 간다 — dedupe_key cvote1:<작품>)
--           폰 알림은 「칭찬·축하」 칸을 따른다
--  두 번 Run 해도 괜찮다
-- ============================================================


-- ── 1) 댓글 — 폰 알림 + 새 소식
create or replace function contest_comment_add(p_entry uuid, p_body text)
returns json
language plpgsql security definer
set search_path = public
as $fn$
declare me uuid; b text; owner_ uuid; nm text; cid uuid; tt text;
begin
  me := my_member_id();
  if me is null then return json_build_object('ok', false, 'why', 'notmember'); end if;
  if contest_phase() not in ('vote', 'result') then
    return json_build_object('ok', false, 'why', 'notvote');
  end if;
  b := btrim(coalesce(p_body, ''));
  if b = '' then return json_build_object('ok', false, 'why', 'empty'); end if;
  if char_length(b) > 200 then return json_build_object('ok', false, 'why', 'long'); end if;
  select member_id, title into owner_, tt from contest_entries where id = p_entry;
  if owner_ is null then return json_build_object('ok', false, 'why', 'noentry'); end if;

  insert into contest_comments (entry_id, member_id, body) values (p_entry, me, b)
  returning id into cid;

  /* 작품 주인에게 — 내가 내 작품에 단 건 빼고 */
  if owner_ <> me then
    select name into nm from members where id = me;
    insert into push_outbox (member_id, kind, title, body, url, actor_id, dedupe_key)
    values (owner_, 'comment',
            coalesce(nm, '누군가') || '님이 내 콘테스트 작품에 댓글을 남겼어요',
            left(b, 40), 'me.html#contest=1', me, 'ccomment:' || cid)
    on conflict (dedupe_key) do nothing;

    insert into member_notices (created_at, member_id, kind, body, actor_id)
    values (clock_timestamp(), owner_, 'ccomment',
            '「' || left(coalesce(tt, ''), 20) || '」에 댓글 — ' || left(b, 30), me);
  end if;
  return json_build_object('ok', true, 'id', cid);
end;
$fn$;
revoke all on function contest_comment_add(uuid, text) from public, anon;
grant execute on function contest_comment_add(uuid, text) to authenticated;


-- ── 2) 투표 — 작품마다 첫 표 때 한 번, 이름 없이
create or replace function contest_vote(p_entry uuid, p_on boolean)
returns json
language plpgsql security definer
set search_path = public
as $fn$
declare me uuid; c_ contests%rowtype; e_ contest_entries%rowtype; n int; sent int;
begin
  me := my_member_id();
  if me is null then return json_build_object('ok', false, 'why', 'notmember'); end if;
  select * into c_ from contests order by created_at limit 1;
  if not found or contest_phase_of(c_) <> 'vote' then
    return json_build_object('ok', false, 'why', 'notvote');
  end if;
  select * into e_ from contest_entries where id = p_entry and contest_id = c_.id;
  if not found then return json_build_object('ok', false, 'why', 'noentry'); end if;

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

    /* 작품 주인에게 — 이 작품의 첫 표일 때 한 번만. 누가는 없다 */
    insert into push_outbox (member_id, kind, title, body, url, dedupe_key)
    values (e_.member_id, 'praise',
            '💜 누군가 내 작품에 투표했어요!',
            '「' || left(e_.title, 20) || '」 · 결과는 '
              || to_char(c_.vote_end_at at time zone 'Asia/Seoul' + interval '1 day', 'FMMM/FMDD') || '에 공개돼요',
            'me.html#contest=1', 'cvote1:' || p_entry)
    on conflict (dedupe_key) do nothing;
    get diagnostics sent = row_count;
    if sent > 0 then
      insert into member_notices (created_at, member_id, kind, body)
      values (clock_timestamp(), e_.member_id, 'cvote',
              '💜 누군가 「' || left(e_.title, 20) || '」에 투표했어요');
    end if;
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
