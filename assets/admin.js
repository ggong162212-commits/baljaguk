/* ============================================================
   운영진 관리 화면
   ============================================================ */
(function () {
  const { $, $$, toast, sheet: _rawSheet, closeSheet, confirmSheet, copy, won, credit, num, esc,
    fmtDate, fmtDateTime, weekday, relTime, hyphenPhone, normSid, avatar, downloadCSV,
    debounce, toLocalInput, fromLocalInput } = UI;

  /* 서버가 보낸 말을 운영진에게는 원문까지 보여 준다.
     「찾지 못했어요」만으로는 무엇이 없다는 것인지 알 수 없어서,
     운영진 화면에서만 상태 번호와 원문을 붙인다 (구성원 화면은 그대로). */
  function sayErr(e, 기본) {
    const m = (e && e.message) || 기본 || '저장하지 못했어요';
    const st = e && e.status ? ' [' + e.status + ']' : '';
    const raw = e && e.raw ? ' · ' + String(e.raw).slice(0, 160) : '';
    return m + st + raw;
  }

  /* 긴 글을 줄여 보여 준다 */
  const cut = (t, n) => {
    const x = String(t || '').replace(/\s+/g, ' ').trim();
    return x.length > n ? x.slice(0, n) + '…' : x;
  };

  const S = { settings: null, apps: [], members: [], events: [], att: [], fin: [], camps: [], dons: [], srv: [], ids: [], pays: [] };
  const F = { apply: 'pending', member: 'all', sort: 'name', fin: 'all', finMonth: 'all', q1: '', q2: '', q3: '', day: null, month: null, party: 'all', station: '', geo: (localStorage.getItem('baljaguk.geo') || 'station'), formPick: 'survey', q4: '', idSeg: 'done', rankAll: false, meetup: 'mt2701' };
  let cur = 'form';

  const TABS = [
    { id: 'form', label: '폼', icon: 'clipboard' },
    { id: 'apply', label: '가입', icon: 'mail' },
    { id: 'members', label: '구성원', icon: 'users' },
    { id: 'vol', label: '봉사', icon: 'paw' },
    { id: 'fin', label: '재정', icon: 'wallet' },
    { id: 'donate', label: '후원', icon: 'heart' }
  ];

  const P2 = n => String(n).padStart(2, '0');
  const dkey = d => d.getFullYear() + '-' + P2(d.getMonth() + 1) + '-' + P2(d.getDate());
  const byId = (arr, id) => arr.find(x => x.id === id);
  /* 봉사 실적은 운영진이 '확정'을 눌러야 쌓인다.
     확정 전 명단은 아직 신청·예정일 뿐이라 누적에 넣지 않는다. */
  const isDone = (eventId) => {
    const e = byId(S.events, eventId);
    return !!(e && e.confirmed_at);
  };
  const volCount = id => S.att.filter(a => a.member_id === id && isDone(a.event_id)).length;
  const volSoon = id => S.att.filter(a => a.member_id === id && !isDone(a.event_id)).length;
  const approvedCount = () => S.apps.filter(a => a.status === 'approved').length;
  /* 운영진 표시 — 아바타는 모두 이니셜이고, 구분은 이름 옆 배지로만 한다 */
  const staffBadge = m => (m && m.role === 'admin') ? '<span class="badge admin">운영진</span>' : '';
  const balance = () => S.fin.reduce((s, f) => s + (f.kind === 'income' ? 1 : -1) * (Number(f.amount) || 0), 0);
  const autoFee = () => localStorage.getItem('baljaguk.autoFee') !== '0';
  const formURL = () => new URL('index.html', location.href).href;
  const surveyURL = () => new URL('survey.html', location.href).href;
  const id1365URL = () => new URL('id1365.html', location.href).href;
  const fundURL = () => new URL('fund.html', location.href).href;
  const PARTY = { yes: ['참여', 'approved'], no: ['불참', 'rejected'], maybe: ['미정', 'pending'] };
  /* ------------------------------------------------------------
     거주지 정리
     · '건대입구' 와 '건대입구역' 은 같은 곳
     · '3호선무악재역' 처럼 호선을 붙여 적었으면 호선을 뗀다
     · '상록수역,신대방역' 처럼 두 곳을 적었으면 각각으로 센다
     ------------------------------------------------------------ */
  const normStation = v => {
    let s = String(v || '').replace(/\s+/g, '').replace(/[?？!！.]/g, '');
    s = s.replace(/^[0-9０-９]+호선/, '');          // 3호선무악재역 → 무악재역
    s = s.replace(/^(신분당선|경의중앙선|수인분당선|공항철도|경춘선|우이신설선|서해선|김포골드라인)/, '');
    if (!s) return '';
    return /역$/.test(s) ? s : s + '역';
  };
  /* 한 사람이 여러 곳을 적었으면 나눠서 돌려준다 */
  const splitStations = v => {
    const list = String(v || '').split(/[,،、\/·|]+|\s+(?:및|또는|이나)\s+/)
      .map(normStation).filter(Boolean);
    return list.filter((x, i) => list.indexOf(x) === i);
  };

  /* ------------------------------------------------------------
     권역 묶기 — 봉사 지역을 나눌 때 쓰는 큰 덩어리
     표에 없는 역은 '기타' 로 모이니 운영진이 직접 확인하면 된다.
     ------------------------------------------------------------ */
  const REGION_DESC = {
    '서울 도심': '종로·중구·용산·서대문·마포·은평',
    '서울 동북': '성동·광진·동대문·중랑·성북·강북·도봉·노원',
    '서울 서남': '양천·강서·구로·금천·영등포·동작·관악',
    '서울 동남': '서초·강남·송파·강동',
    '경기 남부': '수원·성남·용인·안양·안산',
    '경기 동북부': '하남·남양주·구리·의정부·고양',
    '경기 서부·인천': '부천·광명·김포·인천',
    '기타': '표에 없는 역 — 직접 확인이 필요해요'
  };
  const STATION_REGION = (function () {
    const m = {};
    const put = (region, names) => names.split(/\s+/).forEach(n => { if (n) m[n] = region; });
    put('서울 도심', `시청 종각 종로3가 종로5가 동대문 을지로입구 을지로3가 을지로4가 동대문역사문화공원
      충무로 명동 회현 신당 청구 약수 버티고개 한강진 이태원 녹사평 삼각지 숙대입구 남영 용산 신용산
      이촌 서빙고 한남 효창공원앞 공덕 애오개 마포 광흥창 상수 합정 망원 홍대입구 신촌 이대 아현 충정로
      서대문 독립문 무악재 홍제 가좌 디지털미디어시티 수색 녹번 불광 연신내 구파발 응암 역촌 증산 새절
      경복궁 안국 광화문 서울`);
    put('서울 동북', `왕십리 상왕십리 신답 용답 마장 답십리 장한평 군자 아차산 건대입구 구의 강변 뚝섬
      성수 서울숲 왕십리 청량리 제기동 신설동 회기 외대앞 신이문 석계 광운대 월계 녹천 창동 쌍문 수유
      미아 미아사거리 길음 성신여대입구 한성대입구 혜화 안암 고려대 보문 상봉 중화 면목 사가정 용마산
      망우 양원 신내 태릉입구 화랑대 봉화산 노원 상계 당고개 중계 하계 공릉 마들 수락산 도봉 도봉산 방학
      광나루 중랑 회기`);
    put('서울 서남', `영등포 신길 대방 노량진 노들 흑석 동작 이수 총신대입구 사당 낙성대 서울대입구 봉천
      신림 신대방 신대방삼거리 보라매 대림 구로 구일 개봉 오류동 온수 신도림 문래 도림천 양천구청 신정
      목동 오목교 영등포구청 영등포시장 당산 선유도 가산디지털단지 구로디지털단지 남구로 독산
      금천구청 까치산 화곡 우장산 발산 마곡 마곡나루 송정 김포공항 개화산 개화 방화 등촌 염창 신목동
      가양 증미 신풍 보라매병원 장승배기 상도 숭실대입구 남성 서울대벤처타운 신정네거리`);
    put('서울 동남', `강남 역삼 선릉 삼성 종합운동장 잠실 잠실새내 신천 몽촌토성 올림픽공원 방이 오금
      개롱 거여 마천 가락시장 문정 장지 수서 대모산입구 일원 대청 학여울 대치 도곡 매봉 양재 남부터미널
      교대 서초 방배 반포 논현 신논현 언주 선정릉 강남구청 압구정 압구정로데오 신사 청담 삼성중앙 봉은사
      학동 강동 길동 굽은다리 명일 고덕 상일동 둔촌동 천호 강일 암사 잠원 고속터미널 사평
      한티 구룡 개포동 대모산`);
    put('경기 남부', `수원 화서 성균관대 세류 병점 서동탄 오산 오산대 진위 평택 안양 명학 금정 범계 평촌
      인덕원 정부과천청사 과천 대공원 경마공원 산본 수리산 대야미 반월 상록수 한대앞 중앙 고잔 초지 안산
      신길온천 정왕 오이도 야탑 서현 수내 정자 미금 오리 죽전 보정 구성 신갈 기흥 상갈 청명 영통 망포
      매탄권선 수원시청 매교 수지구청 성복 상현 광교 광교중앙 판교 이매 모란 태평 가천대 남위례 산성
      남한산성입구 단대오거리 신흥 수진 의왕 성균관대 부발 이천 곤지암 광주 초월 경기광주`);
    put('경기 동북부', `미사 하남풍산 하남시청 하남검단산 구리 갈매 별내 별내별가람 다산 도농 양정 덕소
      팔당 회룡 의정부 망월사 가능 녹양 양주 덕정 지행 동두천 동두천중앙 보산 소요산 대곡 화정 원당 원흥
      삼송 지축 백석 마두 정발산 주엽 대화 킨텍스 운정 야당 탄현 일산 풍산 백마 곡산 금릉 금촌 문산 파주
      별내 퇴계원 사릉 금곡 평내호평 마석 대성리 청평 가평`);
    put('경기 서부·인천', `부천 중동 상동 송내 부개 부평 부평구청 백운 동암 간석 주안 도화 제물포 도원
      동인천 인천 계양 작전 갈산 임학 계산 경인교대입구 박촌 귤현 검암 검단 청라국제도시 가정 서구청
      인천시청 예술회관 인천터미널 문학경기장 선학 신연수 원인재 동춘 동막 캠퍼스타운 테크노파크
      지식정보단지 인천대입구 센트럴파크 국제업무지구 송도달빛축제공원 광명 철산 광명사거리 천왕
      역곡 소사 고촌 풍무 사우 걸포북변 운양 장기 마산 구래 양촌 시흥시청 시흥능곡 연성 소래포구`);
    const out = {};
    Object.keys(m).forEach(k => { out[normStation(k)] = m[k]; });
    return out;
  })();
  const regionOf = st => STATION_REGION[st] || '기타';
  const REGION_ORDER = Object.keys(REGION_DESC);
  /* 한 사람의 거주지를 고른 방식(역/권역)에 맞는 값들로 바꾼다 */
  const placesOf = (raw, byRegion) => {
    const sts = splitStations(raw);
    if (!byRegion) return sts;
    const rs = sts.map(regionOf);
    return rs.filter((x, i) => rs.indexOf(x) === i);
  };

  UI.initTheme();
  document.addEventListener('DOMContentLoaded', boot);

  function boot() {
    $('#brandIcon').innerHTML = ic('paw');
    $('#gearBtn').innerHTML = ic('settings');
    $('#applySearchIcon').innerHTML = ic('search');
    $('#memberSearchIcon').innerHTML = ic('search');
    $('#surveySearchIcon').innerHTML = ic('search');
    $('[data-theme-btn]').addEventListener('click', UI.toggleTheme);
    UI.paintThemeButtons();
    $('#gearBtn').addEventListener('click', () => go('settings'));
    $('#modeBadge').textContent = DB.isDemo() ? '체험 모드' : '연결됨';
    $('#modeBadge').className = 'badge ' + (DB.isDemo() ? 'pending' : 'approved');
    $('#loginHint').textContent = DB.isDemo()
      ? '체험 모드예요. 아무 값이나 넣으면 운영진으로 들어갑니다.'
      : '';

    $('#tabbar').innerHTML = '<div class="tabbar-in">' + TABS.map(t =>
      '<button type="button" data-tab="' + t.id + '"><span class="i">' + ic(t.icon) + '</span>' + t.label + '</button>').join('') + '</div>';
    $$('#tabbar [data-tab]').forEach(b => b.addEventListener('click', () => go(b.dataset.tab)));

    $('#loginForm').addEventListener('submit', login);
    $('#sosOpen').addEventListener('click', () => {
      const f = $('#loginForm');
      f.hidden = !f.hidden;
      if (!f.hidden) $('#em').focus();
    });
    start();
  }

  /* ---------- 입구 ----------
     운영진인 것이 확인되기 전에는 데이터를 한 줄도 불러오지 않는다.
     주소를 안다고 들어와지던 예전 방식은 없앴다. */
  const backHere = () => location.origin + location.pathname;

  async function start() {
    const why = DB.authError && DB.authError();
    if (why) return gate('login', why);
    if (!DB.isAuthed()) return gate('login', '');

    let me = null;
    try { me = await DB.me(); }
    catch (e) { return gate('login', '지금은 연결이 잘 안 돼요. 잠시 뒤 다시 해주세요.'); }

    if (!me || !me.login) return gate('login', '');

    /* 비상 로그인(공유 계정)은 명부에 없지만 운영진이다 */
    if (!me.linked) return (await DB.isAdmin()) ? enter() : gate('claim', '');
    if (me.status === 'left') return gate('left', me.name);
    return (await DB.isAdmin()) ? enter() : gate('denied', me.name);
  }

  /* 들어온 뒤에 로그인이 풀렸을 때 — 빈 화면 대신 알려 준다 */
  let lostShown = false;
  function lostSession() {
    if (lostShown) return;
    lostShown = true;
    $('#admin').hidden = true;
    $('#tabbar').hidden = true;
    gate('login', '로그인이 풀렸어요. 다시 들어와 주세요.');
  }

  /* 못 들어온 사람에게 보여줄 화면들 */
  function gate(kind, arg) {
    $('#login').hidden = false;
    const box = $('#gateCard');
    const icon = (bg, fg, name) =>
      '<div style="display:flex;justify-content:center">' +
      '<span style="width:60px;height:60px;border-radius:22px;background:var(' + bg + ');color:var(' + fg +
      ');display:grid;place-items:center">' + ic(name) + '</span></div>';

    if (kind === 'login') {
      box.innerHTML =
        (arg ? '<div class="pill-note" style="text-align:left">' + esc(arg) + '</div>' : '') +
        icon('--brand-soft', '--brand-deep', 'lock') +
        '<h2 style="margin-top:14px;font-size:22px">운영진 전용</h2>' +
        '<p class="mut sm" style="margin-top:8px;line-height:1.6">' +
        '카카오로 로그인하면 운영진인지 확인하고 열어드려요.</p>' +
        '<div style="margin-top:18px"><button class="btn primary lg block" type="button" id="kko">' +
        '카카오로 로그인</button></div>';
      $('#kko').onclick = () => DB.kakaoLogin(backHere());
      return;
    }
    if (kind === 'claim') {
      box.innerHTML =
        icon('--brand-soft', '--brand-deep', 'paw') +
        '<h2 style="margin-top:14px;font-size:22px">본인 확인이 먼저예요</h2>' +
        '<p class="mut sm" style="margin-top:8px;line-height:1.6">' +
        '이름과 휴대폰 뒤 4자리로 명부와 한 번만 이어주세요.<br>' +
        '그 다음 다시 들어오시면 돼요.</p>' +
        '<div style="margin-top:18px;display:grid;gap:8px">' +
        '<a class="btn primary lg block" href="me.html">본인 확인하러 가기</a>' +
        '<button class="btn ghost block sm" type="button" id="out">다른 카카오 계정으로</button></div>';
      $('#out').onclick = () => { DB.memberLogout(); location.reload(); };
      return;
    }
    if (kind === 'left') {
      box.innerHTML =
        icon('--surface-2', '--ink-3', 'lock') +
        '<h2 style="margin-top:14px;font-size:22px">' + esc(arg || '') + '님</h2>' +
        '<p class="mut sm" style="margin-top:8px;line-height:1.6">' +
        '지금은 활동 중인 구성원이 아니라서 들어올 수 없어요.<br>' +
        '다시 함께하시려면 다른 운영진에게 말씀해주세요.</p>' +
        '<div style="margin-top:18px"><button class="btn ghost block sm" type="button" id="out">로그아웃</button></div>';
      $('#out').onclick = () => { DB.memberLogout(); location.reload(); };
      return;
    }
    /* denied — 로그인은 했지만 운영진이 아닌 구성원 */
    box.innerHTML =
      icon('--surface-2', '--ink-3', 'lock') +
      '<h2 style="margin-top:14px;font-size:22px">운영진만 들어올 수 있어요</h2>' +
      '<p class="mut sm" style="margin-top:8px;line-height:1.6">' +
      '여기는 신청자 연락처와 재정을 다루는 곳이에요.<br>내 활동은 아래에서 볼 수 있어요.</p>' +
      '<div style="margin-top:18px;display:grid;gap:8px">' +
      '<a class="btn primary lg block" href="me.html">내 활동으로 가기</a>' +
      '<button class="btn ghost block sm" type="button" id="out">다른 카카오 계정으로</button></div>';
    $('#out').onclick = () => { DB.memberLogout(); location.reload(); };
  }

  /* 비상 로그인 — 입력값은 쓰고 바로 버린다 */
  async function login(e) {
    e.preventDefault();
    const btn = $('#loginBtn'); btn.disabled = true; btn.textContent = '확인 중…';
    const em = $('#em'), pw = $('#pw');
    try {
      await DB.login(pw.value.trim(), em.value.trim());
      em.value = ''; pw.value = '';
      if (!(await DB.isAdmin())) { DB.logout(); throw new Error('그 계정은 운영진이 아니에요'); }
      await enter(); toast('어서오세요!', 'ok');
    }
    catch (err) { toast(err.message || '로그인하지 못했어요', 'err'); pw.select(); }
    finally { btn.disabled = false; btn.textContent = '들어가기'; }
  }

  async function enter() {
    $('#login').hidden = true;
    $('#topbar').hidden = false; $('#admin').hidden = false; $('#tabbar').hidden = false;
    watchAvatars();
    await load();
    go(cur);
    startLive();
    paintProfile();
  }

  /* ---------- 상단바 프로필 동그라미 ----------
     커뮤니티와 같은 모양. 톱니는 그대로 두고 그 오른쪽에 둔다 */
  let MEINFO = null;
  async function paintProfile() {
    try { MEINFO = await DB.me(); } catch (e) { MEINFO = null; }
    if (!MEINFO || !MEINFO.linked) return;
    const tb = document.querySelector('#topbar .in');
    if (!tb || tb.querySelector('#profBtn')) return;

    /* 로고를 누르면 운영진 첫 화면으로 — 막다른 곳이 없게 */
    const logo = tb.querySelector('.brandmark');
    if (logo && !logo.dataset.home) {
      logo.dataset.home = '1';
      logo.style.cursor = 'pointer';
      logo.setAttribute('role', 'button');
      logo.setAttribute('tabindex', '0');
      logo.setAttribute('aria-label', '운영진 첫 화면으로');
      const goHome = () => { closeSheet(); go(TABS[0].id); };
      logo.addEventListener('click', goHome);
      logo.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); goHome(); }
      });
    }

    /* 커뮤니티와 같은 자리에 같은 전환 스위치 */
    const bm = tb.querySelector('.brandmark');
    if (bm && !tb.querySelector('.sidesw')) {
      bm.classList.remove('grow');
      /* 전환 스위치가 들어오면 상단바가 좁아진다. 글자는 줄이고 발바닥만 남긴다 */
      const wm = bm.querySelector('.wordmark'); if (wm) wm.hidden = true;
      const mb = tb.querySelector('#modeBadge'); if (mb) mb.hidden = true;
      bm.insertAdjacentHTML('afterend',
        '<div class="sidesw grow" style="justify-content:center;flex:1">' +
        '<button type="button" data-goapp>발자국</button>' +
        '<button type="button" class="on">운영진</button></div>');
      tb.querySelector('[data-goapp]').onclick = () => {
        try { localStorage.setItem('baljaguk.side', 'app'); } catch (e) { }
        location.href = 'me.html';
      };
    }
    try { localStorage.setItem('baljaguk.side', 'admin'); } catch (e) { }
    /* ★ 360px 폭에서는 로고·스위치·테마·톱니·프로필이 다 들어가지 않는다
       (스위치와 톱니 사이가 10px 까지 좁아졌다).
       톱니(설정)는 내 프로필 시트 안 「운영진 설정」 줄로 옮긴다.
       상단에는 로고·스위치·테마·프로필만 남는다. */
    const gear = tb.querySelector('#gearBtn');
    if (gear) gear.hidden = true;
    tb.insertAdjacentHTML('beforeend',
      '<button id="profBtn" type="button" aria-label="내 프로필" ' +
      'style="border:none;background:none;padding:0;cursor:pointer;margin-left:2px">' +
      UI.avatar(MEINFO, 'tiny') + '</button>');
    tb.querySelector('#profBtn').onclick = profileSheet;
    fillAvatars(tb);
  }

  /* 화면이 바뀔 때마다 자동으로 사진을 채운다.
     ------------------------------------------------------------
     그리는 곳마다 손으로 fillAvatars 를 부르면 꼭 빠뜨린다.
     (구성원 탭·출석 명단·순위·의견·신고에서 실제로 빠져 있었다.
      목록을 다시 그릴 때마다 사진이 사라지기도 했다.)
     그래서 새로 생긴 자리를 지켜보다가 알아서 채운다. */
  let avWatch = null;
  function watchAvatars() {
    if (avWatch || typeof MutationObserver !== 'function') return;
    let timer = null;
    avWatch = new MutationObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (document.querySelector('[data-avatar]')) fillAvatars(document);
      }, 60);
    });
    avWatch.observe(document.body, { childList: true, subtree: true });
  }

  async function fillAvatars(root) {
    const els = Array.prototype.slice.call((root || document).querySelectorAll('[data-avatar]'));
    for (let i = 0; i < els.length; i++) {
      const el = els[i], path = el.getAttribute('data-avatar');
      el.removeAttribute('data-avatar');
      try {
        const url = await DB.community.avatarUrl(path);
        if (url) {
          el.style.backgroundImage = 'url("' + url + '")';
          el.classList.add('has-photo');
          el.textContent = '';
        }
      } catch (e) { }
    }
  }

  function profileSheet() {
    const m = MEINFO || {};
    const ov = sheet({
      title: '내 프로필',
      body:
        '<div class="center">' +
        '<div class="prof-big"' + (m.photo ? ' data-avatar="' + esc(m.photo) + '"' : '') + '>' +
        esc(String(m.name || '?').slice(0, 1)) + '</div></div>' +
        '<div class="divider"></div>' +
        '<div class="kv"><span class="k">이름</span><span class="v">' + esc(m.name || '') +
        ' <span class="badge admin">운영진</span></span></div>' +
        (m.joined_on
          ? '<div class="kv"><span class="k">가입일</span><span class="v">' + fmtDate(m.joined_on) + '</span></div>'
          : '') +
        '<div class="divider"></div>' +
        '<div style="display:grid;gap:8px">' +
        /* 상단 톱니를 여기로 옮겼다 — 좁은 폭에서 상단이 빡빡해서 */
        '<button class="btn ghost block" type="button" id="apSet">' +
        ic('settings') + '<span>운영진 설정</span></button>' +
        '<a class="btn ghost block" href="guide.html?from=admin">' + ic('clipboard') + '<span>사용법</span></a>' +
        '<button class="btn ghost block" type="button" id="apOut">로그아웃</button>' +
        '</div>'
    });
    fillAvatars(ov);
    /* 사진을 한 번 더 누르면 카톡처럼 크게 (avatarview.js) */
    const big = ov.querySelector('.prof-big');
    if (big && m.photo && window.AvatarView) {
      big.style.cursor = 'zoom-in';
      big.setAttribute('role', 'button');
      big.setAttribute('aria-label', '사진 크게 보기');
      big.onclick = () => AvatarView.open(m.photo, m.name);
    }
    ov.querySelector('#apSet').onclick = () => { closeSheet(); go('settings'); };
    ov.querySelector('#apOut').onclick = () => { DB.memberLogout(); DB.logout(); location.reload(); };
  }

  /* ---------- 다른 운영진의 변경을 자동으로 받아오기 ---------- */
  let liveStop = null;
  function sig() {
    return JSON.stringify([
      S.settings,
      S.apps.map(a => a.id + a.status + a.name),
      S.members.map(m => m.id + m.name + m.role + m.student_id),
      S.events.map(e => e.id + e.date + e.title + e.place + (e.start_time || '') + (e.confirmed_at || '') + (e.credit_per_person == null ? '' : e.credit_per_person)),
      S.att.map(a => a.event_id + a.member_id + a.hours),
      S.fin.map(f => f.id + f.kind + f.amount + f.category + f.date),
      S.camps.map(c => c.id + c.title + c.goal + c.status + c.ends_on),
      S.dons.map(d => d.id + d.amount + d.date + (d.member_id || d.donor_name || '')),
      S.srv.map(r => r.id + r.party + r.name + (r.station || '')),
      S.ids.map(r => r.id + r.name + (r.birth || '') + (r.portal_id || '') + (r.phone || '')),
      S.pays.map(r => r.id + r.place + r.amount + r.date)
    ]);
  }
  function startLive() {
    if (liveStop) return;
    let last = sig();
    liveStop = DB.live(async () => {
      if (document.querySelector('.overlay')) return;              // 뭔가 입력 중이면 건드리지 않기
      const el = document.activeElement;
      if (el && /INPUT|TEXTAREA|SELECT/.test(el.tagName)) return;
      const beforePending = S.apps.filter(a => a.status === 'pending').length;
      await load();
      const now = sig();
      if (now === last) return;
      last = now;
      render();
      const pending = S.apps.filter(a => a.status === 'pending').length;
      if (pending > beforePending) toast('새 가입 신청이 ' + (pending - beforePending) + '건 들어왔어요', 'ok');
      else $('#syncNote') && ($('#syncNote').textContent = '방금 업데이트됨');
    });
  }

  async function load() {
    try {
      const [settings, apps, members, events, att, fin, camps, dons, srv, ids, pays] = await Promise.all([
        DB.settings.get(), DB.applications.list(), DB.members.list(),
        DB.events.list(), DB.attendance.list(), DB.finance.list(),
        DB.campaigns.list(), DB.donations.list(),
        // 설문 테이블을 아직 안 만들었어도 나머지 화면은 그대로 열리게 한다
        (S.srvError = null, DB.surveys.list().catch(e => { S.srvError = e.message || '불러오지 못했어요'; return []; })),
        // 1365 명부 표를 아직 안 만들었어도 나머지 화면은 그대로 열리게 한다
        (S.idsError = null, DB.id1365.list().catch(e => { S.idsError = e.message || '불러오지 못했어요'; return []; })),
        // 적립금 전달 기록 표가 아직 없어도 나머지 화면은 그대로 열리게 한다
        DB.payouts.list().catch(() => [])
      ]);
      Object.assign(S, { settings, apps, members, events, att, fin, camps, dons, srv, ids, pays });
    } catch (e) {
      toast(e.message || '데이터를 불러오지 못했어요', 'err');
      if (e.status === 401) { DB.logout(); location.reload(); }
    }
  }
  async function reload(renderNow) { await load(); if (renderNow !== false) render(); }

  function go(name) {
    cur = name;
    $$('.view').forEach(v => v.classList.toggle('on', v.id === 'v-' + name));
    $$('#tabbar [data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === name));
    window.scrollTo({ top: 0 });
    render();
  }
  async function render() {
    /* 그리는 함수가 async 면 기다려야 한다 —
       안 기다리면 사진 채우기가 빈 화면을 훑고 끝난다.
       (구성원 탭 사진이 안 나오던 까닭) */
    await ({
      form: renderForm, apply: renderApply, members: renderMembers,
      vol: renderVol, fin: renderFin, donate: renderDonate, settings: renderSettings
    }[cur] || (() => { }))();
    UI.initGrow();
    paintTodo();
    /* 운영진 화면 어디든 사람 사진을 채운다 —
       구성원 목록·상세·출석 명단·순위·가입 승인 모두 같은 자리를 쓴다. */
    fillAvatars(document);
  }

  /* 시트가 열린 뒤에도 사진을 채운다 — 시트는 나중에 생긴다 */
  function sheet(opts) {
    const ov = _rawSheet(opts);
    setTimeout(() => fillAvatars(ov), 0);
    return ov;
  }

  /* ---------- 운영진 할 일 ----------
     확정 안 한 봉사 · 가입 대기 · 신고. 누르면 그 자리로 간다.
     챙길 게 없으면 아무것도 안 보인다. */
  async function paintTodo() {
    /* 지금 보고 있는 화면의 제목 아래에 붙인다.
       화면마다 제목이 따로 있어서 보이는 것을 찾아야 한다. */
    const view = document.querySelector('#v-' + cur);
    if (!view) return;
    let box = view.querySelector('.todobox');
    if (!box) {
      const head = view.querySelector('.pagehead');
      if (!head) return;
      head.insertAdjacentHTML('afterend', '<div class="todobox"></div>');
      box = view.querySelector('.todobox');
    }
    /* 다른 화면에 남아 있던 것은 지운다 */
    document.querySelectorAll('.todobox').forEach(x => { if (x !== box) x.innerHTML = ''; });

    let t = null;
    try { t = await DB.adminTodo(); }
    catch (e) {
      console.warn('[발자국] 할 일을 못 받아왔어요:', e);
      if (e && e.code === 'noauth') return lostSession();
    }
    if (!t) {
      /* 못 받아온 것과 「챙길 게 없는 것」은 다르다 */
      box.innerHTML = '<div class="pill-note">할 일을 불러오지 못했어요. ' +
        '잠시 뒤 새로고침 해주세요</div>';
      return;
    }

    const items = [
      ['vol', 'calendar', '확정 안 한 봉사', t.unconfirmed],
      ['apply', 'mail', '가입 대기', t.applications],
      ['reports', 'alert', '신고', t.reports],
      ['feedback', 'heart', '받은 의견', t.feedback],
      ['staff', 'star', '운영진 지원', t.staff]
    ].filter(x => Number(x[3]) > 0);

    if (!items.length) { box.innerHTML = ''; return; }

    box.innerHTML = '<div class="todo">' + items.map(([k, i, label, n]) =>
      '<button type="button" class="todoit" data-todo="' + k + '">' +
      '<span class="ic">' + ic(i) + '</span>' +
      '<span class="tx">' + label + '</span>' +
      '<span class="n">' + num(n) + '</span></button>').join('') + '</div>';

    box.querySelectorAll('[data-todo]').forEach(b => b.onclick = () => {
      const k = b.dataset.todo;
      if (k === 'reports') return reportsSheet();
      if (k === 'feedback') return feedbackSheet();
      if (k === 'staff') return staffSheet();
      go(k);
    });
  }

  /* 받은 의견 — 구성원이 「불편한 점 알려 주기」로 보낸 것 */
  async function feedbackSheet() {
    const ov = sheet({ title: '받은 의견', body: '<div id="fbList" class="mut sm">불러오는 중…</div>' });
    /* 못 받아온 것과 「없는 것」은 다르다.
       예전에는 실패해도 「아직 받은 의견이 없어요」로 보여서
       의견이 쌓여 있는데도 없는 줄 알았다. */
    let list = null;
    try { list = await DB.feedback.open(); }
    catch (e) { console.warn('[발자국] 받은 의견을 못 받아왔어요:', e); }
    const box = ov.querySelector('#fbList');
    if (!box) return;
    if (list === null) {
      box.innerHTML = '<div class="card center" style="padding:22px 18px">' +
        '<div class="sm">의견을 불러오지 못했어요</div>' +
        '<div class="sm mut" style="margin-top:5px">잠시 뒤 다시 열어 주세요</div></div>';
      toast('의견을 불러오지 못했어요', 'err');
      return;
    }
    if (!list.length) { box.innerHTML = '<div class="mut sm">아직 받은 의견이 없어요</div>'; return; }

    box.innerHTML = list.map(f =>
      '<div class="card" style="margin-bottom:10px">' +
      '<div class="mut xs">' + fmtDateTime(f.created_at) + ' · ' +
      (f.anon ? '<span class="badge">익명</span>' : esc(f.who || '(알 수 없음)')) + '</div>' +
      '<div style="margin-top:7px;font-size:13.5px;line-height:1.65;white-space:pre-wrap">' +
      esc(f.body) + '</div>' +
      /* 붙인 사진 — 운영진만 본다 */
      ((f.shots || []).length
        ? '<div class="fbshots">' + f.shots.map((pth, i) =>
            '<img class="fbshot" data-fbshot="' + esc(pth) + '" alt="붙인 사진 ' + (i + 1) + '">').join('') +
          '</div>'
        : '') +
      (f.anon
        ? '<p class="mut xs" style="margin-top:10px;line-height:1.55">' +
          '익명 의견이라 답장할 수 없어요 · 필요하면 공지로 답해 주세요</p>'
        : (f.replied
          ? '<div class="replybox">' +
            '<div class="lb">보낸 답장</div>' +
            '<div class="tx">' + esc(f.reply || '') + '</div></div>'
          : '<button class="btn ghost sm block" type="button" style="margin-top:10px" ' +
            'data-freply="' + esc(f.id) + '">답장하기</button>')) +
      '<button class="btn soft sm block" type="button" style="margin-top:8px" ' +
      'data-fdone="' + esc(f.id) + '">확인했어요</button></div>').join('');

    /* 붙인 사진 주소를 받아 채운다 — 누르면 크게 */
    box.querySelectorAll('[data-fbshot]').forEach(async im => {
      const pth = im.getAttribute('data-fbshot');
      im.removeAttribute('data-fbshot');
      try {
        const url = await DB.feedback.feedbackShotUrl(pth);
        if (url) {
          im.src = url;
          im.onclick = () => {
            const big = document.createElement('div');
            big.className = 'shotview';
            big.innerHTML = '<button class="x" type="button" aria-label="닫기">' + ic('x') + '</button>' +
              '<div class="shotview-track"><img src="' + esc(url) + '" alt="붙인 사진"></div>';
            document.body.appendChild(big);
            document.body.style.overflow = 'hidden';
            const shut = () => { big.remove(); document.body.style.overflow = ''; };
            big.querySelector('.x').onclick = shut;
            big.onclick = e => { if (e.target === big) shut(); };
          };
        }
      } catch (e) { }
    });

    box.querySelectorAll('[data-fdone]').forEach(b => b.onclick = async () => {
      try { await DB.feedback.done(b.dataset.fdone); toast('확인했어요', 'ok'); closeSheet(); render(); }
      catch (e) { toast(e.message || '처리하지 못했어요', 'err'); }
    });

    /* 이름 있는 의견에만 답장 — 익명에는 답장할 길이 없다 */
    box.querySelectorAll('[data-freply]').forEach(b => b.onclick = () => {
      const id = b.dataset.freply;
      const ov2 = sheet({
        title: '답장하기',
        body: '<p class="mut sm" style="margin-bottom:10px">보낸 분에게 새 소식으로 가요.</p>' +
          '<label class="field"><textarea class="input" id="frText" rows="4"></textarea></label>',
      foot:
          '<button class="btn primary lg block" type="button" id="frGo">보내기</button>'
      });
      ov2.querySelector('#frGo').onclick = async () => {
        const t = ov2.querySelector('#frText').value.trim();
        if (!t) return toast('내용을 적어주세요', 'err');
        try {
          const r = await DB.feedback.reply(id, t);
          if (r && r.ok === false) return toast('답장할 수 없어요', 'err');
          closeSheet(); toast('답장했어요', 'ok'); render();
        } catch (e) { toast(e.message || '보내지 못했어요', 'err'); }
      };
    });
  }

  /* 운영진 지원 목록 — 받은 의견과 같은 모양 */
  async function staffSheet() {
    const ov = sheet({ title: '운영진 지원', body: '<div id="saList" class="mut sm">불러오는 중…</div>' });
    let list = null;
    try { list = await DB.feedback.staffApplies(); }
    catch (e) { console.warn('[발자국] 지원을 못 받아왔어요:', e); }
    const box = ov.querySelector('#saList');
    if (!box) return;
    if (list === null) {
      box.innerHTML = '<div class="card center" style="padding:22px 18px">' +
        '<div class="sm">불러오지 못했어요</div></div>';
      return;
    }
    if (!list.length) {
      box.innerHTML = '<div class="mut sm">아직 지원이 없어요</div>';
      return;
    }
    box.innerHTML = list.map(f =>
      '<div class="card" style="padding:14px 15px;margin-bottom:9px">' +
      '<div class="row" style="gap:10px;align-items:center">' +
      avatar({ name: f.who || '?', photo: f.who_photo }) +
      '<div class="grow"><div class="nm">' + esc(f.who || '(알 수 없음)') + '</div>' +
      '<div class="mut xs">' + fmtDateTime(f.created_at) +
      (f.joined_on ? ' · ' + fmtDate(f.joined_on) + ' 가입' : '') + '</div></div></div>' +
      '<div style="margin-top:9px;font-size:13.5px;line-height:1.65;white-space:pre-wrap">' +
      esc(f.body) + '</div>' +
      (f.replied
        ? '<div class="replybox"><div class="lb">보낸 답장</div>' +
          '<div class="tx">' + esc(f.reply || '') + '</div></div>'
        : '<button class="btn ghost sm block" type="button" style="margin-top:10px" ' +
          'data-sreply="' + esc(f.id) + '">답장하기</button>') +
      '<button class="btn soft sm block" type="button" style="margin-top:8px" ' +
      'data-sdone="' + esc(f.id) + '">확인했어요</button></div>').join('');

    box.querySelectorAll('[data-sdone]').forEach(b => b.onclick = async () => {
      try { await DB.feedback.done(b.dataset.sdone); toast('확인했어요', 'ok'); closeSheet(); render(); }
      catch (e) { toast(e.message || '처리하지 못했어요', 'err'); }
    });
    box.querySelectorAll('[data-sreply]').forEach(b => b.onclick = () => {
      const id = b.dataset.sreply;
      const ov2 = sheet({
        title: '답장하기',
        body: '<p class="mut sm" style="margin-bottom:10px">지원한 분에게 새 소식으로 가요.</p>' +
          '<label class="field"><textarea class="input" id="srText" rows="4"></textarea></label>',
        foot: '<button class="btn primary lg block" type="button" id="srGo">보내기</button>'
      });
      ov2.querySelector('#srGo').onclick = async () => {
        const t = ov2.querySelector('#srText').value.trim();
        if (!t) return toast('내용을 적어주세요', 'err');
        try {
          const r = await DB.feedback.reply(id, t);
          if (r && r.ok === false) return toast('답장할 수 없어요', 'err');
          closeSheet(); toast('답장했어요', 'ok'); render();
        } catch (e) { toast(e.message || '보내지 못했어요', 'err'); }
      };
    });
  }

  /* 신고 목록 — 운영진만 본다 */
  async function reportsSheet() {
    const ov = sheet({ title: '신고', body: '<div id="rpList" class="mut sm">불러오는 중…</div>' });
    /* ★ 못 불러온 것을 「신고가 없어요」 라고 하면 안 된다.
       신고가 쌓여 있는데 없다고 보이면 그냥 지나친다. */
    let list = null;
    try { list = (await DB.reportsOpen()) || []; }
    catch (e) { console.warn('[발자국] 신고를 못 받아왔어요:', e); }
    const box = ov.querySelector('#rpList');
    if (!box) return;
    if (list === null) {
      box.innerHTML = '<div class="card center" style="padding:22px 18px">' +
        '<div class="sm">신고를 불러오지 못했어요</div>' +
        '<button class="btn soft sm" type="button" id="rpRetry" ' +
        'style="margin-top:10px">다시 시도</button></div>';
      const rr = box.querySelector('#rpRetry');
      if (rr) rr.onclick = () => { closeSheet(); reportsSheet(); };
      toast('신고를 불러오지 못했어요', 'err');
      return;
    }
    if (!list.length) {
      box.innerHTML = '<div class="mut sm">처리할 신고가 없어요</div>';
      return;
    }
    box.innerHTML = list.map(r =>
      '<div class="card" style="margin-bottom:10px">' +
      '<div class="mut xs">' + fmtDateTime(r.created_at) + '</div>' +
      '<div style="margin-top:6px;font-size:13.5px;font-weight:600">' + esc(r.reason) + '</div>' +
      (r.body
        ? '<div class="pill-note" style="margin-top:9px">' + esc(cut(r.body, 90)) + '</div>'
        : '') +
      '<div class="mut xs" style="margin-top:7px">신고한 사람: ' +
      esc(r.reporter || '(알 수 없음)') + '</div>' +
      '<div class="row" style="gap:7px;margin-top:11px">' +
      (r.post_id
        ? '<button class="btn ghost sm grow" type="button" data-rdel="' + esc(r.post_id) + '">' +
          '글 삭제</button>'
        : '') +
      '<button class="btn soft sm grow" type="button" data-rdone="' + esc(r.id) + '">' +
      '처리했어요</button></div></div>').join('');

    box.querySelectorAll('[data-rdone]').forEach(b => b.onclick = async () => {
      try { await DB.reportDone(b.dataset.rdone); toast('처리했어요', 'ok'); closeSheet(); render(); }
      catch (e) { toast(e.message || '처리하지 못했어요', 'err'); }
    });
    /* 「숨기기」를 없애고 삭제만 남겼다 — 신고 화면에 옛 버튼이 남아 있었다 */
    box.querySelectorAll('[data-rdel]').forEach(b => b.onclick = async () => {
      if (!await confirmSheet('이 글을 지울까요?',
        '되돌릴 수 없어요. 댓글과 사진도 같이 지워져요.', '지우기')) return;
      try {
        await DB.community.removePost(b.dataset.rdel);
        toast('지웠어요', 'ok'); closeSheet(); render();
      } catch (e) { toast(e.message || '지우지 못했어요', 'err'); }
    });
  }

  /* ============================================================
     모임 참석 조사 모아보기 — 운영진만
     ------------------------------------------------------------
     구성원이 답하는 폼은 assets/meetup.js 에 있고, 여기서는 **읽기만** 한다.
       · 폼(엠티·벙개)을 골라 그 응답을 한 줄씩 본다
       · 차량 지원 가능 인원과 태울 수 있는 자리(seats) 합계를 한 줄로 센다 —
         배차는 「차가 몇 대」 가 아니라 「몇 명이 탈 수 있나」 로 짜서 둘을 같이 적는다
       · 연락처·학번은 서버(meetup_all)가 주지도 않고 여기서도 쓰지 않는다

     폼의 글을 여기에 또 적어 둔 까닭:
     admin.html 은 meetup.js 를 읽지 않는다(구성원 화면 전용 파일이라서).
     그래서 Meetup.FORMS 를 쓸 수 없고, 운영진 화면에 보여 줄 말만 따로 둔다.
     폼을 새로 만들면 supabase/meetup.sql · assets/meetup.js 와 함께 이것도 늘린다.
     ============================================================ */
  const MEETUP_FORMS = [
    { form: 'mt2701', tab: '1월 엠티', title: '1월 엠티 참석 조사',
      when: '1/9(토)~1/10(일) · 양평 (예정)',
      yes: '참석', no: '불참', car: true, area: true },
    { form: 'bungae2612', tab: '12월 벙개', title: '12월 벙개모임',
      when: '12/5(토) 저녁 7:00',
      yes: '참석', no: '미참석', car: false, area: false }
  ];
  const meetupCfg = () => MEETUP_FORMS.find(m => m.form === F.meetup) || MEETUP_FORMS[0];

  /* 탑승 인원(seats) — 차량 「예」 인 사람만 1~9 의 값이 있고 나머지는 null 이다.
     서버는 정수로 주지만 체험 모드에는 사람이 고른 값('3')이나 seats 가 아예 없던
     옛 답이 섞일 수 있어, 숫자로 깎는 일을 이 한 곳에서만 한다.
     1~9 를 벗어나거나 비어 있으면 null — 「인원 미기재」 와 똑같이 본다.
     0 으로 섞어 세면 자리가 모자란 줄 알고 차를 더 구하게 되니 더 위험하다. */
  function meetupSeats(r) {
    const n = Number(r && r.seats);
    if (!isFinite(n)) return null;
    const i = Math.round(n);
    return (i >= 1 && i <= 9) ? i : null;
  }

  /* 체험 모드는 서버가 없다 — localStorage 의 답과 명부를 이어 붙여
     meetup_all 과 **같은 모양**으로 만든다 (assets/meetup.js 의 demo 함수와 같은 방식).
     읽다가 깨졌으면 [] 가 아니라 null 을 돌려준다 — 「0건」 과 섞으면 안 된다. */
  function meetupDemoRows(form) {
    let d = null;
    try { d = JSON.parse(localStorage.getItem('baljaguk.demo') || '{}'); }
    catch (e) { return null; }
    if (!d) return null;
    const nameOf = {};
    (d.members || []).forEach(m => { nameOf[m.id] = m.name; });
    return (d.meetup_answers || []).filter(a => a.form === form).map(a => ({
      name: nameOf[a.member_id] || '(명부에 없는 사람)',
      attend: a.attend, car: a.car || null,
      /* 서버(meetup_all)와 같은 모양을 맞춘다 — seats 가 없던 옛 답도 그대로 담고,
         숫자로 만드는 일은 meetupSeats() 한 곳에 맡긴다 */
      seats: (a.seats === undefined ? null : a.seats),
      area: a.area || null, at: a.at
    }));
  }

  /* 못 불러온 것은 null, 아무도 안 낸 것은 [] — 이 둘을 섞지 않는다.
     meetup_all 은 운영진이 아니면 null 을 주는데, 그것도 못 불러온 것으로 본다
     (운영진 화면에 들어와 있으니 정상이라면 배열이 온다). */
  async function meetupLoad(form) {
    if (DB.isDemo && DB.isDemo()) return meetupDemoRows(form);
    let r = null;
    try { r = await DB.rpc('meetup_all', { p_form: form }); }
    catch (e) { console.warn('[발자국] 모임 응답을 못 받아왔어요:', e); return null; }
    return Array.isArray(r) ? r : null;
  }

  /* ------------------------------------------------------------
     조사 설정(meetups 표) — 폼 관리 탭의 「모임 참석 조사」 칸이 쓴다.
     meetup_list 는 구성원도 부르지만, 참석·불참 **인원은 운영진에게만** 숫자로 온다.
     ------------------------------------------------------------ */

  /* 체험 모드 마감 시각 — assets/meetup.js 의 DEMO_CFG 와 **같은 값**이어야 한다.
     여기에 또 적어 둔 까닭: admin.html 은 meetup.js 를 읽지 않아(구성원 화면 전용 파일)
     그 값을 가져올 수 없다. 어긋나면 구성원 화면과 운영진 화면이 다른 마감을 보여 준다. */
  const MEETUP_DEMO_CLOSES = '2026-11-30T14:59:59.000Z';

  /* 체험 모드는 서버가 없다 — meetup_list 와 **같은 모양**으로 만든다.
     읽다가 깨졌으면 [] 가 아니라 null 을 돌려준다 — 「조사가 없다」 와 섞으면 안 된다. */
  function meetupDemoList() {
    let d = null;
    try { d = JSON.parse(localStorage.getItem('baljaguk.demo') || '{}'); }
    catch (e) { return null; }
    if (!d) return null;
    const ans = d.meetup_answers || [];
    const live = S.members.filter(m => m.status !== 'left').length;
    const past = Date.now() > Date.parse(MEETUP_DEMO_CLOSES);
    return MEETUP_FORMS.map(m => ({
      form: m.form, title: m.title, closes_at: MEETUP_DEMO_CLOSES,
      ask_car: m.car, ask_area: m.area,
      open: !past, why: past ? 'closed' : null,
      yes: ans.filter(a => a.form === m.form && a.attend === 'yes').length,
      no: ans.filter(a => a.form === m.form && a.attend === 'no').length,
      members: live, mine: null
    }));
  }

  /* 못 불러온 것은 null, 등록된 조사가 하나도 없는 것은 [] — 이 둘을 섞지 않는다.
     meetup_list 는 구성원이 아니면 null 을 주는데, 그것도 못 불러온 것으로 본다
     (운영진 화면에 들어와 있으니 정상이라면 배열이 온다). */
  async function meetupCfgLoad() {
    if (DB.isDemo && DB.isDemo()) return meetupDemoList();
    let r = null;
    try { r = await DB.rpc('meetup_list'); }
    catch (e) { console.warn('[발자국] 모임 조사 설정을 못 받아왔어요:', e); return null; }
    return Array.isArray(r) ? r : null;
  }

  /* 설정 바꾸기 — 안 보낸 값(null)은 서버가 그대로 둔다.
     그래서 「마감 없애기」는 null 로는 안 되고 p_clear_close 로 따로 말해야 한다. */
  const MEETUP_SET_WHY = { admin: '운영진만 바꿀 수 있어요', noform: '없는 조사예요' };
  async function meetupSet(form, patch) {
    /* 체험 모드는 meetup.js 의 고정값을 쓴다 — 바꿀 데가 없다.
       조용히 넘기면 바뀐 줄 알게 되니 못 바꾼다고 분명히 말한다. */
    if (DB.isDemo && DB.isDemo()) { toast('체험 모드에서는 바꿀 수 없어요'); return false; }
    let r = null;
    try {
      r = await DB.rpc('meetup_set', {
        p_form: form,
        p_open: (patch.open === undefined ? null : patch.open),
        p_closes_at: (patch.closes_at === undefined ? null : patch.closes_at),
        p_clear_close: !!patch.clear_close
      });
    } catch (e) { toast(sayErr(e, '바꾸지 못했어요'), 'err'); return false; }
    if (!r || r.ok !== true) {
      toast(MEETUP_SET_WHY[(r || {}).why] || '바꾸지 못했어요', 'err');
      return false;
    }
    return true;
  }

  /* 참석을 먼저, 그 안에서 이름순 — 서버는 attend 글자순(no→yes)이라 여기서 다시 맞춘다.
     체험 모드와 실제 서버가 같은 순서로 보이게 하려는 것이기도 하다. */
  const meetupSort = rows => rows.slice().sort((a, b) =>
    (a.attend === 'yes' ? 0 : 1) - (b.attend === 'yes' ? 0 : 1) ||
    String(a.name || '').localeCompare(String(b.name || '')));

  /* 응답 한 줄 — 왼쪽은 이름·사는 곳·낸 시각, 오른쪽은 참석여부·차량.
     폰(360~430)에서 다섯 칸을 한 줄에 늘어놓으면 넘치니 두 칸으로 접는다. */
  function meetupRow(cfg, r) {
    const 참석 = r.attend === 'yes';
    const 좌석 = meetupSeats(r);
    const 밑줄 = [
      cfg.area ? (r.area || '사는 곳 미기입') : '',
      r.at ? fmtDateTime(r.at) : ''
    ].filter(Boolean).join(' · ');
    return '<div class="row between" style="gap:10px;align-items:flex-start;' +
      'padding:11px 2px;border-top:1px solid var(--line)">' +
      '<div style="min-width:0">' +
      '<div class="sm" style="font-weight:700;word-break:break-all">' + esc(r.name) + '</div>' +
      (밑줄 ? '<div class="mut xs" style="margin-top:3px">' + esc(밑줄) + '</div>' : '') +
      '</div>' +
      '<div style="flex:none;text-align:right">' +
      '<span class="badge ' + (참석 ? 'approved' : 'rejected') + '">' +
      esc(참석 ? cfg.yes : cfg.no) + '</span>' +
      /* 차량·탑승은 오른쪽 칸에 한 줄씩 쌓는다 — 360px 에서 한 줄에 늘어놓으면 이름을 밀어낸다.
         탑승은 차량 「예」 인 사람만 적고 나머지는 비워 둔다(배차할 때 눈이 거기서 멈추지 않게).
         「예」 라면서 인원을 안 적은 사람은 빈칸이 아니라 「미기재」 로 드러낸다 — 합계에서 빠진 사람이라서. */
      (cfg.car && 참석
        ? '<div class="mut xs" style="margin-top:4px">차량 ' +
          (r.car === 'yes' ? '가능' : '없음') + '</div>' +
          (r.car === 'yes'
            ? '<div class="mut xs" style="margin-top:2px">탑승 ' +
              (좌석 === null ? '미기재' : 좌석 + '명') + '</div>'
            : '')
        : '') +
      '</div></div>';
  }

  function meetupCSV(cfg, rows) {
    const head = ['이름', '참석여부']
      .concat(cfg.car ? ['차량 지원', '탑승 인원'] : [])
      .concat(cfg.area ? ['사는 곳'] : [])
      .concat(['낸 시각']);
    downloadCSV('발자국_' + cfg.tab.replace(/\s+/g, '') + '_' + dkey(new Date()) + '.csv',
      head,
      rows.map(r => {
        const 참석 = r.attend === 'yes';
        const 좌석 = meetupSeats(r);
        return [r.name, 참석 ? cfg.yes : cfg.no]
          /* 탑승 칸에는 숫자만 넣는다 — 「미기재」 같은 글자를 섞으면 엑셀에서 합계가 안 된다.
             빈칸이면 세지 않는다는 뜻이고, 몇 명이 비었는지는 화면 요약 줄이 알려 준다. */
          .concat(cfg.car
            ? [참석 ? (r.car === 'yes' ? '가능' : '없음') : '',
              (참석 && r.car === 'yes' && 좌석 !== null) ? String(좌석) : '']
            : [])
          .concat(cfg.area ? [r.area || ''] : [])
          .concat([r.at ? fmtDateTime(r.at) : '']);
      }));
  }

  async function meetupSheet() {
    const ov = sheet({
      title: '모임 참석 조사',
      /* 열자마자 세그 단추에 초점이 가면 이미 누른 것처럼 보인다 */
      noFocus: true,
      body: '<div class="seg" id="muSeg"></div>' +
        '<div class="sp"></div>' +
        '<div id="muBox" class="mut sm">불러오는 중…</div>'
    });
    const seg = ov.querySelector('#muSeg');
    /* 폼 고르기 — 마지막으로 본 폼은 F.meetup 에 남아 다시 열 때 그대로 보인다 */
    seg.innerHTML = MEETUP_FORMS.map(m =>
      '<button type="button" class="' + (F.meetup === m.form ? 'on' : '') + '"' +
      ' style="min-height:44px" data-mu="' + esc(m.form) + '">' + esc(m.tab) + '</button>').join('');
    seg.querySelectorAll('[data-mu]').forEach(b => b.onclick = () => {
      if (F.meetup === b.dataset.mu) return;
      F.meetup = b.dataset.mu;
      seg.querySelectorAll('[data-mu]').forEach(x =>
        x.classList.toggle('on', x.dataset.mu === F.meetup));
      meetupPaint(ov);
    });
    meetupPaint(ov);
  }

  /* 폼을 바꾸면 먼저 부른 것이 늦게 돌아와 화면을 덮을 수 있다.
     번호를 달아 **마지막으로 부른 것**만 그린다. */
  let muSeq = 0;
  async function meetupPaint(ov) {
    const my = ++muSeq;
    const cfg = meetupCfg();
    const box = ov.querySelector('#muBox');
    if (!box) return;
    box.innerHTML = '<div class="mut sm">불러오는 중…</div>';

    const rows = await meetupLoad(cfg.form);
    if (my !== muSeq || !ov.isConnected) return;   /* 그 사이 폼을 바꾸거나 닫았다 */

    const head = '<div class="card tight" style="margin-bottom:12px">' +
      '<div class="sm" style="font-weight:800">' + esc(cfg.title) + '</div>' +
      '<div class="mut xs" style="margin-top:3px">' + esc(cfg.when) + '</div></div>';

    /* ① 못 불러온 것 — 「응답이 없다」 고 하면 안 된다. 쌓여 있는데 없는 줄 안다 */
    if (rows === null) {
      box.innerHTML = head +
        '<div class="card center" style="padding:22px 18px">' +
        '<div class="sm">응답을 불러오지 못했어요</div>' +
        '<div class="sm mut" style="margin-top:5px">잠시 뒤 다시 해 주세요</div>' +
        '<button class="btn soft sm" type="button" id="muRetry" ' +
        'style="margin-top:12px">다시 시도</button></div>';
      const rb = box.querySelector('#muRetry');
      if (rb) rb.onclick = () => meetupPaint(ov);
      return;
    }

    /* ② 아직 아무도 안 낸 것 — 이것은 정상이다 */
    if (!rows.length) {
      box.innerHTML = head + empty('clipboard', '아직 응답이 없어요');
      return;
    }

    const list = meetupSort(rows);
    const yes = list.filter(r => r.attend === 'yes');
    const no = list.filter(r => r.attend === 'no');
    /* 배차는 자리 수로 짠다 — 차량 「예」 인 사람 수만으로는 몇 명이 탈 수 있는지 모른다.
       인원을 안 적은 사람은 합계에서 빼고 몇 명인지 따로 알린다(0 으로 세면 자리가
       모자란 줄 알고, 그냥 빼면 왜 합계가 작은지 알 수 없다). */
    const cars = yes.filter(r => r.car === 'yes');
    const seatSum = cars.reduce((n, r) => n + (meetupSeats(r) || 0), 0);
    const seatGap = cars.filter(r => meetupSeats(r) === null).length;
    const live = S.members.filter(m => m.status !== 'left').length;

    box.innerHTML = head +
      '<div class="statcard">' +
      stat('green', 'check', cfg.yes, yes.length + '명') +
      stat('pink', 'x', cfg.no, no.length + '명') +
      '</div>' +
      '<div class="sm mut center" style="margin-top:9px">' +
      (live
        ? '구성원 ' + live + '명 중 <b>' + list.length + '명</b> 응답' +
          ' (' + Math.round(list.length / live * 100) + '%)'
        : '응답 <b>' + list.length + '건</b>') +
      '</div>' +
      /* 배차용 — 엠티처럼 차량을 묻는 폼에서만 */
      (cfg.car
        ? '<div class="pill-note" style="margin-top:11px">차량 지원 가능 <b>' + cars.length +
          '명</b> · 태울 수 있는 자리 <b>' + seatSum + '석</b>' +
          (seatGap ? ' (' + seatGap + '명은 인원 미기재)' : '') +
          ' · 배차할 때 이 숫자를 보세요</div>'
        : '') +
      '<div class="card" style="margin-top:12px">' +
      /* 칸 이름 — 「· 탑승」 이 붙으면 360px 에서 한 줄에 다 안 들어간다.
         왼쪽만 줄바꿈되게 두고(min-width:0) 오른쪽은 붙여 둔다 — 아래 줄들과 오른끝이 맞아야 읽힌다 */
      '<div class="row between" style="gap:10px;align-items:flex-start">' +
      '<span class="mut xs" style="min-width:0">이름' +
      (cfg.area ? ' · 사는 곳' : '') + ' · 낸 시각</span>' +
      '<span class="mut xs" style="flex:none;text-align:right">참석여부' +
      (cfg.car ? ' · 차량 · 탑승' : '') + '</span></div>' +
      list.map(r => meetupRow(cfg, r)).join('') +
      '</div>' +
      '<button class="btn ghost block" type="button" id="muCSV" style="margin-top:12px">' +
      ic('download') + '<span>CSV 로 내려받기</span></button>';

    const cb = box.querySelector('#muCSV');
    if (cb) cb.onclick = () => meetupCSV(cfg, list);
  }

  /* ============================================================
     1. 폼 관리
     ============================================================ */
  function renderForm() {
    const picks = [['survey', '활동의견 · 개파'], ['id1365', '1365 명부'],
      ['contest', '📸 사진 콘테스트'], ['meetup', '모임 참석 조사']];
    if (['id1365', 'contest', 'meetup'].indexOf(F.formPick) < 0) F.formPick = 'survey';
    /* flex:1 1 auto — .seg 의 기본값(flex:1 1 0)이면 글자가 넘쳐도 접히지 않는다.
       min-height:44px — 폰에서 손가락으로 누를 칸 */
    $('#formPick').innerHTML = picks.map(([k, l]) =>
      '<button type="button" style="flex:1 1 auto;min-height:44px" class="' +
      (F.formPick === k ? 'on' : '') + '" data-fp="' + k + '">' + l + '</button>').join('');
    $$('#formPick [data-fp]').forEach(b => b.addEventListener('click', () => {
      F.formPick = b.dataset.fp; renderForm(); window.scrollTo({ top: 0 });
    }));
    $('#formMoved').innerHTML = '동아리 신청 접수는 <button type="button" class="linkbtn" id="goApplyTab">가입</button> 탭으로 옮겼어요.';
    $('#goApplyTab').onclick = () => go('apply');

    const onIds = F.formPick === 'id1365';
    const onContest = F.formPick === 'contest';
    const onMeetup = F.formPick === 'meetup';
    $('#surveyPanel').hidden = onIds || onContest || onMeetup;
    $('#id1365Panel').hidden = !onIds;
    $('#contestPanel').hidden = !onContest;
    $('#meetupPanel').hidden = !onMeetup;
    /* 「가입 접수는 가입 탭으로 옮겼어요」 는 설문 칸에 대한 말이라 다른 폼에서는 감춘다 */
    $('#formMoved').hidden = onContest || onMeetup;
    $('#formLead').textContent = onContest
      ? '구성원이 봉사 사진·영상을 「작품」으로 내는 곳이에요.'
      : (onMeetup
        ? '엠티·벙개에 올 사람을 세는 곳이에요. 상태를 보고 마감 시각을 고쳐요.'
        : (onIds
          ? '자원봉사센터에 낼 회원 명부를 모으는 곳이에요.'
          : '설문 주소를 나눠주고, 들어온 응답을 여기서 확인해요.'));
    if (onContest) return renderContest();
    if (onMeetup) return renderMeetupForm();
    return onIds ? renderId1365() : renderSurvey();
  }

  /* 폼 관리 → 📸 사진 콘테스트
     다른 폼(가입 신청·활동의견)과 같은 차례로 — 상태 → 링크 → 양식 → 설정 */
  function renderContest() {
    $('#contestPanel').innerHTML =
      '<div class="card"><h3>사진 콘테스트</h3>' +
      '<div class="sub">「내가 찍은 사진이 제일 잘나가 📸」 — ' +
      '시작일을 정하면 그날부터 구성원에게 열려요. 정하기 전에는 운영진만 보여요.</div>' +
      '<div class="sp"></div><div id="contestBox" class="mut sm">불러오는 중…</div></div>' +
      '<div id="contestLink"></div>' +
      '<div id="contestFields"></div>' +
      '<div id="contestSet"></div>';
    return paintContest();
  }

  /* 콘테스트 링크 — 커뮤니티 콘테스트 화면으로 바로 가는 주소.
     ★ 해시가 꼭 있어야 한다. 운영진은 side='admin' 이라서 해시 없는
       me.html 은 곧바로 admin.html 로 되돌아간다 (me.js). */
  const contestURL = what =>
    new URL('me.html', location.href).href + '#contest=' + (what || '1');

  /* 단톡방에 바로 붙일 공지 문구 */
  function contestNotice(c) {
    const L = (window.Contest && Contest.LIMITS) || {};
    const max = Number((c || {}).max_entries) || L.MAX_ENTRIES || 3;
    const end = (c && c.end_at) ? fmtDateTime(c.end_at) : '';
    /* 시작일을 아직 안 정했으면 그렇게 적는다 — 「미정 ~ 마감」 으로 읽히지 않게 */
    const when = (c && c.start_at)
      ? '기간: ' + fmtDateTime(c.start_at) + (end ? ' ~ ' + end : '')
      : '시작일 미정' + (end ? ' · 마감 ' + end : '');
    return '📸 내가 찍은 사진이 제일 잘나가\n' +
      '발자국 봉사 사진·영상 콘테스트\n\n' +
      when + '\n\n' +
      '내는 방법\n' +
      '1. 봉사에서 찍은 사진 1장이나 영상 1개를 골라요 (영상 ' +
      (L.VIDEO_MAX_SEC || 30) + '초·' + (L.VIDEO_MAX_MB || 20) + 'MB 이하)\n' +
      '2. 제목·설명을 쓰고, 보호소를 고르고, 아이 이름을 적어요\n' +
      '3. 한 사람 ' + max + '작품까지, 마감 전엔 고치고 지울 수 있어요\n\n' +
      '상은 네 개\n' +
      '🥇 1등 · 🥈 2등 · 🥉 3등 · ❤️ 인기상\n' +
      '(마감 뒤 익명 투표로 정해요)\n\n' +
      '참여: ' + contestURL();
  }

  /* 폼 관리 → 모임 참석 조사
     구성원이 답하는 폼은 assets/meetup.js 에 있고, 여기서는 **상태를 보고 설정만** 바꾼다.
     다른 폼(활동의견·1365·콘테스트)과 같은 차례로 — 상태 → 링크 → 설정 */
  function renderMeetupForm() {
    $('#meetupPanel').innerHTML =
      '<div class="card"><h3>모임 참석 조사</h3>' +
      '<div class="sub">엠티·벙개처럼 「올 사람만 세는」 폼이에요. ' +
      '구성원은 한 화면에서 조사 두 개를 같이 답하고 한 번에 보내요.</div>' +
      '<div class="sp"></div><div id="muFormBox" class="mut sm">불러오는 중…</div></div>' +
      '<div id="muFormLink"></div>' +
      '<div id="muFormSet"></div>';
    return paintMeetupForm();
  }

  /* 조사 주소 — 구성원 화면의 참석 조사로 바로 가는 길.
     ★ 해시가 꼭 있어야 한다. 운영진은 side='admin' 이라서 해시 없는
       me.html 은 곧바로 admin.html 로 되돌아간다 (me.js). contestURL 과 같은 까닭이다.
     #meetup=all 이면 조사 두 개를 다 보여 준다 (meetup.js 의 open). */
  const meetupURL = () => new URL('me.html', location.href).href + '#meetup=all';

  /* 단톡방에 바로 붙일 공지 문구 — 마감이 지난 조사는 그렇다고 적는다.
     「마감: 」 만 적어 두면 이미 닫힌 조사를 아직 받는 줄 알고 올리게 된다. */
  function meetupNotice(rows) {
    const 줄 = (rows || []).map(r => {
      const cfg = MEETUP_FORMS.find(m => m.form === r.form) || {};
      const 때 = r.closes_at
        ? (r.open ? '마감: ' + fmtDateTime(r.closes_at)
          : '마감됐어요 (' + fmtDateTime(r.closes_at) + ')')
        : (r.open ? '마감 없음' : '지금은 닫혀 있어요');
      return '· ' + (r.title || cfg.tab || r.form) + '\n' +
        (cfg.when ? '  ' + cfg.when + '\n' : '') + '  ' + 때;
    }).join('\n');
    return '발자국 모임 참석 조사\n\n' + 줄 + '\n\n' +
      '한 번 들어가서 두 개를 같이 답하고 「보내기」를 한 번만 누르면 돼요.\n' +
      '참석을 고르면 차량 지원·사는 곳을 더 물어요 (배차에만 써요).\n' +
      '답한 내용은 운영진만 보고, 누가 몇 명 오는지는 서로 안 보여요.\n\n' +
      '참여: ' + meetupURL();
  }

  /* 왜 닫혀 있는지 — 서버(meetup_list)가 주는 why 를 사람 말로 */
  const MEETUP_WHY = { manual: '운영진이 답 받기를 꺼둔 상태예요', closed: '마감 시각이 지났어요' };

  async function paintMeetupForm() {
    const box = $('#muFormBox');
    if (!box) return;
    const rows = await meetupCfgLoad();
    /* 그 사이 다른 폼으로 옮겨 칸이 사라졌으면 그리지 않는다 */
    if (!box.isConnected) return;
    const link = $('#muFormLink'), set = $('#muFormSet');

    /* ① 못 불러온 것 — 「조사가 없다」 고 하면 안 된다. 서버에 있는데 없는 줄 안다 */
    if (rows === null) {
      box.innerHTML = '<div class="center" style="padding:6px 0">' +
        '<div class="sm">조사 설정을 불러오지 못했어요</div>' +
        '<div class="sm mut" style="margin-top:5px">잠시 뒤 다시 해 주세요</div>' +
        '<button class="btn soft sm" type="button" id="muFormRetry" ' +
        'style="margin-top:12px;min-height:44px">다시 시도</button></div>';
      const rb = $('#muFormRetry');
      if (rb) rb.onclick = () => paintMeetupForm();
      link.innerHTML = ''; set.innerHTML = '';
      return;
    }

    /* ② 등록된 조사가 0건 — 이것은 못 불러온 것과 **다르다**
       (supabase/meetup.sql 을 아직 안 올렸거나 표를 비운 때) */
    if (!rows.length) {
      box.innerHTML = '<div class="sm">등록된 조사가 없어요</div>' +
        '<div class="sm mut" style="margin-top:5px">' +
        'supabase/meetup.sql 을 올리면 조사가 여기 보여요. 못 불러온 것이 아니라 0건이에요.</div>';
      link.innerHTML = ''; set.innerHTML = '';
      return;
    }

    /* ③ 상태 — 조사마다 한 칸. 서버에만 있는 새 조사도 빠뜨리지 않게 rows 를 그대로 돈다
       (MEETUP_FORMS 에 없으면 제목만 보이고 일정 줄은 비워 둔다) */
    box.innerHTML = rows.map(r => {
      const cfg = MEETUP_FORMS.find(m => m.form === r.form) || {};
      /* 인원은 운영진에게만 숫자로 온다 — 안 왔으면 「0명」 이 아니라 못 셌다고 적는다 */
      const 셌다 = typeof r.yes === 'number' && typeof r.no === 'number';
      const 응답 = 셌다 ? r.yes + r.no : 0;
      const live = Number(r.members) || 0;
      return '<div class="card flat" style="margin-bottom:10px">' +
        '<div class="row between" style="gap:10px;align-items:flex-start">' +
        '<div style="min-width:0">' +
        '<div class="sm" style="font-weight:800;word-break:break-all">' +
        esc(r.title || cfg.tab || r.form) + '</div>' +
        (cfg.when ? '<div class="mut xs" style="margin-top:3px">' + esc(cfg.when) + '</div>' : '') +
        '</div>' +
        '<span class="badge ' + (r.open ? 'approved' : 'rejected') + '" style="flex:none">' +
        (r.open ? '열림' : '마감') + '</span></div>' +
        (r.open ? '' : '<div class="mut xs" style="margin-top:6px">' +
          esc(MEETUP_WHY[r.why] || '지금은 답을 받지 않아요') + '</div>') +
        '<div class="sp"></div>' +
        '<div class="kv"><span class="k">마감 시각</span><span class="v">' +
        (r.closes_at ? esc(fmtDateTime(r.closes_at)) : '없음 (스스로 닫히지 않아요)') +
        '</span></div>' +
        (셌다
          ? '<div class="kv"><span class="k">' + esc(cfg.yes || '참석') + '</span>' +
            '<span class="v">' + r.yes + '명</span></div>' +
            '<div class="kv"><span class="k">' + esc(cfg.no || '불참') + '</span>' +
            '<span class="v">' + r.no + '명</span></div>' +
            '<div class="kv"><span class="k">응답</span><span class="v">' + 응답 + '건' +
            (live ? ' · 구성원 ' + live + '명 중 ' + Math.round(응답 / live * 100) + '%' : '') +
            '</span></div>'
          : '<div class="mut xs" style="margin-top:6px">참석·불참 인원을 받지 못했어요 ' +
            '(0명이라는 뜻이 아니에요). 운영진으로 로그인했는지 확인해 주세요.</div>') +
        '</div>';
    }).join('') +
      '<button class="btn soft block" type="button" id="muFormSheet" style="min-height:44px">' +
      ic('calendar') + '<span>응답 보기</span></button>' +
      '<div class="mut sm" style="margin-top:8px">누가 어떻게 답했는지, 차량·사는 곳까지 한 줄씩 봐요. ' +
      '설정 탭 → 받은 것들 → 「모임 참석 조사 보기」 와 같은 화면이에요.</div>';

    const sh = $('#muFormSheet');
    if (sh) sh.onclick = meetupSheet;

    /* ④ 링크 — 다른 폼의 주소 칸과 같은 모양 */
    const url = meetupURL();
    link.innerHTML =
      '<div class="card"><h3>조사 링크</h3>' +
      '<div class="sub">단톡방에 이 주소를 올리면 참석 조사 화면이 바로 열려요. ' +
      '로그인 전이면 카카오 로그인 뒤에 그 화면으로 가요.</div>' +
      '<div class="acct" style="margin-top:12px"><div class="sm" style="word-break:break-all">' +
      esc(url) + '</div></div>' +
      '<div class="row" style="gap:8px;margin-top:10px">' +
      '<button class="btn soft sm grow" type="button" id="muCopy" ' +
      'style="min-height:44px">링크 복사</button>' +
      '<button class="btn ghost sm grow" type="button" id="muOpen" ' +
      'style="min-height:44px">폼 열어보기</button></div>' +
      '<button class="btn ghost sm block" type="button" id="muNotice" ' +
      'style="margin-top:8px;min-height:44px">공지 문구 복사</button>' +
      '<div class="mut sm" style="margin-top:8px">주소 끝의 <b>#meetup=all</b> 을 지우면 안 돼요 — ' +
      '운영진은 해시 없는 me.html 에 들어가면 이 운영진 화면으로 되돌아와요.</div></div>';

    $('#muCopy').onclick = () => copy(url, '조사 주소를 복사했어요');
    $('#muOpen').onclick = () => window.open(url, '_blank', 'noopener');
    $('#muNotice').onclick = () => copy(meetupNotice(rows), '공지 문구를 복사했어요');

    /* ⑤ 설정 — 조사마다 ① 답 받기 켜고 끄기 ② 마감 시각 고치기 */
    set.innerHTML =
      '<div class="card"><h3>설정</h3>' +
      '<div class="sub">조사마다 답 받기를 켜고 끄거나, 마감 시각을 고쳐요.</div>' +
      rows.map((r, i) => {
        const cfg = MEETUP_FORMS.find(m => m.form === r.form) || {};
        /* dtField 는 id 로 칸을 찾는다 — 조사가 여럿이라 번호를 붙여 겹치지 않게 한다 */
        const id = 'muClose' + i;
        return '<div class="divider"></div>' +
          '<div class="sm" style="font-weight:800">' + esc(r.title || cfg.tab || r.form) + '</div>' +
          '<label class="switch" style="min-height:44px;margin-top:6px">' +
          '<input type="checkbox" data-muopen="' + esc(r.form) + '"' + (r.open ? ' checked' : '') + '>' +
          '<span class="track"></span>' +
          '<span class="sm">' + (r.open ? '지금 답을 받는 중' : '지금은 닫혀 있어요') + '</span></label>' +
          '<div class="field" style="margin-top:12px"><span class="lb">마감 시각</span>' +
          dtField(id, r.closes_at || null) +
          '<span class="hint">시각을 안 적으면 23:59 로 둬요. ' +
          '날짜를 비우고 저장하면 마감이 없어져요(스스로 닫히지 않아요).</span></div>' +
          '<button class="btn primary block" type="button" data-musave="' + esc(r.form) + '" ' +
          'data-muid="' + id + '" style="min-height:44px">마감 시각 저장</button>';
      }).join('') + '</div>';

    $$('#muFormSet [data-muopen]').forEach(el => el.addEventListener('change', async () => {
      const form = el.dataset.muopen;
      const row = rows.find(r => r.form === form) || {};
      const on = el.checked;
      /* 지난 마감 시각이 남아 있으면 켜도 안 열린다 — 서버는 open AND 마감 전 으로 본다.
         가입 폼 스위치와 같은 처리로, 켜면서 지난 마감은 같이 지운다. */
      const stale = !!(on && row.closes_at && Date.parse(row.closes_at) <= Date.now());
      const ok = await meetupSet(form, { open: on, clear_close: stale });
      /* 못 바꿨으면 스위치를 되돌린다 — 안 바뀌었는데 바뀐 것처럼 보이면 안 된다 */
      if (!ok) { el.checked = !on; return; }
      toast(on ? (stale ? '지난 마감을 지우고 다시 열었어요' : '답을 받기 시작했어요')
        : '답 받기를 닫았어요', 'ok');
      paintMeetupForm();
    }));

    $$('#muFormSet [data-musave]').forEach(b => b.addEventListener('click', async () => {
      const iso = readDt(b.dataset.muid, '23:59');
      b.disabled = true;
      /* 비우고 저장하면 마감을 없앤다 — closes_at:null 만 보내면 서버가 「그대로 두기」 로 읽는다 */
      const ok = await meetupSet(b.dataset.musave,
        iso ? { closes_at: iso } : { clear_close: true });
      if (!ok) { b.disabled = false; return; }
      toast(iso ? '마감 시각을 저장했어요' : '마감을 없앴어요', 'ok');
      paintMeetupForm();
    }));
  }

  /* ------------------------------------------------------------
     모집 카드 + 신청 폼 설정
     신청 받기와 승인은 한 흐름이라 가입 탭 맨 위에 둔다.
     ------------------------------------------------------------ */
  function renderRecruit() {
    const s = S.settings, st = DB.formState(s, approvedCount());
    const why = { manual: '운영진이 접수를 꺼둔 상태예요', before: '예약된 오픈 시각을 기다리는 중이에요', closed: '예약 마감 시각이 지났어요', full: '정원이 다 찼어요' };
    const gen = String(s.generation || '').trim();
    const nApps = S.apps.length;
    const nWait = S.apps.filter(a => a.status === 'pending').length;
    const sw = '<label class="switch"><input type="checkbox" id="openSw"' + (st.open ? ' checked' : '') +
      '><span class="track"></span></label>';

    /* 모집이 꺼져 있으면 한 줄로 줄어든다 */
    const card = st.open
      ? '<div class="card recruit">' +
        '<div class="row between" style="align-items:flex-start">' +
        '<div><div class="ttl">' + ic('mail') + '<span>' + esc(gen ? gen + ' 모집 중' : '부원 모집 중') + '</span></div>' +
        '<div class="sub">지금 신청을 받고 있어요</div></div>' + sw + '</div>' +
        '<div class="row" style="gap:8px;margin-top:14px">' +
        '<button class="btn soft sm grow" id="copyLink">링크 복사</button>' +
        '<button class="btn ghost sm grow" id="copyNotice">공지 문구 복사</button></div>' +
        '<div class="cnt">신청 <b>' + nApps + '명</b> · 대기 <b>' + nWait + '명</b></div></div>'
      : '<div class="card tight recruit">' +
        '<div class="row between">' +
        '<div><div class="sm" style="font-weight:700;color:var(--ink-2)">' +
        esc(gen ? gen + ' 모집 마감' : '부원 모집 마감') + '</div>' +
        '<div class="mut xs" style="margin-top:2px">' +
        (why[st.why] || '접수를 받지 않는 중이에요') + ' · 신청 ' + nApps + '명</div></div>' + sw + '</div></div>';

    $('#formPanel').innerHTML = card +
      '<div class="card"><h3>신청 폼 설정</h3>' +
      '<div class="sub">아래 내용이 신청 폼에 그대로 보여요.</div>' +
      '<div class="acct" style="margin-top:12px"><div class="sm" style="word-break:break-all">' + esc(formURL()) + '</div>' +
      '<button class="btn ghost sm block" id="openLink">폼 열어보기</button></div>' +
      fold('applyMore', '예약 · 정원 · 안내 문구',
        '<div class="field"><span class="lb">접수 시작 예약</span>' + dtField('openAt', s.form_open_at) +
        '<span class="hint">비워두면 바로 접수해요.</span></div>' +
        '<div class="field"><span class="lb">자동 마감 예약</span>' + dtField('closeAt', s.form_close_at) +
        '<span class="hint">이 시각이 지나면 폼이 스스로 닫혀요.</span></div>' +
        '<div class="row" style="gap:8px;margin:-6px 0 14px">' +
        '<button class="btn ghost sm" data-quick="1">오늘 밤 23:59</button>' +
        '<button class="btn ghost sm" data-quick="7">7일 뒤</button>' +
        '<button class="btn ghost sm" data-quick="0">지우기</button></div>' +
        '<label class="field"><span class="lb">정원 (선택)</span>' +
        '<input class="input" type="number" min="0" id="cap" placeholder="예: 30" value="' + (s.capacity || '') + '">' +
        '<span class="hint">승인 인원이 정원에 닿으면 자동으로 마감해요. 지금 승인 ' + approvedCount() + '명.</span></label>' +
        '<label class="field"><span class="lb">마감 중 안내 문구</span>' +
        '<textarea class="input" id="closedMsg" style="min-height:80px">' + esc(s.closed_message || '') + '</textarea></label>' +
        '<button class="btn primary block" id="saveForm">저장하기</button>') +
      fold('applyContent', '공지 · 회비 · 계좌',
        '<label class="field"><span class="lb">공지 (선택)</span>' +
        '<textarea class="input" id="sNotice" style="min-height:70px" placeholder="폼 상단에 노란 박스로 보여요">' + esc(s.notice || '') + '</textarea></label>' +
        '<label class="field"><span class="lb">회비</span>' +
        '<input class="input" id="sFee" inputmode="numeric" value="' + num(s.fee) + '"></label>' +
        '<div class="grid2">' +
        '<label class="field"><span class="lb">은행</span><input class="input" id="sBank" value="' + esc(s.bank || '') + '"></label>' +
        '<label class="field"><span class="lb">예금주</span><input class="input" id="sHolder" value="' + esc(s.holder || '') + '"></label></div>' +
        '<label class="field"><span class="lb">계좌번호</span>' +
        '<input class="input" id="sAcct" inputmode="numeric" value="' + esc(s.account || '') + '"></label>' +
        '<button class="btn primary block" id="saveApplyContent">저장하기</button>') +
      '</div>';

    wireFolds();
    $('#openSw').addEventListener('change', async e => {
      const on = e.target.checked;
      const patch = { form_open: on };
      let cleared = false;
      if (on) {
        // 지난 마감 시각·미래의 오픈 예약이 남아 있으면 켜도 안 열리므로 같이 정리한다
        const now = S.settings || {};
        if (now.form_close_at && Date.parse(now.form_close_at) <= Date.now()) { patch.form_close_at = null; cleared = true; }
        if (now.form_open_at && Date.parse(now.form_open_at) > Date.now()) { patch.form_open_at = null; cleared = true; }
      }
      await save(patch);
      toast(on ? (cleared ? '예약을 지우고 접수를 다시 열었어요' : '접수를 열었어요') : '접수를 닫았어요', 'ok');
      renderApply();
    });
    $$('#formPanel [data-quick]').forEach(b => b.addEventListener('click', () => {
      const n = Number(b.dataset.quick);
      if (!n) { setDt('closeAt', null); return; }
      const d = new Date(); d.setDate(d.getDate() + (n === 1 ? 0 : n)); d.setHours(23, 59, 0, 0);
      setDt('closeAt', d.toISOString());
    }));
    const sf = $('#saveForm');
    if (sf) sf.addEventListener('click', async () => {
      await save({
        form_open_at: readDt('openAt', '00:00'),
        form_close_at: readDt('closeAt', '23:59'),
        capacity: $('#cap').value ? Number($('#cap').value) : null,
        closed_message: $('#closedMsg').value.trim()
      });
      toast('저장했어요', 'ok'); renderApply();
    });
    const sa = $('#saveApplyContent');
    if (sa) sa.addEventListener('click', async () => {
      await save({
        notice: $('#sNotice').value.trim(),
        fee: Number(String($('#sFee').value).replace(/[^\d]/g, '')) || 0,
        bank: $('#sBank').value.trim(),
        holder: $('#sHolder').value.trim(),
        account: $('#sAcct').value.trim()
      });
      toast('저장했어요', 'ok'); renderApply();
    });
    $('#openLink').addEventListener('click', () => window.open(formURL(), '_blank'));
    const cl = $('#copyLink');
    if (cl) cl.addEventListener('click', () => copy(formURL(), '폼 주소를 복사했어요'));
    const cn = $('#copyNotice');
    if (cn) cn.addEventListener('click', () => {
      const s2 = S.settings;
      const close = s2.form_close_at ? '\n마감: ' + fmtDateTime(s2.form_close_at) : '';
      copy('🐾 ' + s2.club_name + ' ' + (s2.generation || '') + ' 부원 모집\n' +
        s2.tagline + '\n\n신청 폼: ' + formURL() +
        (s2.fee ? '\n회비: ' + won(s2.fee) + ' (' + s2.bank + ' ' + s2.account + ' ' + s2.holder + ')' : '') +
        close, '공지 문구를 복사했어요');
    });
  }

  /* 접었다 펴는 영역. 접힌 상태를 이 기기에 기억해 둔다 (기본은 접힘) */
  const foldOpen = id => localStorage.getItem('baljaguk.fold.' + id) === '1';
  function fold(id, label, inner) {
    const on = foldOpen(id);
    return '<div class="divider"></div>' +
      '<button type="button" class="foldbtn' + (on ? ' on' : '') + '" data-fold="' + id + '">' +
      '<span>' + label + '</span>' + ic('down') + '</button>' +
      '<div data-foldbody="' + id + '" style="margin-top:14px"' + (on ? '' : ' hidden') + '>' + inner + '</div>';
  }
  function wireFolds(root) {
    $$('[data-fold]', root).forEach(b => b.addEventListener('click', () => {
      const id = b.dataset.fold;
      const body = (root || document).querySelector('[data-foldbody="' + id + '"]');
      const next = body.hidden;
      body.hidden = !next;
      b.classList.toggle('on', next);
      localStorage.setItem('baljaguk.fold.' + id, next ? '1' : '0');
    }));
  }

  /* 날짜 + 시각 (모바일에서 datetime-local 이 잘려 보여 둘로 나눔) */
  function dtField(id, iso) {
    const local = toLocalInput(iso);           // 2026-09-08T23:59
    const d = local ? local.slice(0, 10) : '';
    const t = local ? local.slice(11, 16) : '';
    return '<div class="dt2">' +
      '<input class="input" type="date" id="' + id + 'D" value="' + d + '" aria-label="날짜">' +
      '<input class="input" type="time" id="' + id + 'T" value="' + t + '" aria-label="시각">' +
      '</div>';
  }
  function setDt(id, iso) {
    const local = toLocalInput(iso);
    $('#' + id + 'D').value = local ? local.slice(0, 10) : '';
    $('#' + id + 'T').value = local ? local.slice(11, 16) : '';
  }
  function readDt(id, fallbackTime) {
    const d = $('#' + id + 'D').value;
    if (!d) return null;
    const t = $('#' + id + 'T').value || fallbackTime;
    return fromLocalInput(d + 'T' + t);
  }

  async function save(patch) {
    try { S.settings = await DB.settings.save(patch) || Object.assign(S.settings, patch); }
    catch (e) { toast(e.message || '저장하지 못했어요', 'err'); }
  }

  /* ============================================================
     2. 가입 신청
     ============================================================ */
  function renderApply() {
    renderRecruit();
    const counts = {
      pending: S.apps.filter(a => a.status === 'pending').length,
      approved: S.apps.filter(a => a.status === 'approved').length,
      rejected: S.apps.filter(a => a.status === 'rejected').length,
      all: S.apps.length
    };
    const chips = [['pending', '대기'], ['approved', '승인'], ['rejected', '반려'], ['all', '전체']];
    $('#applyChips').innerHTML = chips.map(([k, l]) =>
      '<button class="chip' + (F.apply === k ? ' on' : '') + '" data-c="' + k + '">' + l +
      '<span class="n">' + counts[k] + '</span></button>').join('');
    $$('#applyChips [data-c]').forEach(b => b.addEventListener('click', () => { F.apply = b.dataset.c; renderApply(); }));

    const q = F.q1.trim();
    let list = S.apps.filter(a => F.apply === 'all' || a.status === F.apply);
    if (q) list = list.filter(a => (a.name + a.department + a.student_id).includes(q));
    list.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));

    $('#applyBulk').innerHTML = (F.apply === 'pending' && counts.pending > 1)
      ? '<button class="btn soft block sm" id="bulkOk" style="margin-bottom:10px">대기 ' + counts.pending + '건 모두 승인하기</button>' : '';
    const bulk = $('#bulkOk');
    if (bulk) bulk.addEventListener('click', bulkApprove);

    $('#applyList').innerHTML = list.length ? '<div class="list">' + list.map(a =>
      '<div class="item" data-a="' + a.id + '" tabindex="0" role="button">' +
      avatar(a) +
      '<div class="grow"><div class="nm">' + esc(a.name) +
      '<span class="badge ' + a.status + '">' + ({ pending: '대기', approved: '승인', rejected: '반려' }[a.status]) + '</span></div>' +
      '<div class="meta">' + esc(a.student_id || '') + '학번 · ' + esc(a.department || '') + '</div>' +
      '<div class="sub"><span>' + relTime(a.created_at) + '</span></div></div>' +
      '<span class="arrow">' + ic('chevron') + '</span></div>').join('') + '</div>'
      : empty('clipboard', F.apply === 'pending' ? '대기 중인 신청이 없어요' : '해당하는 신청이 없어요');

    $$('#applyList [data-a]').forEach(el => {
      const open = () => appSheet(byId(S.apps, el.dataset.a));
      el.addEventListener('click', open);
      el.addEventListener('keydown', e => { if (e.key === 'Enter') open(); });
    });
  }
  $ && document.addEventListener('input', e => {
    if (e.target.id === 'applySearch') { F.q1 = e.target.value; renderApply(); $('#applySearch').focus(); }
    if (e.target.id === 'memberSearch') { F.q2 = e.target.value; renderMembers(); $('#memberSearch').focus(); }
    if (e.target.id === 'surveySearch') { F.q3 = e.target.value; renderSurvey(); $('#surveySearch').focus(); }
  });

  function appSheet(a) {
    if (!a) return;
    const phone = a.phone || '';
    const body =
      '<div class="row" style="gap:12px;margin-bottom:14px">' + avatar(a, 'lg') +
      '<div><div style="font-family:var(--font-title);font-size:21px">' + esc(a.name) + '</div>' +
      '<div class="mut sm">' + esc(a.student_id || '') + '학번 · ' + esc(a.department || '') + '</div>' +
      '<div class="badge ' + a.status + '" style="margin-top:6px">' + ({ pending: '승인 대기', approved: '승인됨', rejected: '반려됨' }[a.status]) + '</div></div></div>' +
      '<div class="card flat" style="margin-bottom:12px">' +
      kv('연락처', esc(phone)) + kv('신청 시각', fmtDateTime(a.created_at)) +
      (a.reviewed_at ? kv('처리 시각', fmtDateTime(a.reviewed_at)) : '') +
      (a.note ? kv('메모', esc(a.note)) : '') + '</div>' +
      '<div class="row" style="gap:8px;margin-bottom:14px">' +
      '<a class="btn ghost sm grow" href="tel:' + esc(phone.replace(/\D/g, '')) + '">전화</a>' +
      '<a class="btn ghost sm grow" href="sms:' + esc(phone.replace(/\D/g, '')) + '">문자</a>' +
      '<button class="btn ghost sm grow" data-copyphone>번호 복사</button></div>' +
      '<div class="lb" style="font-size:13.5px;font-weight:700;color:var(--ink-2);margin-bottom:6px">지원 동기</div>' +
      '<div class="card flat sm" style="margin-bottom:14px;white-space:pre-wrap">' + esc(a.motivation || '(작성 없음)') + '</div>' +
      '<div class="lb" style="font-size:13.5px;font-weight:700;color:var(--ink-2);margin-bottom:6px">입금증</div>' +
      (a.has_receipt ? '<div id="rcBox" class="card flat center mut sm" style="padding:22px">사진 불러오는 중…</div>'
        : '<div class="card flat center mut sm" style="padding:22px">첨부된 입금증이 없어요</div>') +
      (a.status === 'pending'
        ? '<div class="divider"></div>' +
        (S.settings.fee ? '<label class="check on" data-fee style="margin-bottom:10px"><span class="box">' + ic('check') + '</span>' +
          '<span class="sm">승인하면 회비 ' + won(S.settings.fee) + '을 재정의 동아리비 수입에 더하기</span></label>' : '') +
        '<div class="row" style="gap:8px"><button class="btn danger grow" data-rej>반려</button>' +
        '<button class="btn primary grow" data-ok>승인하고 구성원 추가</button></div>'
        : '<div class="divider"></div><div class="row" style="gap:8px">' +
        '<button class="btn ghost grow" data-back>대기 상태로</button>' +
        '<button class="btn danger grow" data-del>신청 삭제</button></div>');

    const ov = sheet({ title: '신청서', body, noFocus: true });
    const on = (sel, fn) => { const el = ov.querySelector(sel); if (el) el.addEventListener('click', fn); };
    on('[data-copyphone]', () => copy(phone, '연락처를 복사했어요'));
    if (a.has_receipt) {
      DB.getReceipt('applications', a.id).then(src => {
        const box = ov.querySelector('#rcBox');
        if (!box || !src) return;
        box.outerHTML = '<img class="receipt" src="' + src + '" alt="입금증" id="rcImg">';
        const img = ov.querySelector('#rcImg');
        if (img) img.addEventListener('click', () => window.open(src, '_blank'));
      }).catch(() => { const box = ov.querySelector('#rcBox'); if (box) box.textContent = '사진을 불러오지 못했어요'; });
    }
    const feeBox = ov.querySelector('[data-fee]');
    if (feeBox) feeBox.addEventListener('click', () => {
      feeBox.classList.toggle('on');
      feeBox.querySelector('.box').innerHTML = feeBox.classList.contains('on') ? ic('check') : '';
    });
    on('[data-ok]', async () => {
      closeSheet();
      const fee = (feeBox && feeBox.classList.contains('on')) ? S.settings.fee : 0;
      try {
        const r = await DB.approve(a, { fee });
        await load();
        if (r && r.already) toast(a.name + '님은 이미 구성원이라 승인만 처리했어요');
        else if (r && r.feeError) toast(a.name + '님은 추가했지만 회비는 못 더했어요. 재정에서 확인해주세요', 'err');
        else toast(a.name + '님을 구성원으로 추가했어요', 'ok');
        await capacityGuard();
        render();
      } catch (e) { toast(e.message || '승인하지 못했어요', 'err'); await reload(); }
    });
    on('[data-rej]', () => {
      closeSheet();
      const ov2 = sheet({
        title: '반려 사유', body:
          '<label class="field"><span class="lb">신청자에게 전할 메모 (선택)</span>' +
          '<textarea class="input" id="rejMsg" placeholder="예: 입금 내역이 확인되지 않았어요"></textarea></label>',
        foot:
          '<div class="row" style="gap:8px"><button class="btn ghost grow" data-no>취소</button>' +
          '<button class="btn danger grow" data-yes>반려하기</button></div>'
      });
      ov2.querySelector('[data-no]').onclick = closeSheet;
      ov2.querySelector('[data-yes]').onclick = async () => {
        const msg = ov2.querySelector('#rejMsg').value.trim();
        closeSheet();
        try { await DB.reject(a, msg); await reload(); toast('반려 처리했어요'); }
        catch (e) { toast(e.message || '처리하지 못했어요', 'err'); }
      };
    });
    on('[data-back]', async () => {
      closeSheet();
      await DB.applications.update(a.id, { status: 'pending', note: '', reviewed_at: null });
      await reload(); toast('대기 상태로 되돌렸어요');
    });
    on('[data-del]', async () => {
      closeSheet();
      if (!await confirmSheet('신청서를 삭제할까요?', '되돌릴 수 없어요. 구성원으로 등록된 정보는 그대로 남습니다.', '삭제', true)) return;
      await DB.applications.remove(a.id); await reload(); toast('삭제했어요');
    });
  }
  const kv = (k, v) => '<div class="kv"><span class="k">' + k + '</span><span class="v">' + v + '</span></div>';

  async function bulkApprove() {
    const list = S.apps.filter(a => a.status === 'pending');
    if (!await confirmSheet('대기 ' + list.length + '건을 모두 승인할까요?',
      '모두 구성원으로 추가되고' + (S.settings.fee && autoFee() ? ', 회비도 동아리비 수입에 합산돼요.' : '요.'), '모두 승인')) return;
    toast('처리 중이에요…');
    let ok = 0, feeFail = 0;
    for (const a of list) {
      try {
        const r = await DB.approve(a, { fee: autoFee() ? S.settings.fee : 0 });
        ok++; if (r && r.feeError) feeFail++;
      } catch (e) { }
    }
    await load(); await capacityGuard(); render();
    toast(ok + '명을 구성원으로 추가했어요' + (feeFail ? ' (회비 ' + feeFail + '건은 못 더했어요)' : ''),
      feeFail ? 'err' : 'ok');
  }

  async function capacityGuard() {
    const s = S.settings;
    if (s.capacity && approvedCount() >= s.capacity && s.form_open !== false) {
      await save({ form_open: false });
      toast('정원 ' + s.capacity + '명이 차서 접수를 자동으로 닫았어요');
    }
  }

  /* ============================================================
     3. 구성원
     ============================================================ */
  async function renderMembers() {
    const all = S.members;
    const admins = all.filter(m => m.role === 'admin').length;

    /* 누가 커뮤니티에 들어왔는지 — 명부와 카카오가 이어졌는지로 본다 */
    const linked = m => !!m.auth_user_id;
    const nLinked = all.filter(linked).length;

    /* 누가 알림을 켰는지 — 기기 수만 받아 온다. 주소·키는 안 받는다.
       ★ 탭을 열 때마다 **다시 받는다.** 예전에는 한 번 받으면
         그 세션 내내 그대로여서, 구성원이 방금 알림을 켰는데도
         운영진 화면에는 안 켠 것으로 보였다. */
    try { S.pushWho = await DB.pushWho(); }
    catch (e) {
      console.warn('[발자국] 알림 켠 사람을 못 받아왔어요:', e);
      /* 로그인이 풀렸으면 빈 목록을 보여 주지 않는다 —
         데이터가 사라진 것처럼 보인다 */
      if (e && e.code === 'noauth') return lostSession();
      S.pushWho = S.pushWho || [];
    }
    /* 누가 언제 마지막으로 들어왔나 — 날짜만 */
    try { S.seenWho = await DB.seenWho(); }
    catch (e) {
      console.warn('[발자국] 접속 기록을 못 받아왔어요:', e);
      S.seenWho = S.seenWho || [];
    }
    /* 명부와 안 이어진 카카오 로그인 — 안내할 사람이 있는지 */
    try { S.unlinked = await DB.unlinkedLogins(); }
    catch (e) { S.unlinked = S.unlinked || []; }
    const seenOf = id => (S.seenWho || []).filter(x => x.id === id)[0] || null;
    /* 「오늘 · 어제 · 3일 전 · 2주 전 · 접속 안 함」 */
    const seenWord = id => {
      const s2 = seenOf(id);
      if (!s2 || !s2.last_seen_on) return '접속 안 함';
      const n = Number(s2.days);
      if (!isFinite(n)) return '';
      if (n <= 0) return '오늘';
      if (n === 1) return '어제';
      if (n < 7) return n + '일 전';
      if (n < 30) return Math.floor(n / 7) + '주 전';
      return Math.floor(n / 30) + '달 전';
    };

    const devOf = id => {
      const hit = (S.pushWho || []).filter(x => x.id === id)[0];
      return hit ? Number(hit.devices) || 0 : 0;
    };
    const nPush = all.filter(m => devOf(m.id) > 0).length;

    $('#memberStats').innerHTML =
      '<div class="statcard">' +
      stat('green', 'users', '전체', all.length + '명') +
      stat('gold', 'star', '운영진', admins + '명') +
      stat('sky', 'link', '연결', nLinked + ' / ' + all.length) +
      stat('green', 'megaphone', '알림 켬', nPush + ' / ' + all.length) + '</div>';

    const counts = {
      all: all.length, admin: admins,
      nolink: all.length - nLinked,
      nopush: all.filter(m => devOf(m.id) === 0).length,
      cold: all.filter(m => {
        const s3 = seenOf(m.id);
        return !s3 || !s3.last_seen_on || Number(s3.days) > 30;
      }).length
    };
    const chips = [['all', '전체'], ['admin', '운영진'],
                   ['nolink', '연결 안 함'], ['nopush', '알림 안 켬'],
                   ['cold', '한 달 넘게 안 들어옴']];
    $('#memberChips').innerHTML = chips.map(([k, l]) =>
      '<button class="chip' + (F.member === k ? ' on' : '') + '" data-m="' + k + '">' + l + '<span class="n">' + counts[k] + '</span></button>').join('');
    $$('#memberChips [data-m]').forEach(b => b.addEventListener('click', () => { F.member = b.dataset.m; renderMembers(); }));

    /* ── 명부와 안 이어진 카카오 로그인
       카카오로는 들어왔는데 본인 확인을 안 해 명부와 안 이어진 계정.
       이 사람들은 알림을 켜도 서버에 저장되지 않고 커뮤니티도 못 본다.
       ★ 이름·연락처는 없다 — 애초에 우리가 아는 이름이 없다.
         카카오 닉네임과 들어온 날만 보여 준다. */
    const unl = S.unlinked || [];
    const unlBox = $('#memberUnlinked');
    if (unlBox) {
      unlBox.innerHTML = unl.length
        ? '<div class="card flat" style="padding:12px 14px;margin-bottom:10px">' +
          '<div class="row between" style="align-items:flex-start;gap:10px">' +
          '<div><b class="sm">명부와 안 이어진 로그인 ' + unl.length + '개</b>' +
          '<div class="mut xs" style="margin-top:3px;line-height:1.6">' +
          '카카오로는 들어왔는데 이름·뒤 4자리 확인을 안 했어요.<br>' +
          '이대로면 알림도 안 가고 커뮤니티도 못 봐요.</div></div></div>' +
          '<div class="kvlist" style="margin-top:9px">' +
          unl.slice(0, 8).map((u, i) =>
            '<div class="kv"><span class="k">' + esc(u.nick || '(닉네임 없음)') + '</span>' +
            '<span class="v">' + fmtDate(u.at) +
            ' <button class="linkbtn" type="button" data-linkone="' + i + '">잇기</button>' +
            ' <button class="linkbtn" type="button" data-droplogin="' + i + '" ' +
            'style="color:var(--danger)">지우기</button>' +
            '</span></div>').join('') +
          (unl.length > 8 ? '<div class="mut xs">외 ' + (unl.length - 8) + '개</div>' : '') +
          '</div>' +
          '<button class="btn ghost sm block" type="button" id="copyUnlink" style="margin-top:10px">' +
          ic('clipboard') + '<span>본인 확인 안내 문구 복사</span></button></div>'
        : '';
      /* 「이 사람과 잇기」 — 구성원을 골라 이어 준다 */
      unlBox.querySelectorAll('[data-linkone]').forEach(b => b.onclick = () => {
        const u = unl[Number(b.dataset.linkone)];
        if (u) linkLoginSheet(u);
      });

      /* 「지우기」 — 명부와 안 이어졌으니 그냥 없앤다 */
      unlBox.querySelectorAll('[data-droplogin]').forEach(b => b.onclick = async () => {
        const u = unl[Number(b.dataset.droplogin)];
        if (!u) return;
        if (!await confirmSheet(
          '이 로그인을 목록에서 지울까요?',
          '「' + (u.nick || '닉네임 없음') + '」 (' + fmtDate(u.at) + ') · ' +
          '이 카카오 계정으로 다시 들어오면 본인 확인부터 다시 해요.',
          '지우기', true)) return;
        b.disabled = true; b.textContent = '지우는 중…';
        try {
          const r = await DB.dropLogin(u.uid);
          if (!r || !r.ok) {
            throw new Error(({
              linked: '그 사이에 명부와 이어졌어요 — 지우지 않았어요',
              nologin: '이미 지워진 로그인이에요',
              notadmin: '운영진만 할 수 있어요'
            })[(r && r.why) || ''] || '지우지 못했어요');
          }
          toast('지웠어요', 'ok');
          S.unlinked = null;
          await load();
        } catch (e) {
          toast(e.message || '지우지 못했어요', 'err');
          b.disabled = false; b.textContent = '지우기';
        }
      });

      const cu = $('#copyUnlink');
      if (cu) cu.onclick = () => copy(
        [new URL('me.html', location.href).href,
         '카카오로 들어온 뒤 이름과 휴대폰 뒤 4자리를 넣어 주세요.',
         '「이미 다른 카카오 계정과 이어져 있어요」가 뜨면 그 화면의',
         '「카카오 계정 다시 고르기」를 눌러 카카오톡에서 쓰는 계정으로 들어와 주세요.'
        ].join(String.fromCharCode(10)),
        '안내 문구를 복사했어요');
    }

    /* 아직 안 들어온 사람에게 보낼 안내 — 이름 목록은 넣지 않는다 */
    const inviteBox = $('#memberInvite');
    if (inviteBox) {
      inviteBox.innerHTML = (all.length - nLinked)
        ? '<button class="btn ghost sm block" type="button" id="copyInvite">' +
          ic('clipboard') + '<span>연결 안 한 ' + (all.length - nLinked) +
          '명에게 보낼 안내 문구 복사</span></button>'
        : '';
      /* 알림을 안 켠 사람에게 보낼 안내 — 이름 목록은 넣지 않는다.
         알림은 브라우저 권한이라 운영진이 대신 켜 줄 수 없다. */
      const noPush = all.filter(m => devOf(m.id) === 0).length;
      if (noPush) {
        inviteBox.insertAdjacentHTML('beforeend',
          '<button class="btn ghost sm block" type="button" id="copyPush" style="margin-top:8px">' +
          ic('megaphone') + '<span>알림 안 켠 ' + noPush + '명에게 보낼 안내 문구 복사</span></button>');
        const cp = $('#copyPush');
        if (cp) cp.onclick = () => copy(
          [new URL('me.html', location.href).href,
           '크롬이나 사파리로 열고 → 오른쪽 위 동그라미 → 알림 설정 → 알림 켜기',
           '아이폰은 홈 화면에 추가를 먼저 해주세요'].join(String.fromCharCode(10)),
          '안내 문구를 복사했어요');
      }

      const ci = $('#copyInvite');
      if (ci) ci.onclick = () => copy(
        [new URL('me.html', location.href).href,
         '카카오로 들어와서 이름과 휴대폰 뒤 4자리로 확인해 주세요'].join(String.fromCharCode(10)),
        '안내 문구를 복사했어요');
    }

    const sorts = [['name', '이름순'], ['vol', '봉사 많은 순']];
    $('#memberSort').innerHTML = sorts.map(([k, l]) =>
      '<button type="button" class="' + (F.sort === k ? 'on' : '') + '" data-s="' + k + '">' + l + '</button>').join('');
    $$('#memberSort [data-s]').forEach(b => b.addEventListener('click', () => { F.sort = b.dataset.s; renderMembers(); }));

    let list = all.slice();
    if (F.member === 'admin') list = list.filter(m => m.role === 'admin');
    if (F.member === 'nolink') list = list.filter(m => !linked(m));
    if (F.member === 'nopush') list = list.filter(m => devOf(m.id) === 0);
    if (F.member === 'cold') list = list.filter(m => {
      const s4 = seenOf(m.id);
      return !s4 || !s4.last_seen_on || Number(s4.days) > 30;
    });
    const q = F.q2.trim();
    if (q) list = list.filter(m => (m.name + (m.department || '') + (m.student_id || '')).includes(q));
    if (F.sort === 'name') list.sort((a, b) =>
      (b.role === 'admin') - (a.role === 'admin') || a.name.localeCompare(b.name, 'ko'));
    if (F.sort === 'vol') list.sort((a, b) => volCount(b.id) - volCount(a.id));

    const king = topMember();
    const kingHTML = king ? '<div class="kingbar" data-m2="' + king.m.id + '">' +
      '<span class="cr">' + ic('crown') + '</span>' + avatar(king.m) +
      '<div class="grow"><div class="lb">' + king.label + '</div>' +
      '<div class="nm">' + esc(king.m.name) + '</div>' +
      '<div class="mut xs">' + esc(king.m.department || '') + '</div></div>' +
      '<div class="cnt">' + king.n + '<small>회</small><div class="mut" style="font-size:11px;font-family:var(--font-body)">' +
      king.unit + '</div></div></div>' : '';

    $('#memberList').innerHTML = kingHTML + (list.length ? '<div class="list">' + list.map(m =>
      '<div class="item" data-m2="' + m.id + '" tabindex="0" role="button">' + avatar(m) +
      /* 두 줄로 — 1줄 이름, 2줄 학번·봉사·연결. 가입일은 상세에 있다 */
      '<div class="grow"><div class="nm">' + esc(m.name) +
      (m.role === 'admin' ? '<span class="badge admin">운영진</span>' : '') + '</div>' +
      '<div class="sub">' +
      (m.student_id ? '<span>' + esc(m.student_id) + '학번</span>' : '') +
      '<span>봉사 ' + volCount(m.id) + '회</span>' +
      (linked(m)
        ? '<span class="linkdot on">연결됨</span>'
        : '<span class="linkdot">아직</span>') +
      '<span class="seen">' + esc(seenWord(m.id)) + '</span>' +
      '<span class="belldot' + (devOf(m.id) ? ' on' : '') + '" ' +
      'title="' + (devOf(m.id) ? '알림 켬 · 기기 ' + devOf(m.id) + '대' : '알림 안 켬') + '">' +
      ic('megaphone') + '</span>' +
      '</div></div>' +
      '<span class="arrow">' + ic('chevron') + '</span></div>').join('') + '</div>'
      : empty('users', '해당하는 구성원이 없어요'));

    fillAvatars($('#memberList'));
    $$('#memberList [data-m2]').forEach(el => {
      const open = () => memberSheet(byId(S.members, el.dataset.m2));
      el.addEventListener('click', open);
      el.addEventListener('keydown', e => { if (e.key === 'Enter') open(); });
    });

    $('#addMember').onclick = () => memberSheet(null);
    $('#exportMembers').onclick = () => {
      downloadCSV('발자국_구성원_' + dkey(new Date()) + '.csv',
        ['이름', '학번', '학과', '연락처', '역할', '가입일', '누적봉사(회)'],
        S.members.map(m => [m.name, m.student_id, m.department, m.phone,
        m.role === 'admin' ? '운영진' : '일반회원',
        m.joined_on || '', volCount(m.id)]));
      toast('명단을 내려받았어요', 'ok');
    };
  }
  const stat = (c, i, k, v) => '<div class="stat"><span class="ic ' + c + '">' + ic(i) + '</span><div><div class="lb">' + k + '</div><div class="vl">' + v + '</div></div></div>';
  const empty = (i, msg) => '<div class="card empty"><div style="display:flex;justify-content:center;color:var(--ink-3)">' + ic(i) + '</div><div style="margin-top:8px">' + msg + '</div></div>';

  function topMember() {
    const ym = dkey(new Date()).slice(0, 7);
    const pick = (filter) => {
      const cnt = {};
      S.att.forEach(a => {
        const ev = byId(S.events, a.event_id);
        if (ev && ev.confirmed_at && filter(ev)) cnt[a.member_id] = (cnt[a.member_id] || 0) + 1;
      });
      // 1등이 여러 명이면 한 명만 왕으로 세우는 건 사실과 다르니 아무도 안 뽑는다
      const ids = Object.keys(cnt).filter(id => byId(S.members, id));
      if (!ids.length) return null;
      const top = Math.max.apply(null, ids.map(id => cnt[id]));
      const winners = ids.filter(id => cnt[id] === top);
      if (winners.length !== 1) return null;
      return { m: byId(S.members, winners[0]), n: top };
    };
    const month = pick(ev => String(ev.date).slice(0, 7) === ym);
    if (month) return Object.assign(month, { label: '이달의 참여왕', unit: '이번 달 봉사' });
    const all = pick(() => true);
    return all && Object.assign(all, { label: '누적 참여왕', unit: '누적 봉사' });
  }

  /* 구성원과 연결된 신청서 (승인 후에도 남아 있는 지원 동기) */
  function findApp(m) {
    if (!m || !m.id) return null;
    return (m.application_id ? byId(S.apps, m.application_id) : null) ||
      S.apps.find(a => a.status === 'approved' && a.name === m.name &&
        (!m.student_id || a.student_id === m.student_id)) || null;
  }
  function memberApplyBlock(m) {
    const app = findApp(m);
    if (!app || !app.motivation) return '';
    return '<div class="divider"></div>' +
      '<div class="row between" style="margin-bottom:8px">' +
      '<b class="sm">지원 동기</b>' +
      '<span class="mut" style="font-size:12px">' + fmtDate(app.created_at) + ' 신청</span></div>' +
      '<div class="card flat sm" style="white-space:pre-wrap">' + esc(app.motivation) + '</div>';
  }

  function memberSheet(m) {
    const isNew = !m;
    m = m || {
      name: '', student_id: '', department: (S.settings && S.settings.department) || '',
      phone: '', role: 'member', status: 'active', joined_on: DB.today(), memo: '', emoji: ''
    };
    const hist = S.att.filter(a => a.member_id === m.id)
      .map(a => ({ a, ev: byId(S.events, a.event_id) })).filter(x => x.ev)
      .sort((x, y) => String(y.ev.date).localeCompare(String(x.ev.date)));

    const body =
      '<label class="field"><span class="lb">이름</span><input class="input" id="mName" value="' + esc(m.name) + '" placeholder="이름"></label>' +
      '<div class="grid2">' +
      '<label class="field"><span class="lb">학번</span><input class="input" id="mSid" inputmode="numeric" value="' + esc(m.student_id || '') + '" placeholder="25"></label>' +
      '<label class="field"><span class="lb">역할</span><select class="input" id="mRole">' +
      '<option value="member"' + (m.role !== 'admin' ? ' selected' : '') + '>일반회원</option>' +
      '<option value="admin"' + (m.role === 'admin' ? ' selected' : '') + '>운영진</option></select></label></div>' +
      '<label class="field"><span class="lb">연락처</span><input class="input" id="mPhone" inputmode="numeric" value="' + esc(m.phone || '') + '" placeholder="010-0000-0000"></label>' +
      '<div class="grid2">' +
      '<label class="field"><span class="lb">가입일</span><input class="input" type="date" id="mJoin" value="' + esc((m.joined_on || '').slice(0, 10)) + '"></label></div>' +

      /* 커뮤니티에 들어왔는지 — 운영진이 안내할 사람을 가려낼 때 쓴다 */
      (isNew ? '' :
        '<div class="kv"><span class="k">카카오 연결</span><span class="v">' +
        (m.auth_user_id
          ? '연결됨' + (m.linked_at ? ' · ' + fmtDate(m.linked_at) : '')
          : '아직') + '</span></div>' +
        /* 「다른 카카오 계정과 이어져 있어요」로 막힌 사람을 풀어 준다.
           연결만 풀고 글·댓글·봉사 기록은 그대로 둔다. */
        (m.auth_user_id
          ? '<button class="btn ghost block sm" type="button" data-unlink ' +
            'style="margin-top:8px">카카오 연결 풀기</button>' +
            '<span class="hint">다른 카카오 계정으로 다시 본인 확인을 하게 해줘요. ' +
            '글·댓글·봉사 기록은 그대로 남아요.</span>'
          : '')) +

      (isNew ? '' : memberApplyBlock(m)) +
      (isNew ? '' :
        '<div class="divider"></div><div class="row between" style="margin-bottom:8px">' +
        '<b class="sm">봉사 실적 ' + volCount(m.id) + '회</b>' +
        (volSoon(m.id) ? '<span class="mut sm">확정 전 ' + volSoon(m.id) + '건</span>' : '') + '</div>' +
        (hist.length ? '<div class="card flat" style="padding:4px 12px">' + hist.slice(0, 8).map(h =>
          '<div class="kv"><span class="k">' + fmtDate(h.ev.date) +
          (h.ev.confirmed_at ? '' : ' <span class="badge">확정 전</span>') + '</span>' +
          '<span class="v">' + esc(h.ev.title) + '</span></div>').join('') + '</div>'
          : '<div class="mut sm">아직 참여 기록이 없어요</div>')) +
      '<div class="divider"></div>' +
      (isNew ? '<button class="btn primary block" data-save>추가하기</button>'
        : '<div class="row" style="gap:8px"><button class="btn danger" data-del>' + ic('trash') + '</button>' +
        '<button class="btn primary grow" data-save>저장하기</button></div>');

    const ov = sheet({ title: isNew ? '구성원 추가' : m.name, body });
    ov.querySelector('#mPhone').addEventListener('input', e => e.target.value = hyphenPhone(e.target.value));
    const un = ov.querySelector('[data-unlink]');
    if (un) un.onclick = async () => {
      if (!await confirmSheet(m.name + '님의 카카오 연결을 풀까요?',
        '다음에 카카오로 들어오면 이름과 휴대폰 뒤 4자리로 다시 확인하게 돼요. ' +
        '쓴 글·댓글·봉사 기록은 그대로 남아요.', '연결 풀기', true)) return;
      un.disabled = true; un.textContent = '푸는 중…';
      try {
        const r = await DB.unlinkMember(m.id);
        if (!r || !r.ok) throw new Error(
          r && r.why === 'notlinked' ? '이미 풀려 있어요' : '풀지 못했어요');
        toast('연결을 풀었어요. 다시 본인 확인을 하면 돼요', 'ok');
        closeSheet();
        await load();
      } catch (e) {
        toast(e.message || '풀지 못했어요', 'err');
        un.disabled = false; un.textContent = '카카오 연결 풀기';
      }
    };

    const rc = ov.querySelector('[data-receipt]');
    if (rc) rc.onclick = async () => {
      const a = findApp(m); if (!a) return;
      rc.disabled = true;
      try { const src = await DB.getReceipt('applications', a.id); if (src) window.open(src, '_blank'); }
      catch (e) { toast('사진을 불러오지 못했어요', 'err'); }
      rc.disabled = false;
    };
    ov.querySelector('[data-save]').onclick = async () => {
      const patch = {
        name: ov.querySelector('#mName').value.trim(),
        student_id: normSid(ov.querySelector('#mSid').value),
        phone: ov.querySelector('#mPhone').value.trim(),
        role: ov.querySelector('#mRole').value,
        department: (S.settings && S.settings.department) || m.department || '',
        status: 'active',
        joined_on: ov.querySelector('#mJoin').value || null,
        memo: m.memo || ''
      };
      if (!patch.name) return toast('이름을 입력해주세요', 'err');
      /* 마지막 운영진까지 일반회원으로 내리면 아무도 못 들어온다 */
      if (!isNew && m.role === 'admin' && patch.role !== 'admin' && lastAdmin(m.id))
        return toast('마지막 운영진이에요. 다른 사람을 먼저 운영진으로 올려주세요', 'err');
      closeSheet();
      try {
        if (isNew) await DB.members.create(patch); else await DB.members.update(m.id, patch);
        await reload(); toast('저장했어요', 'ok');
      } catch (e) { toast(e.message || '저장하지 못했어요', 'err'); }
    };
    const del = ov.querySelector('[data-del]');
    if (del) del.onclick = async () => {
      closeSheet();
      if (m.role === 'admin' && lastAdmin(m.id))
        return toast('마지막 운영진이에요. 다른 사람을 먼저 운영진으로 올려주세요', 'err');
      if (!await confirmSheet(m.name + '님을 명단에서 지울까요?', '봉사 참여 기록도 함께 사라져요.', '삭제', true)) return;
      await DB.members.remove(m.id); await reload(); toast('삭제했어요');
    };
  }

  /* 이 사람 말고 활동 중인 운영진이 더 있는가 */
  function lastAdmin(id) {
    return (S.members || []).filter(x =>
      x.role === 'admin' && x.status !== 'left' && x.id !== id).length === 0;
  }

  /* ============================================================
     4. 봉사 참여 (달력)
     ============================================================ */
  function renderVol() {
    if (!F.month) F.month = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
    if (!F.day) F.day = dkey(new Date());
    const y = F.month.getFullYear(), mo = F.month.getMonth();
    const first = new Date(y, mo, 1), startDay = first.getDay();
    const dim = new Date(y, mo + 1, 0).getDate();
    const rows = Math.ceil((startDay + dim) / 7);
    const todayKey = dkey(new Date());

    let cells = '';
    for (let i = 0; i < rows * 7; i++) {
      const dnum = i - startDay + 1;
      const inMonth = dnum >= 1 && dnum <= dim;
      const dt = new Date(y, mo, dnum);
      const key = dkey(dt);
      const onDay = S.events.filter(e => e.date === key);
      /* 모두 확정이면 초록, 하나라도 확정 전이면 주황 */
      const mk = onDay.length
        ? '<span class="mk ' + (onDay.every(e => e.confirmed_at) ? 'ok' : 'wait') + '"></span>' : '';
      cells += '<button type="button" class="day' + (inMonth ? '' : ' dim') + (dt.getDay() === 0 ? ' sun' : '') +
        (key === todayKey ? ' today' : '') + (key === F.day ? ' on' : '') + '" data-d="' + key + '">' +
        dt.getDate() + mk + '</button>';
    }

    const dayEvents = S.events.filter(e => e.date === F.day)
      .sort((a, b) => String(a.start_time || '').localeCompare(String(b.start_time || '')));

    $('#calendar').innerHTML =
      '<div class="cal"><div class="cal-hd">' +
      '<button class="iconbtn" data-mo="-1" aria-label="이전 달" style="transform:rotate(180deg)">' + ic('chevron') + '</button>' +
      '<div class="mo">' + y + '년 ' + (mo + 1) + '월</div>' +
      '<button class="iconbtn" data-mo="1" aria-label="다음 달">' + ic('chevron') + '</button></div>' +
      '<div class="wk"><span class="sun">일</span><span>월</span><span>화</span><span>수</span><span>목</span><span>금</span><span>토</span></div>' +
      '<div class="days">' + cells + '</div>' +
      '<div class="daypanel"><div class="dt">' + ic('calendar') +
      '<span>' + fmtDate(F.day) + ' (' + weekday(F.day) + ')</span></div>' +
      (dayEvents.length ? dayEvents.map(ev => {
        const joined = S.att.filter(a => a.event_id === ev.id);
        return '<div class="evrow" data-ev="' + ev.id + '"><span class="ic green" style="width:38px;height:38px;border-radius:13px;display:grid;place-items:center">' + ic('paw') + '</span>' +
          '<div class="grow"><div class="tt">' + esc(shortTitle(ev)) + '</div><div class="mt">' +
          (ev.start_time ? '<span>' + timeLabel(ev.start_time) + '</span>' : '') +
          '<span>' + (ev.confirmed_at
            ? '참석 ' + joined.length + '명'
            : '신청 ' + joined.length + (ev.capacity ? '/' + ev.capacity : '') + '명') + '</span>' +
          (ev.capacity && joined.length >= ev.capacity ? '<span style="color:var(--danger)">마감</span>' : '') +
          (ev.confirmed_at
            ? '<span style="color:var(--brand-deep);font-weight:700">확정</span>'
            : (String(ev.date) <= DB.today() ? '<span style="color:var(--danger)">확정 전</span>' : '')) +
          '</div></div>' +
          '<div class="faces">' + joined.slice(0, 4).map(a => { const m = byId(S.members, a.member_id); return m ? avatar(m) : ''; }).join('') + '</div>' +
          '</div>';
      }).join('') : '<div class="mut sm" style="padding:6px 2px 12px">이 날에는 봉사모임이 없어요.</div>') +
      '<button class="btn soft block" id="newEv">' + ic('plus') + '<span>이 날 봉사모임 만들기</span></button>' +
      '</div></div>';

    $$('#calendar [data-d]').forEach(b => b.addEventListener('click', () => {
      F.day = b.dataset.d;
      const d = new Date(F.day + 'T00:00:00');
      if (d.getMonth() !== F.month.getMonth()) F.month = new Date(d.getFullYear(), d.getMonth(), 1);
      renderVol();
    }));
    $$('#calendar [data-mo]').forEach(b => b.addEventListener('click', () => {
      F.month = new Date(F.month.getFullYear(), F.month.getMonth() + Number(b.dataset.mo), 1);
      renderVol();
    }));
    $$('#calendar [data-ev]').forEach(el => el.addEventListener('click', () => eventSheet(byId(S.events, el.dataset.ev))));
    $('#newEv').addEventListener('click', newEventWizard);

    paintRank();
  }

  /* 누적 참여 순위 — 기본은 10등까지, 「전체 보기」로 다 펼친다 */
  const RANK_TOP = 10;
  /* 그 사람이 마지막으로 다녀온 확정 봉사 날짜 → '10.11' */
  function lastVisit(memberId) {
    let last = '';
    S.att.forEach(a => {
      if (a.member_id !== memberId || !isDone(a.event_id)) return;
      const e = byId(S.events, a.event_id);
      if (e && String(e.date) > last) last = String(e.date);
    });
    return last ? last.slice(5, 7) + '.' + last.slice(8, 10) : '';
  }
  function paintRank() {
    const all = S.members.map(m => ({ m, n: volCount(m.id), last: lastVisit(m.id) }))
      .filter(r => r.n > 0)
      .sort((a, b) => b.n - a.n || a.m.name.localeCompare(b.m.name, 'ko'));
    const rank = F.rankAll ? all : all.slice(0, RANK_TOP);
    /* 같은 횟수면 같은 등수 (1,1,1,4,…) */
    const places = [];
    all.forEach((r, i) => { places[i] = (i && all[i - 1].n === r.n) ? places[i - 1] : i + 1; });
    const place = i => places[i];
    const soonTotal = S.members.reduce((t, m) => t + volSoon(m.id), 0);
    $('#volRank').innerHTML =
      '<div class="section-title">' + ic('crown') + '<span>누적 참여 순위</span>' +
      '<span class="more" id="exportVol">내보내기</span></div>' +
      '<div class="sm mut" style="margin:-4px 4px 10px">확정한 봉사만 셉니다.' +
      (soonTotal ? ' 아직 확정 안 한 모임의 명단 ' + soonTotal + '건은 빠져 있어요.' : '') + '</div>' +
      (rank.length ? '<div class="list">' + rank.map((r, i) =>
        '<div class="item" data-m3="' + r.m.id + '"><span class="rank' +
        (place(i) <= 3 ? ' g' + place(i) : '') + '">' + place(i) + '</span>' +
        avatar(r.m, 'sm') + '<div class="grow"><div class="nm">' + esc(r.m.name) + staffBadge(r.m) + '</div>' +
        '<div class="sub"><span>' + (r.last ? '마지막 참여 ' + r.last : '') + '</span></div></div>' +
        '<div style="text-align:right"><div class="money" style="color:var(--brand-deep)">' + r.n + '회</div>' +
        '</div></div>').join('') + '</div>'
        : empty('paw', soonTotal
          ? '아직 확정한 봉사가 없어요. 모임을 열고 확정하면 ' + soonTotal + '건이 실적으로 쌓여요'
          : '아직 봉사 참여 기록이 없어요')) +
      (all.length > RANK_TOP
        ? '<button class="btn ghost block sm" id="rankMore" style="margin-top:10px">' +
          (F.rankAll ? '접기' : '전체 보기 (' + all.length + '명)') + '</button>'
        : '');

    const more = $('#rankMore');
    if (more) more.onclick = () => {
      F.rankAll = !F.rankAll;
      paintRank();
      if (!F.rankAll) $('#volRank').scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    $$('#volRank [data-m3]').forEach(el => el.addEventListener('click', () => memberSheet(byId(S.members, el.dataset.m3))));
    const ex = $('#exportVol');
    if (ex) ex.onclick = () => {
      const rows = [];
      S.events.slice().sort((a, b) => String(a.date).localeCompare(String(b.date))).forEach(ev => {
        S.att.filter(a => a.event_id === ev.id).forEach(a => {
          const m = byId(S.members, a.member_id);
          rows.push([ev.date, ev.title, ev.place || '', m ? m.name : '(삭제된 구성원)',
            ev.confirmed_at ? '확정' : '확정 전']);
        });
      });
      downloadCSV('발자국_봉사기록_' + dkey(new Date()) + '.csv', ['날짜', '봉사명', '장소', '이름', '확정'], rows);
      toast('봉사 기록을 내려받았어요', 'ok');
    };
  }

  /* 봉사지 목록 — [{ name, area }] 로 다룬다.
     예전 형식(문자열 배열)도 그대로 읽어서 지역만 비워둔다. */
  function volPlaces() {
    const s = S.settings || {};
    let list = s.places;
    if (typeof list === 'string') { try { list = JSON.parse(list); } catch (e) { list = null; } }
    if (!Array.isArray(list) || !list.length) list = [s.place || '천보금 보호소'];
    return list.map(x => (typeof x === 'string'
      ? { name: x, area: '', address: '', credit: 0, unit: 'won' }
      : {
        name: String((x && x.name) || ''), area: String((x && x.area) || ''),
        address: String((x && x.address) || ''),
        credit: Math.max(0, Number((x && x.credit) || 0) || 0),
        /* 천보금처럼 돈 대신 사료로 쌓는 곳은 kg */
        unit: ((x && x.unit) === 'kg') ? 'kg' : 'won',
        bring: String((x && x.bring) || ''),
        note: String((x && x.note) || '')
      })).filter(x => x.name);
  }
  const unitOf = name => ((volPlaces().find(x => x.name === name) || {}).unit || 'won');
  const volPlaceNames = () => volPlaces().map(x => x.name);
  const volPlace = () => (volPlaces()[0] || {}).name || '천보금 보호소';
  const areaOf = (name) => ((volPlaces().find(x => x.name === name) || {}).area || '');
  const addressOf = (name) => ((volPlaces().find(x => x.name === name) || {}).address || '');
  /* 그 봉사지의 1인당 적립금 (0이면 적립하지 않는 곳) */
  const creditOf = (name) => Number((volPlaces().find(x => x.name === name) || {}).credit || 0) || 0;
  const signupURL = (id) => new URL('volunteer.html?e=' + id, location.href).href;
  function signupNotice(e) {
    const d = new Date(e.date + 'T00:00:00');
    const area = areaOf(e.place);
    const t = e.start_time ? timeLabel(e.start_time) : '';
    return '🐾 ' + (e.place || '봉사') + ' 봉사 신청받아요\n\n' +
      '📍 장소 : ' + (e.place || '') + (area ? ' (' + area + ')' : '') + '\n' +
      '📅 날짜 : ' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일(' + weekday(e.date) + ')\n' +
      (t ? '⏰ 시간 : ' + t + '\n' : '') +
      (e.capacity ? '👥 선착순 ' + e.capacity + '명\n' : '') +
      (e.signup_open_at && Date.parse(e.signup_open_at) > Date.now()
        ? '🔔 신청 오픈 : ' + openLabel(e.signup_open_at) + '\n' : '') +
      (addressOf(e.place) ? '\n📍 상세 주소 : ' + addressOf(e.place) + '\n' : '') +
      '\n아래 링크로 신청해주세요\n' + signupURL(e.id);
  }
  /* 폼이 열리는 시각 — 10월 1일(수) 오후 7시 */
  function openLabel(iso) {
    const d = new Date(iso);
    if (isNaN(d)) return '';
    const p2 = n => String(n).padStart(2, '0');
    return (d.getMonth() + 1) + '월 ' + d.getDate() + '일(' +
      ['일', '월', '화', '수', '목', '금', '토'][d.getDay()] + ') ' +
      timeLabel(p2(d.getHours()) + ':' + p2(d.getMinutes()));
  }
  function timeLabel(t) {
    const [h, m] = String(t).split(':');
    const hh = Number(h);
    return (hh < 12 ? '오전 ' : '오후 ') + (hh % 12 === 0 ? 12 : hh % 12) + '시' +
      (m && m !== '00' ? ' ' + m + '분' : '');
  }
  /* 카드 위에 이미 날짜가 있으니 제목의 '10월 11일 ' 앞머리는 떼고 보여준다 */
  function shortTitle(ev) {
    const t = String(ev.title || '').replace(/^\d{1,2}월\s*\d{1,2}일\s*/, '').trim();
    return t || ev.place || ev.title || '봉사';
  }
  function autoTitle(date, place, skipId) {
    const base = place || volPlace();
    const same = S.events.filter(e => e.date === date && e.place === place && e.id !== skipId).length;
    return same ? base + ' ' + (same + 1) : base;
  }

  /* ---------- 봉사모임 만들기 (단계형) ----------
     새로 만들 때는 묻는 게 많아 한 번에 하나씩 묻는다.
     수정은 한눈에 봐야 해서 기존 한 화면을 그대로 쓴다. */
  function newEventWizard() {
    const places = volPlaces();
    const names = places.map(p => p.name);

    UI.wizard({
      title: '봉사모임 만들기',
      doneLabel: '만들기',
      steps: [
        {
          key: 'date', short: '날짜',
          q: '언제 가나요?',
          hint: '날짜를 고르면 제목은 알아서 붙여요.',
          body: '<label class="field"><input class="input lgin" type="date" id="nDate" ' +
            'value="' + esc(F.day || DB.today()) + '"></label>' +
            '<label class="field"><span class="lb">모이는 시간 <span class="mut">(선택)</span></span>' +
            '<input class="input" type="time" id="nTime" value="10:00"></label>',
          read: r => ({ date: r.querySelector('#nDate').value, time: r.querySelector('#nTime').value }),
          fill: (r, v) => {
            r.querySelector('#nDate').value = v.date || '';
            r.querySelector('#nTime').value = v.time || '';
          },
          valid: v => v.date ? '' : '날짜를 골라주세요',
          sum: v => fmtDate(v.date) + (v.time ? ' ' + v.time : '')
        },
        {
          key: 'place', short: '보호소',
          q: '어느 보호소인가요?',
          hint: '적립은 보호소 설정을 그대로 따라가요.',
          body: '<div style="display:grid;gap:8px">' + names.map((n, i) =>
            '<button type="button" class="check" data-p="' + esc(n) + '"' +
            (i === 0 ? ' class="check on"' : '') + ' style="width:100%;text-align:left">' +
            '<span class="box tick" aria-hidden="true">' + ic('check') + '</span>' +
            '<span class="grow"><span class="sm" style="font-weight:700">' + esc(n) + '</span>' +
            '<span class="mut xs" style="display:block;margin-top:2px">' +
            (places[i].credit
              ? '1인당 ' + UI.credit(places[i].credit, places[i].unit)
              : '적립 없음') + '</span></span></button>').join('') + '</div>',
          after: (r, vals) => {
            const pick = nm => r.querySelectorAll('[data-p]').forEach(b =>
              b.classList.toggle('on', b.dataset.p === nm));
            r.querySelectorAll('[data-p]').forEach(b =>
              b.addEventListener('click', () => pick(b.dataset.p)));
            pick((vals.place && vals.place.name) || names[0]);
          },
          read: r => {
            const on = r.querySelector('[data-p].on') || r.querySelector('[data-p]');
            const nm = on ? on.dataset.p : names[0];
            return { name: nm, credit: creditOf(nm), unit: unitOf(nm) };
          },
          sum: v => v.name
        },
        {
          key: 'cap', short: '정원',
          q: '몇 명까지 받을까요?',
          hint: '비워두면 인원 제한 없이 받아요. 정원이 차면 대기로 받습니다.',
          body: '<label class="field"><input class="input lgin" type="number" min="1" ' +
            'id="nCap" placeholder="예: 8"></label>',
          read: r => r.querySelector('#nCap').value,
          fill: (r, v) => { r.querySelector('#nCap').value = v || ''; },
          sum: v => v ? v + '명' : '제한 없음'
        },
        {
          key: 'open', short: '신청 열기',
          q: '신청은 언제부터 받을까요?',
          hint: '비워두면 지금부터 바로 받아요.',
          body: '<label class="field"><input class="input" type="datetime-local" id="nOpen"></label>',
          read: r => r.querySelector('#nOpen').value,
          fill: (r, v) => { r.querySelector('#nOpen').value = v || ''; },
          sum: v => v ? fmtDateTime(v) + '부터' : '지금부터'
        }
      ],
      done: async v => {
        const mk = o => DB.events.create(o).catch(err => { throw new Error(sayErr(err, '봉사모임을 만들지 못했어요')); });
        const row = await mk({
          title: autoTitle(v.date.date, v.place.name, null),
          date: v.date.date,
          start_time: v.date.time || null,
          place: v.place.name,
          note: '',
          capacity: Number(v.cap) || null,
          credit_per_person: v.place.credit,
          credit_unit: v.place.unit,
          signup_open_at: v.open ? new Date(v.open).toISOString() : null
        });
        closeSheet();
        F.day = v.date.date;
        await reload();
        toast('봉사모임을 만들었어요', 'ok');
        /* 참석자는 만들고 나서 고른다 */
        const made = byId(S.events, row.id);
        if (made) eventSheet(made);
      }
    });
  }

  function eventSheet(ev) {
    const isNew = !ev;
    ev = ev || { date: F.day, title: '', place: '', start_time: '', note: '' };
    const joined = isNew ? [] : S.att.filter(a => a.event_id === ev.id);
    const picked = new Set(joined.map(a => a.member_id));
    const confirmed = !isNew && !!ev.confirmed_at;

    const places = volPlaceNames();
    let place = ev.place && places.indexOf(ev.place) >= 0 ? ev.place : (ev.place || places[0]);
    let credit = (ev.credit_per_person == null || ev.credit_per_person === '')
      ? creditOf(place) : Math.max(0, Number(ev.credit_per_person) || 0);
    const body =
      '<div class="grid2">' +
      '<label class="field"><span class="lb">봉사 날짜</span>' +
      '<input class="input" type="date" id="eDate" value="' + esc(ev.date) + '"></label>' +
      '<label class="field"><span class="lb">시간</span>' +
      '<input class="input" type="time" id="eTime" value="' + esc(ev.start_time || '') + '"></label></div>' +
      '<div class="field"><span class="lb">봉사지</span>' +
      (places.length > 1 || (ev.place && places.indexOf(ev.place) < 0)
        ? '<div class="chips" id="ePlaces">' +
          places.concat(ev.place && places.indexOf(ev.place) < 0 ? [ev.place] : []).map(pl =>
            '<button type="button" class="chip' + (pl === place ? ' on' : '') + '" data-pl="' + esc(pl) + '">' +
            esc(pl) + (areaOf(pl) ? '<span class="n">' + esc(areaOf(pl)) + '</span>' : '') + '</button>').join('') + '</div>'
        : '<div class="card flat sm" style="padding:11px 14px">' + esc(places[0]) +
          (areaOf(places[0]) ? ' <span class="mut">· ' + esc(areaOf(places[0])) + '</span>' : '') + '</div>' +
          '<span class="hint">봉사지는 설정에서 더 추가할 수 있어요.</span>') +
      '</div>' +
      '<label class="field"><span class="lb">최대 인원 (선택)</span>' +
      '<input class="input" type="number" min="1" id="eCap" placeholder="예: 15" value="' + (ev.capacity || '') + '">' +
      '<span class="hint">정하면 신청 폼이 선착순으로 받고, 다 차면 스스로 닫혀요.</span></label>' +
      '<label class="field"><span class="lb">1인당 적립금</span>' +
      '<input class="input" type="number" min="0" step="500" id="eCredit" placeholder="0" value="' + (credit || '') + '">' +
      '<span class="hint" id="eCreditHint"></span></label>' +
      '<div class="field"><span class="lb">신청 열리는 시각 (선택)</span>' + dtField('evOpen', ev.signup_open_at) +
      '<span class="hint">비워두면 만들자마자 바로 신청을 받아요.</span></div>' +
      '<label class="field"><span class="lb">안내 문구 (선택)</span>' +
      '<textarea class="input" id="eNote" style="min-height:90px" ' +
      'placeholder="준비물, 모이는 곳 등&#10;줄바꿈한 그대로 신청 폼에 보여요">' + esc(ev.note || '') + '</textarea>' +
      '<span class="hint">띄어쓰기와 줄바꿈이 그대로 나와요.</span></label>' +
      (isNew ? '' :
        '<div class="card flat" style="margin-bottom:15px">' +
        '<div class="row between"><b class="sm">신청 받기</b>' +
        '<label class="switch"><input type="checkbox" id="eOpenSw"' + (ev.signup_open !== false ? ' checked' : '') +
        '><span class="track"></span></label></div>' +
        '<div class="sm" style="word-break:break-all;margin-top:10px">' + esc(signupURL(ev.id)) + '</div>' +
        '<div class="row" style="gap:8px;margin-top:8px">' +
        '<button type="button" class="btn soft sm grow" data-copysignup>링크 복사</button>' +
        '<button type="button" class="btn ghost sm grow" data-opensignup>폼 열어보기</button>' +
        '<button type="button" class="btn ghost sm grow" data-noticesignup>공지 문구</button></div></div>') +
      '<div class="divider"></div>' +
      '<div class="row between" style="margin-bottom:8px"><b class="sm">참여한 구성원 <span id="pickCount">' + picked.size + '</span>명</b>' +
      '<button class="btn ghost sm" id="pickAll">전체 선택</button></div>' +
      '<div class="search" style="margin-bottom:8px">' + ic('search') +
      '<input id="pickSearch" placeholder="이름으로 찾아서 추가"></div>' +
      '<div id="pickResults"></div>' +
      '<div class="picker" id="picker"></div>' +
      /* 현장 출석은 뺐다 — 2026-10-21 선고은님 「현장 출석은 없어도 돼」.
         실적은 아래 「봉사 확정하기」로만 쌓인다. */
      '<div class="divider"></div>' +
      (isNew ? '<button class="btn primary block" data-save>봉사모임 만들기</button>'
        : (confirmed
          ? '<div class="pill-note" style="margin-bottom:12px"><b>확정된 봉사예요.</b> ' +
            fmtDateTime(ev.confirmed_at) + ' 에 확정했어요.<br>' +
            '참여한 분들 봉사 실적에 들어가 있어요. 명단을 고치고 저장하면 실적도 같이 바뀌어요.</div>'
          : '<div class="pill-note" style="margin-bottom:12px">아직 <b>확정 전</b>이에요. ' +
            '봉사를 다녀온 뒤 아래 <b>봉사 확정하기</b>를 누르면 참여한 분들 봉사 실적' +
            (credit > 0 ? '과 ' + esc(place) + ' 적립금' : '') + '에 쌓여요.</div>') +
        '<div class="row" style="gap:8px"><button class="btn danger" data-del>' + ic('trash') + '</button>' +
        '<button class="btn ' + (confirmed ? 'primary' : 'soft') + ' grow" data-save>저장하기</button></div>' +
        (confirmed
          ? '<button class="btn ghost block" data-unconfirm style="margin-top:10px">확정 풀기</button>'
          : '<button class="btn primary lg block" data-confirm style="margin-top:10px">' +
            ic('check') + '<span>봉사 확정하기</span></button>'));

    const ov = sheet({ title: isNew ? fmtDate(F.day) + ' 봉사모임' : '봉사모임 수정', body, noFocus: true });


    const cp = ov.querySelector('[data-copysignup]');
    if (cp) cp.onclick = () => copy(signupURL(ev.id), '신청 폼 주소를 복사했어요');
    const op = ov.querySelector('[data-opensignup]');
    if (op) op.onclick = () => window.open(signupURL(ev.id), '_blank');
    const nt = ov.querySelector('[data-noticesignup]');
    if (nt) nt.onclick = () => copy(signupNotice(ev), '공지 문구를 복사했어요');
    const sw = ov.querySelector('#eOpenSw');
    if (sw) sw.onchange = async () => {
      try {
        await DB.events.update(ev.id, { signup_open: sw.checked });
        toast(sw.checked ? '신청을 열었어요' : '신청을 닫았어요', 'ok');
        await load();
      } catch (e) { toast(e.message || '바꾸지 못했어요', 'err'); }
    };
    ov.querySelectorAll('#ePlaces [data-pl]').forEach(b => b.addEventListener('click', () => {
      place = b.dataset.pl;
      ov.querySelectorAll('#ePlaces [data-pl]').forEach(x => x.classList.toggle('on', x.dataset.pl === place));
      const el = ov.querySelector('#eCredit');
      if (el) el.value = creditOf(place) || '';
      paintCreditHint();
    }));

    /* 지금 명단이면 얼마가 적립되는지 바로 보여준다 */
    function paintCreditHint() {
      const hint = ov.querySelector('#eCreditHint');
      if (!hint) return;
      const per = Math.max(0, Number(ov.querySelector('#eCredit').value) || 0);
      hint.innerHTML = per > 0
        ? '확정하면 <b>' + esc(place) + '</b> 앞으로 ' + picked.size + '명 × ' + num(per) +
          '원 = <b>' + won(per * picked.size) + '</b> 적립돼요.'
        : '0이면 적립하지 않아요. 물품을 직접 지원하는 곳은 비워두세요.';
    }
    ov.querySelector('#eCredit').addEventListener('input', paintCreditHint);

    function drawPicker() {
      const q = ov.querySelector('#pickSearch').value.trim();

      // 검색 결과 — 검색어가 있을 때만, 아직 안 고른 사람만
      const res = q ? S.members.filter(m => m.name.includes(q) && !picked.has(m.id)).slice(0, 8) : [];
      ov.querySelector('#pickResults').innerHTML = q
        ? (res.length
          ? '<div class="picker" style="margin-bottom:10px">' + res.map(m =>
            '<div class="check" data-add-m="' + m.id + '"><span class="box">' + ic('plus') + '</span>' +
            avatar(m, 'sm') + '<div class="grow"><b class="sm">' + esc(m.name) + '</b>' + staffBadge(m) +
            '<div class="mut xs">' + esc(m.student_id || '') + '학번 · 누적 ' + volCount(m.id) + '회</div></div></div>'
          ).join('') + '</div>'
          : '<div class="mut sm center" style="padding:10px">찾는 구성원이 없어요</div>')
        : '';

      // 고른 사람만 아래에 남긴다
      const chosen = S.members.filter(m => picked.has(m.id));
      ov.querySelector('#picker').innerHTML = chosen.length ? chosen.map(m =>
        '<div class="check on" data-p="' + m.id + '"><span class="box">' + ic('check') + '</span>' +
        avatar(m, 'sm') + '<div class="grow"><b class="sm">' + esc(m.name) + '</b>' + staffBadge(m) +
        '<div class="mut xs">' + esc(m.student_id || '') + '학번</div></div>' +
        '<button type="button" class="iconbtn" data-rm="' + m.id + '" aria-label="빼기" ' +
        'style="width:32px;height:32px;border-radius:11px">' + ic('x') + '</button></div>'
      ).join('') : '<div class="mut sm center" style="padding:14px">위에서 이름을 검색해 참여한 사람을 추가해주세요</div>';

      ov.querySelectorAll('[data-add-m]').forEach(el => el.addEventListener('click', () => {
        picked.add(el.dataset.addM);
        ov.querySelector('#pickCount').textContent = picked.size;
        paintCreditHint();
        ov.querySelector('#pickSearch').value = '';
        drawPicker();
        ov.querySelector('#pickSearch').focus();
      }));
      ov.querySelectorAll('[data-rm]').forEach(el => el.addEventListener('click', e => {
        e.stopPropagation();
        picked.delete(el.dataset.rm);
        ov.querySelector('#pickCount').textContent = picked.size;
        paintCreditHint();
        drawPicker();
      }));
    }
    drawPicker();
    paintCreditHint();
    ov.querySelector('#pickSearch').addEventListener('input', drawPicker);
    ov.querySelector('#pickAll').addEventListener('click', () => {
      const allOn = picked.size === S.members.length;
      picked.clear();
      if (!allOn) S.members.forEach(m => picked.add(m.id));
      ov.querySelector('#pickCount').textContent = picked.size;
      ov.querySelector('#pickAll').textContent = allOn ? '전체 선택' : '전체 해제';
      paintCreditHint();
      drawPicker();
    });

    async function saveAll(extra, okMsg) {
      const date = ov.querySelector('#eDate').value || F.day;
      const cap = Number(ov.querySelector('#eCap').value) || null;
      const patch = Object.assign({
        title: autoTitle(date, place, isNew ? null : ev.id),
        date: date,
        start_time: ov.querySelector('#eTime').value || null,
        place: place,
        note: ov.querySelector('#eNote').value.trim(),
        capacity: cap,
        credit_per_person: Math.max(0, Number(ov.querySelector('#eCredit').value) || 0),
        /* 돈으로 쌓는 곳인지 사료로 쌓는 곳인지 — 그때의 설정을 같이 남긴다 */
        credit_unit: unitOf(place),
        signup_open_at: readDt('evOpen', '00:00')
      }, extra || {});
      closeSheet();
      try {
        let id = ev.id;
        if (isNew) { const row = await DB.events.create(patch); id = row.id; }
        else await DB.events.update(id, patch);
        await DB.saveAttendance(id, Array.from(picked, member_id => ({ member_id, hours: 0 })));
        F.day = patch.date;
        await reload();
        toast(okMsg, 'ok');
      } catch (e) { toast(sayErr(e, '저장하지 못했어요'), 'err'); }
    }

    ov.querySelector('[data-save]').onclick = () =>
      saveAll(null, isNew ? '봉사모임을 만들었어요' : '저장했어요');

    const cf = ov.querySelector('[data-confirm]');
    if (cf) cf.onclick = () => {
      if (!picked.size) return toast('참여한 구성원을 먼저 추가해주세요', 'err');
      const per = Math.max(0, Number(ov.querySelector('#eCredit').value) || 0);
      saveAll({ confirmed_at: new Date().toISOString() },
        '확정했어요. ' + picked.size + '명 봉사 실적에 쌓였어요' +
        (per > 0 ? ' · ' + place + ' 적립 ' + won(per * picked.size) : ''));
    };

    const uncf = ov.querySelector('[data-unconfirm]');
    if (uncf) uncf.onclick = async () => {
      closeSheet();
      if (!await confirmSheet('확정을 풀까요?',
        '참여한 분들 봉사 실적에서 이 봉사가 빠져요. 명단은 그대로 남아 있어요.', '확정 풀기')) return;
      try {
        await DB.events.update(ev.id, { confirmed_at: null });
        await reload();
        toast('확정을 풀었어요');
      } catch (e) { toast(e.message || '바꾸지 못했어요', 'err'); }
    };
    const del = ov.querySelector('[data-del]');
    if (del) del.onclick = async () => {
      closeSheet();
      if (!await confirmSheet('이 봉사모임을 지울까요?', '참여 기록도 함께 사라져요.', '삭제', true)) return;
      await DB.events.remove(ev.id); await reload(); toast('삭제했어요');
    };
  }

  /* ============================================================
     5. 재정
     ============================================================ */
  function renderFin() {
    if (window.MtLedger) MtLedger.mount($('#mtLedger'));   /* 엠티 가계부 (mtledger.js · fix-37) */
    const income = S.fin.filter(f => f.kind === 'income').reduce((s, f) => s + Number(f.amount || 0), 0);
    const expense = S.fin.filter(f => f.kind === 'expense').reduce((s, f) => s + Number(f.amount || 0), 0);

    $('#finTop').innerHTML =
      '<div class="card" style="background:linear-gradient(168deg,var(--brand-soft),var(--surface))">' +
      '<div class="sub">현재 잔액</div>' +
      '<div class="money" style="font-size:32px;color:var(--brand-deep);margin:2px 0 12px">' + num(balance()) + '원</div>' +
      '<div class="mini"><div class="b"><div class="k">총 수입</div><div class="v" style="color:var(--brand-deep)">+' + num(income) + '</div></div>' +
      '<div class="b"><div class="k">총 지출</div><div class="v" style="color:var(--pink)">-' + num(expense) + '</div></div></div></div>';

    const segs = [['all', '전체'], ['income', '수입'], ['expense', '지출']];
    $('#finSeg').innerHTML = segs.map(([k, l]) => '<button type="button" class="' + (F.fin === k ? 'on' : '') + '" data-f="' + k + '">' + l + '</button>').join('');
    $$('#finSeg [data-f]').forEach(b => b.addEventListener('click', () => { F.fin = b.dataset.f; renderFin(); }));

    const months = Array.from(new Set(S.fin.map(f => String(f.date).slice(0, 7)))).sort().reverse();
    $('#finMonth').innerHTML = '<option value="all">전체 기간</option>' +
      months.map(m => '<option value="' + m + '"' + (F.finMonth === m ? ' selected' : '') + '>' + m.replace('-', '년 ') + '월</option>').join('');
    $('#finMonth').onchange = e => { F.finMonth = e.target.value; renderFin(); };

    let list = S.fin.slice();
    if (F.fin !== 'all') list = list.filter(f => f.kind === F.fin);
    if (F.finMonth !== 'all') list = list.filter(f => String(f.date).slice(0, 7) === F.finMonth);
    list.sort((a, b) => String(b.date).localeCompare(String(a.date)));

    const sum = list.reduce((s, f) => s + (f.kind === 'income' ? 1 : -1) * Number(f.amount || 0), 0);
    $('#finList').innerHTML = list.length ?
      '<div class="mut sm" style="margin:2px 4px 8px">' + list.length + '건 · 합계 ' + (sum >= 0 ? '+' : '') + num(sum) + '원</div>' +
      '<div class="list">' + list.map(f => {
        return '<div class="item" data-f2="' + f.id + '"><span class="ic ' + (f.kind === 'income' ? 'green' : 'pink') +
          '" style="width:42px;height:42px;border-radius:15px;display:grid;place-items:center">' +
          ic(f.kind === 'income' ? 'plus' : 'minus') + '</span>' +
          '<div class="grow"><div class="nm">' + esc(f.category || (f.kind === 'income' ? '수입' : '지출')) + '</div>' +
          '<div class="sub"><span>' + fmtDate(f.date) + '</span>' +
          (f.has_receipt ? '<span>증빙 있음</span>' : '') + '</div></div>' +
          '<div class="money" style="color:' + (f.kind === 'income' ? 'var(--brand-deep)' : 'var(--pink)') + '">' +
          (f.kind === 'income' ? '+' : '-') + num(f.amount) + '</div></div>';
      }).join('') + '</div>'
      : empty('wallet', '해당하는 내역이 없어요');

    $$('#finList [data-f2]').forEach(el => el.addEventListener('click', () => finSheet(byId(S.fin, el.dataset.f2))));
    $('#addFin').onclick = () => finSheet(null);
    $('#exportFin').onclick = () => {
      const rows = S.fin.slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
      let run = 0;
      const body = rows.map(f => {
        const amount = Number(f.amount) || 0;
        run += (f.kind === 'income' ? 1 : -1) * amount;
        return [f.date, f.kind === 'income' ? '수입' : '지출', f.category,
          f.kind === 'income' ? amount : '', f.kind === 'expense' ? amount : '',
          run, f.receipt ? 'O' : ''];
      });
      body.push(['합계', '', '',
        rows.filter(f => f.kind === 'income').reduce((a, f) => a + Number(f.amount || 0), 0),
        rows.filter(f => f.kind === 'expense').reduce((a, f) => a + Number(f.amount || 0), 0),
        balance(), '']);
      downloadCSV('발자국_재정_' + dkey(new Date()) + '.csv',
        ['날짜', '구분', '내용', '수입', '지출', '잔액', '증빙'], body);
      toast('엑셀 파일을 내려받았어요', 'ok');
    };
  }

  function finSheet(f) {
    const isNew = !f;
    f = f || { date: dkey(new Date()), kind: 'expense', category: '', amount: '', memo: '', member_id: null };
    const body =
      '<div class="seg" style="margin-bottom:14px" id="kSeg">' +
      '<button type="button" data-k="income" class="' + (f.kind === 'income' ? 'on' : '') + '">수입</button>' +
      '<button type="button" data-k="expense" class="' + (f.kind === 'expense' ? 'on' : '') + '">지출</button></div>' +
      '<label class="field"><span class="lb">금액</span>' +
      '<input class="input" id="fAmt" inputmode="numeric" value="' + (f.amount ? num(f.amount) : '') + '" placeholder="0" style="font-family:var(--font-title);font-size:20px"></label>' +
      '<label class="field"><span class="lb">내용</span>' +
      '<input class="input" id="fCat" value="' + esc(f.category || '') + '" placeholder="예: 사료·배변패드 구입"></label>' +
      '<div class="tagrow" id="catTags" style="margin:-8px 0 14px"></div>' +
      '<label class="field"><span class="lb">날짜</span>' +
      '<input class="input" type="date" id="fDate" value="' + esc(String(f.date).slice(0, 10)) + '"></label>' +
      '<div class="field"><span class="lb">증빙 사진 <span class="mut" style="font-weight:400">(선택)</span></span>' +
      '<div class="dropzone" id="fDrop" tabindex="0" role="button" aria-label="증빙 사진 첨부">' +
      '<div id="fIdle"' + (f.has_receipt ? ' hidden' : '') + '><div class="big">' + ic('image') + '</div>' +
      '<div class="sm mut" style="margin-top:4px">영수증·이체 캡처를 올려두면 나중에 확인하기 좋아요</div></div>' +
      '<div id="fDone"' + (f.has_receipt ? '' : ' hidden') + '>' +
      '<img id="fPrev" alt="증빙 사진">' +
      '<div class="sm mut" style="margin-top:6px">다시 탭하면 바꿀 수 있어요</div></div></div>' +
      '<input type="file" id="fFile" accept="image/*" hidden>' +
      '<button type="button" class="btn ghost sm block" id="fClear" style="margin-top:8px"' +
      (f.has_receipt ? '' : ' hidden') + '>사진 지우기</button></div>' +
      '<div class="divider"></div>' +
      (isNew ? '<button class="btn primary block" data-save>추가하기</button>'
        : '<div class="row" style="gap:8px"><button class="btn danger" data-del>' + ic('trash') + '</button>' +
        '<button class="btn primary grow" data-save>저장하기</button></div>');

    const ov = sheet({ title: isNew ? '내역 추가' : '내역 수정', body, noFocus: true });
    let kind = f.kind;
    const quick = { income: '동아리비', expense: '봉사물품' };
    const tags = () => {
      ov.querySelector('#catTags').innerHTML =
        '<button type="button" class="chip" data-cat="' + quick[kind] + '">' + quick[kind] + '</button>';
      ov.querySelectorAll('[data-cat]').forEach(b => b.addEventListener('click', () => ov.querySelector('#fCat').value = b.dataset.cat));
    };
    tags();
    ov.querySelectorAll('#kSeg [data-k]').forEach(b => b.addEventListener('click', () => {
      kind = b.dataset.k;
      ov.querySelectorAll('#kSeg button').forEach(x => x.classList.toggle('on', x.dataset.k === kind));
      tags();
    }));
    let receipt = '';
    let receiptLoaded = !f.has_receipt;
    if (f.has_receipt) {
      DB.getReceipt('finance', f.id).then(src => {
        receipt = src || ''; receiptLoaded = true;
        const img = ov.querySelector('#fPrev'); if (img) img.src = receipt;
      }).catch(() => { receiptLoaded = true; });
    }
    const drop = ov.querySelector('#fDrop'), file = ov.querySelector('#fFile'), clr = ov.querySelector('#fClear');
    drop.addEventListener('click', () => file.click());
    drop.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); file.click(); } });
    file.addEventListener('change', async () => {
      const x = file.files[0]; if (!x) return;
      try {
        receipt = await UI.resizeImage(x, 1280, .72);
        ov.querySelector('#fPrev').src = receipt;
        ov.querySelector('#fIdle').hidden = true; ov.querySelector('#fDone').hidden = false; clr.hidden = false;
      } catch (e) { toast(e.message || '사진을 처리하지 못했어요', 'err'); }
    });
    clr.addEventListener('click', e => {
      e.stopPropagation(); receipt = ''; file.value = '';
      ov.querySelector('#fIdle').hidden = false; ov.querySelector('#fDone').hidden = true; clr.hidden = true;
    });

    const amt = ov.querySelector('#fAmt');
    amt.addEventListener('input', () => {
      const n = amt.value.replace(/[^\d]/g, '');
      amt.value = n ? Number(n).toLocaleString('ko-KR') : '';
    });
    setTimeout(() => amt.focus(), 80);

    ov.querySelector('[data-save]').onclick = async () => {
      const patch = {
        kind, amount: Number(String(amt.value).replace(/[^\d]/g, '')) || 0,
        category: ov.querySelector('#fCat').value.trim() || (kind === 'income' ? '수입' : '지출'),
        date: ov.querySelector('#fDate').value || dkey(new Date()),
        memo: '', member_id: null
      };
      if (receiptLoaded) patch.receipt = receipt || null;
      if (!patch.amount) return toast('금액을 입력해주세요', 'err');
      closeSheet();
      try {
        if (isNew) await DB.finance.create(patch); else await DB.finance.update(f.id, patch);
        await reload(); toast('저장했어요', 'ok');
      } catch (e) { toast(e.message || '저장하지 못했어요', 'err'); }
    };
    const del = ov.querySelector('[data-del]');
    if (del) del.onclick = async () => {
      closeSheet();
      if (!await confirmSheet('이 내역을 지울까요?', '', '삭제', true)) return;
      await DB.finance.remove(f.id); await reload(); toast('삭제했어요');
    };
  }

  /* ============================================================
     6. 후원 (기능 설계 중)
     ============================================================ */
  const raised = (cid) => S.dons.filter(d => d.campaign_id === cid).reduce((a, d) => a + (Number(d.amount) || 0), 0);
  const donorCount = (cid) => S.dons.filter(d => d.campaign_id === cid).length;
  const donorLabel = (d) => {
    if (d.member_id) { const m = byId(S.members, d.member_id); return m ? m.name : '(삭제된 구성원)'; }
    return d.donor_name || '익명';
  };
  function dday(c) {
    if (c.status === 'closed') return { txt: '종료됨', cls: 'rest' };
    if (!c.ends_on) return { txt: '진행 중', cls: 'on' };
    const end = new Date(c.ends_on + 'T23:59:59');
    const left = Math.ceil((end - Date.now()) / 86400000);
    if (left < 0) return { txt: '기간 지남', cls: 'off' };
    if (left === 0) return { txt: '오늘 마감', cls: 'pending' };
    return { txt: 'D-' + left, cls: 'on' };
  }

  /* ============================================================
     1-2. 2학기 활동의견 · 개강파티 (설문 응답)
     ============================================================ */
  function renderSurvey() {
    const all = S.srv.slice();
    const c = { yes: 0, no: 0, maybe: 0 };
    all.forEach(r => { if (c[r.party] != null) c[r.party]++; });
    const total = all.length;
    const mem = S.members.length;

    /* 접수 켜고 끄기 + 주소 */
    const sv = S.settings || {};
    const svSt = DB.surveyState(sv);
    const svWhy = { manual: '운영진이 접수를 꺼둔 상태예요', closed: '예약 마감 시각이 지났어요' };

    $('#surveyLink').innerHTML =
      (S.srvError
        ? '<div class="pill-note" style="margin-bottom:12px"><b>설문 표가 아직 없어요.</b><br>' +
        'Supabase → SQL Editor 에 <b>supabase/schema.sql</b> 을 다시 한 번 붙여넣고 Run 하면 켜집니다. (' + esc(S.srvError) + ')</div>'
        : '') +
      '<div class="card">' +
      '<div class="row between"><div><h3>활동의견·개파 접수</h3><div class="sub">' +
      (svSt.open ? '지금 응답을 받고 있어요' : (svWhy[svSt.why] || '응답을 받지 않는 중이에요')) + '</div></div>' +
      '<label class="switch"><input type="checkbox" id="svOpenSw"' + (svSt.open ? ' checked' : '') + '><span class="track"></span></label></div>' +
      fold('surveyMore', '자동 마감 예약',
        '<div class="field"><span class="lb">자동 마감 예약</span>' + dtField('svCloseAt', sv.survey_close_at) +
        '<span class="hint">이 시각이 지나면 설문이 스스로 닫혀요. 비워두면 계속 받아요.</span></div>' +
        '<div class="row" style="gap:8px;margin:-6px 0 14px">' +
        '<button class="btn ghost sm" data-svquick="1">오늘 밤 23:59</button>' +
        '<button class="btn ghost sm" data-svquick="7">7일 뒤</button>' +
        '<button class="btn ghost sm" data-svquick="0">지우기</button></div>' +
        '<button class="btn primary block" id="saveSurvey">저장하기</button>') +
      '</div>' +

      '<div class="card">' +
      '<h3>설문 주소</h3><div class="sub">부원들에게 보낼 링크예요. 신청 폼·운영진 주소와는 다릅니다.</div>' +
      '<div class="acct" style="margin-top:12px"><div class="sm" style="word-break:break-all">' + esc(surveyURL()) + '</div>' +
      '<div class="row" style="gap:8px"><button class="btn soft sm grow" id="copySurveyLink">링크 복사</button>' +
      '<button class="btn ghost sm grow" id="openSurveyLink">폼 열어보기</button></div></div>' +
      '<button class="btn ghost block sm" id="copySurveyNotice" style="margin-top:10px">공지 문구 통째로 복사</button>' +
      '</div>';

    wireFolds();
    $('#svOpenSw').addEventListener('change', async e => {
      const on = e.target.checked;
      const patch = { survey_open: on };
      const cur = S.settings || {};
      if (on && cur.survey_close_at && Date.parse(cur.survey_close_at) <= Date.now()) patch.survey_close_at = null;
      await save(patch);
      toast(e.target.checked ? '설문 접수를 열었어요' : '설문 접수를 닫았어요', 'ok');
      renderForm();
    });
    $$('[data-svquick]').forEach(b => b.addEventListener('click', () => {
      const n = Number(b.dataset.svquick);
      if (!n) { setDt('svCloseAt', null); return; }
      const d = new Date(); d.setDate(d.getDate() + (n === 1 ? 0 : n)); d.setHours(23, 59, 0, 0);
      setDt('svCloseAt', d.toISOString());
    }));
    $('#saveSurvey').addEventListener('click', async () => {
      await save({ survey_close_at: readDt('svCloseAt', '23:59') });
      toast('저장했어요', 'ok'); renderForm();
    });
    $('#copySurveyLink').addEventListener('click', () => copy(surveyURL(), '설문 주소를 복사했어요'));
    $('#openSurveyLink').addEventListener('click', () => window.open(surveyURL(), '_blank'));
    $('#copySurveyNotice').addEventListener('click', () => copy(
      '🐾 발자국 2학기 활동 의견 및 개파 참여 조사\n\n' +
      '이번 학기 봉사 지역과 개강파티 인원을 정하려고 해요.\n' +
      '1분이면 끝나니 아래에서 남겨주세요.\n\n' +
      '📍 개강파티 : 9월 19일 토요일 오후 7시, 건대입구 인근 술집\n\n' +
      surveyURL(), '공지 문구를 복사했어요'));

    /* 개강파티 참여 집계 */
    $('#surveyStats').innerHTML =
      '<div class="statcard">' +
      stat('green', 'check', '참여', c.yes + '명') +
      stat('pink', 'x', '불참', c.no + '명') +
      stat('gold', 'clock', '미정', c.maybe + '명') +
      '</div>' +
      '<div class="sm mut center" style="margin-top:9px">' +
      // 구성원이 아닌 사람도 답할 수 있어 응답이 구성원 수를 넘으면 비율은 접어둔다
      (mem && total <= mem ? '구성원 ' + mem + '명 중 <b>' + total + '명</b> 응답 (' + Math.round(total / mem * 100) + '%)'
        : mem ? '구성원 ' + mem + '명 · 응답 <b>' + total + '건</b>'
        : '응답 <b>' + total + '건</b>') +
      (c.maybe ? ' · 미정 ' + c.maybe + '명은 따로 확인이 필요해요' : '') +
      '</div>';

    /* 아직 안 낸 사람 — 구성원 명단과 응답 이름을 맞춰본다 */
    const nm = v => String(v || '').replace(/\s+/g, '');
    const answered = {};
    all.forEach(r => { const k = nm(r.name); if (k) answered[k] = true; });
    const memberNames = {};
    S.members.forEach(m => { const k = nm(m.name); if (k) (memberNames[k] = memberNames[k] || []).push(m); });

    const pending = Object.keys(memberNames).filter(k => !answered[k]);
    // 명단에 없는 이름 — 별명이나 오타일 수 있으니 비슷한 구성원을 짚어준다
    const strays = all.filter(r => nm(r.name) && !memberNames[nm(r.name)]).map(r => {
      const k = nm(r.name);
      const near = pending.find(p => p.length >= 2 && (k.includes(p) || p.includes(k)));
      return { row: r, typed: k, near: near || '' };
    });
    const stillPending = pending.filter(p => !strays.some(s => s.near === p));

    $('#surveyGap').innerHTML = S.members.length
      ? '<div class="card">' +
      '<div class="row between" style="gap:10px;align-items:flex-start">' +
      '<div><h3>아직 안 낸 사람</h3>' +
      '<div class="sub">구성원 명단과 응답한 이름을 맞춰봤어요.</div></div>' +
      '<div class="money" style="font-size:26px;color:' + (stillPending.length ? 'var(--gold)' : 'var(--brand-deep)') + '">' +
      stillPending.length + '명</div></div>' +
      (strays.length
        ? '<div class="pill-note" style="margin-top:12px">' +
        '<b>명단에 없는 이름이 ' + strays.length + '건 있어요.</b>' +
        strays.map(s => '<div style="margin-top:8px">· ' + esc(String(s.row.name || '').trim()) +
          (s.near
            ? ' → <b>' + esc(s.near) + '</b> 님일까요?' +
            ' <button type="button" class="linkbtn" data-fixname="' + esc(s.row.id) + '" data-to="' + esc(s.near) + '">맞아요, 이름 고치기</button>'
            : ' (구성원이 아닐 수 있어요)') + '</div>').join('') +
        '</div>' : '') +
      (stillPending.length
        ? '<div class="tagrow" style="margin-top:12px">' +
        stillPending.sort((a, b) => a.localeCompare(b))
          .map(n => '<span class="chip">' + esc(n) + '</span>').join('') + '</div>' +
        '<button class="btn soft block sm" id="copyPending" style="margin-top:12px">안 낸 사람 이름 복사</button>'
        : '<p class="sm mut" style="margin:12px 0 0">구성원 모두가 응답했어요.</p>') +
      '</div>'
      : '';
    if ($('#copyPending')) {
      $('#copyPending').addEventListener('click', () =>
        copy(stillPending.sort((a, b) => a.localeCompare(b)).join(', '),
          stillPending.length + '명 이름을 복사했어요'));
    }
    // 별명으로 낸 응답을 구성원 이름으로 고쳐 둔다 (다음부터 안내가 뜨지 않는다)
    $$('#surveyGap [data-fixname]').forEach(b => b.addEventListener('click', async () => {
      const to = b.dataset.to;
      const ok = await confirmSheet('이름 고치기',
        '이 응답의 이름을 <b>' + esc(to) + '</b> 으로 바꿀까요? 응답 내용은 그대로예요.', '고치기');
      if (!ok) return;
      try {
        await DB.surveys.update(b.dataset.fixname, { name: to });
        toast(to + ' 님으로 고쳤어요', 'ok');
        await reload();
      } catch (e) { toast(e.message || '고치지 못했어요', 'err'); }
    }));

    /* 거주지 분포 — 봉사 지역을 나눌 때 쓰는 숫자
       역별 / 권역별 을 골라서 볼 수 있다. 두 곳을 적은 사람은 양쪽 모두에 들어간다. */
    const byRegion = F.geo === 'region';
    const st = {};
    all.forEach(r => placesOf(r.station, byRegion).forEach(k => { st[k] = (st[k] || 0) + 1; }));
    const places = Object.keys(st).map(k => [k, st[k]]).sort((a, b) =>
      // 권역별은 정해둔 순서대로, 역별은 많은 곳부터. '기타' 는 언제나 맨 뒤.
      (a[0] === '기타') - (b[0] === '기타') ||
      (byRegion ? REGION_ORDER.indexOf(a[0]) - REGION_ORDER.indexOf(b[0])
        : b[1] - a[1] || a[0].localeCompare(b[0])));
    // 고른 곳이 사라졌으면(응답 수정 등) 필터를 풀어준다
    if (F.station && !st[F.station]) F.station = '';

    const dupes = all.filter(r => splitStations(r.station).length > 1).length;

    $('#surveyStations').innerHTML = places.length
      ? '<div class="card">' +
      '<div class="row between" style="gap:10px;align-items:flex-start">' +
      '<div><h3>거주지 분포</h3><div class="sub">눌러서 그 지역 사람만 볼 수 있어요.</div></div>' +
      '<div class="seg" id="geoSeg" style="flex:none">' +
      '<button type="button" class="' + (byRegion ? '' : 'on') + '" data-geo="station">역별</button>' +
      '<button type="button" class="' + (byRegion ? 'on' : '') + '" data-geo="region">권역별</button>' +
      '</div></div>' +
      // 고른 지역은 접혀 있어도 보이게 (풀기 버튼도 같이)
      (F.station
        ? '<div class="row between" style="margin-top:12px;gap:10px">' +
          '<span class="badge admin">' + esc(F.station) + '</span>' +
          '<button type="button" class="btn ghost sm" data-st="">전체 보기</button></div>' +
          (byRegion && REGION_DESC[F.station]
            ? '<div class="sm mut" style="margin-top:8px">' + esc(REGION_DESC[F.station]) + '</div>' : '')
        : '') +
      fold('surveyGeo', (byRegion ? '권역' : '역') + ' 고르기 (' + places.length + '곳)',
        '<div class="tagrow">' +
        places.map(([k, n]) =>
          '<button type="button" class="chip' + (F.station === k ? ' on' : '') + '" data-st="' + esc(k) + '"' +
          (byRegion && REGION_DESC[k] ? ' title="' + esc(REGION_DESC[k]) + '"' : '') + '>' +
          esc(k) + '<span class="n">' + n + '</span></button>').join('') +
        (F.station ? '<button type="button" class="chip" data-st="">전체 보기</button>' : '') +
        '</div>' +
        (dupes ? '<div class="sm mut" style="margin-top:10px">두 곳을 적은 ' + dupes + '명은 양쪽에 모두 들어가 있어요.</div>' : '')) +
      '</div>'
      : '';
    wireFolds($('#surveyStations'));
    $$('#geoSeg [data-geo]').forEach(b => b.addEventListener('click', () => {
      F.geo = b.dataset.geo; F.station = '';
      localStorage.setItem('baljaguk.geo', F.geo);
      renderSurvey();
    }));
    $$('#surveyStations [data-st]').forEach(b => b.addEventListener('click', () => {
      // 같은 곳을 다시 누르면 필터가 풀린다
      F.station = (b.dataset.st && b.dataset.st !== F.station) ? b.dataset.st : '';
      renderSurvey();
    }));

    /* 필터 · 검색 · 목록
       거주지를 골랐으면 참여/불참/미정 숫자도 그 지역 기준으로 센다 (아래 목록과 맞추기) */
    const inSt = all.filter(r => !F.station || placesOf(r.station, byRegion).includes(F.station));
    const cc = { all: inSt.length, yes: 0, no: 0, maybe: 0 };
    inSt.forEach(r => { if (cc[r.party] != null) cc[r.party]++; });

    const chips = [['all', '전체'], ['yes', '참여'], ['no', '불참'], ['maybe', '미정']];
    $('#surveyChips').innerHTML = chips.map(([k, l]) =>
      '<button class="chip' + (F.party === k ? ' on' : '') + '" data-p="' + k + '">' + l + '<span class="n">' + cc[k] + '</span></button>').join('');
    $$('#surveyChips [data-p]').forEach(b => b.addEventListener('click', () => { F.party = b.dataset.p; renderSurvey(); }));

    const q = F.q3.trim().toLowerCase();
    const rows = inSt.filter(r =>
      (F.party === 'all' || r.party === F.party) &&
      (!q || [r.name, r.station, r.opinion].some(v => String(v || '').toLowerCase().includes(q))));

    $('#surveyList').innerHTML = rows.length ? rows.map(r => {
      const [label, cls] = PARTY[r.party] || PARTY.maybe;
      return '<div class="card">' +
        '<div class="row between" style="align-items:flex-start;gap:10px">' +
        '<div class="row" style="gap:11px;min-width:0">' + avatar(r) +
        '<div style="min-width:0">' +
        '<div style="font-weight:800">' + esc(r.name) + '</div>' +
        '<div class="sm mut">' + esc(splitStations(r.station).join(' · ') || '거주지 미기입') +
        (byRegion ? ' <span style="opacity:.75">(' + esc(placesOf(r.station, true).join(' · ') || '기타') + ')</span>' : '') +
        ' · ' + relTime(r.created_at) + '</div>' +
        '</div></div>' +
        '<span class="badge ' + cls + '">' + label + '</span>' +
        '</div>' +
        (r.opinion
          ? '<p class="sm" style="margin:12px 0 0;line-height:1.65;white-space:pre-wrap">' + esc(r.opinion) + '</p>'
          : '<p class="sm mut" style="margin:12px 0 0">의견 없음</p>') +
        '</div>';
    }).join('') : empty('clipboard', (q || F.party !== 'all' || F.station) ? '조건에 맞는 응답이 없어요' : '아직 들어온 응답이 없어요');

    // 지금 무엇으로 걸러 보고 있는지 목록 위에 알려준다
    const noteEl = $('#surveyNote');
    if (noteEl) {
      noteEl.innerHTML = F.station
        ? '<b>' + esc(F.station) + '</b> 응답만 보는 중 · ' + rows.length + '명' +
        ' <button type="button" class="linkbtn" data-st="">전체 보기</button>'
        : '';
      noteEl.hidden = !F.station;
      const clr = noteEl.querySelector('[data-st]');
      if (clr) clr.addEventListener('click', () => { F.station = ''; renderSurvey(); });
    }

    $('#exportSurvey').onclick = () => {
      if (!rows.length) return toast('내보낼 응답이 없어요', 'err');
      downloadCSV('발자국_활동조사' + (F.station ? '_' + F.station : '') + '_' + dkey(new Date()) + '.csv',
        ['보낸 시각', '이름', '거주지', '권역', '개강파티', '의견'],
        rows.map(r => [fmtDateTime(r.created_at), r.name,
          splitStations(r.station).join(' / '), placesOf(r.station, true).join(' / '),
          (PARTY[r.party] || PARTY.maybe)[0], r.opinion || '']));
    };
  }

  /* ============================================================
     1-③ 1365 회원명부
       · 부원이 id1365.html 에서 적어 낸 생년월일 · 1365 아이디 · 휴대전화
       · 자원봉사단체 회원 명부(별지서식 9) 에 그대로 옮겨 적는 데 쓴다
     ============================================================ */
  const idDigits = v => String(v || '').replace(/\D/g, '');

  function renderId1365() {
    const s = S.settings || {};
    const st = DB.id1365State(s);
    const why = { manual: '운영진이 등록을 꺼둔 상태예요', closed: '예약 마감 시각이 지났어요' };

    const done = S.ids.length;
    const total = S.members.length;
    const pct = total ? Math.round(done / total * 100) : 0;

    $('#id1365Panel').innerHTML =
      (S.idsError
        ? '<div class="pill-note"><b>1365 명부 표가 아직 없어요.</b><br>' +
        'Supabase → SQL Editor 에 <b>supabase/schema.sql</b> 을 다시 한 번 붙여넣고 Run 하면 켜집니다. (' +
        esc(S.idsError) + ')</div>'
        : '') +

      '<div class="card">' +
      '<div class="row between"><div><h3>1365 명부 등록</h3><div class="sub">' +
      (st.open ? '지금 등록을 받고 있어요' : (why[st.why] || '등록을 받지 않는 중이에요')) + '</div></div>' +
      '<label class="switch"><input type="checkbox" id="idOpenSw"' + (st.open ? ' checked' : '') +
      '><span class="track"></span></label></div>' +
      fold('id1365More', '제출 마감 예약',
        '<div class="field"><span class="lb">마감 시각</span>' + dtField('idCloseAt', s.id1365_close_at) +
        '<span class="hint">폼에 남은 시간이 보이고, 이 시각이 지나면 스스로 닫혀요.</span></div>' +
        '<div class="row" style="gap:8px;margin:-6px 0 14px">' +
        '<button class="btn ghost sm" data-idquick="3">3일 뒤</button>' +
        '<button class="btn ghost sm" data-idquick="7">7일 뒤</button>' +
        '<button class="btn ghost sm" data-idquick="0">지우기</button></div>' +
        '<button class="btn primary block" id="saveId1365">저장하기</button>') +
      '</div>' +

      '<div class="card">' +
      '<h3>등록 폼 주소</h3><div class="sub">부원들에게 보낼 링크예요.</div>' +
      '<div class="acct" style="margin-top:12px"><div class="sm" style="word-break:break-all">' + esc(id1365URL()) + '</div>' +
      '<div class="row" style="gap:8px"><button class="btn soft sm grow" id="copyIdLink">링크 복사</button>' +
      '<button class="btn ghost sm grow" id="openIdLink">폼 열어보기</button></div></div>' +
      '<button class="btn ghost block sm" id="copyIdNotice" style="margin-top:10px">공지 문구 통째로 복사</button>' +
      '</div>' +

      '<div class="card">' +
      '<div class="row between"><div><h3>제출 현황</h3>' +
      '<div class="sub">구성원 ' + total + '명 중 <b>' + done + '명</b>이 냈어요</div></div>' +
      '<div class="money" style="font-size:22px;color:var(--brand-deep)">' + pct + '%</div></div>' +
      '<div class="bar" style="margin-top:12px"><i style="width:' + Math.min(100, pct) + '%"></i></div>' +
      '</div>' +

      '<div class="seg" id="idSeg" style="margin-bottom:12px"></div>' +
      '<div class="search" style="margin-bottom:12px">' +
      '<span id="idSearchIcon"></span>' +
      '<input id="idSearch" placeholder="이름·학번·1365 아이디로 찾기" aria-label="명부 검색" value="' + esc(F.q4) + '">' +
      '</div>' +
      '<div id="idList" class="stack"></div>' +
      '<div class="sp"></div>' +
      '<div class="row" style="gap:8px">' +
      '<button class="btn soft grow" id="idAdd">대신 적어주기</button>' +
      '<button class="btn ghost" id="exportId">엑셀 저장</button></div>' +
      '<button class="btn ghost block sm" id="copyMissing" style="margin-top:8px">아직 안 낸 사람 명단 복사</button>';

    $('#idSearchIcon').innerHTML = ic('search');
    wireFolds();

    $('#idOpenSw').addEventListener('change', async e => {
      const on = e.target.checked;
      const patch = { id1365_open: on };
      const cur = S.settings || {};
      if (on && cur.id1365_close_at && Date.parse(cur.id1365_close_at) <= Date.now()) patch.id1365_close_at = null;
      await save(patch);
      toast(on ? '명부 등록을 열었어요' : '명부 등록을 닫았어요', 'ok');
      renderForm();
    });
    $$('[data-idquick]').forEach(b => b.addEventListener('click', () => {
      const n = Number(b.dataset.idquick);
      if (!n) { setDt('idCloseAt', null); return; }
      const d = new Date(); d.setDate(d.getDate() + n); d.setHours(23, 59, 0, 0);
      setDt('idCloseAt', d.toISOString());
    }));
    $('#saveId1365').addEventListener('click', async () => {
      await save({ id1365_close_at: readDt('idCloseAt', '23:59') });
      toast('저장했어요', 'ok'); renderForm();
    });
    $('#copyIdLink').addEventListener('click', () => copy(id1365URL(), '폼 주소를 복사했어요'));
    $('#openIdLink').addEventListener('click', () => window.open(id1365URL(), '_blank'));
    $('#copyIdNotice').addEventListener('click', () => {
      const close = S.settings && S.settings.id1365_close_at
        ? '\n\n⏰ 마감: ' + fmtDateTime(S.settings.id1365_close_at) : '';
      copy('🐾 1365 회원명부 등록\n' +
        '금파하우스 봉사는 1365 봉사시간을 받을 수 있어요.\n' +
        '받으려면 아래 폼에 생년월일 · 1365 포털 아이디 · 휴대전화를 적어주세요.\n' +
        '명부에 올라간 분만 시간 지급이 가능해요.' + close +
        '\n\n📝 ' + id1365URL(), '공지 문구를 복사했어요');
    });

    const segs = [['done', '낸 사람 ' + done], ['todo', '안 낸 사람 ' + Math.max(0, total - done)]];
    $('#idSeg').innerHTML = segs.map(([k, l]) =>
      '<button type="button" class="' + (F.idSeg === k ? 'on' : '') + '" data-idseg="' + k + '">' + l + '</button>').join('');
    $$('#idSeg [data-idseg]').forEach(b => b.addEventListener('click', () => {
      F.idSeg = b.dataset.idseg; renderId1365();
    }));

    const search = $('#idSearch');
    search.addEventListener('input', debounce(() => { F.q4 = search.value; paintIdList(); }, 150));

    $('#idAdd').onclick = () => pickMemberForId();
    $('#exportId').onclick = exportId1365;
    $('#copyMissing').onclick = () => {
      const list = missingMembers();
      if (!list.length) return toast('모두 냈어요!', 'ok');
      copy('🐾 1365 명부 아직 안 내신 분 (' + list.length + '명)\n' +
        list.map(m => m.name).join(', ') +
        '\n\n아래 폼에 생년월일 · 1365 아이디 · 휴대전화를 적어주세요.\n' + id1365URL(),
        '안 낸 사람 명단을 복사했어요');
    };

    paintIdList();
  }

  const idRowOf = memberId => S.ids.find(r => r.member_id === memberId);
  const missingMembers = () => S.members.filter(m => !idRowOf(m.id))
    .sort((a, b) => (b.role === 'admin') - (a.role === 'admin') || a.name.localeCompare(b.name, 'ko'));

  function paintIdList() {
    const q = String(F.q4 || '').trim();
    const box = $('#idList');
    if (!box) return;

    if (F.idSeg === 'todo') {
      let list = missingMembers();
      if (q) list = list.filter(m => (m.name + (m.student_id || '')).includes(q));
      box.innerHTML = list.length
        ? '<div class="list">' + list.map(m =>
          '<div class="item" data-idm="' + m.id + '" tabindex="0" role="button">' + avatar(m) +
          '<div class="grow"><div class="nm">' + esc(m.name) +
          (m.role === 'admin' ? '<span class="badge admin">운영진</span>' : '') + '</div>' +
          '<div class="meta">' + esc(m.student_id || '') + '학번</div>' +
          '<div class="sub"><span>아직 안 냈어요</span>' +
          (m.phone ? '<span>' + esc(m.phone) + '</span>' : '') + '</div></div>' +
          '<span class="arrow">' + ic('chevron') + '</span></div>').join('') + '</div>'
        : empty('check', q ? '조건에 맞는 사람이 없어요' : '모두 냈어요!');
      $$('#idList [data-idm]').forEach(el => {
        const go2 = () => idSheet(null, byId(S.members, el.dataset.idm));
        el.addEventListener('click', go2);
        el.addEventListener('keydown', e => { if (e.key === 'Enter') go2(); });
      });
      return;
    }

    let list = S.ids.slice().sort((a, b) => String(a.name).localeCompare(String(b.name), 'ko'));
    if (q) list = list.filter(r =>
      (String(r.name) + (r.student_id || '') + (r.portal_id || '') + (r.phone || '')).includes(q));

    box.innerHTML = list.length
      ? '<div class="list">' + list.map((r, i) => {
        const m = byId(S.members, r.member_id) || { name: r.name };
        const moved = m.phone && idDigits(m.phone) !== idDigits(r.phone);
        return '<div class="item" data-idr="' + r.id + '" tabindex="0" role="button">' + avatar(m) +
          '<div class="grow"><div class="nm">' + esc(r.name) +
          (moved ? '<span class="badge pending">번호 바뀜</span>' : '') + '</div>' +
          '<div class="meta">' + esc(r.student_id || '') + '학번 · ' + fmtDate(r.birth) + '</div>' +
          '<div class="sub"><span>' + esc(r.portal_id || '아이디 없음') + '</span>' +
          '<span>' + esc(r.phone || '') + '</span></div></div>' +
          '<span class="arrow">' + ic('chevron') + '</span></div>';
      }).join('') + '</div>'
      : empty('clipboard', q ? '조건에 맞는 사람이 없어요' : '아직 낸 사람이 없어요');

    $$('#idList [data-idr]').forEach(el => {
      const r = byId(S.ids, el.dataset.idr);
      const go2 = () => idSheet(r, byId(S.members, r.member_id));
      el.addEventListener('click', go2);
      el.addEventListener('keydown', e => { if (e.key === 'Enter') go2(); });
    });
  }

  /* 대신 적어줄 사람 고르기 */
  function pickMemberForId() {
    const list = missingMembers();
    const ov = sheet({
      title: '대신 적어주기',
      body:
        '<p class="mut sm" style="margin:0 0 12px">폼을 못 낸 사람 대신 운영진이 적어줄 수 있어요.</p>' +
        '<label class="field"><span class="lb">이름으로 찾기</span>' +
        '<input class="input" id="pmQ" placeholder="김발자"></label>' +
        '<div id="pmList" class="stack" style="max-height:46vh;overflow:auto"></div>'
    });
    const paint = () => {
      const q = ov.querySelector('#pmQ').value.trim();
      const rows = q ? list.filter(m => (m.name + (m.student_id || '')).includes(q)) : list.slice(0, 8);
      ov.querySelector('#pmList').innerHTML = rows.length
        ? '<div class="list">' + rows.map(m =>
          '<div class="item" data-pm="' + m.id + '" tabindex="0" role="button">' + avatar(m) +
          '<div class="grow"><div class="nm">' + esc(m.name) + '</div>' +
          '<div class="meta">' + esc(m.student_id || '') + '학번</div></div>' +
          '<span class="arrow">' + ic('chevron') + '</span></div>').join('') + '</div>' +
        (!q && list.length > 8 ? '<div class="sm mut center" style="margin-top:8px">이름을 적으면 더 찾을 수 있어요</div>' : '')
        : '<div class="card flat center sm mut" style="padding:18px;margin:0">' +
        (list.length ? '찾는 사람이 없어요' : '모두 냈어요!') + '</div>';
      ov.querySelectorAll('[data-pm]').forEach(el =>
        el.addEventListener('click', () => idSheet(null, byId(S.members, el.dataset.pm))));
    };
    ov.querySelector('#pmQ').addEventListener('input', paint);
    paint();
  }

  /* 한 사람 적기 · 고치기 */
  function idSheet(row, member) {
    if (!member && !row) return;
    const m = member || byId(S.members, row.member_id) || {};
    const r = row || {};
    const known = r.phone || m.phone || '';
    const moved = m.phone && r.phone && idDigits(m.phone) !== idDigits(r.phone);

    const ov = sheet({
      title: row ? esc(m.name || r.name) + ' 님 명부' : esc(m.name) + ' 님 대신 적기',
      body:
        '<div class="acct" style="margin:0 0 16px"><div class="row between">' +
        '<div><div class="sm mut">' + esc(m.student_id || r.student_id || '') + '학번</div>' +
        '<div style="font-weight:800;font-size:17px">' + esc(m.name || r.name) + '</div></div>' +
        (row ? '<span class="badge approved">등록됨</span>' : '<span class="badge pending">미등록</span>') +
        '</div>' +
        (row && r.updated_at ? '<div class="sm mut" style="margin-top:8px">마지막 수정 ' + fmtDateTime(r.updated_at) + '</div>' : '') +
        '</div>' +
        (moved ? '<div class="pill-note" style="margin-bottom:14px">명부에 적은 번호가 구성원 정보의 번호(' +
          esc(m.phone) + ')와 달라요. 아래에서 구성원 번호도 같이 바꿀 수 있어요.</div>' : '') +
        '<label class="field"><span class="lb">생년월일</span>' +
        '<input class="input" type="date" id="idBirth" value="' + esc(r.birth || '') + '"></label>' +
        '<label class="field"><span class="lb">1365 포털 아이디</span>' +
        '<input class="input" id="idPortal" autocapitalize="off" spellcheck="false" maxlength="40" value="' + esc(r.portal_id || '') + '"></label>' +
        '<label class="field"><span class="lb">휴대전화</span>' +
        '<input class="input" id="idPhone" inputmode="numeric" maxlength="20" value="' + esc(known) + '"></label>' +
        '<label class="field"><span class="lb">비고 (선택)</span>' +
        '<input class="input" id="idNote" maxlength="40" placeholder="명부 마지막 칸에 들어가요" value="' + esc(r.note || '') + '"></label>' +
        '<label class="check" id="idSync"><span class="box" aria-hidden="true"></span>' +
        '<input type="checkbox" hidden><span class="sm">구성원 정보의 연락처도 이 번호로 바꾸기</span></label>' +
        '',
      foot:
        '<button class="btn primary block" id="idSave">저장하기</button>' +
        (row ? '<button class="btn danger block" id="idDel" style="margin-top:10px">명부에서 빼기</button>' : '')
    });

    const phoneEl = ov.querySelector('#idPhone');
    phoneEl.addEventListener('input', () => { phoneEl.value = hyphenPhone(phoneEl.value); });

    const sync = ov.querySelector('#idSync');
    let syncOn = false;
    sync.addEventListener('click', e => {
      if (e.target.tagName !== 'INPUT') e.preventDefault();
      syncOn = !syncOn;
      sync.classList.toggle('on', syncOn);
      sync.querySelector('.box').innerHTML = syncOn ? ic('check') : '';
    });

    ov.querySelector('#idSave').onclick = async () => {
      const btn = ov.querySelector('#idSave');
      const birth = ov.querySelector('#idBirth').value;
      const portal = ov.querySelector('#idPortal').value.trim();
      const phone = hyphenPhone(phoneEl.value);
      const note = ov.querySelector('#idNote').value.trim();
      if (!birth) return toast('생년월일을 골라주세요', 'err');
      if (!portal) return toast('1365 아이디를 적어주세요', 'err');
      if (idDigits(phone).length < 10) return toast('연락처를 정확히 적어주세요', 'err');
      btn.disabled = true; btn.textContent = '저장 중…';
      try {
        const patch = {
          member_id: m.id || r.member_id, name: m.name || r.name,
          student_id: m.student_id || r.student_id || '',
          birth, portal_id: portal, phone, note,
          updated_at: new Date().toISOString()
        };
        if (row) await DB.id1365.update(row.id, patch);
        else await DB.id1365.create(patch);
        if (syncOn && m.id) await DB.members.update(m.id, { phone });
        closeSheet();
        await reload(false);
        renderId1365();
        toast('저장했어요', 'ok');
      } catch (e) {
        toast(e.message || '저장하지 못했어요', 'err');
        btn.disabled = false; btn.textContent = '저장하기';
      }
    };

    const del = ov.querySelector('#idDel');
    if (del) del.onclick = async () => {
      if (!await confirmSheet('명부에서 빼기',
        esc(m.name || r.name) + ' 님을 1365 명부에서 뺄까요? 다시 폼으로 낼 수 있어요.', '빼기', true)) return;
      try {
        await DB.id1365.remove(row.id);
        closeSheet();
        await reload(false);
        renderId1365();
        toast('명부에서 뺐어요', 'ok');
      } catch (e) { toast(e.message || '빼지 못했어요', 'err'); }
    };
  }

  /* 회원 명부(별지서식 9) 칸 순서 그대로 내보내기 */
  function exportId1365() {
    if (!S.ids.length) return toast('내보낼 명단이 없어요', 'err');
    const list = S.ids.slice().sort((a, b) => String(a.name).localeCompare(String(b.name), 'ko'));
    downloadCSV('발자국_1365회원명부_' + dkey(new Date()) + '.csv',
      ['연 번', '이 름', '생년월일', '1365포털 아이디', '휴대전화', '비고'],
      list.map((r, i) => [i + 1, r.name, fmtDate(r.birth).replace(/\./g, '-'), r.portal_id || '', r.phone || '', r.note || '']));
  }

  /* ============================================================
     보호소 적립금
       · 확정된 봉사의 참여 인원 × 1인당 적립금 만큼 그 보호소 앞으로 쌓인다
       · 금액은 따로 저장하지 않고 그때그때 계산한다 (명단을 고치면 같이 따라감)
       · 물품을 사서 전달하면 '전달 기록'을 남겨 잔액에서 뺀다
     ============================================================ */
  function creditEntries() {
    return S.events
      .filter(e => e.confirmed_at && Number(e.credit_per_person) > 0 && e.place)
      .map(e => {
        const people = S.att.filter(a => a.event_id === e.id).length;
        const per = Number(e.credit_per_person);
        const unit = e.credit_unit || 'won';
        return { ev: e, place: e.place, people, per, unit, amount: people * per };
      })
      .filter(r => r.people > 0)
      .sort((a, b) => String(b.ev.date).localeCompare(String(a.ev.date)));
  }

  function creditByPlace() {
    const map = new Map();
    /* 원과 사료를 한 숫자에 더하면 「66원」처럼 나온다 — 단위까지 묶는다 */
    const get = (place, unit) => {
      const k = place + ' ' + unit;
      if (!map.has(k)) map.set(k, { place, unit, saved: 0, paid: 0, rows: [], pays: [] });
      return map.get(k);
    };
    creditEntries().forEach(r => { const g = get(r.place, r.unit); g.saved += r.amount; g.rows.push(r); });
    S.pays.forEach(p => {
      const g = get(p.place, p.unit || 'won');
      g.paid += Number(p.amount) || 0; g.pays.push(p);
    });
    return Array.from(map.values())
      .map(g => Object.assign(g, { left: g.saved - g.paid }))
      .sort((a, b) => b.left - a.left || a.place.localeCompare(b.place, 'ko'));
  }

  /* 이 기능을 켜기 전에 확정해 둔 봉사 — 적립금이 안 잡혀 있다 */
  const creditMissing = () => S.events.filter(e =>
    e.confirmed_at && (e.credit_per_person == null || e.credit_per_person === '') &&
    creditOf(e.place) > 0 && S.att.some(a => a.event_id === e.id));

  function creditPanel() {
    const groups = creditByPlace();
    const sum = (u, k) => groups.filter(g => g.unit === u).reduce((t, g) => t + g[k], 0);
    const saved = sum('won', 'saved'), paid = sum('won', 'paid');
    const savedKg = sum('kg', 'saved'), paidKg = sum('kg', 'paid');
    const miss = creditMissing();

    return '<div class="section-title">' + ic('paw') + '<span>보호소 적립금</span></div>' +
      '<div class="card center" style="padding:20px 18px">' +
      '<div class="mut sm">아직 전달 안 한 적립금</div>' +
      '<div class="money" style="font-size:34px;color:var(--brand-deep);margin-top:2px">' + won(saved - paid) + '</div>' +
      '<div class="sm mut" style="margin-top:6px">쌓임 ' + won(saved) + ' · 전달 ' + won(paid) + '</div>' +
      (savedKg || paidKg
        ? '<div class="divider" style="margin:12px 0"></div>' +
          '<div class="mut sm">아직 전달 안 한 사료</div>' +
          '<div class="money" style="font-size:26px;color:var(--brand-deep);margin-top:2px">' +
          credit(savedKg - paidKg, 'kg') + '</div>' +
          '<div class="sm mut" style="margin-top:6px">쌓임 ' + credit(savedKg, 'kg') +
          ' · 전달 ' + credit(paidKg, 'kg') + '</div>'
        : '') +
      '<div class="sm mut" style="margin-top:10px;line-height:1.5">봉사를 확정하면 참여 인원만큼 자동으로 쌓여요</div>' +
      (miss.length
        ? '<div class="pill-note" style="margin-top:12px">이 기능을 켜기 전에 확정한 봉사가 ' +
          miss.length + '건 있어요. 지금 봉사지에 적힌 1인당 금액으로 적립할 수 있어요.</div>' +
          '<button class="btn soft block sm" id="creditFill" style="margin-top:8px">' +
          '지난 확정 봉사 ' + miss.length + '건에도 적립하기</button>'
        : '') +
      '</div>' +
      '<div class="card">' +
      '<h3>후원금 현황 공개 링크</h3>' +
      '<div class="sub">금액과 봉사에 다녀온 사람 이름이 보여요. 연락처·학번은 안 나와요.</div>' +
      '<div class="acct" style="margin-top:12px"><div class="sm" style="word-break:break-all">' + esc(fundURL()) + '</div>' +
      '<div class="row" style="gap:8px"><button class="btn soft sm grow" id="copyFund">링크 복사</button>' +
      '<button class="btn ghost sm grow" id="openFund">열어보기</button></div></div>' +
      '<button class="btn ghost block sm" id="copyFundNotice" style="margin-top:10px">공지 문구 통째로 복사</button>' +
      '</div>' +
      (groups.length
        ? '<div class="list">' + groups.map(g =>
          '<div class="item" data-credit="' + esc(g.place) + '" data-unit="' + esc(g.unit) + '" tabindex="0" role="button">' +
          '<span class="ic green" style="width:38px;height:38px;border-radius:13px;display:grid;place-items:center">' +
          ic('heart') + '</span>' +
          '<div class="grow"><div class="nm">' + esc(g.place) + '</div>' +
          '<div class="sub"><span>적립 ' + credit(g.saved, g.unit) + '</span><span>전달 ' + credit(g.paid, g.unit) + '</span></div></div>' +
          '<div style="text-align:right"><div class="money" style="color:var(--brand-deep)">' + credit(g.left, g.unit) + '</div>' +
          '<div class="mut sm">남음</div></div></div>').join('') + '</div>'
        : '<div class="card empty" style="padding:26px 20px">' +
          '<div style="display:flex;justify-content:center;color:var(--ink-3)">' + ic('paw') + '</div>' +
          '<div style="margin-top:8px">봉사를 확정하면 여기에 쌓여요</div>' +
          '<div class="sm" style="margin-top:4px">설정 → 봉사지에서 1인당 적립금을 먼저 정해주세요</div></div>');
  }

  function wireCredits() {
    const fill = $('#creditFill');
    if (fill) fill.onclick = async () => {
      const miss = creditMissing();
      if (!miss.length) return;
      const total = miss.reduce((t, e) =>
        t + creditOf(e.place) * S.att.filter(a => a.event_id === e.id).length, 0);
      if (!await confirmSheet('지난 봉사에도 적립할까요?',
        miss.length + '건에 지금 봉사지에 적힌 1인당 금액을 넣어요. 모두 합쳐 ' + won(total) + ' 이 쌓여요.',
        '적립하기')) return;
      try {
        for (const e of miss) await DB.events.update(e.id, { credit_per_person: creditOf(e.place), credit_unit: unitOf(e.place) });
        await reload();
        toast(won(total) + ' 적립했어요', 'ok');
      } catch (err) { toast(err.message || '적립하지 못했어요', 'err'); }
    };
    const cf = $('#copyFund');
    if (cf) cf.onclick = () => copy(fundURL(), '현황 링크를 복사했어요');
    const of2 = $('#openFund');
    if (of2) of2.onclick = () => window.open(fundURL(), '_blank');
    const cfn = $('#copyFundNotice');
    if (cfn) cfn.onclick = () => {
      const gs = creditByPlace();
      const saved = gs.reduce((t, g) => t + g.saved, 0);
      const paid = gs.reduce((t, g) => t + g.paid, 0);
      copy('🐾 발자국 후원금 현황' + '\n\n' +
        '지금까지 모인 후원금 ' + won(saved) + '\n' +
        '보호소에 전달 완료 ' + won(paid) + '\n\n' +
        '봉사에 참여한 인원수만큼 보호소 앞으로 적립하고 있어요.' + '\n' +
        '아래 링크에서 언제든 볼 수 있어요' + '\n' + fundURL(),
        '공지 문구를 복사했어요');
    };
    $$('#donatePanel [data-credit]').forEach(el => {
      const open = () => creditSheet(el.dataset.credit, el.dataset.unit);
      el.addEventListener('click', open);
      el.addEventListener('keydown', e => { if (e.key === 'Enter') open(); });
    });
  }

  function creditSheet(place, unit) {
    const g = creditByPlace().find(x => x.place === place && (!unit || x.unit === unit));
    if (!g) return;
    const ov = sheet({
      title: place + ' 적립금',
      body:
        '<div class="acct" style="margin:0 0 16px"><div class="row between" style="align-items:flex-end">' +
        '<div><div class="sm mut">아직 전달 안 한 금액</div>' +
        '<div class="money" style="font-size:24px;color:var(--brand-deep)">' + credit(g.left, g.unit) + '</div></div>' +
        '<div class="sm mut" style="text-align:right">적립 ' + credit(g.saved, g.unit) + '<br>전달 ' + credit(g.paid, g.unit) + '</div>' +
        '</div></div>' +

        '<div class="row between" style="margin-bottom:8px"><b class="sm">적립 내역 ' + g.rows.length + '건</b>' +
        '<span class="mut xs">인원 × 1인당</span></div>' +
        (g.rows.length
          ? '<div class="card flat" style="padding:4px 12px">' + g.rows.map(r =>
            '<div class="kv"><span class="k">' + fmtDate(r.ev.date) + '</span>' +
            '<span class="v">' + r.people + '명 × ' + credit(r.per, r.unit) + ' = ' + credit(r.amount, r.unit) + '</span></div>').join('') +
            '</div>'
          : '<div class="mut sm">아직 적립된 봉사가 없어요</div>') +

        '<div class="divider"></div>' +
        '<div class="row between" style="margin-bottom:8px"><b class="sm">전달 내역 ' + g.pays.length + '건</b></div>' +
        (g.pays.length
          ? '<div class="list">' + g.pays.map(p =>
            '<div class="item" data-pay="' + p.id + '" tabindex="0" role="button">' +
            '<div class="grow"><div class="nm">' + credit(p.amount, p.unit || g.unit) + '</div>' +
            '<div class="sub"><span>' + fmtDate(p.date) + '</span>' +
            (p.memo ? '<span>' + esc(p.memo) + '</span>' : '') +
            (p.has_photo ? '<span style="color:var(--brand-deep)">사진</span>' : '') + '</div></div>' +
            '<span class="arrow">' + ic('chevron') + '</span></div>').join('') + '</div>'
          : '<div class="mut sm">아직 전달한 기록이 없어요</div>') +

        '',
      foot:
        '<div class="row" style="gap:8px">' +
        '<button class="btn primary grow" data-newpay>전달 기록 추가</button>' +
        '<button class="btn ghost" data-expcredit>엑셀</button></div>'
    });

    ov.querySelector('[data-newpay]').onclick = () => payoutSheet(place, null);
    ov.querySelectorAll('[data-pay]').forEach(el =>
      el.addEventListener('click', () => payoutSheet(place, byId(S.pays, el.dataset.pay))));
    ov.querySelector('[data-expcredit]').onclick = () => {
      const rows = g.rows.map(r => [fmtDate(r.ev.date), '적립', r.ev.title, r.people + '명', num(r.per), r.amount])
        .concat(g.pays.map(p => [fmtDate(p.date), '전달', p.memo || '', '', '', -Number(p.amount || 0)]))
        .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
      let bal = 0;
      downloadCSV('발자국_적립금_' + place + '_' + dkey(new Date()) + '.csv',
        ['날짜', '구분', '내용', '인원', '1인당', '금액', '잔액'],
        rows.map(r => { bal += Number(r[5]) || 0; return r.concat([bal]); }));
      toast('적립금 내역을 내려받았어요', 'ok');
    };
  }

  function payoutSheet(place, row) {
    const isNew = !row;
    const g = creditByPlace().find(x => x.place === place) || { left: 0 };
    const r = row || { amount: g.left > 0 ? g.left : '', date: DB.today(), memo: '' };

    const ov = sheet({
      title: isNew ? place + ' 전달 기록' : '전달 기록 고치기',
      body:
        (isNew && g.left > 0
          ? '<div class="pill-note" style="margin-bottom:14px">남은 적립금 <b>' + won(g.left) + '</b> 만큼 미리 채워뒀어요. ' +
            '나눠서 전달했다면 금액을 고쳐주세요.</div>' : '') +
        '<label class="field"><span class="lb">전달한 금액</span>' +
        '<input class="input" id="pyAmt" inputmode="numeric" value="' + (r.amount ? num(r.amount) : '') +
        '" placeholder="0" style="font-family:var(--font-title);font-size:20px"></label>' +
        '<label class="field"><span class="lb">날짜</span>' +
        '<input class="input" type="date" id="pyDate" value="' + esc(String(r.date).slice(0, 10)) + '"></label>' +
        '<label class="field"><span class="lb">내용 (선택)</span>' +
        '<input class="input" id="pyMemo" maxlength="60" value="' + esc(r.memo || '') +
        '" placeholder="예: 사료 10kg · 배변패드"></label>' +
        '<div class="field"><span class="lb">전달 사진 <span class="mut" style="font-weight:400">(선택)</span></span>' +
        '<div class="dropzone" id="pyDrop" tabindex="0" role="button" aria-label="전달 사진 첨부">' +
        '<div id="pyIdle"' + (r.has_photo ? ' hidden' : '') + '><div class="big">' + ic('image') + '</div>' +
        '<div class="sm mut" style="margin-top:4px">물품 사진을 올리면 공개 현황 페이지에 같이 보여요</div></div>' +
        '<div id="pyDone"' + (r.has_photo ? '' : ' hidden') + '>' +
        '<img id="pyPrev" alt="전달 사진">' +
        '<div class="sm mut" style="margin-top:6px">다시 탭하면 바꿀 수 있어요</div></div></div>' +
        '<input type="file" id="pyFile" accept="image/*" hidden>' +
        '<button type="button" class="btn ghost sm block" id="pyClear" style="margin-top:8px"' +
        (r.has_photo ? '' : ' hidden') + '>사진 지우기</button></div>' +
        (isNew
          ? '<label class="check on" id="pyFin"><span class="box">' + ic('check') + '</span>' +
            '<input type="checkbox" hidden checked><span class="sm">동아리 재정에도 지출로 기록하기</span></label>' +
            '<div class="sp"></div>'
          : '') +
        '',
      foot:
        (isNew ? '<button class="btn primary block" data-save>기록하기</button>'
          : '<div class="row" style="gap:8px"><button class="btn danger" data-del>' + ic('trash') + '</button>' +
            '<button class="btn primary grow" data-save>저장하기</button></div>')
    });

    /* 사진 — 올린 그대로 두면 용량이 커서 1280px 로 줄여 넣는다 */
    let photo = '';
    let photoLoaded = !r.has_photo;
    if (r.has_photo) {
      DB.getReceipt('shelter_payouts', row.id, 'photo').then(src => {
        photo = src || ''; photoLoaded = true;
        const img = ov.querySelector('#pyPrev'); if (img) img.src = photo;
      }).catch(() => { photoLoaded = true; });
    }
    const pdrop = ov.querySelector('#pyDrop');
    const pfile = ov.querySelector('#pyFile');
    const pclr = ov.querySelector('#pyClear');
    pdrop.addEventListener('click', () => pfile.click());
    pdrop.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pfile.click(); }
    });
    pfile.addEventListener('change', async () => {
      const x = pfile.files[0]; if (!x) return;
      try {
        photo = await UI.resizeImage(x, 1280, .72);
        photoLoaded = true;
        ov.querySelector('#pyPrev').src = photo;
        ov.querySelector('#pyIdle').hidden = true;
        ov.querySelector('#pyDone').hidden = false;
        pclr.hidden = false;
      } catch (e) { toast(e.message || '사진을 처리하지 못했어요', 'err'); }
    });
    pclr.addEventListener('click', e => {
      e.stopPropagation(); photo = ''; photoLoaded = true; pfile.value = '';
      ov.querySelector('#pyIdle').hidden = false;
      ov.querySelector('#pyDone').hidden = true;
      pclr.hidden = true;
    });

    const amt = ov.querySelector('#pyAmt');
    amt.addEventListener('input', () => {
      const v = String(amt.value).replace(/[^\d]/g, '');
      amt.value = v ? num(v) : '';
    });

    const fin = ov.querySelector('#pyFin');
    let finOn = true;
    if (fin) fin.addEventListener('click', e => {
      if (e.target.tagName !== 'INPUT') e.preventDefault();
      finOn = !finOn;
      fin.classList.toggle('on', finOn);
      fin.querySelector('.box').innerHTML = finOn ? ic('check') : '';
    });

    ov.querySelector('[data-save]').onclick = async () => {
      const amount = Number(String(amt.value).replace(/[^\d]/g, '')) || 0;
      if (amount <= 0) return toast('금액을 적어주세요', 'err');
      const date = ov.querySelector('#pyDate').value || DB.today();
      const memo = ov.querySelector('#pyMemo').value.trim();
      closeSheet();
      try {
        const patch = { place, amount, date, memo };
        if (photoLoaded) patch.photo = photo || null;
        if (isNew) {
          await DB.payouts.create(patch);
          if (finOn) {
            await DB.finance.create({
              date, kind: 'expense',
              category: place + ' 적립금 전달' + (memo ? ' · ' + memo : ''),
              amount, memo: '', member_id: null
            });
          }
        } else {
          delete patch.place;
          await DB.payouts.update(row.id, patch);
        }
        await reload();
        toast(isNew ? '전달 기록을 남겼어요' : '저장했어요', 'ok');
      } catch (e) { toast(e.message || '저장하지 못했어요', 'err'); }
    };

    const del = ov.querySelector('[data-del]');
    if (del) del.onclick = async () => {
      closeSheet();
      if (!await confirmSheet('전달 기록을 지울까요?',
        '적립금 잔액이 다시 늘어나요. 재정에 적은 지출은 따로 지워주세요.', '삭제', true)) return;
      try { await DB.payouts.remove(row.id); await reload(); toast('지웠어요'); }
      catch (e) { toast(e.message || '지우지 못했어요', 'err'); }
    };
  }

  function renderDonate() {
    const open = S.camps.filter(c => c.status !== 'closed');
    const closed = S.camps.filter(c => c.status === 'closed');

    $('#donatePanel').innerHTML =
      creditPanel() +
      '<div class="section-title">' + ic('heart') + '<span>브랜드 후원</span></div>' +
      (S.camps.length ? '' : emptyDonate()) +
      open.map(campCard).join('') +
      (closed.length ? '<div class="section-title">' + ic('clock') + '<span>지난 후원</span></div>' +
        closed.map(campCard).join('') : '') +
      '<button class="btn soft block" id="newCamp" style="margin-top:6px">' + ic('plus') + '<span>후원 만들기</span></button>';

    wireCredits();
    $('#newCamp').onclick = () => campSheet(null);
    $$('#donatePanel [data-camp]').forEach(el => el.addEventListener('click', e => {
      if (e.target.closest('[data-add]') || e.target.closest('[data-detail]')) return;
      detailSheet(byId(S.camps, el.dataset.camp));
    }));
    $$('#donatePanel [data-add]').forEach(el => el.addEventListener('click', e => {
      e.stopPropagation(); donSheet(el.dataset.add, null);
    }));
    $$('#donatePanel [data-detail]').forEach(el => el.addEventListener('click', e => {
      e.stopPropagation(); detailSheet(byId(S.camps, el.dataset.detail));
    }));
  }

  const emptyDonate = () =>
    '<div class="card empty" style="padding:30px 20px">' +
    '<div style="display:flex;justify-content:center">' +
    '<span style="width:54px;height:54px;border-radius:19px;background:var(--pink-soft);color:var(--pink);display:grid;place-items:center">' +
    ic('heart') + '</span></div>' +
    '<div style="margin-top:12px;font-family:var(--font-title);font-size:17px;color:var(--ink)">아직 진행 중인 후원이 없어요</div>' +
    '<div class="sm" style="margin-top:6px">브랜드 협업 후원을 만들고 입금 내역을 모아보세요</div></div>';

  function campCard(c) {
    const got = raised(c.id), goal = Number(c.goal) || 0;
    const pct = goal ? Math.min(100, Math.round(got / goal * 100)) : 0;
    const dd = dday(c);
    const done = goal && got >= goal;
    return '<div class="card" data-camp="' + c.id + '" style="cursor:pointer">' +
      '<div class="row between" style="align-items:flex-start;gap:10px">' +
      '<div class="grow"><div class="row" style="gap:6px;margin-bottom:5px">' +
      (c.partner ? '<span class="badge member">' + esc(c.partner) + '</span>' : '') +
      '<span class="badge ' + dd.cls + '">' + dd.txt + '</span></div>' +
      '<h3>' + esc(c.title) + '</h3>' +
      (c.starts_on || c.ends_on ? '<div class="sub">' + fmtDate(c.starts_on) + ' ~ ' + fmtDate(c.ends_on) + '</div>' : '') +
      '</div><span class="arrow">' + ic('chevron') + '</span></div>' +
      '<div class="sp"></div>' +
      '<div class="row between" style="align-items:baseline">' +
      '<div class="money" style="font-size:24px;color:var(--brand-deep)">' + num(got) + '원</div>' +
      (goal ? '<div class="mut sm">목표 ' + num(goal) + '원</div>' : '') + '</div>' +
      (goal ? '<div class="bar" style="margin:9px 0 7px"><i style="width:' + pct + '%' +
        (done ? ';background:var(--gold)' : '') + '"></i></div>' +
        '<div class="row between sm"><span style="color:' + (done ? 'var(--gold)' : 'var(--brand-deep)') + ';font-weight:700">' +
        (done ? '목표 달성! (+' + num(got - goal) + '원)' : pct + '% 달성') + '</span>' +
        '<span class="mut">' + donorCount(c.id) + '명 참여</span></div>' +
        (done ? '' : '<div class="sm mut" style="margin-top:4px">목표까지 <b style="color:var(--ink)">' +
          num(goal - got) + '원</b> 남았어요</div>')
        : '<div class="mut sm">' + donorCount(c.id) + '명 참여</div>') +
      '<div class="sp"></div>' +
      '<div class="row" style="gap:8px">' +
      '<button class="btn soft grow sm" data-add="' + c.id + '" type="button">' + ic('plus') + '<span>입금 내역 추가</span></button>' +
      '<button class="btn ghost grow sm" data-detail="' + c.id + '" type="button">' + ic('clipboard') + '<span>세부내역</span></button>' +
      '</div></div>';
  }

  /* 세부내역 — 입금 히스토리 */
  function detailSheet(c) {
    if (!c) return;
    const list = S.dons.filter(d => d.campaign_id === c.id)
      .sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.created_at).localeCompare(String(a.created_at)));
    const dd = dday(c);

    const body =
      '<div class="row" style="gap:6px;margin:-6px 0 12px">' +
      (c.partner ? '<span class="badge member">' + esc(c.partner) + '</span>' : '') +
      '<span class="badge ' + dd.cls + '">' + dd.txt + '</span>' +
      (c.starts_on || c.ends_on ? '<span class="mut sm">' + fmtDate(c.starts_on) + ' ~ ' + fmtDate(c.ends_on) + '</span>' : '') +
      '</div>' +
      (c.note ? '<div class="pill-note" style="margin-bottom:12px">' + esc(c.note) + '</div>' : '') +
      donationList(c, list) +
      '<div class="divider"></div>' +
      '<button class="btn ghost block" data-edit>' + ic('settings') + '<span>후원 정보 수정</span></button>';

    const ov = sheet({ title: c.title, body, noFocus: true });
    ov.querySelector('[data-addd]').onclick = () => { closeSheet(); donSheet(c.id, null); };
    ov.querySelectorAll('[data-don]').forEach(el => el.addEventListener('click', () => {
      closeSheet(); donSheet(c.id, byId(S.dons, el.dataset.don));
    }));
    const ex = ov.querySelector('[data-export]');
    if (ex) ex.onclick = () => {
      downloadCSV('발자국_후원_' + dkey(new Date()) + '.csv',
        ['날짜', '후원자', '구분', '금액'],
        list.slice().sort((a, b) => String(a.date).localeCompare(String(b.date)))
          .map(d => [d.date, donorLabel(d), d.member_id ? '구성원' : '외부', d.amount])
          .concat([['합계', '', '', raised(c.id)]]));
      toast('엑셀 파일을 내려받았어요', 'ok');
    };
    ov.querySelector('[data-edit]').onclick = () => { closeSheet(); campSheet(c); };
  }

  /* 후원 만들기 / 정보 수정 */
  function campSheet(c, detail) {
    const isNew = !c;
    c = c || { title: '', partner: '', goal: '', starts_on: DB.today(), ends_on: '', note: '', status: 'open' };
    const list = isNew ? [] : S.dons.filter(d => d.campaign_id === c.id)
      .sort((a, b) => String(b.date).localeCompare(String(a.date)));

    const form =
      '<label class="field"><span class="lb">후원 이름</span>' +
      '<input class="input" id="cTitle" value="' + esc(c.title) + '" placeholder="펫발란스 X 발자국 사료 후원"></label>' +
      '<div class="grid2">' +
      '<label class="field"><span class="lb">협업 브랜드 (선택)</span>' +
      '<input class="input" id="cPartner" value="' + esc(c.partner || '') + '" placeholder="펫발란스"></label>' +
      '<label class="field"><span class="lb">목표 금액</span>' +
      '<input class="input" id="cGoal" inputmode="numeric" value="' + (c.goal ? num(c.goal) : '') + '" placeholder="1,000,000"></label></div>' +
      '<div class="grid2">' +
      '<label class="field"><span class="lb">시작일</span>' +
      '<input class="input" type="date" id="cStart" value="' + esc(c.starts_on || '') + '"></label>' +
      '<label class="field"><span class="lb">종료일</span>' +
      '<input class="input" type="date" id="cEnd" value="' + esc(c.ends_on || '') + '"></label></div>' +
      '<label class="field"><span class="lb">설명 (선택)</span>' +
      '<textarea class="input" id="cNote" style="min-height:70px" placeholder="모인 금액을 어디에 쓰는지 적어두면 좋아요">' + esc(c.note || '') + '</textarea></label>';

    const body = (detail ? donationList(c, list) + '<div class="divider"></div>' : '') + form +
      '<div class="divider"></div>' +
      (isNew ? '<button class="btn primary block" data-save>후원 만들기</button>'
        : '<div class="row" style="gap:8px"><button class="btn danger" data-del>' + ic('trash') + '</button>' +
        '<button class="btn ghost grow" data-toggle>' + (c.status === 'closed' ? '다시 열기' : '후원 종료') + '</button>' +
        '<button class="btn primary grow" data-save>저장</button></div>');

    const ov = sheet({ title: isNew ? '후원 만들기' : c.title, body, noFocus: !isNew });
    const goal = ov.querySelector('#cGoal');
    goal.addEventListener('input', () => {
      const n = goal.value.replace(/[^0-9]/g, '');
      goal.value = n ? Number(n).toLocaleString('ko-KR') : '';
    });
    const addBtn = ov.querySelector('[data-addd]');
    if (addBtn) addBtn.onclick = () => { closeSheet(); donSheet(c.id, null); };
    ov.querySelectorAll('[data-don]').forEach(el => el.addEventListener('click', () => {
      closeSheet(); donSheet(c.id, byId(S.dons, el.dataset.don));
    }));
    const ex = ov.querySelector('[data-export]');
    if (ex) ex.onclick = () => {
      downloadCSV('발자국_후원_' + dkey(new Date()) + '.csv',
        ['날짜', '후원자', '구분', '금액'],
        list.slice().sort((a, b) => String(a.date).localeCompare(String(b.date)))
          .map(d => [d.date, donorLabel(d), d.member_id ? '구성원' : '외부', d.amount])
          .concat([['합계', '', '', raised(c.id)]]));
      toast('엑셀 파일을 내려받았어요', 'ok');
    };

    ov.querySelector('[data-save]').onclick = async () => {
      const patch = {
        title: ov.querySelector('#cTitle').value.trim() || '후원',
        partner: ov.querySelector('#cPartner').value.trim(),
        goal: Number(String(ov.querySelector('#cGoal').value).replace(/[^0-9]/g, '')) || null,
        starts_on: ov.querySelector('#cStart').value || null,
        ends_on: ov.querySelector('#cEnd').value || null,
        note: ov.querySelector('#cNote').value.trim()
      };
      closeSheet();
      try {
        if (isNew) await DB.campaigns.create(Object.assign({ status: 'open' }, patch));
        else await DB.campaigns.update(c.id, patch);
        await reload(); toast('저장했어요', 'ok');
      } catch (e) { toast(e.message || '저장하지 못했어요', 'err'); }
    };
    const tg = ov.querySelector('[data-toggle]');
    if (tg) tg.onclick = async () => {
      closeSheet();
      await DB.campaigns.update(c.id, { status: c.status === 'closed' ? 'open' : 'closed' });
      await reload(); toast(c.status === 'closed' ? '다시 열었어요' : '후원을 종료했어요');
    };
    const del = ov.querySelector('[data-del]');
    if (del) del.onclick = async () => {
      closeSheet();
      if (!await confirmSheet('이 후원을 지울까요?', '입금 내역 ' + list.length + '건도 함께 사라져요.', '삭제', true)) return;
      await DB.campaigns.remove(c.id); await reload(); toast('삭제했어요');
    };
  }

  function donationList(c, list) {
    const got = raised(c.id), goal = Number(c.goal) || 0;
    const pct = goal ? Math.min(100, Math.round(got / goal * 100)) : 0;
    return '<div class="card flat" style="margin-bottom:14px">' +
      '<div class="row between" style="align-items:baseline">' +
      '<div class="money" style="font-size:23px;color:var(--brand-deep)">' + num(got) + '원</div>' +
      (goal ? '<div class="mut sm">목표 ' + num(goal) + '원</div>' : '') + '</div>' +
      (goal ? '<div class="bar" style="margin:8px 0 7px"><i style="width:' + pct + '%"></i></div>' +
        '<div class="row between sm"><b style="color:' + (got >= goal ? 'var(--gold)' : 'var(--brand-deep)') + '">' +
        pct + '% 달성</b><span class="mut">' +
        (got >= goal ? '목표보다 ' + num(got - goal) + '원 더!' : '목표까지 ' + num(goal - got) + '원') +
        '</span></div>' : '') +
      '</div>' +
      '<div class="row between" style="margin-bottom:8px">' +
      '<b class="sm">입금 내역 ' + list.length + '건</b>' +
      (list.length ? '<span class="sm" data-export style="cursor:pointer;color:var(--brand-deep);font-weight:700">엑셀 저장</span>' : '') +
      '</div>' +
      (list.length ? '<div class="list" style="box-shadow:none;border:1px solid var(--line-2)">' + list.map(d => {
        const m = d.member_id ? byId(S.members, d.member_id) : null;
        return '<div class="item" data-don="' + d.id + '">' + avatar(m || { name: donorLabel(d) }, 'sm') +
          '<div class="grow"><div class="nm">' + esc(donorLabel(d)) +
          (m ? '' : '<span class="badge">외부</span>') + '</div>' +
          '<div class="sub"><span>' + fmtDate(d.date) + '</span></div></div>' +
          '<div class="money" style="color:var(--brand-deep)">' + num(d.amount) + '</div></div>';
      }).join('') + '</div>' : '<div class="mut sm" style="padding:4px 2px 10px">아직 입금 내역이 없어요</div>') +
      '<button class="btn soft block sm" data-addd style="margin-top:10px">' + ic('plus') + '<span>입금 내역 추가</span></button>';
  }

  /* 입금 내역 추가 / 수정 */
  function donSheet(campaignId, d) {
    const isNew = !d;
    d = d || { member_id: null, donor_name: '', amount: '', date: dkey(new Date()) };
    let kind = isNew ? 'member' : (d.member_id ? 'member' : 'outside');
    let picked = d.member_id || null;

    const body =
      '<div class="seg" style="margin-bottom:14px" id="dSeg">' +
      '<button type="button" data-k="member" class="' + (kind === 'member' ? 'on' : '') + '">구성원</button>' +
      '<button type="button" data-k="outside" class="' + (kind === 'outside' ? 'on' : '') + '">외부 후원자</button></div>' +
      '<div id="dWho"></div>' +
      '<label class="field"><span class="lb">금액</span>' +
      '<input class="input" id="dAmt" inputmode="numeric" value="' + (d.amount ? num(d.amount) : '') + '" placeholder="0" style="font-family:var(--font-title);font-size:20px"></label>' +
      '<label class="field"><span class="lb">입금일</span>' +
      '<input class="input" type="date" id="dDate" value="' + esc(String(d.date).slice(0, 10)) + '"></label>' +
      '<div class="divider"></div>' +
      (isNew ? '<button class="btn primary block" data-save>추가하기</button>'
        : '<div class="row" style="gap:8px"><button class="btn danger" data-del>' + ic('trash') + '</button>' +
        '<button class="btn primary grow" data-save>저장</button></div>');

    const ov = sheet({ title: isNew ? '입금 내역 추가' : '입금 내역', body, noFocus: true });

    function drawPick() {
      const q = (ov.querySelector('#dSearch').value || '').trim();
      const sel = picked ? S.members.filter(m => m.id === picked) : [];
      const res = q ? S.members.filter(m => m.name.includes(q) && m.id !== picked).slice(0, 8) : [];
      const row = (m, on) =>
        '<div class="check' + (on ? ' on' : '') + '" data-m="' + m.id + '">' +
        '<span class="box">' + (on ? ic('check') : ic('plus')) + '</span>' + avatar(m, 'sm') +
        '<div class="grow"><b class="sm">' + esc(m.name) + '</b>' +
        '<div class="mut xs">' + esc(m.student_id || '') + '학번</div></div></div>';
      ov.querySelector('#dPick').innerHTML =
        sel.map(m => row(m, true)).join('') +
        res.map(m => row(m, false)).join('') +
        (!sel.length && !q ? '<div class="mut sm center" style="padding:12px">이름을 검색해서 골라주세요</div>' : '') +
        (q && !res.length ? '<div class="mut sm center" style="padding:10px">찾는 구성원이 없어요</div>' : '');
      ov.querySelectorAll('#dPick [data-m]').forEach(el => el.addEventListener('click', () => {
        picked = el.dataset.m === picked ? null : el.dataset.m;
        if (picked) ov.querySelector('#dSearch').value = '';
        drawPick();
      }));
    }
    function drawWho() {
      const box = ov.querySelector('#dWho');
      if (kind === 'outside') {
        box.innerHTML = '<label class="field"><span class="lb">후원자 이름</span>' +
          '<input class="input" id="dName" value="' + esc(d.donor_name || '') + '" placeholder="예: 김보호 (졸업생)"></label>';
      } else {
        box.innerHTML = '<div class="field"><span class="lb">후원한 구성원</span>' +
          '<div class="search" style="margin-bottom:8px">' + ic('search') +
          '<input id="dSearch" placeholder="이름으로 찾기"></div>' +
          '<div class="picker" id="dPick"></div></div>';
        drawPick();
        ov.querySelector('#dSearch').addEventListener('input', drawPick);
      }
    }
    drawWho();
    ov.querySelectorAll('#dSeg [data-k]').forEach(b => b.addEventListener('click', () => {
      kind = b.dataset.k;
      ov.querySelectorAll('#dSeg button').forEach(x => x.classList.toggle('on', x.dataset.k === kind));
      drawWho();
    }));
    const amt = ov.querySelector('#dAmt');
    amt.addEventListener('input', () => {
      const n = amt.value.replace(/[^0-9]/g, '');
      amt.value = n ? Number(n).toLocaleString('ko-KR') : '';
    });
    setTimeout(() => { if (kind === 'outside') { const n = ov.querySelector('#dName'); if (n) n.focus(); } }, 80);

    ov.querySelector('[data-save]').onclick = async () => {
      const amount = Number(String(amt.value).replace(/[^0-9]/g, '')) || 0;
      if (!amount) return toast('금액을 입력해주세요', 'err');
      const nameEl = ov.querySelector('#dName');
      const name = kind === 'outside' ? ((nameEl && nameEl.value) || '').trim() : '';
      if (kind === 'outside' && !name) return toast('후원자 이름을 입력해주세요', 'err');
      if (kind === 'member' && !picked) return toast('후원한 구성원을 골라주세요', 'err');
      const patch = {
        campaign_id: campaignId,
        member_id: kind === 'member' ? picked : null,
        donor_name: kind === 'outside' ? name : null,
        amount, date: ov.querySelector('#dDate').value || dkey(new Date())
      };
      closeSheet();
      try {
        if (isNew) await DB.donations.create(patch); else await DB.donations.update(d.id, patch);
        await reload(); toast('저장했어요', 'ok');
      } catch (e) { toast(e.message || '저장하지 못했어요', 'err'); }
    };
    const del = ov.querySelector('[data-del]');
    if (del) del.onclick = async () => {
      closeSheet();
      if (!await confirmSheet('이 입금 내역을 지울까요?', '', '삭제', true)) return;
      await DB.donations.remove(d.id); await reload(); toast('삭제했어요');
    };
  }

  /* ============================================================
     7. 설정
     ============================================================ */
  /* ── 안 이어진 로그인을 구성원에게 이어 주기
     운영진이 대신 「본인 확인」을 해 줄 수는 없다 — 그건 그 사람의
     카카오 계정이라야 한다. 대신 그 사람이 **이미 한 번 들어와서 생긴**
     계정을 명부에 이어 준다.
     ★ 아직 아무와도 안 이어진 구성원에게만 (남의 계정을 빼앗지 않게) */
  function linkLoginSheet(u) {
    const free = (S.members || [])
      .filter(m => m.status !== 'left' && !m.auth_user_id)
      .sort((a, b) => String(a.name).localeCompare(String(b.name), 'ko'));

    const ov = sheet({
      title: '이 로그인을 누구와 이을까요?',
      body:
        '<div class="card flat" style="padding:11px 13px;margin-bottom:12px">' +
        '<div class="kv"><span class="k">카카오 닉네임</span>' +
        '<span class="v">' + esc(u.nick || '(닉네임 없음)') + '</span></div>' +
        '<div class="kv"><span class="k">처음 들어온 날</span>' +
        '<span class="v">' + fmtDateTime(u.at) + '</span></div></div>' +
        '<p class="mut xs" style="margin:0 0 12px;line-height:1.65">' +
        '아직 아무 계정과도 안 이어진 구성원만 보여요.<br>' +
        '이으면 그 사람은 바로 커뮤니티에 들어올 수 있어요.</p>' +
        (free.length
          ? '<label class="field"><span class="lb">구성원</span>' +
            '<select class="input" id="llWho">' +
            '<option value="">고르세요</option>' +
            free.map(m => '<option value="' + esc(m.id) + '">' + esc(m.name) +
              (m.student_id ? '' : '') + '</option>').join('') +
            '</select></label>'
          : '<div class="mut sm">이을 수 있는 구성원이 없어요 — 모두 이미 이어져 있어요</div>'),
      foot: free.length
        ? '<button class="btn primary lg block" type="button" id="llGo">잇기</button>'
        : ''
    });

    const go = ov.querySelector('#llGo');
    if (!go) return;
    go.onclick = async () => {
      const id = ov.querySelector('#llWho').value;
      if (!id) return toast('구성원을 골라주세요', 'err');
      const who = free.filter(m => m.id === id)[0] || {};
      if (!await confirmSheet(
        '「' + (u.nick || '이 로그인') + '」 을 ' + who.name + '님과 이을까요?',
        '이으면 그 카카오 계정으로 들어올 때 ' + who.name + '님으로 보여요. ' +
        '잘못 이으면 구성원 상세에서 「카카오 연결 풀기」로 되돌릴 수 있어요.',
        '잇기')) return;
      go.disabled = true; go.textContent = '잇는 중…';
      try {
        const r = await DB.linkLogin(id, u.uid);
        if (!r || !r.ok) {
          throw new Error(({
            already: '그 구성원은 이미 다른 계정과 이어져 있어요',
            taken: '그 로그인은 그 사이에 다른 구성원과 이어졌어요',
            nologin: '이미 지워진 로그인이에요',
            nomember: '명부에서 찾지 못했어요'
          })[(r && r.why) || ''] || '잇지 못했어요');
        }
        closeSheet();
        toast(who.name + '님과 이었어요', 'ok');
        S.unlinked = null;
        await load();
      } catch (e) {
        toast(e.message || '잇지 못했어요', 'err');
        go.disabled = false; go.textContent = '잇기';
      }
    };
  }

  /* ---------- 사용 현황 · 저장 공간 · 백업 ----------
     무료 플랜 한도에 가까워지면 미리 알아야 한다.
     개인별로 누가 무엇을 봤는지는 세지 않는다 — 숫자만 본다. */

  /* Supabase 무료 플랜 (2026-10 기준) */
  const FREE = { db: 500 * 1024 * 1024, storage: 1024 * 1024 * 1024 };

  const mb = b => {
    const n = Number(b) || 0;
    if (n >= 1024 * 1024 * 1024) return (n / 1024 / 1024 / 1024).toFixed(1) + 'GB';
    if (n >= 1024 * 1024) return Math.round(n / 1024 / 1024) + 'MB';
    return Math.round(n / 1024) + 'KB';
  };

  /* 몇 분·몇 시간 전인지 */
  function agoText(iso) {
    const t = Date.parse(iso || '');
    if (!t) return '';
    const m = Math.round((Date.now() - t) / 60000);
    if (m < 1) return '방금';
    if (m < 60) return m + '분 전';
    const h = Math.round(m / 60);
    if (h < 24) return h + '시간 전';
    return Math.round(h / 24) + '일 전';
  }

  /* 「전날 알림이 쌓였어야 하는 봉사」 를 고른다.
     ------------------------------------------------------------
     push_tick 은 **봉사 전날 저녁 8시가 지나야** 줄을 넣는다.
     그리고 **신청한 사람이 있어야** 넣는다 (attendance 와 이어 본다).
     그러니 그 두 가지를 만족하는 봉사만 검사한다 — 아니면 거짓 경고가 된다.
     (폰 시계가 한국 시간이라고 보고 센다) */
  function remindTargets() {
    const now = new Date();
    const 쌓였어야 = dateStr => {
      const d = new Date(dateStr + 'T00:00:00');
      if (isNaN(d)) return false;
      d.setDate(d.getDate() - 1);
      d.setHours(20, 0, 0, 0);           /* 전날 저녁 8시 */
      return now >= d;
    };
    const 너무옛날 = dateStr => {
      const d = new Date(dateStr + 'T00:00:00');
      return isNaN(d) || (now - d) > 30 * 86400000;
    };
    const 신청자 = {};
    (S.att || []).forEach(a => { if (a.event_id) 신청자[a.event_id] = true; });
    return (S.events || [])
      .filter(e => e.date && 신청자[e.id] && 쌓였어야(e.date) && !너무옛날(e.date))
      .sort((a, b) => String(b.date).localeCompare(String(a.date)))
      .slice(0, 3);
  }

  async function remindState() {
    const list = remindTargets();
    if (!list.length) return { 없음: true };
    const got = (DB.pushRemindCheck ? await DB.pushRemindCheck(list.map(e => e.id)) : {}) || {};
    return { list, got };
  }

  /* 알림이 나가고 있나 — 안 나가면 바로 눈에 띄게.
     push_tick 이 터져서 봉사 알림이 몇 주 동안 안 나갔는데
     화면에 표시가 없어 아무도 몰랐던 일을 다시 겪지 않으려고 둔다. */
  /* 봉사 전날 알림 줄 — 쌓였나 안 쌓였나 */
  function remindLine(rem) {
    if (!rem) return '';
    if (rem.없음) {
      return '<div class="kv"><span class="k">봉사 전날 알림</span>' +
        '<span class="v mut">볼 봉사가 없어요</span></div>';
    }
    const 빠진 = rem.list.filter(e => rem.got[e.id] === false);
    const 못봄 = rem.list.filter(e => rem.got[e.id] == null);
    if (빠진.length) {
      return '<div class="kv"><span class="k">봉사 전날 알림</span>' +
        '<span class="v">' + num(빠진.length) + '개 안 쌓였어요</span></div>' +
        '<p class="pill-note warn" style="margin-top:10px;line-height:1.65">' +
        '<b>' + esc(빠진.map(e => fmtDate(e.date) + ' ' + (e.place || e.title || '')).join(', ')) +
        ' — 전날 알림이 한 건도 안 쌓였어요.</b><br>' +
        '쌓는 일(push_tick)이 터지고 있을 수 있어요. ' +
        'Supabase 에서 cron.job_run_details 를 봐 주세요.</p>';
    }
    if (못봄.length === rem.list.length) {
      return '<div class="kv"><span class="k">봉사 전날 알림</span>' +
        '<span class="v mut">알 수 없어요</span></div>';
    }
    const 최근 = rem.list[0];
    return '<div class="kv"><span class="k">봉사 전날 알림</span><span class="v">' +
      esc(fmtDate(최근.date)) + ' 봉사까지 잘 쌓였어요</span></div>';
  }

  function pushBlock(ph, rem) {
    const head = '<div class="divider"></div>' +
      '<div class="lb" style="margin-bottom:8px">알림</div>';

    if (!ph) {
      return head + '<div class="kv"><span class="k">상태</span>' +
        '<span class="v mut">알 수 없어요</span></div>' +
        '<p class="mut xs" style="margin-top:6px">' +
        '알림 기록을 읽지 못했어요. 로그인이 풀렸는지 확인해 주세요.</p>';
    }
    if (ph.demo) {
      return head + '<div class="kv"><span class="k">상태</span>' +
        '<span class="v mut">체험 모드 — 실제로는 안 보내요</span></div>';
    }

    const wait = Number(ph.waiting) || 0;
    const old = ph.oldest_at ? Date.parse(ph.oldest_at) : 0;
    /* 1분마다 보내므로, 안 보낸 게 30분 넘게 묵어 있으면 막힌 것이다 */
    const stuckMin = old ? Math.round((Date.now() - old) / 60000) : 0;
    const stuck = wait > 0 && stuckMin >= 30;

    return head +
      '<div class="kv"><span class="k">마지막으로 보낸 때</span><span class="v">' +
      (ph.last_sent_at ? esc(agoText(ph.last_sent_at)) : '없어요') + '</span></div>' +
      '<div class="kv"><span class="k">하루 동안 보냄</span><span class="v">' +
      num(ph.sent_day) + (ph.sent_day_capped ? '건 넘음' : '건') + '</span></div>' +
      '<div class="kv"><span class="k">아직 안 보냄</span><span class="v">' +
      num(wait) + (ph.waiting_capped ? '건 넘음' : '건') +
      (wait && stuckMin ? ' · 가장 오래된 것 ' + esc(agoText(ph.oldest_at)) : '') +
      '</span></div>' +
      (stuck
        ? '<p class="pill-note warn" style="margin-top:10px;line-height:1.65">' +
          '<b>알림이 ' + stuckMin + '분째 안 나가고 있어요.</b><br>' +
          '보내는 일(baljaguk_send)이 멈췄거나 알림 키가 바뀐 걸 수 있어요. ' +
          'Supabase 에서 cron.job 과 Edge Function 기록을 봐 주세요.</p>'
        : '') +
      (!wait && !ph.last_sent_at
        ? '<p class="mut xs" style="margin-top:6px">보낸 기록이 없어요. 아직 한 번도 안 나갔을 수 있어요.</p>'
        : '') +
      remindLine(rem);
  }

  async function paintUsage() {
    const box = $('#usageBox');
    if (!box) return;
    let u = null, ph = null, rem = null;
    try { u = await DB.usageStats(); } catch (e) { }
    /* 알림 상태는 따로 — 못 읽어도 나머지 화면은 그대로 나온다 */
    try { ph = DB.pushHealth ? await DB.pushHealth() : null; } catch (e) { }
    try { rem = await remindState(); } catch (e) { }
    if (!u) { box.innerHTML = '<div class="mut sm">불러오지 못했어요</div>'; return; }

    const pct = Math.min(100, Math.round((Number(u.bytes) || 0) / FREE.storage * 100));
    const avg = u.photos ? (Number(u.bytes) || 0) / u.photos : 0;
    const warn = pct >= 80;

    box.innerHTML =
      '<div class="statcard" style="margin-bottom:12px">' +
      stat('green', 'users', '이번 주 들어옴', num(u.joined_week) + '명') +
      stat('gold', 'edit', '이번 주 글', num(u.posts_week) + '개') +
      stat('sky', 'alert', '알림 켬', num(u.push_on) + '명') + '</div>' +

      '<div class="kv"><span class="k">구성원</span><span class="v">' +
      num(u.linked) + ' / ' + num(u.members) + '명 연결</span></div>' +
      '<div class="kv"><span class="k">이번 주 후기</span><span class="v">' +
      num(u.reviews_week) + '개</span></div>' +
      '<div class="kv"><span class="k">이번 주 댓글</span><span class="v">' +
      num(u.comments_week) + '개</span></div>' +

      pushBlock(ph, rem) +

      '<div class="divider"></div>' +
      '<div class="lb" style="margin-bottom:8px">저장 공간 (사진·영상)</div>' +
      '<div class="bar' + (warn ? ' warn' : '') + '">' +
      '<span style="width:' + Math.max(2, pct) + '%"></span></div>' +
      '<div class="row between" style="margin-top:7px">' +
      '<span class="mut" style="font-size:12px">' + mb(u.bytes) + ' / ' + mb(FREE.storage) + '</span>' +
      '<span class="mut" style="font-size:12px">' + pct + '%</span></div>' +

      '<div class="kv"><span class="k">사진</span><span class="v">' +
      num(u.photos) + '장 · 평균 ' + mb(avg) + '</span></div>' +
      /* 영상은 사진보다 훨씬 무겁다 — 따로 보여준다 */
      (u.videos
        ? '<div class="kv"><span class="k">영상</span><span class="v">' +
          num(u.videos) + '개 · ' + mb(u.video_bytes) + '</span></div>'
        : '') +
      '<div class="kv"><span class="k">글·댓글·반응 줄</span><span class="v">' +
      num(u.rows) + '줄</span></div>' +

      (warn
        ? '<p class="pill-note warn" style="margin-top:12px">' +
          '<b>저장 공간이 ' + pct + '% 찼어요.</b><br>' +
          '오래된 봉사 사진을 내려받아 보관한 뒤 글을 지우거나, ' +
          '유료 플랜으로 올리는 걸 생각해 보세요.</p>' +
          (u.videos
            ? '<button class="btn ghost sm block" type="button" id="oldVid" ' +
              'style="margin-top:8px">오래된 영상부터 정리하기</button>'
            : '')
        : '') +

      '<p class="mut xs" style="margin-top:12px;line-height:1.65">' +
      '누가 무엇을 봤는지는 세지 않아요. 숫자만 봐요.</p>';

    const vb = box.querySelector('#oldVid');
    if (vb) vb.onclick = oldVideoSheet;
  }

  /* ── 오래된 영상부터 정리 — 영상만 지우고 글은 남는다 */
  async function oldVideoSheet() {
    /* ★ 못 불러온 것과 「정말 없는 것」 을 가려 말한다 */
    let list = null;
    try { list = (await DB.oldVideos(20)) || []; }
    catch (e) { console.warn('[발자국] 영상 목록을 못 받아왔어요:', e); }
    if (list === null) return toast('영상 목록을 불러오지 못했어요', 'err');
    if (!list.length) return toast('정리할 영상이 없어요', 'ok');

    const mb2 = n => (Number(n) || 0) >= 1048576
      ? (Number(n) / 1048576).toFixed(1) + 'MB'
      : Math.round((Number(n) || 0) / 1024) + 'KB';

    const ov = sheet({
      title: '오래된 영상부터 정리',
      body:
        '<p class="mut sm" style="margin-bottom:12px;line-height:1.65">' +
        '영상만 지워요. 글과 사진, 댓글은 그대로 남아요.<br>' +
        '한 번 지우면 되돌릴 수 없어요.</p>' +
        '<div class="list">' + list.map(v =>
          '<label class="check" style="width:100%;text-align:left">' +
          '<input type="checkbox" class="vpick" value="' + esc(v.path) + '" hidden>' +
          '<span class="box tick" aria-hidden="true">' + ic('check') + '</span>' +
          '<span class="grow"><span class="sm" style="font-weight:700">' +
          esc(v.body || '(글 없음)') + '</span>' +
          '<span class="mut xs" style="display:block;margin-top:2px">' +
          fmtDate(v.created_at) + ' · ' + mb2(v.bytes) + '</span></span></label>').join('') +
        '</div>',
      foot: '<button class="btn danger lg block" type="button" id="vGo">고른 영상 지우기</button>'
    });

    ov.querySelectorAll('.check').forEach(l => l.onclick = e => {
      if (e.target.tagName === 'INPUT') return;
      e.preventDefault();
      const cb = l.querySelector('input');
      cb.checked = !cb.checked;
      l.classList.toggle('on', cb.checked);
    });

    ov.querySelector('#vGo').onclick = async () => {
      const picks = Array.prototype.slice.call(ov.querySelectorAll('.vpick'))
        .filter(c => c.checked).map(c => c.value);
      if (!picks.length) return toast('지울 영상을 골라주세요', 'err');
      const btn = ov.querySelector('#vGo');
      btn.disabled = true; btn.textContent = '지우는 중…';
      let done = 0;
      for (const path of picks) {
        try { await DB.community.deleteVideo(path); done++; }
        catch (e) { }
      }
      closeSheet();
      toast(done + '개를 지웠어요', 'ok');
      paintUsage();
    };
  }

  /* 전체 백업 — 표마다 JSON 하나씩, 한 파일로 묶어 내려받는다.
     사진은 파일이 커서 목록(주소)만 담는다. */
  async function backupAll() {
    const btn = $('#bkGo');
    if (btn) { btn.disabled = true; btn.textContent = '모으는 중…'; }
    try {
      const out = {
        만든날: new Date().toISOString(),
        동아리: S.settings,
        구성원: S.members,
        봉사: S.events,
        참석: S.att,
        재정: S.fin,
        후원: { 캠페인: S.camps, 후원금: S.dons },
        설문: S.srv,
        '1365': S.ids,
        보호소전달: S.pays
      };
      /* 커뮤니티 쪽은 따로 받아 온다 */
      try {
        const f = await DB.community.feed({ limit: 500 });
        out.글 = (f && f.rows) || [];
        out.사진목록 = out.글.reduce((a, p) => a.concat(p.photos || []), []);
      } catch (e) { out.글 = '못 받았어요'; }

      const blob = new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = '발자국_백업_' + DB.today() + '.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      toast('백업을 내려받았어요', 'ok');
    } catch (e) {
      toast(e.message || '백업하지 못했어요', 'err');
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = '전체 백업 받기'; }
    }
  }

  function renderSettings() {
    const s = S.settings;
    /* ★ 동아리 정보가 아직 안 왔을 때 톱니를 누르면 여기서 터지면서
       설정 화면이 통째로 흰 화면이 됐다 (느린 연결·조회 실패).
       그때는 안내만 띄우고, 들어오는 대로 다시 그린다. */
    if (!s) {
      $('#settingsPanel').innerHTML =
        '<div class="card center" style="padding:26px 20px">' +
        '<div class="mut sm">동아리 정보를 불러오는 중이에요…</div>' +
        '<button class="btn ghost sm" type="button" id="setRetry" ' +
        'style="margin-top:12px">다시 불러오기</button></div>';
      const rb = $('#setRetry');
      if (rb) rb.onclick = () => location.reload();
      return;
    }
    $('#settingsPanel').innerHTML =
      /* 할 일이 0이면 할 일 카드가 숨어서 지난 의견·신고를 볼 곳이 없었다 */
      '<div class="card"><h3>받은 것들</h3>' +
      '<div class="sub">할 일이 없을 때도 여기서 지난 것을 볼 수 있어요.</div><div class="sp"></div>' +
      '<button class="btn ghost block" type="button" id="goFeedback">' +
      ic('heart') + '<span>받은 의견 보기</span></button>' +
      '<button class="btn ghost block" type="button" id="goReports" style="margin-top:8px">' +
      ic('alert') + '<span>신고 보기</span></button>' +
      '<button class="btn ghost block" type="button" id="goStaff" style="margin-top:8px">' +
      ic('star') + '<span>운영진 지원 보기</span></button>' +
      /* 모임 참석 조사도 구성원이 보낸 것이라 여기에 같이 둔다 —
         차량·사는 곳은 운영진만 보는 것이라 설정 안쪽이 자리로 맞다 */
      '<button class="btn ghost block" type="button" id="goMeetup" style="margin-top:8px">' +
      ic('calendar') + '<span>모임 참석 조사 보기</span></button></div>' +

      '<div class="card"><h3>사용 현황</h3>' +
      '<div class="sub">이번 주 움직임과 남은 저장 공간이에요.</div><div class="sp"></div>' +
      '<div id="usageBox" class="mut sm">불러오는 중…</div>' +
      '<div class="divider"></div>' +
      '<button class="btn ghost block" type="button" id="bkGo">전체 백업 받기</button>' +
      '<span class="hint">표를 모두 담은 파일 하나를 내려받아요. ' +
      '사진은 파일이 커서 목록(주소)만 담아요.</span></div>' +

      '<div class="card"><h3>동아리 정보</h3>' +
      '<div class="sub">신청 폼·설문·구성원 등록에 두루 쓰여요.</div><div class="sp"></div>' +
      '<div class="grid2">' +
      '<label class="field"><span class="lb">동아리 이름</span><input class="input" id="sName" value="' + esc(s.club_name) + '"></label>' +
      '<label class="field"><span class="lb">기수</span><input class="input" id="sGen" value="' + esc(s.generation || '') + '" placeholder="2기"></label></div>' +
      '<label class="field"><span class="lb">한 줄 소개</span><input class="input" id="sTag" value="' + esc(s.tagline || '') + '"></label>' +
      '<label class="field"><span class="lb">소속 학과</span><input class="input" id="sDept" value="' + esc(s.department || '') + '">' +
      '<span class="hint">신청 폼에 안내로 뜨고, 승인된 구성원의 학과로 자동 입력돼요.</span></label>' +
      '<button class="btn primary block" id="saveClub">저장하기</button>' +
      '<p class="sm mut" style="margin:12px 0 0">회비·계좌·공지처럼 <b>신청 폼에만</b> 쓰는 건 ' +
      '<button type="button" class="linkbtn" id="goFormSettings">가입 탭</button> 에서 고쳐요.<br>' +
      '사진 콘테스트는 <button type="button" class="linkbtn" id="goContestTab">폼 관리 탭</button> 에서 해요.' +
      '</p></div>' +

      '<div class="card"><h3>봉사지</h3>' +
      '<div class="sub">정기적으로 가는 곳을 등록해두면 봉사모임 만들 때 골라서 쓸 수 있어요.</div>' +
      '<div class="sp"></div><div id="placeList"></div>' +
      '<div class="grid2" style="margin-top:10px">' +
      '<label class="field" style="margin-bottom:0"><span class="lb">봉사지 이름</span>' +
      '<input class="input" id="newPlace" placeholder="보호소 이름"></label>' +
      '<label class="field" style="margin-bottom:0"><span class="lb">소재지</span>' +
      '<input class="input" id="newArea" placeholder="경기 광주"></label></div>' +
      '<label class="field" style="margin:10px 0 0"><span class="lb">상세 주소</span>' +
      '<input class="input" id="newAddr" placeholder="서울 동대문구 제기로21길 59-6, 2층">' +
      '<span class="hint">봉사 공지와 신청 폼에 그대로 들어가요.</span></label>' +
      '<label class="field" style="margin:10px 0 0"><span class="lb">1인당 적립금</span>' +
      '<input class="input" type="number" min="0" step="500" id="newCredit" placeholder="예: 2000">' +
      '<span class="hint">봉사를 확정하면 참여 인원 × 이 금액이 그 보호소 앞으로 쌓여요. ' +
      '물품을 직접 지원하는 곳은 비워두세요.</span></label>' +
      '<button class="btn soft block" id="addPlace" type="button" style="margin-top:10px">추가</button></div>' +

      '<div class="card"><h3>승인 옵션</h3><div class="sp"></div>' +
      '<label class="switch" style="justify-content:space-between"><span class="sm">승인할 때 회비를 동아리비 수입에 더하기</span>' +
      '<span style="display:flex"><input type="checkbox" id="autoFee"' + (autoFee() ? ' checked' : '') + '><span class="track"></span></span></label></div>' +

      '<div class="card"><h3>이 화면에 들어오는 방법</h3>' +
      '<div class="sub">카카오로 로그인한 운영진만 들어올 수 있어요.</div><div class="sp"></div>' +
      '<p class="sm mut" style="line-height:1.7;margin:0">' +
      '운영진을 늘리거나 빼려면 <b>구성원</b> 탭에서 바꿔주세요.<br>' +
      '명부에서 빠진 사람은 바로 못 들어와요.</p>' +
      '<p class="pill-note" style="margin-top:12px">공유 계정 비밀번호는 비상용이에요. ' +
      '이 화면에서는 바꿀 수 없고, Supabase에서 직접 바꿔주세요.</p>' +
      '</div>' +

      '<div class="card"><h3>데이터</h3><div class="sp"></div>' +
      '<div class="row" style="gap:8px"><button class="btn ghost grow" id="backup">전체 백업 내려받기</button>' +
      (DB.isDemo() ? '<button class="btn danger" id="resetDemo">체험 데이터 초기화</button>' : '') + '</div>' +
      '<div class="divider"></div>' +
      '<div class="kv"><span class="k">연결 상태</span><span class="v">' + (DB.isDemo() ? '체험 모드 (이 브라우저에만 저장)' : 'Supabase 연결됨') + '</span></div>' +
      (DB.isDemo() ? '<p class="sm mut" style="margin:10px 0 0">여러 운영진이 같은 데이터를 보려면 <b>assets/config.js</b>에 Supabase 주소와 키를 넣어주세요. 방법은 저장소의 README에 적어뒀어요.</p>' : '') +
      '</div>' +

      '<button class="btn ghost block" id="logout" style="margin-bottom:8px">' + ic('logout') + '<span>로그아웃</span></button>';

    $('#saveClub').onclick = async () => {
      await save({
        club_name: $('#sName').value.trim() || '발자국',
        generation: $('#sGen').value.trim(),
        tagline: $('#sTag').value.trim(),
        department: $('#sDept').value.trim()
      });
      toast('저장했어요', 'ok'); renderSettings();
    };
    $('#goFormSettings').onclick = () => go('apply');
    const gc = $('#goContestTab');
    if (gc) gc.onclick = () => { F.formPick = 'contest'; go('form'); };
    const gf = $('#goFeedback'); if (gf) gf.onclick = feedbackSheet;
    const gr = $('#goReports');  if (gr) gr.onclick = reportsSheet;
    const gs = $('#goStaff');    if (gs) gs.onclick = staffSheet;
    const gm = $('#goMeetup');   if (gm) gm.onclick = meetupSheet;
    function paintPlaces() {
      const list = volPlaces();
      $('#placeList').innerHTML = list.map((pl, i) =>
        '<div class="row between" style="padding:9px 12px;background:var(--surface-2);border-radius:13px;margin-bottom:7px">' +
        '<div><span class="sm"><b>' + esc(pl.name) + '</b>' + (i === 0 ? ' <span class="badge">기본</span>' : '') + '</span>' +
        '<div class="mut xs">' + (pl.area ? esc(pl.area) + ' · ' : '') +
        (pl.credit ? '1인당 ' + UI.credit(pl.credit, pl.unit) + ' 적립' : '적립 없음') +
        (pl.address ? '<br>' + esc(pl.address) : '') + '</div></div>' +
        '<div class="row" style="gap:6px">' +
        '<button class="iconbtn" data-edpl="' + i + '" aria-label="소재지 고치기" ' +
        'style="width:30px;height:30px;border-radius:10px">' + ic('edit') + '</button>' +
        (list.length > 1 ? '<button class="iconbtn" data-rmpl="' + i + '" aria-label="삭제" ' +
          'style="width:30px;height:30px;border-radius:10px">' + ic('x') + '</button>' : '') +
        '</div></div>').join('');
      $$('#placeList [data-rmpl]').forEach(b => b.onclick = async () => {
        const next = volPlaces().filter((_, i) => i !== Number(b.dataset.rmpl));
        await save({ places: next, place: next[0].name });
        paintPlaces(); toast('봉사지를 지웠어요');
      });
      $$('#placeList [data-edpl]').forEach(b => b.onclick = () => {
        const i = Number(b.dataset.edpl), cur = volPlaces()[i];
        const ov = sheet({
          title: cur.name,
          body: '<label class="field"><span class="lb">봉사지 이름</span>' +
            '<input class="input" id="plName" value="' + esc(cur.name) + '"></label>' +
            '<label class="field"><span class="lb">소재지</span>' +
            '<input class="input" id="plArea" value="' + esc(cur.area) + '" placeholder="경기 광주"></label>' +
            '<label class="field"><span class="lb">상세 주소</span>' +
            '<input class="input" id="plAddr" value="' + esc(cur.address) + '" placeholder="서울 동대문구 제기로21길 59-6, 2층"></label>' +
            '<div class="grid2">' +
            '<label class="field"><span class="lb">1인당 적립</span>' +
            '<input class="input" type="number" min="0" step="1" id="plCredit" value="' +
            (cur.credit || '') + '" placeholder="예: 2000"></label>' +
            '<label class="field"><span class="lb">무엇으로</span>' +
            '<select class="input" id="plUnit">' +
            '<option value="won"' + (cur.unit !== 'kg' ? ' selected' : '') + '>후원금 (원)</option>' +
            '<option value="kg"' + (cur.unit === 'kg' ? ' selected' : '') + '>사료 (kg)</option>' +
            '</select></label></div>' +
            '<span class="hint" style="display:block;margin:-6px 0 12px">봉사를 확정하면 참여 인원 × 이 값이 쌓여요. 비워두면 적립하지 않아요.</span>' +
            '<label class="field"><span class="lb">준비물</span>' +
            '<input class="input" id="plBring" value="' + esc(cur.bring) + '" placeholder="편한 옷, 목장갑, 물">' +
            '<span class="hint">커뮤니티 보호소 안내에 그대로 보여요.</span></label>' +
            '<label class="field"><span class="lb">주의사항</span>' +
            '<textarea class="input" id="plNote" rows="2" placeholder="강아지가 놀랄 수 있어 큰 소리는 삼가주세요">' +
            esc(cur.note) + '</textarea></label>',
          foot: '<button class="btn primary block" data-save>저장하기</button>'
        });
        ov.querySelector('[data-save]').onclick = async () => {
          const name = ov.querySelector('#plName').value.trim();
          if (!name) return toast('봉사지 이름을 적어주세요', 'err');
          const area = ov.querySelector('#plArea').value.trim();
          const next = volPlaces();
          next[i] = {
            name, area,
            address: ov.querySelector('#plAddr').value.trim(),
            credit: Math.max(0, Number(ov.querySelector('#plCredit').value) || 0),
            unit: ov.querySelector('#plUnit').value === 'kg' ? 'kg' : 'won',
            bring: ov.querySelector('#plBring').value.trim(),
            note: ov.querySelector('#plNote').value.trim()
          };
          closeSheet();
          await save({ places: next, place: next[0].name });
          paintPlaces(); toast('저장했어요', 'ok');
        };
      });
    }
    paintPlaces();
    $('#addPlace').onclick = async () => {
      const v = $('#newPlace').value.trim();
      if (!v) return toast('봉사지 이름을 적어주세요', 'err');
      const list = volPlaces();
      if (list.some(x => x.name === v)) return toast('이미 있는 봉사지예요', 'err');
      const next = list.concat([{
        name: v, area: $('#newArea').value.trim(),
        address: $('#newAddr').value.trim(),
        credit: Math.max(0, Number($('#newCredit').value) || 0)
      }]);
      await save({ places: next, place: next[0].name });
      $('#newPlace').value = ''; $('#newArea').value = '';
      $('#newAddr').value = ''; $('#newCredit').value = '';
      paintPlaces(); toast(v + ' 추가했어요', 'ok');
    };

    $('#autoFee').onchange = e => {
      localStorage.setItem('baljaguk.autoFee', e.target.checked ? '1' : '0');
      toast(e.target.checked ? '승인 시 회비를 자동 기록해요' : '자동 기록을 껐어요');
    };
    $('#backup').onclick = () => {
      const blob = new Blob([JSON.stringify({ exported_at: new Date().toISOString(), ...S }, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = '발자국_백업_' + dkey(new Date()) + '.json';
      document.body.appendChild(a); a.click(); a.remove();
      toast('백업 파일을 내려받았어요', 'ok');
    };
    const rd = $('#resetDemo');
    if (rd) rd.onclick = async () => {
      if (!await confirmSheet('체험 데이터를 초기화할까요?', '이 브라우저에 저장된 신청·구성원·재정 정보가 모두 지워지고 예시 데이터로 돌아가요.', '초기화', true)) return;
      DB.resetDemo(); location.reload();
    };
    $('#logout').onclick = async () => {
      if (!await confirmSheet('로그아웃할까요?', '', '로그아웃')) return;
      DB.logout(); location.reload();
    };

    paintUsage();
    /* 콘테스트 칸은 폼 관리 탭으로 옮겼다 — 여기서는 안 그린다 */
    const bk = $('#bkGo');
    if (bk) bk.onclick = backupAll;
  }

  /* ============================================================
     사진 콘테스트 — 시작일·마감일 정하기, 낸 작품 보기
     ------------------------------------------------------------
     시작일이 비어 있으면 구성원에게 **아예 안 보인다** (운영진 미리보기만).
     날짜를 정하면 그날부터 열린다. 규칙은 서버가 다시 본다.
     ============================================================ */
  const CPHASE = {
    hidden: ['아직 안 열림', '구성원에게는 보이지 않아요'],
    soon: ['곧 시작', '시작일이 되면 열려요'],
    open: ['진행 중', '구성원이 작품을 낼 수 있어요'],
    closed: ['마감', '이제 보기만 할 수 있어요']
  };

  async function paintContest() {
    const box = $('#contestBox');
    if (!box) return;
    let info = null;
    try { info = await DB.contest.info(); }
    catch (e) {
      /* 서버에 contest.sql 을 아직 올리지 않았다 —
         깨진 칸을 보여 주지 말고 카드째로 숨긴다 */
      const card = box.closest('.card');
      if (card) card.hidden = true; else box.innerHTML = '';
      return;
    }

    const c = info || {};
    const ph = CPHASE[c.phase || 'hidden'] || CPHASE.hidden;
    const n = Number(c.entry_count || 0);

    /* 「열렸다」는 구성원이 **낼 수 있는** 때다 — 날짜만 정해 둔 「곧 시작」은 아직이다.
       그때까지 「폼 열어보기」는 운영진 미리보기 폼을 연다 (contest.js 와 같은 기준) */
    const started = c.phase === 'open' || c.phase === 'closed';
    const L = (window.Contest && Contest.LIMITS) || {};
    const max = Number(c.max_entries) || L.MAX_ENTRIES || 3;
    const url = contestURL();

    box.innerHTML =
      '<div class="row" style="gap:8px;align-items:center;margin-bottom:10px">' +
      '<span class="badge">' + esc(ph[0]) + '</span>' +
      '<span class="mut sm">' + esc(ph[1]) + '</span></div>' +
      '<div class="kv"><span class="k">낸 작품</span><span class="v">' + n + '개</span></div>' +
      (c.start_at ? '<div class="kv"><span class="k">시작</span><span class="v">' + esc(fmtDateTime(c.start_at)) + '</span></div>' : '') +
      (c.end_at ? '<div class="kv"><span class="k">마감</span><span class="v">' + esc(fmtDateTime(c.end_at)) + '</span></div>' : '') +
      '<div class="sp"></div>' +
      '<button class="btn soft sm block" type="button" id="cList">📷 낸 작품 보기 (' + n + ')</button>' +
      '<div class="mut sm" style="margin-top:8px">사진·영상·낸 사람을 운영진만 볼 수 있어요. ' +
      '작품을 누르면 크게 봐요.</div>';

    /* ① 링크 — 다른 폼의 주소 칸과 같은 모양 */
    $('#contestLink').innerHTML =
      '<div class="card"><h3>콘테스트 링크</h3>' +
      '<div class="sub">단톡방에 이 주소를 올리면 커뮤니티 콘테스트 화면이 바로 열려요. ' +
      '로그인 전이면 카카오 로그인 뒤에 그 화면으로 가요.</div>' +
      '<div class="acct" style="margin-top:12px"><div class="sm" style="word-break:break-all">' +
      esc(url) + '</div></div>' +
      '<div class="row" style="gap:8px;margin-top:10px">' +
      '<button class="btn soft sm grow" type="button" id="cCopy">링크 복사</button>' +
      '<button class="btn ghost sm grow" type="button" id="cOpen">폼 열어보기</button></div>' +
      '<button class="btn ghost sm block" type="button" id="cNotice" style="margin-top:8px">공지 문구 복사</button>' +
      '<div class="mut sm" style="margin-top:8px">' +
      (started
        ? '「폼 열어보기」는 구성원에게 보이는 콘테스트 화면을 열어요.'
        : (c.start_at
            ? esc(fmtDateTime(c.start_at)) + '부터 구성원이 낼 수 있어요. 그때까지 ' +
              '「폼 열어보기」는 운영진만 볼 수 있는 <b>작품 내기 폼 미리보기</b>를 열어요 — ' +
              '낸 작품은 저장되지 않아요.'
            : '아직 날짜를 안 정했으니 구성원에게는 안 보여요. 「폼 열어보기」를 누르면 ' +
              '운영진만 볼 수 있는 <b>작품 내기 폼 미리보기</b>가 열려요 — 낸 작품은 저장되지 않아요.')) +
      '</div>' +
      '<div class="divider"></div>' +
      '<button class="btn ghost sm block" type="button" id="goAppContest">커뮤니티 설문 탭 열기</button>' +
      '<div class="mut sm" style="margin-top:8px">설문 탭 맨 위 카드로 들어가는 길이에요.</div></div>';

    /* ③ 양식 — 작품 내기 폼에 그대로 보이는 칸 (읽기만) */
    $('#contestFields').innerHTML =
      '<div class="card"><h3>양식</h3>' +
      '<div class="sub">아래 칸이 작품 내기 폼에 그대로 보여요.</div><div class="sp"></div>' +
      [['사진 1장 또는 영상 1개', '필수 · 영상은 ' + (L.VIDEO_MAX_SEC || 30) + '초 · ' + (L.VIDEO_MAX_MB || 20) + 'MB 이하'],
       ['제목', '필수 · ' + (L.TITLE_MAX || 20) + '자까지'],
       ['설명', '필수 · ' + (L.BODY_MAX || 200) + '자까지'],
       ['어느 봉사지에서?', '필수 · 설정에 적힌 보호소 ' + volPlaceNames().length + '곳 중 하나 고르기 (직접 적기 없음)'],
       ['사진·영상 속 아이 이름', '필수 · ' + (L.PET_FIELD_MAX || 30) + '자까지, 여럿이면 쉼표로'],
       ['한 사람이 낼 수 있는 작품', max + '작품까지']
      ].map(([k, v]) =>
        '<div class="kv"><span class="k">' + esc(k) + '</span>' +
        '<span class="v" style="text-align:right">' + esc(v) + '</span></div>').join('') +
      '</div>';

    /* ④ 설정 — 예전에 있던 것 그대로, 아래로 모았다 */
    $('#contestSet').innerHTML =
      '<div class="card"><h3>설정</h3>' +
      '<div class="sub">날짜와 작품 수를 정해요.</div><div class="sp"></div>' +
      '<label class="field"><span class="lb">시작일</span>' + dtField('cStart', c.start_at || null) +
      '<span class="hint">비워 두면 구성원에게 안 보여요. 시각을 안 적으면 00:00 로 둬요.</span></label>' +
      '<label class="field"><span class="lb">마감일</span>' + dtField('cEnd', c.end_at || null) +
      '<span class="hint">시각을 안 적으면 23:59 로 둬요.</span></label>' +
      '<label class="field"><span class="lb">한 사람이 낼 수 있는 작품 수</span>' +
      '<input class="input" type="number" min="1" max="10" id="cMax" value="' +
      (Number(c.max_entries) || 3) + '"></label>' +
      '<button class="btn primary block" type="button" id="cSave">저장하기</button>' +
      (c.start_at
        ? '<button class="btn ghost block" type="button" id="cHide" ' +
          'style="margin-top:8px">다시 숨기기</button>'
        : '') + '</div>';

    /* 링크 카드 손가락 잇기 */
    $('#cCopy').onclick = () => copy(url, '콘테스트 주소를 복사했어요');
    /* 시작 전에는 미리보기 폼까지, 시작 뒤에는 콘테스트 화면만 */
    $('#cOpen').onclick = () =>
      window.open(contestURL(started ? '1' : 'preview'), '_blank', 'noopener');
    $('#cNotice').onclick = () => copy(contestNotice(c), '공지 문구를 복사했어요');
    /* ★ 해시 없는 me.html 은 운영진을 admin.html 로 되돌린다 (me.js) */
    $('#goAppContest').onclick = () => window.open('me.html#poll=1', '_blank', 'noopener');

    $('#cSave').onclick = async () => {
      const btn = $('#cSave');
      const start = readDt('cStart', '00:00');
      const end = readDt('cEnd', '23:59');
      if (start && end && Date.parse(end) <= Date.parse(start))
        return toast('마감일이 시작일보다 빨라요', 'err');
      btn.disabled = true;
      try {
        await DB.contest.set({
          start_at: start, end_at: end,
          max_entries: Math.max(1, Math.min(10, Number($('#cMax').value) || 3))
        });
        toast('저장했어요', 'ok');
        paintContest();
      } catch (e) {
        toast(e.message || '저장하지 못했어요', 'err');
        btn.disabled = false;
      }
    };

    const hide = $('#cHide');
    if (hide) hide.onclick = async () => {
      if (!await confirmSheet('콘테스트를 다시 숨길까요?',
        '시작일을 비워요. 구성원에게는 안 보이고, 낸 작품은 그대로 남아요.', '숨기기')) return;
      try {
        await DB.contest.set({ clear_start: true });
        toast('숨겼어요', 'ok');
        paintContest();
      } catch (e) { toast(e.message || '바꾸지 못했어요', 'err'); }
    };

    $('#cList').onclick = contestSheet;
  }

  /* 낸 작품 보기 — 사진·영상까지 운영진이 여기서 바로 본다.
     보관함 contest/ 아래는 낸 사람과 운영진만 열 수 있다 (contest.sql 「community read」).
     사진 주소는 한 시간짜리 서명이라 열 때마다 새로 받는다. */
  async function contestSheet() {
    let rows = [];
    try { rows = await DB.contest.all() || []; }
    catch (e) { return toast(e.message || '불러오지 못했어요', 'err'); }

    /* 목록에는 사진 한 장(영상은 첫 그림)만 — 주소는 한 번에 묶어 받는다 */
    const thumbPath = e => (e.media_kind === 'video' ? e.poster_path : e.media_path) || '';
    let urls = {};
    try { urls = await DB.community.photoUrls(rows.map(thumbPath)) || {}; }
    catch (e) { urls = {}; }

    const whereLine = (e) => {
      const pets = (e.pet_names || []).filter(Boolean);
      return '📍 ' + esc(e.shelter || '-') +
        (pets.length ? ' · 🐾 ' + esc(pets.join(', ')) : ' · 🐾 이름 모름');
    };
    const whoLine = (e) => esc(e.author || '') + ' · ' + fmtDateTime(e.created_at) +
      (e.updated_at ? ' (고침)' : '');

    const one = (e, i) => {
      const u = urls[thumbPath(e)] || '';
      const vid = e.media_kind === 'video';
      return '<button type="button" data-ce="' + i + '" ' +
        'style="display:flex;gap:10px;align-items:center;width:100%;text-align:left;border:none;' +
        'cursor:pointer;padding:11px 12px;background:var(--surface-2);border-radius:13px;' +
        'margin-bottom:8px">' +
        '<span style="flex:0 0 64px;width:64px;height:64px;border-radius:12px;overflow:hidden;' +
        'background:#000;display:grid;place-items:center;font-size:22px;position:relative">' +
        (u ? '<img alt="" src="' + esc(u) + '" style="width:100%;height:100%;object-fit:cover;display:block">'
           : (vid ? '🎬' : '📷')) +
        (vid && u ? '<span style="position:absolute;right:3px;bottom:1px;font-size:12px">🎬</span>' : '') +
        '</span>' +
        '<span style="flex:1;min-width:0">' +
        '<b class="sm" style="display:block">' + esc(cut(e.title, 20)) + '</b>' +
        '<span class="mut xs" style="display:block;margin-top:3px">' + whereLine(e) + '</span>' +
        '<span class="mut xs" style="display:block;margin-top:3px">' + whoLine(e) + '</span>' +
        '</span></button>';
    };

    const ov = sheet({
      title: '낸 작품 ' + rows.length + '개',
      body: (rows.length
        ? '<p class="mut sm" style="margin:0 0 10px">작품을 누르면 사진·영상을 크게 봐요.</p>' +
          rows.map(one).join('')
        : '<p class="mut sm" style="margin:0">아직 낸 작품이 없어요.</p>'),
      foot: '<button class="btn ghost block" type="button" data-x>닫기</button>',
      noFocus: true
    });
    const x = ov.querySelector('[data-x]');
    if (x) x.onclick = closeSheet;
    ov.querySelectorAll('[data-ce]').forEach(b => b.onclick = () =>
      contestOneSheet(rows, Number(b.dataset.ce)));
  }

  /* 작품 하나 크게 보기 — 시트는 겹치지 않으니 「목록으로」로 돌아온다 */
  async function contestOneSheet(rows, i) {
    const e = rows[i] || {};
    const vid = e.media_kind === 'video';
    const pets = (e.pet_names || []).filter(Boolean);
    let u = '', poster = '';
    try {
      u = await DB.contest.mediaUrl(e.media_path);
      if (vid && e.poster_path) poster = await DB.contest.mediaUrl(e.poster_path);
    } catch (err) { u = ''; }

    const media = !u
      ? '<div class="mut sm">사진을 불러오지 못했어요. 잠시 뒤 다시 열어 주세요.</div>'
      : (vid
        ? '<video src="' + esc(u) + '"' + (poster ? ' poster="' + esc(poster) + '"' : '') +
          ' controls playsinline preload="metadata" ' +
          'style="width:100%;max-height:58vh;border-radius:14px;background:#000;display:block"></video>'
        : '<img alt="' + esc(e.title || '') + '" src="' + esc(u) + '" ' +
          'style="width:100%;max-height:58vh;object-fit:contain;border-radius:14px;' +
          'background:#000;display:block">');

    const ov = sheet({
      title: esc(cut(e.title, 18)) || '작품',
      body: media +
        '<div class="mut xs" style="margin-top:10px">📍 ' + esc(e.shelter || '-') +
        ' · 🐾 ' + (pets.length ? esc(pets.join(', ')) : '이름 모름') + '</div>' +
        ((e.place || e.date)
          ? '<div class="mut xs" style="margin-top:3px">봉사 ' + esc(e.place || '') +
            (e.date ? ' · ' + fmtDate(e.date) : '') + '</div>'
          : '') +
        '<div class="sm" style="margin-top:10px;line-height:1.7;white-space:pre-wrap">' +
        esc(e.body || '') + '</div>' +
        '<div class="mut xs" style="margin-top:10px">' + esc(e.author || '') + ' · ' +
        fmtDateTime(e.created_at) + (e.updated_at ? ' (고침)' : '') +
        ' · ' + (i + 1) + '/' + rows.length + '</div>',
      foot: '<div class="row" style="gap:8px">' +
        '<button class="btn ghost grow" type="button" data-back>목록으로</button>' +
        (rows.length > 1
          ? '<button class="btn soft grow" type="button" data-next>다음 작품</button>'
          : '') + '</div>',
      noFocus: true
    });
    const bk = ov.querySelector('[data-back]');
    if (bk) bk.onclick = contestSheet;
    const nx = ov.querySelector('[data-next]');
    if (nx) nx.onclick = () => contestOneSheet(rows, (i + 1) % rows.length);
  }
})();
