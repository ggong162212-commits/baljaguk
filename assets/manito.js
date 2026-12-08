/* ============================================================
   마니또 (fix-34)
   · 홈 맨 위, 공지 위에 「🎁 내 마니또 보기」 — 참가자에게만 보인다
   · 누르면 시트로 내 짝 이름 한 명만. 화면에 늘 떠 있지 않게 누를 때만 보여 준다
   · 전체 짝은 앱 어디에도 없다 (엠티 현장에서 공개)
   쓰는 법: Manito.mountHome(box) — renderHome 에서
   ============================================================ */
(function () {
  const { esc } = UI;
  const isDemo = () => !!(DB.isDemo && DB.isDemo());

  const CSS =
    '.mnt-btn{display:flex;align-items:center;gap:12px;width:100%;border:none;cursor:pointer;text-align:left;' +
    'font-family:inherit;color:var(--ink);margin-bottom:12px;padding:14px 16px;border-radius:var(--r-lg,18px);' +
    'background:linear-gradient(135deg,var(--pink-soft,#F7E8F0),var(--gold-soft,#FFF3D6));box-shadow:var(--shadow-sm)}' +
    '.mnt-btn .ic{font-size:28px;line-height:1}' +
    '.mnt-btn .tx{flex:1;min-width:0}' +
    '.mnt-btn .t{display:block;font-family:var(--font-title);font-size:18px}' +
    '.mnt-btn .s{display:block;font-size:12.5px;color:var(--ink-2);margin-top:2px}' +
    '.mnt-btn .go{font-size:13px;font-weight:800;color:var(--brand-deep);white-space:nowrap}' +
    '.mnt-view{text-align:center;padding:8px 4px 4px}' +
    '.mnt-view .k{font-size:13px;font-weight:700;color:var(--ink-2)}' +
    '.mnt-view .nm{font-family:var(--font-title);font-size:38px;margin:10px 0 6px;color:var(--ink);word-break:keep-all}' +
    '.mnt-view .gift{font-size:46px;line-height:1}' +
    '.mnt-view .note{font-size:13.5px;line-height:1.6;color:var(--ink-2);margin-top:12px;word-break:keep-all}';
  function css() {
    if (document.getElementById('mntCss')) return;
    const s = document.createElement('style'); s.id = 'mntCss'; s.textContent = CSS;
    document.head.appendChild(s);
  }

  async function mine() {
    if (isDemo() || !DB.rpc) return null;
    try { return await DB.rpc('manito_me'); } catch (e) { return null; }
  }

  async function mountHome(box) {
    if (!box) return;
    css();
    const r = await mine();
    if (!box.isConnected) return;
    if (!r || !r.name) { box.innerHTML = ''; return; }
    box.innerHTML =
      '<button class="mnt-btn" type="button" aria-label="내 마니또 보기">' +
      '<span class="ic" aria-hidden="true">🎁</span>' +
      '<span class="tx"><span class="t">내 마니또 보기</span>' +
      '<span class="s">' + esc(r.title || '엠티') + ' · 누르면 나만 볼 수 있어요</span></span>' +
      '<span class="go">열기 ›</span></button>';
    box.querySelector('.mnt-btn').onclick = () => open(r);
  }

  function open(r) {
    UI.sheet({
      title: '🎁 내 마니또', noFocus: true,
      body: '<div class="mnt-view">' +
        '<div class="gift" aria-hidden="true">🤫</div>' +
        '<div class="k">' + esc(r.title || '엠티') + '에서 내가 몰래 챙길 사람은</div>' +
        '<div class="nm">' + esc(r.name) + '</div>' +
        '<div class="k">님이에요</div>' +
        '<p class="note">아무에게도 말하지 마세요!<br>누가 누구의 마니또인지는 엠티 날 현장에서 공개해요.</p>' +
        '</div>'
    });
  }

  window.Manito = { mountHome };
})();
