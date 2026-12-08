-- ============================================================
--  마니또 다시 뽑기 (2026-12-08)
--  선고은님: 「서민규 안 가는데 빼야 돼」 → 「그냥 이 기회에 한 번 더 새로 돌려줘」
--  ① 엠티 조사에서 서민규 불참으로  ② 남은 참석자로 전부 새로 (manito_draw)
--  결과는 숫자만 나온다. 참가자 모두에게 「마니또가 다시 정해졌어요」 알림
--  ★ 한 번만 Run — 다시 돌리면 또 새로 뽑힌다
-- ============================================================

update meetup_answers a
   set attend = 'no', car = null, seats = null, area = null, updated_at = now(),
       note = trim(coalesce(a.note, '') || ' 엠티 불참으로 변경 (운영진 선고은, 12/08)')
  from members m
 where m.id = a.member_id and m.name = '서민규' and m.status <> 'left'
   and a.form = 'mt2701' and a.attend = 'yes';

select manito_draw('mt2701');
