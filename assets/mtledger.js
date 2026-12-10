/* ============================================================
   엠티 가계부 (운영진 전용) — fix-37
   · 운영진 화면 「재정」 탭 맨 위. 참가비(인원 × 1인 금액)에서 쓴 돈을 뺀다
   · 쓴 돈마다 날짜·분류·내용·금액(마이너스로 보인다)·설명·영수증 사진
   · 초과하면 「초과액 ÷ 인원」을 10원 단위로 올려 1인당 더 낼 돈을 크게
   · 「최종 확정」 → 잠그고, 정산 내역을 PDF / 이미지로 저장·공유(단톡)
   쓰는 법: MtLedger.mount(box)
   ============================================================ */
(function () {
  const { esc } = UI;
  const ic = n => window.ic(n);
  const LEDGER = 'mt2701';
  const CATS = ['장보기', '식비', '숙소', '교통', '물품', '기타'];
  const won = n => (Math.round(Number(n) || 0)).toLocaleString('ko-KR') + '원';
  const digits = s => parseInt(String(s || '').replace(/[^0-9]/g, ''), 10) || 0;
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const md = s => { const p = String(s || '').slice(0, 10).split('-'); return p.length === 3 ? (+p[1]) + '/' + (+p[2]) : String(s || ''); };
  const WHY = { final: '확정된 장부는 고칠 수 없어요', item: '어디에 썼는지 적어 주세요', amount: '금액을 적어 주세요', notadmin: '운영진만 쓸 수 있어요', noledger: '장부를 찾지 못했어요', receipt: '영수증은 사진만 올릴 수 있어요' };
  const toast = (m, t) => UI.toast(m, t);

  const CSS =
    '.mtl{margin-bottom:22px}' +
    '.mtl .hd{display:flex;align-items:center;gap:8px;justify-content:space-between;flex-wrap:wrap}' +
    '.mtl h2{font-family:var(--font-title);font-size:22px;margin:0}' +
    '.mtl .st{font-size:12px;font-weight:800;padding:4px 10px;border-radius:999px;background:var(--surface-2,var(--line));color:var(--ink-2)}' +
    '.mtl .st.done{background:var(--brand-deep);color:#fff}' +
    '.mtl .lefttop{margin-top:14px}' +
    '.mtl .lefttop .k{font-size:13px;font-weight:700;color:var(--ink-2)}' +
    '.mtl .lefttop .v{font-family:var(--font-title);font-size:34px;line-height:1.1;margin-top:2px;color:var(--brand-deep);white-space:nowrap}' +
    '.mtl .lefttop.bad .v{color:#d64545}' +
    '.mtl .lefttop .n{font-size:13px;color:var(--ink-2);margin-top:4px}' +
    '.mtl .lefttop.bad .n{color:#d64545;font-weight:700}' +
    '.mtl .tank{margin-top:12px;height:10px;border-radius:99px;background:var(--surface-2,#e9eee9);overflow:hidden;display:flex}' +
    '.mtl .tank i{display:block;height:100%;background:var(--brand-deep);transition:width .4s}' +
    '.mtl .tank b{display:block;height:100%;background:#d64545}' +
    '.mtl .used{display:flex;justify-content:space-between;gap:8px;font-size:12.5px;color:var(--ink-2);margin-top:6px}' +
    '.mtl .used b{color:var(--ink)}' +
    '.mtl .figs{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px;margin-top:12px}' +
    '.mtl .fg{background:var(--surface);border-radius:14px;padding:10px 12px;min-width:0}' +
    '.mtl .fg .k{font-size:12px;color:var(--ink-2);font-weight:700}' +
    '.mtl .fg .v{font-family:var(--font-title);font-size:19px;white-space:nowrap;margin-top:2px}' +
    '.mtl .fg .n{font-size:11.5px;color:var(--ink-2)}' +
    '.mtl .lh{display:flex;justify-content:space-between;align-items:baseline;margin:18px 2px 2px;font-size:13px;color:var(--ink-2);font-weight:700}' +
    '.mtl .it{display:grid;grid-template-columns:42px minmax(0,1fr) auto;gap:10px;align-items:center;width:100%;text-align:left;border:none;border-bottom:1px solid var(--line);background:none;padding:12px 2px;font-family:inherit;color:var(--ink);cursor:pointer}' +
    '.mtl .it:last-of-type{border-bottom:none}' +
    '.mtl .it .dt{font-size:12px;font-weight:800;color:var(--ink-2);text-align:center;line-height:1.2}' +
    '.mtl .it .dt span{display:block;font-family:var(--font-title);font-size:18px;color:var(--ink)}' +
    '.mtl .it .t{font-weight:800;font-size:15px;overflow-wrap:anywhere;line-height:1.35}' +
    '.mtl .it .m{font-size:12px;color:var(--ink-2);overflow-wrap:anywhere;margin-top:2px;line-height:1.4}' +
    '.mtl .it .a{font-family:var(--font-title);font-size:17px;color:#d64545;white-space:nowrap;text-align:right}' +
    '.mtl .tg{display:inline-block;font-size:11px;font-weight:800;padding:0 6px;border-radius:6px;background:var(--brand-soft);color:var(--brand-deep);margin-right:4px;line-height:18px;vertical-align:1px}' +
    '.mtl .rc{display:inline-block;font-size:11px;font-weight:800;color:var(--ink-2);margin-left:4px}' +
    '.mtl .btns{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}.mtl .btns .btn{flex:1}' +
    '.mtl .hint{font-size:12.5px;color:var(--ink-2);margin-top:8px;line-height:1.5}' +
    '.mtl-rec img{width:100%;border-radius:12px;display:block}' +
    '#mtlReport{position:fixed;left:-10000px;top:0;width:760px;background:#fff;color:#17261c;padding:40px;font:15px/1.5 "Pretendard Variable",Pretendard,system-ui,sans-serif}' +
    '#mtlReport h1{font-size:30px;margin:0 0 4px}' +
    '#mtlReport .sum{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-top:16px}' +
    '#mtlReport .sum div{background:#eef5f0;border-radius:12px;padding:10px 12px;font-size:13px}' +
    '#mtlReport .sum b{display:block;font-size:20px;margin-top:2px}' +
    '#mtlReport .ask{margin-top:14px;padding:14px 16px;border-radius:12px;background:#d64545;color:#fff;font-size:20px;font-weight:800}' +
    '#mtlReport .ask.ok{background:#2f7d4f}' +
    '#mtlReport table{width:100%;border-collapse:collapse;margin-top:16px;font-size:13.5px}' +
    '#mtlReport th,#mtlReport td{border-bottom:1px solid #dbe4dd;padding:7px 6px;text-align:left;vertical-align:top}' +
    '#mtlReport .r{text-align:right;white-space:nowrap}' +
    '#mtlReport .rcs{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-top:8px}' +
    '#mtlReport .rcs figure{margin:0;font-size:11px;color:#52635a}' +
    '#mtlReport .rcs img{width:100%;height:150px;object-fit:cover;border-radius:8px;border:1px solid #dbe4dd}';
  function css() {
    if (document.getElementById('mtlCss')) return;
    const s = document.createElement('style'); s.id = 'mtlCss'; s.textContent = CSS; document.head.appendChild(s);
  }

  let BOX = null, L = null, loadedAt = 0;

  function calc() {
    const people = Math.max(1, L.people || 1), budget = people * (L.fee || 0);
    const spent = (L.items || []).reduce((a, x) => a + (Number(x.amount) || 0), 0);
    const left = budget - spent, over = Math.max(0, -left);
    return { people, budget, spent, left, over, per: over ? Math.ceil(over / people / 10) * 10 : 0, back: left > 0 ? Math.floor(left / people / 10) * 10 : 0 };
  }

  async function load() {
    try { L = await DB.rpc('mt_ledger_get', { p_id: LEDGER }); loadedAt = Date.now(); } catch (e) { L = null; }
    paint();
  }

  async function mount(box) {
    if (!box) return;
    css();
    if (!DB.rpc || (DB.isDemo && DB.isDemo())) { box.innerHTML = ''; return; }
    /* 재정 탭은 필터를 누를 때마다 다시 그린다 — 30초 안이면 다시 받지 않는다 */
    if (BOX === box && L && box.firstChild && Date.now() - loadedAt < 30000) return;
    BOX = box;
    if (!L) box.innerHTML = '<div class="card mtl"><div class="mut sm">엠티 가계부를 불러오는 중…</div></div>';
    await load();
  }

  function paint() {
    if (!BOX) return;
    if (!L) { BOX.innerHTML = ''; return; }
    const c = calc(), fin = !!L.finalized_at, items = (L.items || []).slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
    const pct = c.budget ? Math.round(c.spent / c.budget * 100) : 0;
    const fillW = c.over ? (c.budget / c.spent * 100) : Math.min(100, pct);
    const hero = c.over
      ? '<div class="lefttop bad"><div class="k">초과 · 1인당 더 낼 돈</div><div class="v">' + esc(won(c.per)) + '</div><div class="n">' + esc(won(c.over)) + ' 넘게 썼어요 · ' + c.people + '명이 나눠 내요</div></div>'
      : '<div class="lefttop"><div class="k">남은 돈</div><div class="v">' + esc(won(c.left)) + '</div><div class="n">' + (c.left > 0 ? '지금 끝나면 1인당 ' + esc(won(c.back)) + '씩 돌려줄 수 있어요' : '딱 맞게 썼어요') + '</div></div>';
    const row = x => {
      const d = String(x.date || '').slice(5, 10).split('-');
      return '<button class="it" type="button" data-mt="' + esc(x.id) + '">' +
        '<div class="dt">' + esc(d.length === 2 ? (+d[0]) + '월' : '') + '<span>' + esc(d.length === 2 ? +d[1] : '') + '</span></div>' +
        '<div><div class="t">' + esc(x.item) + '</div>' +
        '<div class="m"><span class="tg">' + esc(x.cat || '기타') + '</span>' + (x.note ? esc(x.note) : '') + (x.has_receipt ? '<span class="rc">🧾 영수증</span>' : '') + '</div></div>' +
        '<div class="a">−' + esc(won(x.amount)) + '</div></button>';
    };
    BOX.innerHTML =
      '<div class="card mtl">' +
      '<div class="hd"><h2>🏕 ' + esc(L.title) + ' 가계부</h2><span class="st' + (fin ? ' done' : '') + '">' + (fin ? '최종 확정됨' : '기록 중') + '</span></div>' +
      '<div class="sub" style="margin-top:4px">참가비 ' + esc(won(L.fee)) + ' × ' + c.people + '명 · 운영진만 볼 수 있어요</div>' +
      hero +
      '<div class="tank"><i style="width:' + fillW + '%"></i>' + (c.over ? '<b style="flex:1"></b>' : '') + '</div>' +
      '<div class="used"><span>' + esc(won(c.budget)) + ' 중 <b>' + esc(won(c.spent)) + '</b> 썼어요</span><span>' + pct + '%</span></div>' +
      '<div class="figs"><div class="fg"><div class="k">모은 돈</div><div class="v">' + esc(won(c.budget)) + '</div></div>' +
      '<div class="fg"><div class="k">쓴 돈 · ' + items.length + '건</div><div class="v">' + esc(won(c.spent)) + '</div></div></div>' +
      (items.length ? '<div class="lh"><span>쓴 내역</span><span>최근 순</span></div>' + items.map(row).join('')
        : '<div class="hint" style="margin-top:14px">아직 쓴 돈이 없어요. 「쓴 돈 기록」으로 하나씩 넣어 주세요.</div>') +
      (fin
        ? '<div class="hint">' + esc(L.finalized_by || '운영진') + '님이 확정했어요. 정산 내역을 저장해서 단톡에 공유하세요.</div>' +
          '<div class="btns"><button class="btn primary" type="button" data-pdf>' + ic('download') + ' PDF 저장</button>' +
          '<button class="btn soft" type="button" data-png>' + ic('image') + ' 이미지 저장</button></div>' +
          '<div class="btns"><button class="btn ghost sm" type="button" data-unfin>확정 풀고 다시 고치기</button></div>'
        : '<div class="btns"><button class="btn primary" type="button" data-add>' + ic('plus') + ' 쓴 돈 기록</button>' +
          '<button class="btn soft" type="button" data-fin' + (items.length ? '' : ' disabled') + '>최종 확정</button></div>' +
          '<div class="btns"><button class="btn ghost sm" type="button" data-set>인원·참가비 고치기</button></div>') +
      '</div><div id="mtlReport" aria-hidden="true"></div>';
    const q = s => BOX.querySelector(s);
    BOX.querySelectorAll('[data-mt]').forEach(b => b.onclick = () => openItem(items.find(x => x.id === b.dataset.mt)));
    if (q('[data-add]')) q('[data-add]').onclick = () => itemSheet(null);
    if (q('[data-fin]')) q('[data-fin]').onclick = finalize;
    if (q('[data-unfin]')) q('[data-unfin]').onclick = unfinalize;
    if (q('[data-set]')) q('[data-set]').onclick = setSheet;
    if (q('[data-pdf]')) q('[data-pdf]').onclick = () => exportFile('pdf');
    if (q('[data-png]')) q('[data-png]').onclick = () => exportFile('png');
  }

  async function openItem(x) {
    if (!x) return;
    if (!L.finalized_at) return itemSheet(x);
    const ov = UI.sheet({ title: esc(x.item), noFocus: true,
      body: '<div class="sub">' + esc(md(x.date)) + ' · ' + esc(x.cat || '기타') + ' · <b style="color:#d64545">−' + esc(won(x.amount)) + '</b></div>' +
        (x.note ? '<p style="margin:10px 0 0;white-space:pre-wrap">' + esc(x.note) + '</p>' : '') +
        '<div class="mtl-rec" style="margin-top:12px">' + (x.has_receipt ? '<div class="mut sm">영수증 불러오는 중…</div>' : '<div class="mut sm">영수증 없음</div>') + '</div>' });
    if (x.has_receipt) paintReceipt(ov.querySelector('.mtl-rec'), x.id);
  }
  async function paintReceipt(box, id) {
    let src = '';
    try { src = await DB.rpc('mt_receipt', { p_id: id }); } catch (e) { src = ''; }
    if (!box.isConnected) return;
    box.innerHTML = /^data:image\//.test(src || '') ? '<img alt="영수증" src="' + esc(src) + '">' : '<div class="mut sm">영수증을 불러오지 못했어요</div>';
  }

  function itemSheet(x) {
    const isNew = !x; x = x || { date: today(), cat: '장보기', item: '', amount: '', note: '', has_receipt: false };
    let receipt = null;   /* null 그대로 · '' 지우기 · data: 새 사진 */
    const ov = UI.sheet({ title: isNew ? '쓴 돈 기록' : '기록 고치기', noFocus: true, body:
      '<label class="field"><span class="lb">금액 (원)</span><input class="input" id="mtAmt" inputmode="numeric" placeholder="0" value="' + (x.amount ? Number(x.amount).toLocaleString('ko-KR') : '') + '" style="font-family:var(--font-title);font-size:20px"></label>' +
      '<label class="field"><span class="lb">어디에 썼나요</span><input class="input" id="mtItem" maxlength="60" placeholder="예: 마트 장보기 (고기·음료)" value="' + esc(x.item) + '"></label>' +
      '<div class="tagrow" id="mtCats" style="margin:-6px 0 14px">' + CATS.map(c => '<button type="button" class="chip' + (c === x.cat ? ' on' : '') + '" data-c="' + esc(c) + '">' + esc(c) + '</button>').join('') + '</div>' +
      '<label class="field"><span class="lb">날짜</span><input class="input" type="date" id="mtDate" value="' + esc(String(x.date).slice(0, 10)) + '"></label>' +
      '<label class="field"><span class="lb">설명 <span class="mut" style="font-weight:400">(선택)</span></span><textarea class="input" id="mtNote" maxlength="200" rows="2" placeholder="무엇을 샀는지, 누가 결제했는지">' + esc(x.note || '') + '</textarea></label>' +
      '<div class="field"><span class="lb">영수증 사진</span>' +
      '<div class="mtl-rec" id="mtRec">' + (x.has_receipt ? '<div class="mut sm">영수증 불러오는 중…</div>' : '') + '</div>' +
      '<input type="file" id="mtFile" accept="image/*" style="margin-top:8px">' +
      (x.has_receipt ? '<button type="button" class="btn ghost sm block" id="mtRecDel" style="margin-top:8px">영수증 지우기</button>' : '') + '</div>' +
      '<div class="divider"></div>' +
      (isNew ? '<button class="btn primary block" data-save>기록하기</button>'
        : '<div class="row" style="gap:8px"><button class="btn danger" data-del aria-label="지우기">' + ic('trash') + '</button><button class="btn primary grow" data-save>저장하기</button></div>') });
    const q = s => ov.querySelector(s);
    let cat = x.cat || '기타';
    ov.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { cat = b.dataset.c; ov.querySelectorAll('[data-c]').forEach(z => z.classList.toggle('on', z === b)); });
    q('#mtAmt').addEventListener('blur', e => { const n = digits(e.target.value); e.target.value = n ? n.toLocaleString('ko-KR') : ''; });
    if (x.has_receipt) paintReceipt(q('#mtRec'), x.id);
    q('#mtFile').onchange = async e => {
      const f = e.target.files[0]; if (!f) return;
      try { receipt = await UI.resizeImage(f, 1280, 0.72); q('#mtRec').innerHTML = '<img alt="영수증" src="' + esc(receipt) + '">'; }
      catch (err) { toast(err.message || '사진을 읽지 못했어요', 'warn'); }
    };
    if (q('#mtRecDel')) q('#mtRecDel').onclick = () => { receipt = ''; q('#mtRec').innerHTML = '<div class="mut sm">저장하면 영수증이 지워져요</div>'; };
    q('[data-save]').onclick = async () => {
      const amount = digits(q('#mtAmt').value), item = q('#mtItem').value.trim();
      if (!amount) return toast(WHY.amount, 'warn');
      if (!item) return toast(WHY.item, 'warn');
      const btn = q('[data-save]'); btn.disabled = true;
      let r = null;
      try { r = await DB.rpc('mt_expense_save', { p_ledger: LEDGER, p_id: isNew ? null : x.id, p_date: q('#mtDate').value || today(), p_cat: cat, p_item: item, p_amount: amount, p_note: q('#mtNote').value, p_receipt: receipt }); } catch (e) { r = null; }
      btn.disabled = false;
      if (!r || !r.ok) return toast(WHY[r && r.why] || '저장하지 못했어요. 다시 해 주세요', 'warn');
      UI.closeSheet(); toast(isNew ? '기록했어요' : '고쳤어요'); load();
    };
    if (q('[data-del]')) q('[data-del]').onclick = async () => {
      UI.closeSheet();
      if (!(await UI.confirmSheet('이 기록을 지울까요?', '「' + esc(x.item) + '」 ' + esc(won(x.amount))+ ' 기록과 영수증이 지워져요. 되돌릴 수 없어요.', '지우기', true))) return;
      let r = null; try { r = await DB.rpc('mt_expense_delete', { p_id: x.id }); } catch (e) { r = null; }
      if (!r || !r.ok) return toast(WHY[r && r.why] || '지우지 못했어요', 'warn');
      toast('지웠어요'); load();
    };
  }

  function setSheet() {
    const ov = UI.sheet({ title: '인원·참가비', noFocus: true, body:
      '<label class="field"><span class="lb">인원 (명)</span><input class="input" id="mtP" inputmode="numeric" value="' + esc(L.people) + '"></label>' +
      '<label class="field"><span class="lb">1인 참가비 (원)</span><input class="input" id="mtF" inputmode="numeric" value="' + esc(Number(L.fee).toLocaleString('ko-KR')) + '"></label>' +
      '<button class="btn primary block" data-save>저장하기</button>' });
    ov.querySelector('[data-save]').onclick = async () => {
      const p = digits(ov.querySelector('#mtP').value), f = digits(ov.querySelector('#mtF').value);
      if (!p || !f) return toast('인원과 참가비를 숫자로 적어 주세요', 'warn');
      let r = null; try { r = await DB.rpc('mt_ledger_set', { p_id: LEDGER, p_people: p, p_fee: f }); } catch (e) { r = null; }
      if (!r || !r.ok) return toast(WHY[r && r.why] || '저장하지 못했어요', 'warn');
      UI.closeSheet(); toast('저장했어요'); load();
    };
  }

  async function finalize() {
    const c = calc();
    const line = c.over ? '초과 ' + won(c.over) + ' → 1인당 <b>' + won(c.per) + '</b> 더 걷어야 해요.' : (c.left > 0 ? '남은 돈 ' + won(c.left) + ' → 1인당 ' + won(c.back) + '씩 돌려줄 수 있어요.' : '딱 맞게 썼어요.');
    if (!(await UI.confirmSheet('최종 확정할까요?', line + '<br>확정하면 기록이 잠기고 정산 내역을 PDF로 저장할 수 있어요.', '확정하기'))) return;
    let r = null; try { r = await DB.rpc('mt_ledger_finalize', { p_id: LEDGER, p_on: true }); } catch (e) { r = null; }
    if (!r || !r.ok) return toast('확정하지 못했어요', 'warn');
    toast('최종 확정했어요'); load();
  }
  async function unfinalize() {
    if (!(await UI.confirmSheet('확정을 풀까요?', '다시 기록을 고칠 수 있게 돼요. 이미 공유한 정산 내역과 달라질 수 있어요.', '확정 풀기'))) return;
    let r = null; try { r = await DB.rpc('mt_ledger_finalize', { p_id: LEDGER, p_on: false }); } catch (e) { r = null; }
    if (!r || !r.ok) return toast('풀지 못했어요', 'warn');
    load();
  }

  /* ---------- 정산 내역 PDF / 이미지 ---------- */
  function script(src) {
    return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('load')); document.head.appendChild(s); });
  }
  async function tools() {
    if (!window.html2canvas) await script('https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js');
    if (!window.jspdf) await script('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js');
  }
  async function buildReport() {
    const c = calc(), list = (L.items || []).slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const when = L.finalized_at ? new Date(L.finalized_at).toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' }) : '';
    const recs = [];
    for (const x of list.filter(i => i.has_receipt)) {
      let src = ''; try { src = await DB.rpc('mt_receipt', { p_id: x.id }); } catch (e) { src = ''; }
      if (/^data:image\//.test(src || '')) recs.push({ x, src });
    }
    const box = BOX.querySelector('#mtlReport');
    box.innerHTML =
      '<h1>' + esc(L.title) + ' 정산 내역</h1><div style="color:#52635a">발자국 · ' + esc(when) + ' 최종 확정</div>' +
      '<div class="sum"><div>모은 돈<b>' + esc(won(c.budget)) + '</b>' + esc(won(L.fee)) + ' × ' + c.people + '명</div>' +
      '<div>쓴 돈<b>' + esc(won(c.spent)) + '</b>' + list.length + '건</div>' +
      '<div>' + (c.over ? '초과' : '남은 돈') + '<b>' + esc(won(Math.abs(c.left))) + '</b></div>' +
      '<div>' + (c.over ? '1인당 더 낼 돈' : '1인당 돌려받을 돈') + '<b>' + esc(won(c.over ? c.per : c.back)) + '</b></div></div>' +
      (c.over ? '<div class="ask">초과 ' + esc(won(c.over)) + ' → 1인당 ' + esc(won(c.per)) + ' 더 내 주세요</div>'
        : '<div class="ask ok">' + (c.left > 0 ? '남은 돈 ' + esc(won(c.left)) + ' → 1인당 ' + esc(won(c.back)) + '씩 돌려드려요' : '참가비로 딱 맞게 썼어요') + '</div>') +
      '<table><thead><tr><th>날짜</th><th>분류</th><th>내용</th><th class="r">금액</th></tr></thead><tbody>' +
      list.map(x => '<tr><td>' + esc(md(x.date)) + '</td><td>' + esc(x.cat || '기타') + '</td><td>' + esc(x.item) +
        (x.note ? '<div style="color:#52635a;font-size:12px">' + esc(x.note) + '</div>' : '') + '</td><td class="r">−' + esc(won(x.amount)) + '</td></tr>').join('') +
      '<tr><td colspan="3"><b>합계</b></td><td class="r"><b>−' + esc(won(c.spent)) + '</b></td></tr></tbody></table>' +
      (recs.length ? '<h3 style="margin:20px 0 0">영수증</h3><div class="rcs">' + recs.map(r => '<figure><img alt="" src="' + esc(r.src) + '"><figcaption>' + esc(md(r.x.date)) + ' ' + esc(r.x.item) + '</figcaption></figure>').join('') + '</div>' : '');
    await Promise.all([...box.querySelectorAll('img')].map(i => i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r; })));
    return box;
  }
  async function exportFile(kind) {
    toast('정산 내역을 만드는 중이에요…');
    try {
      await tools();
      const box = await buildReport();
      const canvas = await window.html2canvas(box, { scale: 2, backgroundColor: '#ffffff' });
      const name = L.title + '_정산내역.' + kind;
      let blob;
      if (kind === 'png') blob = await new Promise(r => canvas.toBlob(r, 'image/png'));
      else {
        const pdf = new window.jspdf.jsPDF('p', 'mm', 'a4'), W = 210, H = 297, h = canvas.height * W / canvas.width;
        const img = canvas.toDataURL('image/jpeg', 0.92);
        let y = 0; pdf.addImage(img, 'JPEG', 0, y, W, h);
        while (h + y > H) { y -= H; pdf.addPage(); pdf.addImage(img, 'JPEG', 0, y, W, h); }
        blob = pdf.output('blob');
      }
      const file = new File([blob], name, { type: kind === 'png' ? 'image/png' : 'application/pdf' });
      /* 폰이면 공유 창(카카오톡 바로 고르기), 아니면 내려받기 */
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], title: L.title + ' 정산 내역' }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
      }
      const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name;
      document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
      toast('저장했어요. 단톡에 올려 주세요');
    } catch (e) {
      console.warn('[발자국] 정산 내역을 못 만들었어요:', e);
      toast('정산 내역을 만들지 못했어요. 다시 해 주세요', 'warn');
    }
  }

  window.MtLedger = { mount, reload: load };
})();
