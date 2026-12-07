/* ============================================================
   데이터 계층
   · CONFIG 에 Supabase 값이 있으면 실제 DB
   · 없으면 '체험 모드' (내 브라우저 localStorage) — 화면/기능은 동일
   ============================================================ */
(function () {
  const C = window.CONFIG || {};
  const HAS_SB = !!(C.SUPABASE_URL && C.SUPABASE_ANON_KEY);
  const SKEY = 'baljaguk.session';
  const DKEY = 'baljaguk.demo';

  /* 받아 둔 사진 주소 (경로 → {url, until}) 와 지금 받는 중인 것.
     비공개 보관함이라 볼 때마다 서명을 받아야 하는데, 그릴 때마다
     다시 받으면 피드 한 번에 수십 번이 된다. */
  const signCache = new Map();
  const signFlight = new Map();
  /* ★ 서명 주소는 7일짜리, 폰에는 6일 동안 들고 쓴다 (2026-12-01 사용량 초과).
       한 시간짜리였을 때는 앱을 다시 열 때마다 주소가 바뀌어서
       폰이 받아 둔 사진을 못 쓰고 같은 사진을 또 받았다. */
  const SIGN_SEC = 7 * 24 * 3600;
  const SIGN_KEEP = 6 * 24 * 3600 * 1000;

  /* ── 받아 둔 사진 주소를 **폰에도** 적어 둔다
     선고은님: 「앱을 껐다 켜면 사진들이 너무 늦게 보여」
     주소를 머리(메모리)에만 들고 있어서, 앱을 껐다 켜면 전부 다시
     서명을 받아야 했다. 서명 주소는 한 시간짜리라 그동안은 그대로 쓴다. */
  const SIGN_KEY = 'baljaguk.signs';
  const SIGN_MAX = 256 * 1024;        /* 다 합쳐 이만큼까지만 적는다 */
  function loadSigns() {
    try {
      const raw = JSON.parse(localStorage.getItem(SIGN_KEY) || '{}');
      const now = Date.now();
      Object.keys(raw).forEach(k => {
        if (raw[k] && raw[k].until > now + 60000) signCache.set(k, raw[k]);
      });
    } catch (e) { }
  }
  let signSaveTimer = null;
  function saveSigns() {
    clearTimeout(signSaveTimer);
    signSaveTimer = setTimeout(() => {
      try {
        const now = Date.now();
        const out = {};
        let n = 0, len = 2;
        /* 최근 것부터 300장까지, 다 합쳐 256KB 까지만.
           ★ data: 로 시작하는 것은 **적지 않는다** — 그건 주소가 아니라
             사진 그 자체다. 한 장이 몇백 KB 라 저장이 금세 몇 MB 가 되고,
             앱을 켤 때마다 그걸 통째로 읽느라 홈 탭이 느려졌다.
             (체험 모드와 갓 올린 사진이 그렇다) */
        Array.from(signCache.entries())
          .filter(([, v]) => v && v.until > now &&
            typeof v.url === 'string' && v.url.slice(0, 5) !== 'data:')
          .sort((a, b) => b[1].until - a[1].until)
          .forEach(([k, v]) => {
            if (n >= 300 || len > SIGN_MAX) return;
            const add = k.length + v.url.length + 40;
            if (len + add > SIGN_MAX) return;
            out[k] = v; n++; len += add;
          });
        localStorage.setItem(SIGN_KEY, JSON.stringify(out));
      } catch (e) { /* 자리가 없으면 그냥 넘어간다 */ }
    }, 1200);
  }
  loadSigns();

  /* 로그아웃하면 지운다 — 다음 사람에게 남지 않게 */
  window.addEventListener('baljaguk:logout', () => {
    signCache.clear();
    try { localStorage.removeItem(SIGN_KEY); } catch (e) { }
    try { localStorage.removeItem('baljaguk.lastFeed'); } catch (e) { }
    /* 서비스워커가 담아 둔 사진도 비운다 */
    try {
      if (navigator.serviceWorker && navigator.serviceWorker.controller) {
        navigator.serviceWorker.controller.postMessage({ type: 'clearPhotos' });
      }
    } catch (e) { }
  });

  /* dataURL 을 더 작게 — 피드에 쓸 640px 짜리를 만든다 */
  function shrinkDataUrl(dataUrl, maxSide, quality) {
    return new Promise(res => {
      try {
        const im = new Image();
        im.onerror = () => res(null);
        im.onload = () => {
          try {
            const side = Math.max(im.width, im.height) || 1;
            if (side <= maxSide) return res(dataUrl);   /* 이미 작으면 그대로 */
            const k = maxSide / side;
            const c = document.createElement('canvas');
            c.width = Math.max(1, Math.round(im.width * k));
            c.height = Math.max(1, Math.round(im.height * k));
            c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
            res(c.toDataURL('image/jpeg', quality || 0.72));
          } catch (e) { res(null); }
        };
        im.src = dataUrl;
      } catch (e) { res(null); }
    });
  }
  const uid = () => 'id-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  /* 한국 날짜. toISOString 은 UTC 라서 0~9시에 「오늘」이 어제가 된다.
     그 시간에 승인한 가입일이 하루 밀리고, 현장 출석이 안 됐다. */
  const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' });

  /* ---------------- 체험 모드 저장소 ---------------- */
  function seed() {
    /* 한국 날짜로 — UTC 로 자르면 한국 0~9시에 하루가 밀린다 */
    const d = (n) => { const t = new Date(); t.setDate(t.getDate() + n);
      return t.toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' }); };
    const DEPT = (C.FALLBACK && C.FALLBACK.department) || '산업경영융합학과';
    const m = (name, dept, sid, role, status, joined, phone) =>
      ({ id: uid(), name, department: dept, student_id: sid, phone, role, status, joined_on: joined, emoji: '', memo: '', created_at: new Date().toISOString() });
    const members = [
      m('김하은', DEPT, '22', 'admin', 'active', '2024-03-12', '010-2211-3345'),
      m('이준영', DEPT, '21', 'admin', 'active', '2023-09-05', '010-8842-1190'),
      m('박서연', DEPT, '23', 'member', 'active', '2024-06-18', '010-3320-7781'),
      m('최민재', DEPT, '24', 'member', 'active', '2024-09-01', '010-5567-2214'),
      m('정예린', DEPT, '22', 'member', 'active', '2023-04-22', '010-9901-4432'),
      m('한지우', DEPT, '24', 'member', 'active', '2025-03-04', '010-4412-6678'),
      m('오세훈', DEPT, '23', 'member', 'active', '2025-03-04', '010-7788-1123')
    ];
    const events = [
      { id: uid(), date: d(-21), title: '지난달 봉사', place: '천보금 보호소', start_time: null, note: '', confirmed_at: new Date().toISOString(), created_at: new Date().toISOString() },
      { id: uid(), date: d(-7), title: '지난주 봉사', place: '천보금 보호소', start_time: null, note: '', confirmed_at: new Date().toISOString(), created_at: new Date().toISOString() },
      { id: uid(), date: d(6), title: '다음 봉사', place: '천보금 보호소', start_time: null, note: '', created_at: new Date().toISOString() }
    ];
    const att = [];
    const push = (ev, mem, h) => att.push({ id: uid(), event_id: ev, member_id: mem, hours: h, created_at: new Date().toISOString() });
    [0, 1, 2, 3, 5].forEach(i => push(events[0].id, members[i].id, 4));
    [0, 1, 2, 6].forEach(i => push(events[1].id, members[i].id, 3));
    const apps = [
      { id: uid(), created_at: new Date(Date.now() - 864e5).toISOString(), name: '윤소민', student_id: '25', department: DEPT, phone: '010-2244-8890', motivation: '어릴 때부터 강아지를 키웠고, 보호소 봉사를 꾸준히 해보고 싶어서 지원합니다.', receipt: '', status: 'pending', note: '', reviewed_at: null },
      { id: uid(), created_at: new Date(Date.now() - 3600e3 * 5).toISOString(), name: '강태리', student_id: '24', department: DEPT, phone: '010-6677-1102', motivation: '유기동물 문제에 관심이 많아 실제로 도움이 되는 활동을 하고 싶습니다.', receipt: '', status: 'pending', note: '', reviewed_at: null }
    ];
    const fin = [
      { id: uid(), date: d(-40), kind: 'income', category: '2기 동아리비 (7명)', amount: 105000, memo: '', member_id: null, created_at: new Date().toISOString() },
      { id: uid(), date: d(-20), kind: 'expense', category: '봉사물품 (사료·배변패드)', amount: 38400, memo: '', member_id: null, created_at: new Date().toISOString() },
      { id: uid(), date: d(-8), kind: 'expense', category: '봉사물품 (미용도구)', amount: 24000, memo: '', member_id: null, created_at: new Date().toISOString() }
    ];
    const camp = {
      id: uid(), created_at: new Date().toISOString(),
      title: '펫발란스 X 발자국 사료 후원', partner: '펫발란스',
      goal: 1000000, starts_on: d(-10), ends_on: d(20),
      note: '모인 금액은 전액 보호소 사료 구입에 씁니다.', status: 'open'
    };
    const dons = [
      { id: uid(), created_at: new Date().toISOString(), campaign_id: camp.id, member_id: members[0].id, donor_name: null, amount: 30000, date: d(-8) },
      { id: uid(), created_at: new Date().toISOString(), campaign_id: camp.id, member_id: members[2].id, donor_name: null, amount: 20000, date: d(-6) },
      { id: uid(), created_at: new Date().toISOString(), campaign_id: camp.id, member_id: null, donor_name: '김보호 (졸업생)', amount: 100000, date: d(-3) }
    ];
    const TOPIC = C.SURVEY_TOPIC || '2026-2';
    const sv = (name, station, opinion, party) =>
      ({ id: uid(), created_at: new Date().toISOString(), topic: TOPIC, name, station, opinion, party, note: '' });
    const survey = [
      sv('박서연', '건대입구역', '집 근처에서 봉사할 수 있으면 좋을 것 같아요.', 'yes'),
      sv('최민재', '수원역', '여러 보호소를 경험해볼 수 있어서 기대돼요.', 'maybe'),
      sv('정예린', '홍대입구역', '매번 같이 봉사하던 사람들과 못 만나게 될까 봐 아쉬워요.', 'yes')
    ];
    /* ---------- 커뮤니티 예시 ----------
       체험 모드로 처음 들어온 사람이 빈 화면을 보지 않게,
       매뉴얼 캡처가 늘 같은 모습이게 — 네 가지만 담백하게 둔다. */
    const ago = (m) => new Date(Date.now() - m * 60000).toISOString();
    const me0 = members[0].id;
    const m1 = (members[1] || members[0]).id;
    const m2 = (members[2] || members[0]).id;

    const cAnimals = [
      { id: 'seed-an1', place: '금파하우스', name: '단비', adopted_at: null,
        created_at: ago(9000) },
      { id: 'seed-an2', place: '금파하우스', name: '보리', adopted_at: null,
        created_at: ago(9000) },
      { id: 'seed-an3', place: '천사들의 보금자리', name: '코코', adopted_at: null,
        created_at: ago(9000) }
    ];

    const cPosts = [
      { id: 'seed-notice', created_at: ago(180), author_id: me0, type: 'notice',
        event_id: null, place: null, date: null,
        body: '11월 정기모임은 11/8(토) 오후 2시, 학생회관 3층이에요. 다 같이 봐요!',
        pinned: true, hidden: false, edited_at: null, insta_ok: false,
        is_question: false, best_comment_id: null, solved_at: null },

      { id: 'seed-q', created_at: ago(300), author_id: m1, type: 'free',
        event_id: null, place: null, date: null,
        body: '처음 봉사 가는데 뭐 입고 가야 하나요?',
        pinned: false, hidden: false, edited_at: null, insta_ok: false,
        is_question: true, best_comment_id: 'seed-a1', solved_at: ago(240) },

      { id: 'seed-review', created_at: ago(600), author_id: m2, type: 'review',
        event_id: null, place: '금파하우스', date: today(),
        body: '단비가 오늘 산책을 잘 따라와줬어요. 다음에 또 보고 싶어요!',
        pinned: false, hidden: false, edited_at: null, insta_ok: true,
        is_question: false, best_comment_id: null, solved_at: null },

      { id: 'seed-free', created_at: ago(900), author_id: me0, type: 'free',
        event_id: null, place: null, date: null,
        body: '다음 간식 사러 갈 건데 뭐가 좋을까요?',
        pinned: false, hidden: false, edited_at: null, insta_ok: false,
        is_question: false, best_comment_id: null, solved_at: null }
    ];

    const cComments = [
      { id: 'seed-a1', created_at: ago(280), post_id: 'seed-q', parent_id: null,
        author_id: m2, body: '편한 운동복이면 돼요. 목장갑은 보호소에 있어요!',
        hidden: false, edited_at: null },
      { id: 'seed-a2', created_at: ago(260), post_id: 'seed-q', parent_id: null,
        author_id: me0, body: '신발은 더러워져도 되는 걸로 신으세요',
        hidden: false, edited_at: null }
    ];

    const cOpts = [
      { id: 'seed-o1', post_id: 'seed-free', label: '수제 육포', sort: 0 },
      { id: 'seed-o2', post_id: 'seed-free', label: '치즈 스틱', sort: 1 },
      { id: 'seed-o3', post_id: 'seed-free', label: '단호박 큐브', sort: 2 }
    ];

    return {
      posts: cPosts,
      comments: cComments,
      post_photos: [],
      reactions: [
        { id: 'seed-r1', post_id: 'seed-review', member_id: m1, kind: 'heart',
          created_at: ago(500) }
      ],
      polls: [{
        post_id: 'seed-free', question: '다음 간식 뭐가 좋을까요?',
        multi: false, anonymous: false, closes_at: null, closed_at: null,
        reveal_at: null, revealed_at: null, answer_option_id: null
      }],
      poll_options: cOpts,
      poll_votes: [
        { id: 'seed-v1', post_id: 'seed-free', option_id: 'seed-o2', member_id: m1,
          created_at: ago(800) },
        { id: 'seed-v2', post_id: 'seed-free', option_id: 'seed-o1', member_id: m2,
          created_at: ago(700) }
      ],
      animals: cAnimals,
      post_animals: [{ post_id: 'seed-review', animal_id: 'seed-an1' }],
      campaigns: [camp], donations: dons, survey_responses: survey,
      settings: Object.assign({ id: 1, form_open: true, place: '천보금 보호소', places: [
        { name: '천사들의 보금자리', area: '', address: '', credit: 2, unit: 'kg' },
        { name: '금파하우스', area: '', address: '', credit: 2000, unit: 'won' },
        { name: '동물보호센터 다솜', area: '', address: '', credit: 2000, unit: 'won' },
        { name: '땅코볼별', area: '', address: '', credit: 2000, unit: 'won' }
      ], form_open_at: null, form_close_at: null, capacity: null, closed_message: '이번 기수 모집이 마감되었어요. 다음 모집 소식을 기다려주세요!' }, C.FALLBACK),
      applications: apps, members, events, attendance: att, finance: fin
    };
  }
  function demoRead() {
    try {
      const raw = localStorage.getItem(DKEY);
      if (raw) return JSON.parse(raw);
    } catch (e) { }
    const s = seed(); localStorage.setItem(DKEY, JSON.stringify(s)); return s;
  }
  function demoWrite(d) { localStorage.setItem(DKEY, JSON.stringify(d)); return d; }

  /* ---------------- Supabase ---------------- */
  let session = null;
  try { session = JSON.parse(localStorage.getItem(SKEY) || 'null'); } catch (e) { }

  /* ---------------- 카카오 로그인에서 돌아왔을 때 ----------------
     Supabase 가 주소 뒤 #access_token=... 에 열쇠를 담아 보내준다.
     한 번 받아 보관하고 주소창은 깨끗이 지운다. */
  let authError = '';
  (function catchHash() {
    if (!HAS_SB || !location.hash || location.hash.length < 2) return;
    const p = new URLSearchParams(location.hash.slice(1));
    const tok = p.get('access_token');
    const err = p.get('error_description') || p.get('error');
    if (!tok && !err) return;
    if (tok) {
      session = {
        access_token: tok,
        refresh_token: p.get('refresh_token') || '',
        expires_at: Number(p.get('expires_at') || 0),
        token_type: p.get('token_type') || 'bearer'
      };
      try { localStorage.setItem(SKEY, JSON.stringify(session)); } catch (e) { }
    } else {
      authError = decodeURIComponent(String(err).replace(/\+/g, ' '));
    }
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { }
  })();

  async function auth(path, body) {
    const r = await fetch(C.SUPABASE_URL + '/auth/v1/' + path, {
      method: 'POST',
      headers: { apikey: C.SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error_description || j.msg || j.error || '로그인에 실패했어요');
    return j;
  }
  /* 토큰 다시 받기 — 여러 곳에서 한꺼번에 불러도 한 번만 한다.
     (피드·새 소식·후기 권유가 나란히 돌 때 세 번 불렸다) */
  let refreshing = null;
  async function refresh() {
    if (!session || !session.refresh_token) return false;
    if (refreshing) return await refreshing;
    refreshing = (async () => {
      try {
        const j = await auth('token?grant_type=refresh_token', { refresh_token: session.refresh_token });
        session = j; localStorage.setItem(SKEY, JSON.stringify(j)); return true;
      } catch (e) { session = null; localStorage.removeItem(SKEY); return false; }
      finally { setTimeout(() => { refreshing = null; }, 0); }
    })();
    return await refreshing;
  }

  /* 사진 보관함 요청 — rest() 를 안 거치던 곳들을 한곳으로 모은다.
     ------------------------------------------------------------
     · 401 이면 토큰을 다시 받아 한 번 더 (한 시간 넘게 켜 두면 났다)
     · 인터넷이 끊기면 「Failed to fetch」 대신 쉬운 말
     · 서버가 주는 영어도 사람 말로 */
  async function storageFetch(url, opts, retry) {
    const o = opts || {};
    const h = Object.assign({
      apikey: C.SUPABASE_ANON_KEY,
      Authorization: 'Bearer ' + ((session && session.access_token) || C.SUPABASE_ANON_KEY)
    }, o.headers || {});
    /* ★ 올리는 파일은 「폰에 1년 저장해도 됨」으로 (2026-12-01 사용량 초과).
       안 적으면 보관함이 no-cache 로 담아서, 폰이 같은 사진을 볼 때마다 다시 받았다.
       파일 이름에 시각이 들어가 있어 내용이 바뀌는 일은 없다 — 바꾸면 새 이름이 된다. */
    if ((o.method === 'POST' || o.method === 'PUT') &&
        /\/storage\/v1\/object\/(?!sign\/|list\/|move|copy)/.test(url) &&
        !Object.keys(h).some(k => k.toLowerCase() === 'cache-control')) {
      h['cache-control'] = 'max-age=31536000';
    }
    let r;
    try {
      r = await fetch(url, { method: o.method || 'GET', headers: h, body: o.body });
    } catch (netErr) {
      console.warn('[발자국] 사진 서버에 닿지 못했어요:', netErr);
      const e = new Error('인터넷 연결을 확인해 주세요');
      e.code = 'offline';
      throw e;
    }
    if (r.status === 401 && !retry && session) {
      if (await refresh()) return storageFetch(url, opts, true);
    }
    if (!r.ok) {
      let msg = '';
      try { msg = await r.text(); } catch (e) { }
      try { const j = JSON.parse(msg); msg = j.message || j.error || msg; } catch (e) { }
      const err = new Error(sayWhy(r.status, msg));
      err.status = r.status; err.raw = msg;
      if (r.status === 401 || r.status === 403) err.code = 'noauth';
      if (msg && msg !== err.message) console.warn('[발자국] 사진 서버가 보낸 말:', msg);
      throw err;
    }
    return r;
  }
  /* 서버가 주는 말을 사람 말로.
     트리거가 던지는 한글은 그대로 둔다 — 그게 더 정확하다. */
  function sayWhy(status, msg) {
    const m = String(msg || '');
    if (/[가-힣]/.test(m)) return m;
    if (/row-level security|permission denied/i.test(m) || status === 403) return '권한이 없어요';
    if (/duplicate key|already exists/i.test(m) || status === 409) return '이미 처리됐어요';
    if (/JWT|not authenticated/i.test(m) || status === 401) return '다시 로그인해 주세요';
    if (/foreign key/i.test(m)) return '없어진 것 같아요. 새로고침 해주세요';
    if (/check constraint|violates/i.test(m)) return '넣을 수 없는 값이에요';
    /* 한 번에 넣는 줄들의 칸 이름이 다를 때 — 다시 눌러도 똑같다.
       예전에는 「잠시 뒤 다시 해 주세요」 라고 해서 열두 번 다시 눌렀다. */
    if (/object keys must match/i.test(m)) {
      return '사진·영상을 붙이지 못했어요. 운영진에게 알려 주세요';
    }
    if (status === 404) return '찾지 못했어요';
    return '잠시 뒤 다시 해 주세요';
  }

  async function rest(path, opts, retry) {
    opts = opts || {};
    const h = {
      apikey: C.SUPABASE_ANON_KEY,
      Authorization: 'Bearer ' + ((session && session.access_token) || C.SUPABASE_ANON_KEY),
      'Content-Type': 'application/json'
    };
    if (opts.prefer) h.Prefer = opts.prefer;
    let r;
    try {
      r = await fetch(C.SUPABASE_URL + '/rest/v1/' + path, { method: opts.method || 'GET', headers: h, body: opts.body ? JSON.stringify(opts.body) : undefined });
    } catch (netErr) {
      console.warn('[발자국] 서버에 닿지 못했어요:', netErr);
      const e = new Error('인터넷 연결을 확인해 주세요');
      e.code = 'offline';
      throw e;
    }
    if (r.status === 401 && !retry && session) { if (await refresh()) return rest(path, opts, true); }
    const txt = await r.text();
    let j = null; try { j = txt ? JSON.parse(txt) : null; } catch (e) { j = null; }
    if (!r.ok) {
      const msg = (j && (j.message || j.hint)) || ('요청 실패 (' + r.status + ')');
      /* 영어 원문을 사람 화면에 그대로 띄우지 않는다 —
         「new row violates row-level security policy」 같은 글.
         원문은 콘솔에만 남긴다. */
      const err = new Error(sayWhy(r.status, msg));
      err.status = r.status;
      err.raw = msg;
      /* 로그인이 풀린 것인지 알아보게 표시를 단다 */
      if (r.status === 401 || r.status === 403 || /permission denied|JWT/i.test(msg)) {
        err.code = 'noauth';
      }
      if (msg !== err.message) console.warn('[발자국] 서버가 보낸 말:', msg);
      throw err;
    }
    return j;
  }

  const enc = encodeURIComponent;
  function table(name, order, cols) {
    if (HAS_SB) {
      return {
        list: () => rest(name + '?select=' + (cols || '*') + (order ? '&order=' + order : '')),
        // 비로그인(신청자)은 SELECT 권한이 없으므로 return=minimal 로 넣는다
        create: (o) => session
          ? rest(name, { method: 'POST', body: o, prefer: 'return=representation' }).then(r => (r && r[0]) || o)
          : rest(name, { method: 'POST', body: o, prefer: 'return=minimal' }).then(() => o),
        update: (id, p) => rest(name + '?id=eq.' + enc(id), { method: 'PATCH', body: p, prefer: 'return=representation' }).then(r => r && r[0]),
        remove: (id) => rest(name + '?id=eq.' + enc(id), { method: 'DELETE' })
      };
    }
    return {
      list: async () => {
        const d = demoRead();
        const rows = (d[name] || []).map(r => (('receipt' in r)
          ? Object.assign({}, r, { has_receipt: !!r.receipt, receipt: undefined }) : r));
        if (order) {
          const [col, dir] = order.split('.');
          rows.sort((a, b) => String(a[col] ?? '').localeCompare(String(b[col] ?? '')) * (dir === 'desc' ? -1 : 1));
        }
        return rows;
      },
      create: async (o) => {
        const d = demoRead(); const row = Object.assign({ id: uid(), created_at: new Date().toISOString() }, o);
        d[name] = d[name] || []; d[name].push(row); demoWrite(d); return row;
      },
      update: async (id, p) => {
        const d = demoRead(); const row = (d[name] || []).find(x => x.id === id);
        if (row) Object.assign(row, p); demoWrite(d); return row;
      },
      remove: async (id) => { const d = demoRead(); d[name] = (d[name] || []).filter(x => x.id !== id); demoWrite(d); }
    };
  }

  /* ---------------- 공개 API ---------------- */
  /* 사람 사진 주소 — 받아 둔 것을 다시 쓴다 (화면마다 다시 받지 않게) */
  const AVATAR_CACHE = new Map();

  const DB = {
    mode: HAS_SB ? 'supabase' : 'demo',
    isDemo: () => !HAS_SB,
    /* 로그인한 상태인가 — 운영진이든 구성원이든 열쇠는 하나다 */
    isAuthed: () => HAS_SB ? !!(session && session.access_token)
      : (localStorage.getItem('baljaguk.demoAuth') === '1' || localStorage.getItem('baljaguk.demoLogin') === '1'),

    /* 비상 로그인 — 카카오가 막혔을 때만 쓰는 공유 계정.
       이메일·비밀번호를 그때그때 받아서 쓰고, 어디에도 저장하지 않는다. */
    async login(password, email) {
      if (!HAS_SB) {
        /* 체험 모드에는 지킬 비밀이 없다. 명부의 운영진으로 들어간 것처럼 둔다 */
        const d = demoRead();
        const admin = (d.members || []).find(m => m.role === 'admin' && m.status !== 'left');
        if (!admin) throw new Error('체험 명부에 운영진이 없어요');
        localStorage.setItem('baljaguk.demoAuth', '1');
        localStorage.setItem('baljaguk.demoLogin', '1');
        localStorage.setItem('baljaguk.demoMe', admin.id);
        return true;
      }
      const j = await auth('token?grant_type=password', {
        email: String(email || C.ADMIN_EMAIL), password: String(password)
      });
      session = j; localStorage.setItem(SKEY, JSON.stringify(j)); return true;
    },
    logout() {
      if (HAS_SB) { session = null; localStorage.removeItem(SKEY); }
      else localStorage.removeItem('baljaguk.demoAuth');
    },

    settings: {
      async get() {
        if (!HAS_SB) return demoRead().settings;
        const rows = await rest('club_settings?select=*&id=eq.1');
        return (rows && rows[0]) || Object.assign({ id: 1, form_open: true }, C.FALLBACK);
      },
      async save(patch) {
        if (!HAS_SB) { const d = demoRead(); Object.assign(d.settings, patch); demoWrite(d); return d.settings; }
        const rows = await rest('club_settings?id=eq.1', { method: 'PATCH', body: patch, prefer: 'return=representation' });
        return rows && rows[0];
      }
    },

    // 입금증(receipt)은 목록에서 제외 — 열어볼 때만 따로 받아온다
    applications: table('applications', 'created_at.desc',
      'id,created_at,name,student_id,department,phone,motivation,status,note,reviewed_at,has_receipt'),
    members: table('members', 'created_at.asc'),
    events: table('events', 'date.desc'),
    attendance: table('attendance'),
    finance: table('finance', 'date.desc',
      'id,created_at,date,kind,category,amount,memo,member_id,has_receipt'),
    campaigns: table('campaigns', 'created_at.desc'),
    donations: table('donations', 'date.desc'),
    surveys: table('survey_responses', 'created_at.desc'),
    id1365: table('member_1365', 'name.asc'),
    payouts: table('shelter_payouts', 'date.desc',
      'id,created_at,place,amount,date,memo,has_photo'),

    /* ---------------- 구성원 로그인 (카카오) ----------------
       체험 모드에서는 카카오를 거치지 않고 바로 로그인한 척한다. */
    authError: () => authError,

    kakaoLogin(returnTo, opts) {
      const back = returnTo || (location.origin + location.pathname);
      if (!HAS_SB) {
        localStorage.setItem('baljaguk.demoLogin', '1');
        location.href = back;
        return;
      }
      /* 이메일·프로필 사진은 안 받는다 (카카오 비즈 앱이라야 주는 항목).
         scopes(복수)는 기본값에 더하기만 하고, scope(단수)라야 통째로 바뀐다. */
      location.href = C.SUPABASE_URL + '/auth/v1/authorize?provider=kakao' +
        '&scope=' + enc('profile_nickname') +
        /* pick:true 면 카카오가 **어느 계정으로 들어갈지 다시 묻는다.**
           안드로이드 크롬은 예전 카카오계정이 남아 있어 그냥 그쪽으로
           들어가 버린다 — 그래서 「다른 계정과 이어져 있어요」가 떴다. */
        ((opts && opts.pick) ? '&prompt=' + enc('login') : '') +
        '&redirect_to=' + enc(back);
    },

    /* 운영진이 카카오 연결만 푼다 — 글·댓글·봉사 기록은 그대로 */
    async unlinkMember(id) {
      if (!HAS_SB) {
        const d = cdemo();
        const m = (d.members || []).filter(x => x.id === id)[0];
        if (m) { m.auth_user_id = null; demoWrite(d); }
        return { ok: !!m, name: m && m.name };
      }
      return await rest('rpc/unlink_member', { method: 'POST', body: { p_id: id } });
    },

    /* 이 사람이 운영진인가 — 데이터베이스에 직접 물어본다 */
    async isAdmin() {
      if (!HAS_SB) {
        /* 체험 모드도 실제와 똑같이 명부의 역할을 따른다.
           비상 로그인(demoAuth)으로 들어온 경우만 예외로 통과시킨다. */
        const id = localStorage.getItem('baljaguk.demoMe');
        if (id) {
          const m = (demoRead().members || []).find(x => x.id === id);
          return !!(m && m.role === 'admin' && m.status !== 'left');
        }
        return localStorage.getItem('baljaguk.demoAuth') === '1';
      }
      if (!session || !session.access_token) return false;
      try { return !!(await rest('rpc/is_admin', { method: 'POST', body: {} })); }
      catch (e) { return false; }
    },

    /* 카카오에서 받아온 닉네임 — 열쇠 안에 들어 있다 */
    authNickname() {
      if (!HAS_SB) return localStorage.getItem('baljaguk.demoLogin') === '1' ? '카카오친구' : '';
      if (!session || !session.access_token) return '';
      try {
        const raw = session.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
        const txt = decodeURIComponent(Array.prototype.map.call(
          atob(raw + '='.repeat((4 - raw.length % 4) % 4)),
          c => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2)).join(''));
        const m = JSON.parse(txt).user_metadata || {};
        return String(m.name || m.full_name || m.preferred_username || '').trim();
      } catch (e) { return ''; }
    },

    memberLogout() {
      /* 받아 둔 사진 주소도 치운다 — 다음 사람에게 남지 않게 */
      try { window.dispatchEvent(new Event('baljaguk:logout')); } catch (e) { }
      if (!HAS_SB) {
        localStorage.removeItem('baljaguk.demoLogin');
        localStorage.removeItem('baljaguk.demoMe');
        return;
      }
      session = null;
      try { localStorage.removeItem(SKEY); } catch (e) { }
    },

    /* 내가 누구인지 — 연락처·학번은 안 내려온다 */
    async me() {
      if (!HAS_SB) {
        if (localStorage.getItem('baljaguk.demoLogin') !== '1') return { login: false };
        const id = localStorage.getItem('baljaguk.demoMe');
        const m = id && (demoRead().members || []).find(x => x.id === id);
        return m
          ? {
            login: true, linked: true, id: m.id, name: m.name, role: m.role,
            status: m.status, photo: m.photo_path || null, joined_on: m.joined_on || null
          }
          : { login: true, linked: false };
      }
      if (!session) return { login: false };
      return await rest('rpc/me', { method: 'POST', body: {} });
    },

    /* 카카오 계정을 명부의 내 이름에 잇기 (이름 + 휴대폰 뒤 4자리) */
    async claimMember(name, last4) {
      if (!HAS_SB) {
        const digits = String(last4 || '').replace(/[^0-9]/g, '');
        const hit = (demoRead().members || []).filter(m =>
          String(m.name).trim() === String(name).trim() && m.status !== 'left' &&
          digits && String(m.phone || '').replace(/[^0-9]/g, '').slice(-4) === digits);
        if (hit.length !== 1) return { ok: false, why: hit.length ? 'many' : 'nomatch' };
        localStorage.setItem('baljaguk.demoMe', hit[0].id);
        return { ok: true, name: hit[0].name, role: hit[0].role };
      }
      return await rest('rpc/claim_member', {
        method: 'POST', body: { p_name: String(name || '').trim(), p_last4: String(last4 || '').trim() }
      });
    },

    /* ---------- 내 활동 (본인 것만) ---------- */
    /* 확정된 봉사만 센다. 다른 사람 기록도, 내 연락처도 내려오지 않는다 */
    async myActivity() {
      if (!HAS_SB) {
        const id = localStorage.getItem('baljaguk.demoMe');
        if (!id) return null;
        const d = demoRead();
        const mine = (d.attendance || [])
          .filter(a => a.member_id === id)
          .map(a => (d.events || []).find(e => e.id === a.event_id))
          .filter(e => e && e.confirmed_at)
          .map(e => ({
            event_id: e.id, date: e.date, title: e.title, place: e.place,
            unit: e.credit_unit === 'kg' ? 'kg' : 'won',
            per: Number(e.credit_per_person) || 0
          }))
          .sort((a, b) => String(b.date).localeCompare(String(a.date)));
        const byplace = {};
        mine.filter(r => r.per > 0).forEach(r => {
          const k = r.place + '|' + r.unit;
          const g = byplace[k] = byplace[k] || { place: r.place, unit: r.unit, times: 0, credit: 0 };
          g.times += 1; g.credit += r.per;
        });
        return {
          times: mine.length,
          last_date: mine.length ? mine[0].date : null,
          credit_total: mine.filter(r => r.unit !== 'kg').reduce((t, r) => t + r.per, 0),
          credit_total_kg: mine.filter(r => r.unit === 'kg').reduce((t, r) => t + r.per, 0),
          places: Object.keys(byplace).map(k => byplace[k]).sort((a, b) => b.credit - a.credit),
          records: mine
        };
      }
      return await rest('rpc/my_activity', { method: 'POST', body: {} });
    },

    /* 이번 학기 설문 회차 */
    surveyTopic: () => C.SURVEY_TOPIC || '2026-2',

    /* 신청 접수 (비로그인 상태에서 호출) */
    async apply(form) {
      const row = {
        name: form.name, student_id: form.student_id, department: form.department,
        phone: form.phone, motivation: form.motivation, receipt: form.receipt || '', status: 'pending'
      };
      /* 어느 기수의 신청인지 같이 남긴다.
         실제 데이터베이스에서는 트리거가 채워주고, 체험 모드에서는 여기서 채운다. */
      if (!HAS_SB) {
        try {
          const s = await DB.settings.get();
          row.generation = String((s && s.generation) || '').trim();
        } catch (e) { }
      }
      return DB.applications.create(row);
    },

    /* 설문 응답 접수 (비로그인 상태에서 호출) */
    async submitSurvey(form) {
      return DB.surveys.create({
        topic: DB.surveyTopic(),
        name: String(form.name || '').trim(),
        station: String(form.station || '').trim(),
        opinion: String(form.opinion || '').trim(),
        party: ['yes', 'no', 'maybe'].includes(form.party) ? form.party : 'maybe'
      });
    },

    /* ---------- 후원금 현황 (공개 페이지) ---------- */
    /* 금액·인원수만 내려받는다. 이름·연락처는 서버에서 아예 빼고 준다 */
    async publicFunds() {
      if (!HAS_SB) {
        const d = demoRead();
        const rows = (d.events || [])
          .filter(e => e.confirmed_at && Number(e.credit_per_person) > 0)
          .map(e => {
            const att = (d.attendance || []).filter(a => a.event_id === e.id);
            const nameOf = id => ((d.members || []).find(m => m.id === id) || {}).name;
            const names = att.map(a => nameOf(a.member_id)).filter(Boolean).sort();
            const per = Number(e.credit_per_person);
            const unit = e.credit_unit === 'kg' ? 'kg' : 'won';
            return { date: e.date, place: e.place, unit, people: att.length, per, amount: att.length * per, names };
          })
          .filter(r => r.people > 0)
          .sort((a, b) => String(b.date).localeCompare(String(a.date)));
        const pays = d.shelter_payouts || [];
        /* 돈과 사료는 섞지 않는다 — 봉사지 × 단위로 따로 센다 */
        const map = {};
        const get = (pl, u) => {
          const k = pl + '|' + u;
          return (map[k] = map[k] || { place: pl, unit: u, saved: 0, paid: 0, remain: 0 });
        };
        rows.forEach(r => { get(r.place, r.unit).saved += r.amount; });
        pays.forEach(p => { get(p.place, p.unit === 'kg' ? 'kg' : 'won').paid += Number(p.amount) || 0; });
        const places = Object.keys(map).map(k => {
          map[k].remain = map[k].saved - map[k].paid;
          return map[k];
        }).sort((a, b) => b.remain - a.remain);
        const tally = {};
        (d.events || []).filter(e => e.confirmed_at && Number(e.credit_per_person) > 0).forEach(e => {
          (d.attendance || []).filter(a => a.event_id === e.id).forEach(a => {
            const m = (d.members || []).find(x => x.id === a.member_id);
            if (m) tally[m.name] = (tally[m.name] || 0) + 1;
          });
        });
        const helpers = Object.keys(tally).map(n => ({ name: n, times: tally[n] }))
          .sort((a, b) => b.times - a.times || a.name.localeCompare(b.name, 'ko'));
        return {
          generated_at: new Date().toISOString(),
          total_saved: places.filter(p => p.unit !== 'kg').reduce((t, p) => t + p.saved, 0),
          total_paid: places.filter(p => p.unit !== 'kg').reduce((t, p) => t + p.paid, 0),
          total_saved_kg: places.filter(p => p.unit === 'kg').reduce((t, p) => t + p.saved, 0),
          total_paid_kg: places.filter(p => p.unit === 'kg').reduce((t, p) => t + p.paid, 0),
          total_helpers: helpers.length,
          total_visits: helpers.reduce((t, h) => t + h.times, 0),
          helpers,
          places, entries: rows,
          payouts: pays.map(p => ({
            id: p.id, date: p.date, place: p.place, amount: p.amount,
            unit: p.unit === 'kg' ? 'kg' : 'won',
            memo: p.memo, has_photo: !!p.photo
          })),
          campaigns: (d.campaigns || []).map(c => Object.assign({}, c, {
            raised: (d.donations || []).filter(x => x.campaign_id === c.id)
              .reduce((t, x) => t + (Number(x.amount) || 0), 0),
            donors: (d.donations || []).filter(x => x.campaign_id === c.id).length
          }))
        };
      }
      return await rest('rpc/public_funds', { method: 'POST', body: {} });
    },

    /* ---------- 1365 회원명부 등록 ---------- */
    /* 이름으로 내 정보 찾기 — 전화번호는 가운데를 가린 채로만 돌려준다 */
    async id1365Lookup(name) {
      const nm = String(name || '').trim();
      if (!nm) return [];
      if (!HAS_SB) {
        const d = demoRead();
        const mask = v => {
          const x = String(v || '').replace(/\D/g, '');
          return x.length >= 7 ? x.slice(0, 3) + '-****-' + x.slice(-4) : null;
        };
        return (d.members || []).filter(m => String(m.name).trim() === nm).map(m => {
          const r = (d.member_1365 || []).find(x => x.member_id === m.id);
          return {
            student_id: m.student_id,
            phone_mask: mask((r && r.phone) || m.phone),
            birth: (r && r.birth) || null,
            portal_id: (r && r.portal_id) || null,
            submitted: !!r,
            updated_at: (r && (r.updated_at || r.created_at)) || null
          };
        });
      }
      return await rest('rpc/id1365_lookup', { method: 'POST', body: { p_name: nm } }) || [];
    },
    /* 제출 (다시 내면 덮어쓴다) */
    async id1365Submit(v) {
      const name = String(v.name || '').trim();
      const sid = String(v.student_id || '').trim();
      const birth = String(v.birth || '').trim();
      const portal = String(v.portal_id || '').trim();
      const phone = String(v.phone || '').trim();
      if (!HAS_SB) {
        const d = demoRead();
        const st = DB.id1365State(d.settings || {});
        if (!st.open) return 'closed';
        const hits = (d.members || []).filter(m => String(m.name).trim() === name && (!sid || m.student_id === sid));
        if (!hits.length) return 'nomatch';
        if (hits.length > 1) return 'many';
        if (!birth) return 'nobirth';
        if (!portal) return 'noportal';
        const m = hits[0];
        d.member_1365 = d.member_1365 || [];
        const prev = d.member_1365.find(x => x.member_id === m.id);
        const ph = phone || (prev && prev.phone) || m.phone || '';
        if (!ph) return 'nophone';
        const row = {
          member_id: m.id, name: m.name, student_id: m.student_id,
          birth, portal_id: portal, phone: ph, updated_at: new Date().toISOString()
        };
        if (prev) Object.assign(prev, row);
        else d.member_1365.push(Object.assign({ id: uid(), created_at: new Date().toISOString() }, row));
        demoWrite(d);
        return 'ok';
      }
      return await rest('rpc/id1365_submit', {
        method: 'POST',
        body: { p_name: name, p_sid: sid, p_birth: birth || null, p_portal: portal, p_phone: phone }
      });
    },

    /* ---------- 봉사모임 신청 폼 (모임마다 고유 주소) ---------- */
    async eventPublic(id) {
      if (!HAS_SB) {
        const d = demoRead();
        const e = (d.events || []).find(x => x.id === id);
        if (!e) return null;
        const att = (d.attendance || []).filter(a => a.event_id === id);
        const names = att.map(a => ((d.members || []).find(m => m.id === a.member_id) || {}).name).filter(Boolean);
        return Object.assign({}, e, { taken: att.length, names });
      }
      const rows = await rest('rpc/event_public', { method: 'POST', body: { p_id: id } });
      return (rows && rows[0]) || null;
    },
    async eventWho(name) {
      if (!HAS_SB) {
        const d = demoRead();
        return (d.members || []).filter(m => String(m.name).trim() === String(name).trim())
          .map(m => ({ student_id: m.student_id }));
      }
      return await rest('rpc/event_who', { method: 'POST', body: { p_name: name } }) || [];
    },
    async eventSignup(eventId, name, sid) {
      if (!HAS_SB) {
        const d = demoRead();
        const e = (d.events || []).find(x => x.id === eventId);
        if (!e) return 'noevent';
        if (e.signup_open === false) return 'closed';
        if (e.signup_open_at && Date.now() < Date.parse(e.signup_open_at)) return 'before';
        const hits = (d.members || []).filter(m => String(m.name).trim() === String(name).trim()
          && (!sid || m.student_id === sid));
        if (!hits.length) return 'nomatch';
        if (hits.length > 1) return 'many';
        const att = d.attendance || (d.attendance = []);
        if (att.some(a => a.event_id === eventId && a.member_id === hits[0].id)) return 'dup';
        const taken = att.filter(a => a.event_id === eventId).length;
        if (e.capacity && taken >= e.capacity) return 'full';
        att.push({ id: uid(), event_id: eventId, member_id: hits[0].id, hours: 0, created_at: new Date().toISOString() });
        demoWrite(d); return 'ok';
      }
      return await rest('rpc/event_signup', { method: 'POST', body: { p_event: eventId, p_name: name, p_sid: sid || '' } });
    },

    /* 설문 응답 본인 수정 — 이름이 똑같은 응답만 찾아준다 */
    async surveyLookup(name) {
      const nm = String(name || '').trim();
      if (!nm) return [];
      if (!HAS_SB) {
        const d = demoRead();
        return (d.survey_responses || [])
          .filter(r => r.topic === DB.surveyTopic() && String(r.name || '').trim() === nm)
          .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
      }
      return await rest('rpc/survey_lookup', {
        method: 'POST', body: { p_name: nm, p_topic: DB.surveyTopic() }
      }) || [];
    },
    async surveyEdit(id, patch) {
      if (!HAS_SB) {
        const d = demoRead();
        const row = (d.survey_responses || []).find(r => r.id === id);
        if (row) Object.assign(row, {
          station: String(patch.station || '').trim(),
          opinion: String(patch.opinion || '').trim(),
          party: ['yes', 'no', 'maybe'].includes(patch.party) ? patch.party : row.party
        });
        demoWrite(d); return row;
      }
      await rest('rpc/survey_edit', {
        method: 'POST', prefer: 'return=minimal',
        body: { p_id: id, p_station: patch.station || '', p_opinion: patch.opinion || '', p_party: patch.party || '' }
      });
      return true;
    },

    /* 승인 → 구성원 생성 (+ 회비 합산)
       같은 신청서를 두 번 승인해도 구성원이 중복으로 생기지 않는다 */
    async approve(app, opts) {
      opts = opts || {};
      const already = (await DB.members.list()).find(m =>
        m.application_id === app.id ||
        (m.name === app.name && String(m.student_id || '') === String(app.student_id || '')));

      const member = already || await DB.members.create({
        name: app.name, student_id: app.student_id, department: app.department, phone: app.phone,
        role: 'member', status: 'active', joined_on: today(), application_id: app.id, memo: ''
      });
      await DB.applications.update(app.id, { status: 'approved', reviewed_at: new Date().toISOString() });

      let feeError = null;
      if (opts.fee > 0 && !already) {
        try { await DB.addFeeIncome(Number(opts.fee)); }
        catch (e) { feeError = e.message || '회비를 재정에 더하지 못했어요'; }
      }
      return { member, feeError, already: !!already };
    },
    /* 가입비는 새 내역을 만들지 않고 기존 '동아리비' 수입 한 줄에 더한다 */
    async addFeeIncome(fee) {
      // 운영진 여러 명이 동시에 승인해도 금액이 덮어써지지 않도록 DB 안에서 더한다
      if (HAS_SB) {
        try {
          await rest('rpc/add_fee_income', { method: 'POST', body: { fee }, prefer: 'return=minimal' });
          return true;
        } catch (e) { /* 함수가 아직 없으면 아래 방식으로 처리 */ }
      }
      const rows = await DB.finance.list();
      const pool = rows.filter(f => f.kind === 'income' && /동아리비|회비/.test(f.category || ''));
      // 기수가 바뀌어 새 항목을 만들었다면 그 최신 항목에 더한다
      pool.sort((a, b) => String(b.date).localeCompare(String(a.date)) ||
        String(b.created_at).localeCompare(String(a.created_at)));
      const row = pool[0];
      if (!row) {
        return DB.finance.create({
          date: today(), kind: 'income', category: '동아리비 (1명)',
          amount: fee, memo: '', member_id: null
        });
      }
      const patch = { amount: (Number(row.amount) || 0) + fee };
      const m = String(row.category || '').match(/^(.*?)\((\d+)\s*명\)\s*$/);
      if (m) patch.category = m[1] + '(' + (Number(m[2]) + 1) + '명)';
      return DB.finance.update(row.id, patch);
    },

    async reject(app, reason) {
      return DB.applications.update(app.id, { status: 'rejected', note: reason || '', reviewed_at: new Date().toISOString() });
    },

    /* 일정별 참여 저장: rows = [{member_id, hours}] */
    async saveAttendance(eventId, rows) {
      const cur = (await DB.attendance.list()).filter(a => a.event_id === eventId);
      const keep = new Set(rows.map(r => r.member_id));
      let removed = 0;
      for (const a of cur) if (!keep.has(a.member_id)) { await DB.attendance.remove(a.id); removed += 1; }
      for (const r of rows) {
        const ex = cur.find(a => a.member_id === r.member_id);
        if (ex) { if (Number(ex.hours) !== Number(r.hours)) await DB.attendance.update(ex.id, { hours: Number(r.hours) || 0 }); }
        else await DB.attendance.create({ event_id: eventId, member_id: r.member_id, hours: Number(r.hours) || 0 });
      }
      /* 체험 모드도 실서버 트리거와 같게 — 누가 빠지면 대기자가 올라간다.
         (확정됐거나 지난 봉사는 promoteWait 안에서 막는다) */
      if (!HAS_SB && removed) {
        const d = cdemo();
        let moved = false;
        for (let i = 0; i < removed; i++) { if (promoteWait(d, eventId)) moved = true; else break; }
        if (moved) demoWrite(d);
      }
    },

    /* ------------------------------------------------------------
       실시간 동기화
       · Supabase: Realtime 웹소켓 구독 (되면 즉시, 안 되면 폴링)
       · 체험 모드: 같은 브라우저의 다른 탭과 동기화
       onChange() 가 불리면 화면 쪽에서 다시 불러오면 됩니다.
       ------------------------------------------------------------ */
    live(onChange, pollMs) {
      let stopped = false;
      let interval = pollMs || 7000;
      let timer = null;

      /* info 를 같이 넘긴다 — 무엇이 바뀌었는지 알면
         화면 전체를 다시 그리지 않고 그 카드만 고칠 수 있다.
         info 가 null 이면 「뭔가 바뀌었는데 뭔지는 모름」 = 전체 갱신 */
      const fire = info => { if (!stopped && !document.hidden) onChange(info || null); };
      const loop = () => { clearInterval(timer); timer = setInterval(() => fire(null), interval); };
      loop();
      /* 앱을 다시 보면 놓친 것을 한 번에 받아온다 */
      document.addEventListener('visibilitychange', () => { if (!document.hidden) fire(null); });
      window.addEventListener('focus', () => fire(null));

      if (!HAS_SB) {
        window.addEventListener('storage', e => { if (e.key === DKEY) fire(null); });
        return () => { stopped = true; clearInterval(timer); };
      }

      // --- Supabase Realtime (실패해도 위 폴링이 계속 돌아갑니다) ---
      let ws = null, hb = null, tries = 0;
      const connect = () => {
        if (stopped || tries > 3) return;
        tries++;
        try {
          const base = C.SUPABASE_URL.replace(/^http/, 'ws');
          ws = new WebSocket(base + '/realtime/v1/websocket?apikey=' + encodeURIComponent(C.SUPABASE_ANON_KEY) + '&vsn=1.0.0');
        } catch (e) { return; }
        const topic = 'realtime:baljaguk';
        let ref = 0;
        const send = (event, payload) => { try { ws.send(JSON.stringify({ topic, event, payload: payload || {}, ref: String(++ref) })); } catch (e) { } };

        ws.onopen = () => {
          tries = 0;
          send('phx_join', {
            config: {
              broadcast: { self: false }, presence: { key: '' },
              postgres_changes: [{ event: '*', schema: 'public' }]
            },
            access_token: session && session.access_token
          });
          if (session && session.access_token) send('access_token', { access_token: session.access_token });
          clearInterval(hb);
          hb = setInterval(() => {
            try { ws.send(JSON.stringify({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: String(++ref) })); } catch (e) { }
          }, 25000);
          interval = 25000; loop();   // 실시간이 붙었으면 폴링은 느슨하게
        };
        ws.onmessage = (m) => {
          let msg = null; try { msg = JSON.parse(m.data); } catch (e) { return; }
          if (!msg || msg.event !== 'postgres_changes') return;
          /* 무엇이 바뀌었는지까지 넘긴다 */
          const d = msg.payload && msg.payload.data;
          if (!d) return fire(null);
          fire({
            table: d.table,
            type: String(d.type || '').toLowerCase(),   /* insert · update · delete */
            row: d.record || d.old_record || null,
            old: d.old_record || null
          });
        };
        const down = () => {
          clearInterval(hb);
          interval = 7000; loop();    // 실시간이 끊기면 다시 촘촘한 폴링으로
          if (!stopped) setTimeout(connect, 4000);
        };
        ws.onclose = down;
        ws.onerror = () => { try { ws.close(); } catch (e) { } };
      };
      connect();

      return () => { stopped = true; clearInterval(timer); clearInterval(hb); try { ws && ws.close(); } catch (e) { } };
    },

    /* 사진 한 장만 따로 받아오기 */
    async getReceipt(table, id, col) {
      col = col || 'receipt';
      if (!HAS_SB) {
        const d = demoRead();
        const row = (d[table] || []).find(x => x.id === id);
        return (row && row[col]) || '';
      }
      const rows = await rest(table + '?select=' + col + '&id=eq.' + enc(id));
      return (rows && rows[0] && rows[0][col]) || '';
    },

    /* 전달 기록 사진 — 공개 페이지에서도 한 장씩 받아간다 */
    async payoutPhoto(id) {
      if (!HAS_SB) {
        const d = demoRead();
        const row = (d.shelter_payouts || []).find(x => x.id === id);
        return (row && row.photo) || '';
      }
      return await rest('rpc/public_payout_photo', { method: 'POST', body: { p_id: id } }) || '';
    },

    resetDemo() { localStorage.removeItem(DKEY); localStorage.removeItem('baljaguk.demoAuth'); },
    uid, today
  };

  /* 설문 접수 가능 여부 */
  DB.surveyState = function (s) {
    s = s || {};
    if (s.survey_open === false) return { open: false, why: 'manual' };
    if (s.survey_close_at && Date.now() >= Date.parse(s.survey_close_at)) return { open: false, why: 'closed', at: s.survey_close_at };
    return { open: true, until: s.survey_close_at || null };
  };

  /* 1365 명부 접수 가능 여부 */
  DB.id1365State = function (s) {
    s = s || {};
    if (s.id1365_open === false) return { open: false, why: 'manual' };
    if (s.id1365_close_at && Date.now() >= Date.parse(s.id1365_close_at)) {
      return { open: false, why: 'closed', at: s.id1365_close_at };
    }
    return { open: true, until: s.id1365_close_at || null };
  };

  /* 폼 접수 가능 여부 (예약 마감 포함) */
  DB.formState = function (s, approvedCount) {
    const now = Date.now();
    if (s.form_open === false) return { open: false, why: 'manual' };
    if (s.form_open_at && now < Date.parse(s.form_open_at)) return { open: false, why: 'before', at: s.form_open_at };
    if (s.form_close_at && now >= Date.parse(s.form_close_at)) return { open: false, why: 'closed', at: s.form_close_at };
    if (s.capacity && approvedCount != null && approvedCount >= s.capacity) return { open: false, why: 'full' };
    return { open: true, until: s.form_close_at || null };
  };

  /* ============================================================
     커뮤니티 — 피드·댓글·반응
     실제 모드는 서버 함수가 모아서 내려준다 (연락처·학번은 안 실린다).
     체험 모드는 같은 모양을 브라우저 안에서 만든다.
     ============================================================ */

  const REACTIONS = ['heart', 'paw', 'haha', 'moved', 'clap'];

  /* 체험 모드 저장소 — 없으면 빈 칸을 만들어 둔다 */
  function cdemo() {
    const d = demoRead();
    ['posts', 'post_photos', 'comments', 'reactions',
      'polls', 'poll_options', 'poll_votes', 'event_waitlist', 'member_notices',
      'animals', 'post_animals', 'reports', 'checkins',
      'survey_responses', 'member_1365'].forEach(k => { if (!d[k]) d[k] = []; });
    return d;
  }
  const myDemoId = () => localStorage.getItem('baljaguk.demoMe') || '';
  /* 자리가 나면 먼저 신청한 대기자를 올린다 — 서버 트리거와 같은 규칙.
     확정됐거나 지난 봉사에서는 올리지 않는다. 안 간 사람이 실적에 잡히면 안 된다. */
  function promoteWait(d, eventId) {
    const e = (d.events || []).find(x => x.id === eventId);
    if (!e) return false;
    const cap = Number(e.capacity) || 0;
    if (!cap) return false;
    if (e.confirmed_at) return false;
    if (String(e.date) < today()) return false;

    const taken = (d.attendance || []).filter(a => a.event_id === eventId).length;
    if (taken >= cap) return false;
    const wl = (d.event_waitlist || []).filter(w => w.event_id === eventId)
      .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
    if (!wl.length) return false;

    d.attendance.push({ id: uid(), event_id: eventId, member_id: wl[0].member_id, hours: 0 });
    d.event_waitlist = d.event_waitlist.filter(w => w.id !== wl[0].id);
    d.member_notices = d.member_notices || [];
    d.member_notices.push({
      id: uid(), created_at: new Date().toISOString(), member_id: wl[0].member_id,
      kind: 'promoted', detail: String(e.date).slice(5).replace('-', '월 ') + '일 ' + (e.place || '봉사'),
      event_id: eventId
    });
    return true;
  }

  const pollClosed = q => !!(q && (q.closed_at ||
    (q.closes_at && Date.parse(q.closes_at) < Date.now())));
  function demoMember(id) {
    const m = (demoRead().members || []).find(x => x.id === id);
    return m ? { id: m.id, name: m.name, role: m.role, photo: m.photo_path || null } : null;
  }

  /* 체험 모드에서 글 한 줄을 실제 모드와 같은 모양으로 */
  function demoPostRow(d, p, meId) {
    const rs = d.reactions.filter(r => r.post_id === p.id);
    const counts = {};
    rs.forEach(r => { counts[r.kind] = (counts[r.kind] || 0) + 1; });
    const poll = d.polls.find(q => q.post_id === p.id);
    return {
      id: p.id, created_at: p.created_at, type: p.type, event_id: p.event_id || null,
      place: p.place || null, date: p.date || null,
      body: (p.hidden && p.author_id !== meId) ? '' : p.body,
      pinned: !!p.pinned, hidden: !!p.hidden, edited_at: p.edited_at || null,
      /* 임시 저장 — 아직 안 올린 설문 (운영진만 본다) */
      draft: !!p.draft,
      /* 발자국 이야기 — 아이 정보 한 덩어리 */
      story: p.story || null,
      insta_ok: !!p.insta_ok,
      mine: p.author_id === meId,
      author: demoMember(p.author_id),
      praised: p.praised_member_id ? demoMember(p.praised_member_id) : null,
      fame: p.type === 'fame' ? Object.assign({ rank: p.fame_rank || null }, demoMember(p.honored_member_id || p.author_id) || {}) : null,
      question: !!p.is_question,
      solved: !!p.solved_at,
      answers: p.is_question
        ? d.comments.filter(c => c.post_id === p.id && !c.hidden).length : null,
      best: p.best_comment_id
        ? String((d.comments.find(c => c.id === p.best_comment_id) || {}).body || '').slice(0, 60)
        : null,
      best_id: p.best_comment_id || null,
      animals: (d.post_animals || []).filter(x => x.post_id === p.id)
        .map(x => (d.animals || []).find(a => a.id === x.animal_id))
        .filter(Boolean)
        .map(a => ({ id: a.id, name: a.name, adopted: !!a.adopted_at }))
        .sort((x, y) => x.name.localeCompare(y.name, 'ko')),
      photos: d.post_photos.filter(f => f.post_id === p.id)
        .sort((a, b) => a.sort - b.sort).map(f => f.path),
      /* 실서버와 같은 모양 — 어느 것이 영상인지 · 작은 사진이 있는지 */
      media: d.post_photos.filter(f => f.post_id === p.id)
        .sort((a, b) => a.sort - b.sort)
        .map(f => ({
          path: f.path, kind: f.kind || 'photo',
          poster: f.poster || null, thumb: f.thumb || null
        })),
      comment_count: d.comments.filter(c => c.post_id === p.id && !c.hidden).length,
      recent_comments: d.comments
        .filter(c => c.post_id === p.id && !c.hidden)
        .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
        .slice(-2)
        .map(c => {
          /* 실서버와 같은 모양 — 이름만이 아니라 누구인지까지.
             이름 글자만 주면 아바타를 눌러도 누구인지 알 수 없다 */
          const w = demoMember(c.author_id) || {};
          return {
            id: c.id, created_at: c.created_at, body: c.body,
            mine: c.author_id === meId,
            author: { id: w.id, name: w.name || '?', role: w.role, photo: w.photo }
          };
        }),
      reactions: counts,
      my_reactions: rs.filter(r => r.member_id === meId).map(r => r.kind),
      /* 퀴즈는 발표 전까지 정답도 분포도 내보내지 않는다 (실서버 feed() 와 같은 규칙) */
      poll: poll ? (function () {
        const quiz = !!poll.answer_option_id;
        const shown = !quiz || !!poll.revealed_at;
        const mine_ = d.poll_votes.filter(v => v.post_id === p.id);
        return {
          question: poll.question, multi: !!poll.multi, anonymous: !!poll.anonymous,
          closes_at: poll.closes_at || null, closed_at: poll.closed_at || null,
          quiz: quiz,
          reveal_at: poll.reveal_at || null,
          revealed: !!poll.revealed_at,
          answer: poll.revealed_at ? poll.answer_option_id : null,
          voters: shown ? new Set(mine_.map(v => v.member_id)).size : null,
          correct: quiz && poll.revealed_at
            ? mine_.filter(v => v.option_id === poll.answer_option_id).length : null,
          options: d.poll_options.filter(o => o.post_id === p.id)
            .sort((a, b) => a.sort - b.sort).map(o => ({
              id: o.id, label: o.label,
              votes: shown ? d.poll_votes.filter(v => v.option_id === o.id).length : null,
              mine: d.poll_votes.some(v => v.option_id === o.id && v.member_id === meId)
            }))
        };
      })() : null
    };
  }

  /* ---------- 운영진 할 일 ---------- */
  /* ---------- 알림 ---------- */
  DB.push = {
    async subscribe(endpoint, p256dh, auth) {
      if (!HAS_SB) {
        try { localStorage.setItem('baljaguk.pushDemo', endpoint); } catch (e) { }
        return true;
      }
      return await rest('rpc/push_subscribe', {
        method: 'POST',
        body: { p_endpoint: endpoint, p_p256dh: p256dh, p_auth: auth }
      });
    },

    async unsubscribe(endpoint) {
      if (!HAS_SB) {
        try { localStorage.removeItem('baljaguk.pushDemo'); } catch (e) { }
        return true;
      }
      return await rest('rpc/push_unsubscribe', {
        method: 'POST', body: { p_endpoint: endpoint }
      });
    },

    /* 종류별 끄고 켜기 — 이 기기 것만 */
    async prefs(endpoint) {
      if (!HAS_SB) {
        try { return JSON.parse(localStorage.getItem('baljaguk.pushPrefs') || 'null'); }
        catch (e) { return null; }
      }
      return await rest('rpc/push_prefs', { method: 'POST', body: { p_endpoint: endpoint } });
    },

    async setPref(endpoint, key, on) {
      if (!HAS_SB) {
        let v = {};
        try { v = JSON.parse(localStorage.getItem('baljaguk.pushPrefs') || '{}'); } catch (e) { }
        v[key] = !!on;
        try { localStorage.setItem('baljaguk.pushPrefs', JSON.stringify(v)); } catch (e) { }
        return true;
      }
      return await rest('rpc/push_prefs_set', {
        method: 'POST', body: { p_endpoint: endpoint, p_key: key, p_on: !!on }
      });
    },

    /* 나에게만 보내 보기 */
    async test(kind, title, body) {
      if (!HAS_SB) return { demo: true };
      return await rest('rpc/push_test', {
        method: 'POST', body: { p_kind: kind, p_title: title, p_body: body }
      });
    },

    /* 이 종류를 켜 둔 **사람**이 몇 명인가 (기기 수가 아니다. 나는 뺀다)
       — 「구성원 n명에게 알림이 가요」 를 올리기 전에 보여 주려고 */
    async reach(kind) {
      if (!HAS_SB) {
        /* 체험 모드에는 구독이 없다 — 나 말고 명부에 있는 사람 수로 둔다 */
        const d = demoRead(), me = myDemoId();
        return (d.members || []).filter(m => m.status !== 'left' && m.id !== me).length;
      }
      return Number(await rest('rpc/push_reach', {
        method: 'POST', body: { p_kind: kind || 'post' }
      })) || 0;
    }
  };

  /* ---------- 의견 보내기 ---------- */
  DB.feedback = {
    /* 의견에 붙이는 사진 — 운영진만 볼 수 있는 곳에 담는다.
       ★ 이름 없이 보낼 때는 경로에 member_id 를 쓰지 않는다 —
         경로만 봐도 누군지 알면 익명이 아니다. */
    async uploadFeedbackShot(dataUrl, anon) {
      if (!HAS_SB) return dataUrl;
      const blob = await (await fetch(dataUrl)).blob();
      const who = anon
        ? 'x' + Math.random().toString(36).slice(2, 10)
        : (await DB.community.myId());
      const path = who + '/' + Date.now() + '-' + Math.random().toString(36).slice(2, 6) + '.jpg';
      await storageFetch(C.SUPABASE_URL + '/storage/v1/object/feedback/' + path, {
        method: 'POST',
        headers: { 'Content-Type': blob.type || 'image/jpeg' },
        body: blob
      });
      return path;
    },

    /* 운영진이 의견 사진을 볼 주소 */
    async feedbackShotUrl(path) {
      if (!HAS_SB) return path;
      if (!path || /^data:/.test(path)) return path || '';
      try {
        const r = await storageFetch(C.SUPABASE_URL + '/storage/v1/object/sign/feedback/' + path, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ expiresIn: 3600 })
        });
        const j = await r.json().catch(() => ({}));
        return j.signedURL ? C.SUPABASE_URL + '/storage/v1' + j.signedURL : '';
      } catch (e) { return ''; }
    },

    async send(body, anon, shots) {
      const t = String(body || '').trim();
      const pics = (shots || []).slice(0, 3);
      if (!t && !pics.length) throw new Error('내용을 적어주세요');
      if (!HAS_SB) {
        const d = cdemo();
        d.feedback = d.feedback || [];
        /* 익명이면 누가 보냈는지 담지 않는다 — 실서버와 같게 */
        if (anon) {
          const today = DB.today();
          const key = 'baljaguk.anonCount.' + today;
          const n = Number(localStorage.getItem(key) || 0) + 1;
          if (n > 3) return { ok: false, why: 'toomany' };
          localStorage.setItem(key, String(n));
          d.feedback.push({
            id: uid(), created_at: new Date().toISOString(),
            member_id: null, anon: true, body: t, done_at: null,
            kind: 'idea', photos: pics
          });
          demoWrite(d);
          return { ok: true, anon: true, left: 3 - n };
        }
        d.feedback.push({
          id: uid(), created_at: new Date().toISOString(),
          member_id: myDemoId(), anon: false, body: t, done_at: null,
          kind: 'idea', photos: pics
        });
        demoWrite(d);
        return { ok: true, anon: false };
      }
      /* 사진을 먼저 올린다 — 올리다 끊기면 의견도 안 남는다 */
      const paths = [];
      for (const pic of pics) {
        paths.push(await DB.feedback.uploadFeedbackShot(pic, !!anon));
      }
      return await rest('rpc/feedback_send', {
        method: 'POST', body: { p_body: t, p_anon: !!anon, p_photos: paths }
      });
    },

    /* ---------- 운영진 지원 ---------- */
    async applyStaff(body) {
      if (!HAS_SB) {
        const d = cdemo(), me = myDemoId();
        if (!me) return { ok: false, why: 'nomember' };
        const m = (d.members || []).find(x => x.id === me);
        if (m && m.role === 'admin') return { ok: false, why: 'already' };
        d.feedback = d.feedback || [];
        if (d.feedback.some(f => f.member_id === me && f.kind === 'apply' && !f.done_at)) {
          return { ok: false, why: 'pending' };
        }
        d.feedback.unshift({
          id: uid(), created_at: new Date().toISOString(), member_id: me,
          body: String(body || '').trim(), kind: 'apply', anon: false,
          done_at: null, reply: null, replied_at: null
        });
        demoWrite(d); return { ok: true };
      }
      return await rest('rpc/apply_staff', { method: 'POST', body: { p_body: String(body || '') } });
    },

    async myStaffApply() {
      if (!HAS_SB) {
        const d = cdemo(), me = myDemoId();
        const m = (d.members || []).find(x => x.id === me) || {};
        const mine = (d.feedback || []).filter(f => f.member_id === me && f.kind === 'apply');
        return {
          is_admin: m.role === 'admin',
          pending: mine.some(f => !f.done_at),
          last: mine[0] ? {
            created_at: mine[0].created_at, body: mine[0].body,
            reply: mine[0].reply || null, done: !!mine[0].done_at
          } : null
        };
      }
      return await rest('rpc/my_staff_apply', { method: 'POST', body: {} });
    },

    async staffApplies() {
      if (!HAS_SB) {
        const d = cdemo();
        return (d.feedback || [])
          .filter(f => f.kind === 'apply' && !f.done_at)
          .map(f => {
            const m = demoMember(f.member_id) || {};
            return {
              id: f.id, created_at: f.created_at, body: f.body,
              who: m.name, who_photo: m.photo || null,
              can_reply: !!f.member_id, reply: f.reply || null,
              replied: !!f.replied_at
            };
          });
      }
      return await rest('rpc/staff_applies', { method: 'POST', body: {} }) || [];
    },

    /* 내가 보낸 의견과 운영진 답장 — 답장을 볼 곳이 없었다 */
    async mine() {
      if (!HAS_SB) {
        const d = cdemo(), me = myDemoId();
        return (d.feedback || [])
          .filter(f => f.member_id === me && !f.anon && (f.kind || 'idea') === 'idea')
          .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
          .map(f => ({
            id: f.id, created_at: f.created_at, body: f.body,
            reply: f.reply || null, replied_at: f.replied_at || null,
            done: !!f.done_at
          }));
      }
      return await rest('rpc/my_feedback', { method: 'POST', body: {} }) || [];
    },

    async reply(id, text) {
      if (!HAS_SB) {
        const d = cdemo(), f = (d.feedback || []).find(x => x.id === id);
        if (!f) return { ok: false, why: 'notfound' };
        if (f.anon || !f.member_id) return { ok: false, why: 'anon' };
        f.reply = String(text || '').trim();
        f.replied_at = new Date().toISOString();
        d.member_notices = d.member_notices || [];
        d.member_notices.push({
          id: uid(), member_id: f.member_id, kind: 'reply',
          body: '보내 주신 의견에 운영진이 답했어요: ' + f.reply.slice(0, 40),
          created_at: new Date().toISOString(), read_at: null
        });
        demoWrite(d);
        return { ok: true };
      }
      return await rest('rpc/feedback_reply', {
        method: 'POST', body: { p_id: id, p_text: String(text || '') }
      });
    },

    async open() {
      if (!HAS_SB) {
        const d = cdemo();
        return (d.feedback || []).filter(f => !f.done_at && (f.kind || 'idea') === 'idea').map(f => ({
          id: f.id, created_at: f.created_at, body: f.body,
          anon: !!f.anon,
          who: f.anon ? null : (demoMember(f.member_id) || {}).name,
          who_photo: f.anon ? null : (demoMember(f.member_id) || {}).photo || null,
          can_reply: !f.anon && !!f.member_id,
          reply: f.reply || null,
          replied: !!f.replied_at,
          shots: f.photos || []
        })).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
      }
      return await rest('rpc/feedback_open', { method: 'POST', body: {} });
    },

    async done(id) {
      if (!HAS_SB) {
        const d = cdemo(), f = (d.feedback || []).find(x => x.id === id);
        if (f) { f.done_at = new Date().toISOString(); demoWrite(d); }
        return true;
      }
      return await rest('rpc/feedback_done', { method: 'POST', body: { p_id: id } });
    }
  };

  /* ---------- 사용 현황 (운영진만) ---------- */
  /* 오래된 영상 목록 (운영진) */
  /* 명부와 안 이어진 카카오 로그인 (운영진) — 닉네임·날짜만 */
  DB.unlinkedLogins = async function () {
    if (!HAS_SB) {
      return [{ uid: 'demo-uid', nick: '체험', at: new Date().toISOString(), last_at: null }];
    }
    return await rest('rpc/unlinked_logins', { method: 'POST', body: {} }) || [];
  };

  /* 안 이어진 로그인을 그 구성원에게 이어 준다 (운영진) */
  DB.linkLogin = async function (memberId, uid) {
    if (!HAS_SB) return { ok: true, name: '체험' };
    return await rest('rpc/link_login', {
      method: 'POST', body: { p_member: memberId, p_uid: uid }
    });
  };

  /* 안 이어진 로그인을 지운다 (운영진) */
  DB.dropLogin = async function (uid) {
    if (!HAS_SB) return { ok: true };
    return await rest('rpc/drop_login', { method: 'POST', body: { p_uid: uid } });
  };

  DB.oldVideos = async function (n) {
    if (!HAS_SB) {
      const d = cdemo();
      return (d.post_photos || []).filter(f => f.kind === 'video').map(f => {
        const p = (d.posts || []).filter(x => x.id === f.post_id)[0] || {};
        return {
          path: f.path, post_id: f.post_id, created_at: p.created_at,
          body: String(p.body || '').slice(0, 40), bytes: 0
        };
      }).slice(0, n || 20);
    }
    return await rest('rpc/old_videos', { method: 'POST', body: { p_limit: n || 20 } });
  };

  DB.usageStats = async function () {
    if (!HAS_SB) {
      const d = cdemo();
      const wk = Date.now() - 7 * 86400000;
      const fresh = a => Date.parse(a.created_at || 0) > wk;
      return {
        members: (d.members || []).filter(m => m.status !== 'left').length,
        linked: (d.members || []).filter(m => m.status !== 'left' && m.auth_user_id).length,
        joined_week: (d.members || []).filter(m => m.linked_at && Date.parse(m.linked_at) > wk).length,
        posts_week: (d.posts || []).filter(fresh).length,
        reviews_week: (d.posts || []).filter(p => p.type === 'review' && fresh(p)).length,
        comments_week: (d.comments || []).filter(fresh).length,
        push_on: localStorage.getItem('baljaguk.pushDemo') ? 1 : 0,
        photos: (d.post_photos || []).length,
        /* 체험 모드는 글자로 담겨 있어 길이로 어림잡는다 */
        bytes: (d.post_photos || []).reduce((t, f) => t + (String(f.path || '').length * 0.75), 0),
        rows: (d.posts || []).length + (d.comments || []).length +
          (d.reactions || []).length + (d.poll_votes || []).length
      };
    }
    return await rest('rpc/usage_stats', { method: 'POST', body: {} });
  };

  /* 누가 알림을 켰나 — 운영진만. 기기 수만 받는다 (주소·키는 안 받는다) */
  /* 앱을 열었다고 적어 둔다 — 날짜 하나만, 하루 한 번.
     몇 시에·몇 번·무엇을 봤는지는 안 남긴다. */
  DB.touchSeen = async function () {
    if (!HAS_SB) return;
    try { await rest('rpc/touch_seen', { method: 'POST', body: {}, prefer: 'return=minimal' }); }
    catch (e) { /* 못 적어도 쓰는 데는 지장 없다 */ }
  };

  /* 누가 언제 마지막으로 들어왔나 — 운영진만. 날짜만. */
  DB.seenWho = async function () {
    if (!HAS_SB) {
      const d = cdemo();
      return (d.members || []).map(m => ({ id: m.id, last_seen_on: m.last_seen_on || null, days: null }));
    }
    return await rest('rpc/seen_who', { method: 'POST', body: {} }) || [];
  };

  DB.pushWho = async function () {
    if (!HAS_SB) {
      const d = cdemo();
      return (d.members || []).map(m => ({ id: m.id, devices: 0 }));
    }
    return await rest('rpc/push_who', { method: 'POST', body: {} }) || [];
  };

  /* 알림이 실제로 나가고 있나 — 운영진만 (push_outbox 는 운영진만 읽힌다).
     ★ 왜 두는가:
       알림을 쌓는 push_tick 이 글자 시각을 time 처럼 다뤄서 돌 때마다 터졌고
       (fix-25), 그동안 봉사 전날·당일 알림이 하나도 안 나갔다. 그런데
       화면 어디에도 표시가 없어서 몇 주 동안 아무도 몰랐다.
       그래서 「안 보낸 게 몇 건이고 마지막으로 보낸 게 언제인지」를
       운영진 화면에 그냥 보이게 둔다. 새 SQL 은 필요 없다. */
  DB.pushHealth = async function () {
    const CAP = 200;
    if (!HAS_SB) {
      /* 체험 모드는 보낼 곳이 없다 — 「체험」 으로만 알린다 */
      return { demo: true, waiting: 0, oldest_at: null, sent_day: 0, last_sent_at: null };
    }
    const q = s => rest('push_outbox?' + s).catch(() => null);
    const since = new Date(Date.now() - 86400000).toISOString();
    const [wait, last, day] = await Promise.all([
      q('select=created_at&sent_at=is.null&order=created_at.asc&limit=' + CAP),
      q('select=sent_at&sent_at=not.is.null&order=sent_at.desc&limit=1'),
      q('select=id&sent_at=gte.' + encodeURIComponent(since) + '&limit=' + CAP)
    ]);
    /* 하나도 못 읽었으면 「모름」 — 0 건이라고 안심시키지 않는다 */
    if (!wait && !last && !day) return null;
    return {
      waiting: (wait || []).length,
      waiting_capped: (wait || []).length >= CAP,
      oldest_at: (wait && wait[0] && wait[0].created_at) || null,
      last_sent_at: (last && last[0] && last[0].sent_at) || null,
      sent_day: (day || []).length,
      sent_day_capped: (day || []).length >= CAP
    };
  };

  /* 봉사 전날 알림이 **실제로 쌓였나** — 운영진만.
     push_tick 이 봉사마다 dedupe_key 'before:<봉사id>:<구성원id>' 로 넣는다.
     그 줄이 하나도 없으면 쌓는 쪽(push_tick)이 그 봉사를 그냥 지나친 것이다.
     이게 몇 주 동안 아무도 모른 채 벌어졌다 (fix-25).
       돌려주는 값 — { <봉사id>: true 쌓임 | false 안 쌓임 | null 못 봄 } */
  DB.pushRemindCheck = async function (ids) {
    const out = {};
    if (!HAS_SB || !ids || !ids.length) return out;
    for (const id of ids.slice(0, 5)) {
      try {
        const r = await rest('push_outbox?select=dedupe_key&limit=1&dedupe_key=like.' +
          encodeURIComponent('before:' + id + ':*'));
        out[id] = !!(r && r.length);
      } catch (e) { out[id] = null; }
    }
    return out;
  };

  DB.adminTodo = async function () {
    if (!HAS_SB) {
      const d = cdemo();
      const today = DB.today();
      return {
        unconfirmed: (d.events || []).filter(e => String(e.date) < today && !e.confirmed_at).length,
        applications: (d.applications || []).filter(a => (a.status || 'pending') === 'pending').length,
        reports: (d.reports || []).filter(r => !r.done_at).length,
        /* 의견과 운영진 지원을 따로 센다 (kind 로 가른다) */
        feedback: (d.feedback || []).filter(f => !f.done_at && (f.kind || 'idea') === 'idea').length,
        staff: (d.feedback || []).filter(f => !f.done_at && f.kind === 'apply').length
      };
    }
    return await rest('rpc/admin_todo', { method: 'POST', body: {} });
  };

  DB.reportsOpen = async function () {
    if (!HAS_SB) {
      const d = cdemo();
      return (d.reports || []).filter(r => !r.done_at).map(r => ({
        id: r.id, created_at: r.created_at, reason: r.reason,
        post_id: r.post_id, comment_id: r.comment_id,
        reporter: (demoMember(r.reporter_id) || {}).name,
        body: (d.posts || []).concat(d.comments || [])
          .filter(x => x.id === (r.post_id || r.comment_id)).map(x => x.body)[0] || ''
      })).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    }
    return await rest('rpc/reports_open', { method: 'POST', body: {} });
  };

  DB.reportDone = async function (id) {
    if (!HAS_SB) {
      const d = cdemo(), r = (d.reports || []).find(x => x.id === id);
      if (r) { r.done_at = new Date().toISOString(); demoWrite(d); }
      return true;
    }
    return await rest('rpc/report_done', { method: 'POST', body: { p_id: id } });
  };

  DB.community = {
    REACTIONS,

    /* ---------- 피드 ---------- */
    async feed(opt) {
      const o = opt || {};
      if (!HAS_SB) {
        const d = cdemo(), meId = myDemoId();
        /* 임시 저장은 운영진에게만 — 서버 feed() 와 같은 규칙 */
        const amAdmin = await DB.isAdmin().catch(() => false);
        let list = d.posts.slice()
          .filter(p => !p.draft || amAdmin)
          .filter(p => !p.hidden || p.author_id === meId)
          .filter(p => !o.type || p.type === o.type || (o.type === 'free' && p.type === 'praise'))
          /* 공식 설문은 설문 탭에만 */
          .filter(p => o.type || p.type !== 'poll')
          /* 맨 위에 고정된 공지는 목록에 또 넣지 않는다 */
          .filter(p => !(p.type === 'notice' && p.pinned))
          .filter(p => !o.place || p.place === o.place)
          .filter(p => !o.cursor || String(p.created_at) < String(o.cursor))
          .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
          .slice(0, o.limit || 20);
        const pins = o.cursor ? [] : d.posts
          .filter(p => p.type === 'notice' && p.pinned && !p.hidden)
          .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
        return {
          rows: list.map(p => demoPostRow(d, p, meId)),
          cursor: list.length ? list[list.length - 1].created_at : null,
          /* 실서버와 같은 모양 — 「…」 메뉴가 쓰는 칸까지 */
          pinned: pins.slice(0, 3).map(p => ({
            id: p.id, body: p.body, created_at: p.created_at,
            author: (demoMember(p.author_id) || {}).name,
            type: 'notice', pinned: true, hidden: false,
            mine: p.author_id === meId,
            photos: (d.post_photos || []).filter(f => f.post_id === p.id)
              .sort((a, b) => a.sort - b.sort).map(f => f.path),
            comment_count: (d.comments || [])
              .filter(c => c.post_id === p.id && !c.hidden).length
          })),
          pinned_total: pins.length
        };
      }
      return await rest('rpc/feed', {
        method: 'POST', body: {
          p_cursor: o.cursor || null, p_type: o.type || null,
          p_place: o.place || null, p_limit: o.limit || 20
        }
      });
    },

    /* 가장 오래된 고정 공지를 내린다 — 글은 피드에 그대로 남는다 */
    async unpinOldest() {
      if (!HAS_SB) {
        const d = cdemo();
        const pins = (d.posts || []).filter(p => p.type === 'notice' && p.pinned && !p.hidden)
          .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
        if (!pins.length) return { ok: false, why: 'none' };
        pins[0].pinned = false; demoWrite(d);
        return { ok: true, id: pins[0].id };
      }
      return await rest('rpc/unpin_oldest', { method: 'POST', body: {} });
    },

    /* 글 하나만 받아오기 — 알림으로 오래된 글을 열 때.
       화면이 가진 피드(첫 20개)에 없으면 이걸로 받는다. */
    async postOne(id) {
      if (!HAS_SB) {
        const d = cdemo(), meId = myDemoId();
        const p = (d.posts || []).find(x => x.id === id);
        return p ? demoPostRow(d, p, meId) : null;
      }
      return await rest('rpc/post_one', { method: 'POST', body: { p_id: id } });
    },

    /* ---------- 글 ---------- */
    /* 사진은 이미 줄여둔 dataURL 배열로 받는다 */
    async createPost(v) {
      /* 「video:…」 는 영상 자리 표시다 — 사진 목록에서 뺀다 */
      const photos = (v.photos || []).filter(x => !/^video:/.test(String(x))).slice(0, 10);
      if (!HAS_SB) {
        const d = cdemo(), meId = myDemoId();
        if (!meId) throw new Error('로그인이 풀렸어요');
        const p = {
          id: uid(), created_at: new Date().toISOString(), author_id: meId,
          type: v.type || 'review', event_id: v.event_id || null,
          place: v.place || null, date: v.date || null,
          body: String(v.body || ''), pinned: !!v.pinned, hidden: false, edited_at: null,
          draft: !!v.draft,
          /* 발자국 이야기 — { shelter, name, sex, age } (fix-21) */
          story: v.story || null,
          insta_ok: !!v.insta_ok, is_question: !!v.is_question,
          best_comment_id: null, solved_at: null,
          praised_member_id: v.praised_member_id || null
        };
        d.posts.push(p);
        photos.forEach((src, i) => d.post_photos.push({
          id: uid(), post_id: p.id, path: src, sort: i, kind: 'photo', poster: null
        }));
        /* ★ 체험 모드에서도 영상이 글에 붙게 한다.
           예전에는 영상 줄을 아예 안 만들어서, 체험으로 올려 보면
           영상이 조용히 사라졌다 — 그래서 사진+영상 글을 시험할 길이 없었다. */
        if (v.video && v.video.file) {
          let url = '';
          try { url = URL.createObjectURL(v.video.file); } catch (e) { url = 'video-' + uid(); }
          d.post_photos.push({
            id: uid(), post_id: p.id, path: url, sort: photos.length,
            kind: 'video', poster: (v.video && v.video.poster) || null
          });
        }
        (v.animals || []).forEach(aid =>
          d.post_animals.push({ post_id: p.id, animal_id: aid }));
        if (v.poll) {
          const made = (v.poll.options || []).map((lb, i) => {
            const o = { id: uid(), post_id: p.id, label: lb, sort: i };
            d.poll_options.push(o);
            return o;
          });
          d.polls.push({
            post_id: p.id, question: v.poll.question, multi: !!v.poll.multi,
            anonymous: !!v.poll.anonymous, closes_at: v.poll.closes_at || null, closed_at: null,
            reveal_at: v.poll.reveal_at || null, revealed_at: null,
            answer_option_id: v.poll.answer_index != null && made[v.poll.answer_index]
              ? made[v.poll.answer_index].id : null
          });
        }
        /* 칭찬 글이면 받은 사람 「새 소식」에 한 줄 — 서버와 같은 모양 (fix-18) */
        if (p.type === 'praise' && p.praised_member_id) {
          d.member_notices = d.member_notices || [];
          d.member_notices.push({
            id: uid(), created_at: p.created_at, member_id: p.praised_member_id,
            kind: 'praise', body: String(v.body || '').trim().slice(0, 40),
            post_id: p.id, actor_id: meId
          });
        }
        demoWrite(d);
        return { id: p.id };
      }
      /* 사진을 **먼저** 올리고 글을 만든다.
         ------------------------------------------------------------
         예전에는 글을 먼저 만들고 사진을 한 장씩 올렸다.
         3/7 쯤에서 끊기면 **사진 빠진 글이 남고 「새 글」 알림이
         이미 72명에게 쌓인다.** 화면은 버튼을 되살려 다시 누르게 하니
         같은 글이 두 번 생겼다.
         이제 글 id 를 먼저 정해 사진을 다 올린 뒤에 글을 만든다 —
         도중에 끊기면 **글이 아예 안 생기고 알림도 안 간다.**
         올리다 만 파일은 치운다. */
      const id = (crypto && crypto.randomUUID) ? crypto.randomUUID() : uid();
      const paths = [];
      /* 영상이 있으면 먼저 올린다 — 제일 무겁고 제일 잘 끊긴다 */
      let vpath = null;
      if (v.video && v.video.file) {
        try {
          vpath = await DB.community.uploadVideo(id, v.video.file);
        } catch (e) {
          throw new Error(e.message || '영상을 올리지 못했어요');
        }
      }
      const thumbs = [];
      if (photos.length) {
        try {
          for (let i = 0; i < photos.length; i++) {
            const r = await DB.community.uploadPhoto(id, photos[i], i);
            paths.push(r.path);
            thumbs.push(r.thumb || null);
            if (r.thumb) paths.push(r.thumb);   /* 실패하면 같이 치우려고 */
          }
        } catch (e) {
          /* 올라간 것만 치운다 — 고아 파일을 남기지 않는다 */
          if (paths.length) {
            try {
              await storageFetch(C.SUPABASE_URL + '/storage/v1/object/community', {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ prefixes: paths })
              });
            } catch (e2) { }
          }
          throw e;
        }
      }

      const rows = await rest('posts', {
        method: 'POST', prefer: 'return=representation',
        body: {
          id: id,
          type: v.type || 'review', event_id: v.event_id || null,
          place: v.place || null, date: v.date || null,
          body: String(v.body || ''), pinned: !!v.pinned,
          insta_ok: !!v.insta_ok, is_question: !!v.is_question,
          /* 설문은 「임시 저장」 으로 먼저 — 올릴 때 알림이 한 번 간다 (fix-20).
             칸이 없는 서버에서도 다른 글은 그대로 올라가게 있을 때만 보낸다 */
          ...(v.draft ? { draft: true } : {}),
          /* 발자국 이야기 — { shelter, name, sex, age } (fix-21). 같은 이유로 있을 때만 */
          ...(v.story ? { story: v.story } : {}),
          /* 칭찬 글만 — 칸이 없는 서버(fix-praise.sql 전)에서도 다른 글은 그대로 올라가게 */
          ...(v.praised_member_id ? { praised_member_id: v.praised_member_id } : {}),
          author_id: await DB.community.myId()
        }
      });
      if (!(rows && rows[0] && rows[0].id)) throw new Error('글을 올리지 못했어요');
      /* paths 에는 작은 것도 섞여 있다 — 줄은 큰 것 기준으로 만든다.
         ★ 한 번에 여러 줄을 넣을 때는 **줄마다 칸 이름이 똑같아야 한다.**
           사진 줄에는 poster 가 없고 영상 줄에만 있었다. 그래서 서버가
           「All object keys must match」(PGRST102) 로 통째로 물리쳤고,
           **사진과 영상을 같이 올린 글은 글만 생기고 사진이 하나도
           안 붙었다.** 화면은 「잠시 뒤 다시 해 주세요」 라고 해서
           같은 글이 열두 개까지 쌓였다 (2026-11-09).
           사진 줄에도 poster: null 을 넣어 칸을 맞춘다. */
      const bigs = paths.filter(x => !/-s\.jpg$/.test(x));
      const rows2 = bigs.map((pth, i) => ({
        post_id: id, path: pth, thumb: thumbs[i] || null, sort: i,
        kind: 'photo', poster: null
      }));
      if (vpath) {
        rows2.push({
          post_id: id, path: vpath, thumb: null, sort: rows2.length,
          kind: 'video', poster: (v.video && v.video.poster) || null
        });
      }

      /* ★ 여기서부터는 글이 **이미 생긴 뒤**다 (알림도 이미 나갔다).
         도중에 터지면 사진 없는 글이 남고, 화면은 다시 누르라고 한다 —
         그렇게 같은 글이 겹겹이 쌓였다. 터지면 글을 도로 지운다.
         줄은 외래키가 따라 지우고, 올려 둔 파일도 치운다.
         그래야 다시 눌러도 겹치지 않는다. */
      try {
        if (rows2.length) {
          await rest('post_photos', { method: 'POST', prefer: 'return=minimal', body: rows2 });
        }
        if ((v.animals || []).length) {
          await rest('post_animals', {
            method: 'POST', prefer: 'return=minimal,resolution=ignore-duplicates',
            body: v.animals.map(aid => ({ post_id: id, animal_id: aid }))
          });
        }
        if (v.poll) {
          await rest('polls', {
            method: 'POST', prefer: 'return=minimal',
            body: {
              post_id: id, question: v.poll.question, multi: !!v.poll.multi,
              anonymous: !!v.poll.anonymous, closes_at: v.poll.closes_at || null,
              reveal_at: v.poll.reveal_at || null
            }
          });
          /* 선택지를 먼저 넣고, 그 중 몇 번째가 정답인지 뒤에 이어 붙인다.
             정답 칸은 선택지 id 를 가리키기 때문이다. */
          const opts = await rest('poll_options', {
            method: 'POST', prefer: 'return=representation',
            body: (v.poll.options || []).map((lb, i) => ({ post_id: id, label: lb, sort: i }))
          });
          if (v.poll.answer_index != null && opts && opts.length) {
            const sorted = opts.slice().sort((a, b) => (a.sort || 0) - (b.sort || 0));
            const ans = sorted[v.poll.answer_index];
            if (ans) await rest('polls?post_id=eq.' + encodeURIComponent(id), {
              method: 'PATCH', prefer: 'return=minimal',
              body: { answer_option_id: ans.id }
            });
          }
        }
      } catch (e) {
        try {
          await rest('posts?id=eq.' + enc(id), { method: 'DELETE', prefer: 'return=minimal' });
        } catch (e2) { console.warn('[발자국] 반쯤 생긴 글을 못 지웠어요:', e2); }
        const trash = paths.concat(vpath ? [vpath] : []);
        if (trash.length) {
          try {
            await storageFetch(C.SUPABASE_URL + '/storage/v1/object/community', {
              method: 'DELETE',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ prefixes: trash })
            });
          } catch (e2) { }
        }
        throw e;
      }
      return { id };
    },

    /* 글을 고친다.
       ------------------------------------------------------------
       photos 를 주면 사진도 맞춘다 — 그 목록이 곧 「남길 사진」이다.
         · 이미 올라간 것(경로 글자)은 그대로 두고
         · 새로 고른 것(data: 로 시작)은 올리고
         · 목록에 없는 것은 표에서 빼고 **파일도 지운다** (고아 파일 X)
       animals 를 주면 만난 친구도 맞춘다. */
    async updatePost(id, patch) {
      const p2 = Object.assign({}, patch);
      const photos = p2.photos; delete p2.photos;
      const animals = p2.animals; delete p2.animals;

      if (!HAS_SB) {
        const d = cdemo(), p = d.posts.find(x => x.id === id);
        if (!p) throw new Error('글을 찾지 못했어요');
        Object.assign(p, p2, { edited_at: new Date().toISOString() });
        if (photos) {
          d.post_photos = (d.post_photos || []).filter(f => f.post_id !== id);
          photos.forEach((src, i) =>
            d.post_photos.push({ id: uid(), post_id: id, path: src, sort: i }));
        }
        if (animals) {
          d.post_animals = (d.post_animals || []).filter(x => x.post_id !== id);
          animals.forEach(a => d.post_animals.push({ post_id: id, animal_id: a }));
        }
        demoWrite(d); return true;
      }

      if (photos) {
        /* 지금 올라가 있는 것 */
        const now = await rest('post_photos?select=id,path,thumb,sort,kind,poster&post_id=eq.' + enc(id)) || [];
        /* ★ 영상 줄은 건드리지 않는다.
           예전에는 줄을 통째로 지우고 **사진만** 다시 넣어서,
           글을 한 번 고치면 영상이 조용히 사라졌다 (파일까지 지웠다). */
        const vid = now.filter(f => f.kind === 'video');
        const keep = photos.filter(x => !/^data:/.test(x));
        const gone = [];
        now.forEach(f => {
          if (f.kind === 'video') return;
          if (keep.indexOf(f.path) >= 0) return;
          gone.push(f.path);
          if (f.thumb) gone.push(f.thumb);   /* 작은 것도 같이 치운다 */
        });
        /* 남는 사진의 작은 것은 그대로 들고 간다 */
        const thumbOf = {};
        now.forEach(f => { if (f.thumb) thumbOf[f.path] = f.thumb; });

        /* 새로 고른 것을 먼저 올린다 — 올리다 실패해도 글은 그대로다 */
        const rows3 = [];
        for (let i = 0; i < photos.length; i++) {
          if (/^data:/.test(photos[i])) {
            const r = await DB.community.uploadPhoto(id, photos[i], Date.now() + i);
            rows3.push({ path: r.path, thumb: r.thumb || null });
          } else {
            rows3.push({ path: photos[i], thumb: thumbOf[photos[i]] || null });
          }
        }
        const paths = rows3.map(r => r.path);

        await rest('post_photos?post_id=eq.' + enc(id) + '&kind=neq.video',
          { method: 'DELETE', prefer: 'return=minimal' });
        if (rows3.length) {
          await rest('post_photos', {
            method: 'POST', prefer: 'return=minimal',
            /* 칸 이름은 줄마다 똑같이 — 다르면 통째로 물리쳐진다 (PGRST102) */
            body: rows3.map((r, i) => ({
              post_id: id, path: r.path, thumb: r.thumb, sort: i,
              kind: 'photo', poster: null
            }))
          });
        }
        /* 영상이 있으면 사진 뒤로 자리만 다시 잡아 준다 */
        if (vid.length) {
          await rest('post_photos?post_id=eq.' + enc(id) + '&kind=eq.video',
            { method: 'PATCH', prefer: 'return=minimal', body: { sort: rows3.length } });
        }
        /* 뺀 사진은 파일도 지운다 */
        if (gone.length) {
          try {
            await storageFetch(C.SUPABASE_URL + '/storage/v1/object/community', {
              method: 'DELETE',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ prefixes: gone })
            });
          } catch (e) { console.warn('[발자국] 뺀 사진 파일을 못 지웠어요:', e); }
        }
      }

      if (animals) {
        await rest('post_animals?post_id=eq.' + enc(id), { method: 'DELETE', prefer: 'return=minimal' });
        if (animals.length) {
          await rest('post_animals', {
            method: 'POST', prefer: 'return=minimal',
            body: animals.map(a => ({ post_id: id, animal_id: a }))
          });
        }
      }

      await rest('posts?id=eq.' + enc(id), {
        method: 'PATCH', prefer: 'return=minimal',
        body: Object.assign({}, p2, { edited_at: new Date().toISOString() })
      });
      return true;
    },

    /* 이 글에 응답이 있나 — 있으면 설문을 못 고친다 */
    async pollHasVotes(postId) {
      if (!HAS_SB) {
        const d = cdemo();
        return (d.poll_votes || []).some(v => v.post_id === postId);
      }
      const r = await rest('poll_votes?select=post_id&post_id=eq.' + enc(postId) + '&limit=1');
      return !!(r && r.length);
    },

    /* 글을 지운다. 사진 파일까지 같이 치운다 —
       표의 줄은 외래키가 알아서 따라 지워지지만, Storage 파일은 안 그렇다. */
    async removePost(id, paths) {
      if (!HAS_SB) {
        const d = cdemo();
        d.posts = d.posts.filter(p => p.id !== id);
        d.post_photos = d.post_photos.filter(f => f.post_id !== id);
        d.comments = d.comments.filter(c => c.post_id !== id);
        d.reactions = d.reactions.filter(r => r.post_id !== id);
        d.post_animals = (d.post_animals || []).filter(a => a.post_id !== id);
        d.polls = (d.polls || []).filter(q => q.post_id !== id);
        d.poll_options = (d.poll_options || []).filter(o => o.post_id !== id);
        d.poll_votes = (d.poll_votes || []).filter(v => v.post_id !== id);
        (d.reports || []).forEach(r => { if (r.post_id === id) r.done_at = new Date().toISOString(); });
        demoWrite(d); return true;
      }

      /* 사진 먼저 — 줄이 사라지면 어떤 파일이었는지 알 수 없다 */
      const files = (paths || []).filter(Boolean);
      if (files.length) {
        try {
          await storageFetch(C.SUPABASE_URL + '/storage/v1/object/community', {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ prefixes: files })
          });
        } catch (e) { /* 파일이 남아도 글은 지운다 */ }
      }

      await rest('posts?id=eq.' + enc(id), { method: 'DELETE', prefer: 'return=minimal' });
      /* 이 글에 대한 신고는 처리된 것으로 */
      try {
        await rest('reports?post_id=eq.' + enc(id) + '&done_at=is.null', {
          method: 'PATCH', prefer: 'return=minimal',
          body: { done_at: new Date().toISOString() }
        });
      } catch (e) { }
      return true;
    },

    setPinned: (id, on) => DB.community.updatePost(id, { pinned: !!on }),

    /* 임시 저장한 글을 올린다 — **이때** 알림이 한 번 간다 (fix-20).
       서버가 dedupe_key 'post:'||id 로 두 번 가는 것을 막는다 */
    async publishPost(id) {
      if (!HAS_SB) {
        const d = cdemo();
        const p = (d.posts || []).find(x => x.id === id);
        if (!p) throw new Error('글을 찾지 못했어요');
        p.draft = false;
        demoWrite(d);
        return { ok: true };
      }
      const r = await rest('rpc/post_publish', { method: 'POST', body: { p_id: id } });
      if (!r || !r.ok) {
        throw new Error(r && r.why === 'notmine' ? '올릴 수 있는 사람이 아니에요'
          : r && r.why === 'nopost' ? '글을 찾지 못했어요' : '올리지 못했어요');
      }
      return r;
    },

    /* ---------- 댓글 ---------- */
    async comments(postId) {
      if (!HAS_SB) {
        const d = cdemo(), meId = myDemoId();
        return d.comments.filter(c => c.post_id === postId)
          .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
          .map(c => ({
            id: c.id, created_at: c.created_at, parent_id: c.parent_id || null,
            body: c.hidden ? '' : c.body, hidden: !!c.hidden, edited_at: c.edited_at || null,
            mine: c.author_id === meId, author: demoMember(c.author_id)
          }));
      }
      return await rest('rpc/post_comments', { method: 'POST', body: { p_post: postId } }) || [];
    },

    async addComment(postId, body, parentId) {
      const text = String(body || '').trim();
      if (!text) throw new Error('내용을 적어주세요');
      if (!HAS_SB) {
        const d = cdemo(), meId = myDemoId();
        if (!meId) throw new Error('로그인이 풀렸어요');
        d.comments.push({
          id: uid(), created_at: new Date().toISOString(), post_id: postId,
          parent_id: parentId || null, author_id: meId, body: text, hidden: false, edited_at: null
        });
        const made = d.comments[d.comments.length - 1];
        demoWrite(d); return { id: made.id };
      }
      /* 만든 댓글의 id 를 돌려준다 — @ 로 부른 사람을 그 댓글에 매단다 */
      const r = await rest('comments', {
        method: 'POST', prefer: 'return=representation',
        body: {
          post_id: postId, parent_id: parentId || null,
          body: text, author_id: await DB.community.myId()
        }
      });
      return (Array.isArray(r) ? r[0] : r) || { id: null };
    },

    /* 댓글 좋아요 — 눌렀다 뗐다 */
    async likeComment(commentId) {
      if (!HAS_SB) {
        const d = cdemo(), me = myDemoId();
        if (!me) return { ok: false, why: 'nomember' };
        d.comment_likes = d.comment_likes || [];
        const i = d.comment_likes.findIndex(x => x.comment_id === commentId && x.member_id === me);
        if (i >= 0) d.comment_likes.splice(i, 1);
        else d.comment_likes.push({ comment_id: commentId, member_id: me, created_at: new Date().toISOString() });
        demoWrite(d);
        return { ok: true, on: i < 0, n: d.comment_likes.filter(x => x.comment_id === commentId).length };
      }
      return await rest('rpc/comment_like_toggle', {
        method: 'POST', body: { p_comment: commentId }
      });
    },

    /* 그 봉사에 다녀온 사람들 — 후기 @ 목록 맨 위로 */
    async eventPeople(eventId) {
      if (!HAS_SB) {
        const d = cdemo();
        return (d.attendance || [])
          .filter(a => a.event_id === eventId)
          .map(a => demoMember(a.member_id)).filter(Boolean)
          .map(m => ({ id: m.id, name: m.name, photo: m.photo_path || null }));
      }
      return await rest('rpc/event_people', {
        method: 'POST', body: { p_event: eventId }
      }) || [];
    },

    /* 댓글 좋아요를 누가 눌렀나 */
    async commentLikeWho(commentId) {
      if (!HAS_SB) {
        const d = cdemo();
        return (d.comment_likes || [])
          .filter(l => l.comment_id === commentId)
          .map(l => demoMember(l.member_id)).filter(Boolean)
          .map(m => ({ name: m.name, photo: m.photo_path || null }));
      }
      return await rest('rpc/comment_like_who', {
        method: 'POST', body: { p_comment: commentId }
      }) || [];
    },

    /* @ 를 칠 때 보여 줄 이름들 */
    async mentionPeople(q) {
      if (!HAS_SB) {
        const d = cdemo();
        const s2 = String(q || '').trim();
        return (d.members || [])
          .filter(m => m.status !== 'left' && (!s2 || String(m.name).indexOf(s2) >= 0))
          .slice(0, 20)
          .map(m => ({ id: m.id, name: m.name, photo: m.photo_path || null }));
      }
      return await rest('rpc/mention_people', {
        method: 'POST', body: { p_q: String(q || '') }
      }) || [];
    },

    /* 부른 사실을 적는다 — 불린 사람에게 알림이 간다 */
    async mentionAdd(ids, postId, commentId, detail) {
      if (!HAS_SB) return { ok: true, n: (ids || []).length };
      return await rest('rpc/mention_add', {
        method: 'POST',
        body: {
          p_ids: ids || [], p_post: postId || null,
          p_comment: commentId || null, p_detail: String(detail || '')
        }
      });
    },

    async updateComment(id, body) {
      const text = String(body || '').trim();
      if (!text) throw new Error('내용을 적어주세요');
      if (!HAS_SB) {
        const d = cdemo(), c = d.comments.find(x => x.id === id);
        if (c) { c.body = text; c.edited_at = new Date().toISOString(); demoWrite(d); }
        return true;
      }
      await rest('comments?id=eq.' + enc(id), {
        method: 'PATCH', prefer: 'return=minimal',
        body: { body: text, edited_at: new Date().toISOString() }
      });
      return true;
    },

    async removeComment(id) {
      if (!HAS_SB) {
        const d = cdemo(); d.comments = d.comments.filter(c => c.id !== id); demoWrite(d); return true;
      }
      await rest('comments?id=eq.' + enc(id), { method: 'DELETE', prefer: 'return=minimal' });
      return true;
    },


    /* ---------- 반응 ---------- */
    /* 같은 걸 다시 누르면 취소된다 */
    async toggleReaction(postId, kind) {
      if (REACTIONS.indexOf(kind) < 0) throw new Error('없는 반응이에요');
      if (!HAS_SB) {
        const d = cdemo(), meId = myDemoId();
        if (!meId) throw new Error('로그인이 풀렸어요');
        const i = d.reactions.findIndex(r =>
          r.post_id === postId && r.member_id === meId && r.kind === kind);
        if (i >= 0) d.reactions.splice(i, 1);
        else d.reactions.push({ post_id: postId, member_id: meId, kind, created_at: new Date().toISOString() });
        demoWrite(d);
        return i < 0;
      }
      const meId = await DB.community.myId();
      const q = 'reactions?post_id=eq.' + enc(postId) +
        '&member_id=eq.' + enc(meId) + '&kind=eq.' + enc(kind);
      const has = await rest(q + '&select=kind');
      if (has && has.length) {
        await rest(q, { method: 'DELETE', prefer: 'return=minimal' });
        return false;
      }
      await rest('reactions', {
        method: 'POST', prefer: 'return=minimal',
        body: { post_id: postId, member_id: meId, kind }
      });
      return true;
    },

    /* 길게 누르면 누가 눌렀는지 — 이름만 */
    async reactionWho(postId, kind) {
      if (!HAS_SB) {
        const d = cdemo();
        return d.reactions.filter(r => r.post_id === postId && r.kind === kind)
          .map(r => demoMember(r.member_id)).filter(Boolean)
          .map(m => ({ name: m.name, photo: m.photo_path || null }))
          .sort((a, b) => a.name.localeCompare(b.name, 'ko'));
      }
      return await rest('rpc/reaction_who', {
        method: 'POST', body: { p_post: postId, p_kind: kind }
      }) || [];
    },

    /* ---------- 설문 ---------- */
    /* 마감 전까지만 바꿀 수 있다. 하나만 고르는 설문이면 기존 답을 치우고 넣는다 */

    async vote(postId, optionId, multi) {
      if (!HAS_SB) {
        const d = cdemo(), me = myDemoId();
        if (!me) return { ok: false, why: 'nomember' };
        const q = (d.polls || []).find(x => x.post_id === postId);
        if (!q) return { ok: false, why: 'notfound' };
        if (pollClosed(q)) return { ok: false, why: 'closed' };
        d.poll_votes = d.poll_votes || [];
        const had = d.poll_votes.some(v => v.option_id === optionId && v.member_id === me);
        if (had) {
          d.poll_votes = d.poll_votes.filter(v => !(v.option_id === optionId && v.member_id === me));
        } else {
          if (!multi && !q.multi) {
            d.poll_votes = d.poll_votes.filter(v => !(v.post_id === postId && v.member_id === me));
          }
          d.poll_votes.push({ post_id: postId, option_id: optionId, member_id: me });
        }
        demoWrite(d);
        return { ok: true, on: !had };
      }
      /* 지우고 넣기를 따로 하면 마감 뒤에 「지우기만」 되어
         내 응답이 서버에서 사라졌다 — 한 번에 끝낸다 */
      return await rest('rpc/vote_set', {
        method: 'POST', body: { p_post: postId, p_option: optionId, p_multi: !!multi }
      });
    },

    /* 만든 사람이나 운영진이 일찍 마감 */
    async closePoll(postId) {
      if (!HAS_SB) {
        const d = cdemo(), q = d.polls.find(x => x.post_id === postId);
        if (q) { q.closed_at = new Date().toISOString(); demoWrite(d); }
        return true;
      }
      await rest('polls?post_id=eq.' + enc(postId), {
        method: 'PATCH', prefer: 'return=minimal',
        body: { closed_at: new Date().toISOString() }
      });
      return true;
    },

    /* 익명이 아닐 때만 — 누가 이 선택지를 골랐나 (이름만) */
    async pollWho(optionId) {
      if (!HAS_SB) {
        const d = cdemo();
        return d.poll_votes.filter(v => v.option_id === optionId)
          .map(v => demoMember(v.member_id)).filter(Boolean)
          .map(m => ({ name: m.name, photo: m.photo_path || null }))
          .sort((a, b) => a.name.localeCompare(b.name, 'ko'));
      }
      return await rest('rpc/poll_who', {
        method: 'POST', body: { p_option: optionId }
      }) || [];
    },

    /* ---------- 오늘 만난 친구 ---------- */
    async animalsAt(place) {
      if (!HAS_SB) {
        const d = cdemo();
        return (d.animals || [])
          .filter(a => !place || a.place === place)
          .map(a => ({
            id: a.id, place: a.place, name: a.name,
            adopted: !!a.adopted_at, adopted_at: a.adopted_at,
            posts: (d.post_animals || []).filter(x => x.animal_id === a.id).length
          }))
          .sort((x, y) => (x.adopted - y.adopted) || x.name.localeCompare(y.name, 'ko'));
      }
      return await rest('rpc/animals_at', { method: 'POST', body: { p_place: place || null } });
    },

    /* 없는 이름이면 새로 만든다. 후기를 쓰다 바로 더할 수 있게. */
    async animalAdd(place, name) {
      if (!HAS_SB) {
        const d = cdemo();
        d.animals = d.animals || [];
        let a = d.animals.find(x => x.place === place && x.name === name);
        if (!a) {
          a = { id: uid(), place: place, name: name, adopted_at: null,
                created_at: new Date().toISOString() };
          d.animals.push(a);
          demoWrite(d);
        }
        return a;
      }
      const rows = await rest('animals', {
        method: 'POST', prefer: 'return=representation,resolution=merge-duplicates',
        body: { place: place, name: name }
      });
      return rows && rows[0];
    },

    async animalAdopted(id, yes) {
      if (!HAS_SB) {
        const d = cdemo(), a = (d.animals || []).find(x => x.id === id);
        if (a) { a.adopted_at = yes ? DB.today() : null; demoWrite(d); }
        return true;
      }
      await rest('animals?id=eq.' + encodeURIComponent(id), {
        method: 'PATCH', prefer: 'return=minimal',
        body: { adopted_at: yes ? DB.today() : null }
      });
      return true;
    },

    /* ---------- 「도움 됐어요」 ---------- */
    async markBest(postId, commentId) {
      if (!HAS_SB) {
        const d = cdemo(), me = myDemoId();
        const p = (d.posts || []).find(x => x.id === postId);
        if (!p) return { ok: false, why: 'notfound' };
        if (p.author_id !== me) return { ok: false, why: 'notmine' };
        if (p.best_comment_id === commentId) {
          p.best_comment_id = null; p.solved_at = null;
          demoWrite(d); return { ok: true, solved: false };
        }
        p.best_comment_id = commentId;
        p.solved_at = new Date().toISOString();
        demoWrite(d); return { ok: true, solved: true };
      }
      return await rest('rpc/mark_best', {
        method: 'POST', body: { p_post: postId, p_comment: commentId }
      });
    },

    /* ---------- 신고 ---------- */
    async report(o) {
      if (!HAS_SB) {
        const d = cdemo();
        d.reports = d.reports || [];
        const me = myDemoId();
        const dup = d.reports.some(r => r.reporter_id === me && !r.done_at &&
          r.post_id === (o.post || null) && r.comment_id === (o.comment || null));
        if (!dup) {
          d.reports.push({
            id: uid(), created_at: new Date().toISOString(), reporter_id: me,
            post_id: o.post || null, comment_id: o.comment || null,
            reason: o.reason || '', done_at: null
          });
          demoWrite(d);
        }
        return true;
      }
      return await rest('rpc/report_send', {
        method: 'POST',
        body: { p_post: o.post || null, p_comment: o.comment || null, p_reason: o.reason || '' }
      });
    },

    /* ---------- 현장 출석 ---------- */
    async checkinOpen(eventId) {
      if (!HAS_SB) {
        const d = cdemo(), e = (d.events || []).find(x => x.id === eventId);
        if (!e) return null;
        if (!e.checkin_code) {
          e.checkin_code = String(Math.floor(Math.random() * 1000000)).padStart(6, '0');
          demoWrite(d);
        }
        return e.checkin_code;
      }
      return await rest('rpc/checkin_open', { method: 'POST', body: { p_event: eventId } });
    },

    async checkinDo(eventId, code) {
      if (!HAS_SB) {
        const d = cdemo(), me = myDemoId();
        const e = (d.events || []).find(x => x.id === eventId);
        if (!e) return { ok: false, why: 'noevent' };
        if (String(e.date) !== DB.today()) return { ok: false, why: 'notToday' };
        if (!e.checkin_code || e.checkin_code !== String(code).trim()) {
          return { ok: false, why: 'wrong' };
        }
        d.checkins = d.checkins || [];
        if (!d.checkins.some(c => c.event_id === eventId && c.member_id === me)) {
          d.checkins.push({ event_id: eventId, member_id: me, created_at: new Date().toISOString() });
          demoWrite(d);
        }
        return { ok: true, place: e.place, date: e.date };
      }
      return await rest('rpc/checkin_do', {
        method: 'POST', body: { p_event: eventId, p_code: String(code).trim() }
      });
    },

    /* ---------- 내 지난 설문 ----------
       활동의견 설문과 1365 명부. 내 것만 돌려준다. */
    async surveyHistory() {
      if (!HAS_SB) {
        const d = cdemo(), me = myDemoId();
        return {
          open: true,
          survey: (d.survey_responses || []).filter(r => r.member_id === me)
            .map(r => ({
              id: r.id, at: r.created_at, topic: r.topic,
              party: r.party, station: r.station, opinion: r.opinion
            })),
          id1365: (d.member_1365 || []).filter(t => t.member_id === me)
            .map(t => ({
              id: t.id, at: t.updated_at, portal_id: t.portal_id,
              birth: t.birth, student_id: t.student_id
            })),
          ambiguous: false
        };
      }
      return await rest('rpc/my_survey_history', { method: 'POST', body: {} });
    },

    async surveyUpdate(id, v) {
      if (!HAS_SB) {
        const d = cdemo(), me = myDemoId();
        const r = (d.survey_responses || []).find(x => x.id === id && x.member_id === me);
        if (!r) throw new Error('응답을 찾지 못했어요');
        if (v.party != null) r.party = v.party;
        if (v.station != null) r.station = v.station;
        if (v.opinion != null) r.opinion = v.opinion;
        demoWrite(d); return true;
      }
      return await rest('rpc/my_survey_update', {
        method: 'POST',
        body: {
          p_id: id, p_party: v.party || null,
          p_station: v.station || null, p_opinion: v.opinion || null
        }
      });
    },

    /* ---------- 후기 남기기 권유 ----------
       다녀왔는데 아직 안 쓴 봉사 하나. 7일까지만 권한다. */
    async reviewPrompt() {
      if (!HAS_SB) {
        const d = cdemo(), me = myDemoId();
        if (!me) return null;
        const today = DB.today();
        const weekAgo = new Date(Date.now() - 7 * 86400000)
          .toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' });
        const mine = (d.attendance || []).filter(a => a.member_id === me);
        const cands = mine
          .map(a => (d.events || []).find(e => e.id === a.event_id))
          .filter(e => e && String(e.date) <= today && String(e.date) >= weekAgo)
          .filter(e => !(d.posts || []).some(p =>
            p.type === 'review' && p.event_id === e.id && p.author_id === me && !p.hidden))
          .sort((a, b) => String(b.date).localeCompare(String(a.date)));
        const e = cands[0];
        return e ? {
          event_id: e.id, date: e.date, place: e.place, title: e.title,
          confirmed: !!e.confirmed_at
        } : null;
      }
      return await rest('rpc/my_review_prompt', { method: 'POST', body: {} });
    },

    /* ---------- 퀴즈 정답 발표 ----------
       예약 시각이 지났으면 누가 열어도, 아직이면 만든 사람만.
       E단계에 pg_cron 이 들어오면 시간 맞춰 저절로 돈다. */
    async revealQuiz(postId) {
      if (!HAS_SB) {
        const d = cdemo(), me = myDemoId();
        const q = (d.polls || []).find(x => x.post_id === postId);
        if (!q || !q.answer_option_id) return null;
        if (q.revealed_at) return { ok: true, already: true };
        const post = (d.posts || []).find(x => x.id === postId);
        const early = q.reveal_at && Date.parse(q.reveal_at) > Date.now();
        if (early && (!post || post.author_id !== me)) return { ok: false, why: 'early' };

        q.revealed_at = new Date().toISOString();
        const ansOpt = (d.poll_options || []).find(o => o.id === q.answer_option_id);
        const ans = ansOpt ? ansOpt.label : '';
        const seen = {};
        (d.poll_votes || []).filter(v => v.post_id === postId).forEach(v => {
          if (seen[v.member_id]) return;
          seen[v.member_id] = true;
          d.member_notices = d.member_notices || [];
          d.member_notices.push({
            id: uid(), member_id: v.member_id, kind: 'quiz', post_id: postId,
            body: v.option_id === q.answer_option_id
              ? '정답이에요! ' + ans + ' 였어요 🐾'
              : '아쉬워요! 정답은 ' + ans + ' 였어요',
            created_at: new Date().toISOString(), read_at: null
          });
        });
        demoWrite(d);
        return { ok: true, told: Object.keys(seen).length };
      }
      return await rest('rpc/reveal_quiz', { method: 'POST', body: { p_post: postId } });
    },

    /* ---------- 봉사 탭 한 번에 ----------
       일정마다 따로 묻던 것을 하나로 모았다 */
    async volBoard() {
      if (!HAS_SB) {
        const d = cdemo(), me = myDemoId();
        const today = DB.today();
        const posts = d.posts || [];
        const wl = d.event_waitlist || [];
        const soon = (d.events || []).filter(e => String(e.date) >= today)
          .sort((a, b) => String(a.date).localeCompare(String(b.date)))
          .map(e => {
            const mineW = wl.filter(w => w.event_id === e.id)
              .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
            const idx = mineW.findIndex(w => w.member_id === me);
            return {
              id: e.id, date: e.date, title: e.title, place: e.place,
              start_time: e.start_time, capacity: e.capacity,
              signup_open: e.signup_open !== false,
              signup_open_at: e.signup_open_at || null,
              taken: (d.attendance || []).filter(a => a.event_id === e.id).length,
              mine: (d.attendance || []).some(a => a.event_id === e.id && a.member_id === me),
              wait_pos: idx >= 0 ? idx + 1 : null
            };
          });
        const past = (d.events || []).filter(e => String(e.date) < today)
          .sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 12)
          .map(e => ({
            id: e.id, date: e.date, place: e.place,
            confirmed: !!e.confirmed_at,
            reviews: posts.filter(p => p.type === 'review' && p.event_id === e.id && !p.hidden).length,
            went: (d.attendance || []).some(a => a.event_id === e.id && a.member_id === me)
          }));
        return { soon, past };
      }
      return await rest('rpc/vol_board', { method: 'POST', body: { p_days: 120 } });
    },


    async waitJoin(eventId) {
      if (!HAS_SB) {
        const d = cdemo(), me = myDemoId();
        if (!me) return 'nomatch';
        const e = (d.events || []).find(x => x.id === eventId);
        if (!e) return 'noevent';
        if ((d.attendance || []).some(a => a.event_id === eventId && a.member_id === me)) return 'dup';
        const cap = Number(e.capacity) || 0;
        const taken = (d.attendance || []).filter(a => a.event_id === eventId).length;
        if (!cap || taken < cap) return 'notfull';
        d.event_waitlist = d.event_waitlist || [];
        if (!d.event_waitlist.some(w => w.event_id === eventId && w.member_id === me))
          d.event_waitlist.push({ id: uid(), event_id: eventId, member_id: me, created_at: new Date().toISOString() });
        demoWrite(d); return 'ok';
      }
      return await rest('rpc/waitlist_join', { method: 'POST', body: { p_event: eventId } });
    },

    async waitLeave(eventId) {
      if (!HAS_SB) {
        const d = cdemo(), me = myDemoId();
        d.event_waitlist = (d.event_waitlist || [])
          .filter(w => !(w.event_id === eventId && w.member_id === me));
        demoWrite(d); return 'ok';
      }
      return await rest('rpc/waitlist_leave', { method: 'POST', body: { p_event: eventId } });
    },

    /* ---------- 프로필 사진 ---------- */
    /* 정사각형으로 잘라 400px 로 줄인다. 줄이면서 위치정보도 떨어진다 */
    async setMyPhoto(dataUrl) {
      if (!HAS_SB) {
        const d = cdemo(), me = myDemoId();
        const m = (d.members || []).find(x => x.id === me);
        if (!m) throw new Error('로그인이 풀렸어요');
        m.photo_path = dataUrl || null;
        demoWrite(d); return dataUrl || null;
      }
      if (!dataUrl) {
        await rest('rpc/set_my_photo', { method: 'POST', body: { p_path: '' } });
        return null;
      }
      const meId = await DB.community.myId();
      const blob = await (await fetch(dataUrl)).blob();
      const path = meId + '/' + Date.now() + '.jpg';
      await storageFetch(C.SUPABASE_URL + '/storage/v1/object/avatars/' + path, {
        method: 'POST',
        headers: { 'Content-Type': blob.type || 'image/jpeg' },
        body: blob
      });
      await rest('rpc/set_my_photo', { method: 'POST', body: { p_path: path } });
      return path;
    },

    /* 비공개 보관함이라 볼 때마다 서명된 주소를 받는다 */
    async avatarUrl(path) {
      if (!path) return '';
      if (!HAS_SB || /^data:/.test(path)) return path;
      /* 같은 사람 사진을 화면마다 다시 받아오지 않게 한 번만 받아 둔다.
         서명된 주소는 7일짜리 — 폰에도 적어 두고(signCache) 6일 동안 쓴다. */
      const AK = 'avatars:' + path;
      const kept = signCache.get(AK);
      if (kept && kept.until > Date.now()) return kept.url;
      const hit = AVATAR_CACHE.get(path);
      if (hit && hit.until > Date.now()) return hit.url;
      if (hit && hit.pending) return await hit.pending;
      const job = (async () => {
        let r;
        try {
          r = await storageFetch(C.SUPABASE_URL + '/storage/v1/object/sign/avatars/' + path, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ expiresIn: SIGN_SEC })
          });
        } catch (e) { AVATAR_CACHE.delete(path); return ''; }
        const j = await r.json().catch(() => ({}));
        const url = j.signedURL ? C.SUPABASE_URL + '/storage/v1' + j.signedURL : '';
        AVATAR_CACHE.set(path, { url, until: Date.now() + SIGN_KEEP });
        if (url) { signCache.set(AK, { url, until: Date.now() + SIGN_KEEP }); saveSigns(); }
        return url;
      })();
      AVATAR_CACHE.set(path, { pending: job, until: 0 });
      return await job;
    },

    /* ---------- 새 소식 ---------- */
    /* 내 글에 달린 댓글·반응. 내가 한 것은 세지 않는다 */
    async news() {
      if (!HAS_SB) {
        const d = cdemo(), me = myDemoId();
        if (!me) return [];
        const mine = d.posts.filter(p => p.author_id === me).map(p => p.id);
        const out = [];
        d.comments.filter(c => mine.indexOf(c.post_id) >= 0 && c.author_id !== me && !c.hidden)
          .forEach(c => out.push({
            kind: 'comment', at: c.created_at, post_id: c.post_id,
            who: (demoMember(c.author_id) || {}).name, detail: c.body, react: null
          }));
        d.reactions.filter(r => mine.indexOf(r.post_id) >= 0 && r.member_id !== me)
          .forEach(r => out.push({
            kind: 'reaction', at: r.created_at || new Date().toISOString(), post_id: r.post_id,
            who: (demoMember(r.member_id) || {}).name, detail: null, react: r.kind
          }));
        (d.member_notices || []).filter(n => n.member_id === me)
          .forEach(n => out.push({
            kind: n.kind, at: n.created_at, post_id: n.post_id || null,
            who: n.actor_id ? (demoMember(n.actor_id) || {}).name : null,
            detail: n.body || n.detail, react: null
          }));
        return out.sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 30);
      }
      return await rest('rpc/my_news', { method: 'POST', body: { p_limit: 30 } }) || [];
    },

    /* ---------- 봉사 신청 (로그인한 구성원) ---------- */

    async signup(eventId) {
      if (!HAS_SB) {
        const d = cdemo(), me = myDemoId();
        if (!me) return 'nomatch';
        const e = (d.events || []).find(x => x.id === eventId);
        if (!e) return 'noevent';
        if (e.signup_open_at && Date.now() < Date.parse(e.signup_open_at)) return 'before';
        d.attendance = d.attendance || [];
        if (d.attendance.some(a => a.event_id === eventId && a.member_id === me)) return 'dup';
        const taken = d.attendance.filter(a => a.event_id === eventId).length;
        if (Number(e.capacity) > 0 && taken >= Number(e.capacity)) return 'full';
        d.attendance.push({ id: uid(), event_id: eventId, member_id: me, hours: 0 });
        demoWrite(d); return 'ok';
      }
      return await rest('rpc/event_signup_me', { method: 'POST', body: { p_event: eventId } });
    },

    async cancelSignup(eventId) {
      if (!HAS_SB) {
        const d = cdemo(), me = myDemoId();
        d.attendance = (d.attendance || []).filter(a => !(a.event_id === eventId && a.member_id === me));
        promoteWait(d, eventId);
        demoWrite(d); return 'ok';
      }
      return await rest('rpc/event_cancel_me', { method: 'POST', body: { p_event: eventId } });
    },

    /* ---------- 사진 ---------- */
    /* 비공개 버킷에 올리고, 볼 때는 서명된 주소를 받아온다 */
    /* 사진 한 장 — **큰 것과 작은 것을 같이** 올린다.
       피드에는 작은 것(640px)만 쓴다. 폰 화면 폭이 360~430 이라
       1280px 짜리는 네 배쯤 크고, 그만큼 늦게 뜨고 버벅였다.
       크게 보기에서만 큰 것을 받는다.
       돌려주는 것: { path, thumb } */
    async uploadPhoto(postId, dataUrl, i) {
      const stamp = Date.now() + '-' + i;
      const blob = await (await fetch(dataUrl)).blob();
      const path = postId + '/' + stamp + '.jpg';
      await storageFetch(C.SUPABASE_URL + '/storage/v1/object/community/' + path, {
        method: 'POST',
        headers: { 'Content-Type': blob.type || 'image/jpeg' },
        body: blob
      });

      /* 작은 것 — 못 만들어도 글은 올라간다 (그때는 큰 것을 쓴다) */
      let thumb = null;
      try {
        const small = await shrinkDataUrl(dataUrl, 640, 0.72);
        if (small && small !== dataUrl) {
          const tb = await (await fetch(small)).blob();
          const tpath = postId + '/' + stamp + '-s.jpg';
          await storageFetch(C.SUPABASE_URL + '/storage/v1/object/community/' + tpath, {
            method: 'POST',
            headers: { 'Content-Type': 'image/jpeg' },
            body: tb
          });
          thumb = tpath;
        }
      } catch (e) { /* 작은 것 없이 간다 */ }

      return { path, thumb };
    },

    /* 영상 하나를 지운다 — 파일도, 글에 붙은 줄도. 글은 남는다 */
    async deleteVideo(path) {
      if (!HAS_SB) {
        const d = cdemo();
        d.post_photos = (d.post_photos || []).filter(f => f.path !== path);
        demoWrite(d);
        return { ok: true };
      }
      /* 파일부터 — 줄만 지우면 파일이 떠돌아 공간만 먹는다 */
      try {
        await storageFetch(C.SUPABASE_URL + '/storage/v1/object/community/' + path,
          { method: 'DELETE' });
      } catch (e) { }
      await rest('post_photos?path=eq.' + encodeURIComponent(path),
        { method: 'DELETE', prefer: 'return=minimal' });
      return { ok: true };
    },

    /* 영상 올리기 — 파일 그대로 (줄이지 않는다) */
    async uploadVideo(postId, file) {
      if (!HAS_SB) {
        /* 체험 모드는 브라우저 안에서만 — 주소를 만들어 쓴다 */
        return URL.createObjectURL(file);
      }
      const ext = /quicktime|mov/i.test(file.type) ? 'mov' : 'mp4';
      const path = postId + '/v-' + Date.now() + '.' + ext;
      await storageFetch(C.SUPABASE_URL + '/storage/v1/object/community/' + path, {
        method: 'POST',
        headers: { 'Content-Type': file.type || 'video/mp4' },
        body: file
      });
      return path;
    },

    /* 보이는 글 몇 개의 **숫자만** 다시 받아온다 — 피드 전체를 다시 안 불러도 되게 */
    async feedSome(ids) {
      const list = (ids || []).filter(Boolean).slice(0, 30);
      if (!list.length) return [];
      if (!HAS_SB) {
        const all = await DB.community.feed({ limit: 60 });
        const rows = (all && all.rows) || all || [];
        return rows.filter(r => list.indexOf(r.id) >= 0);
      }
      return await rest('rpc/feed_some', {
        method: 'POST', body: { p_ids: list }
      }) || [];
    },

    /* ── 사진 주소 — 받아 둔 것은 다시 받지 않는다
       비공개 보관함이라 볼 때마다 서명을 받아야 하는데,
       예전에는 **사진 한 장마다 한 번씩, 그릴 때마다 또** 받았다.
       피드 한 번에 수십 번. 그래서
         ① 한 시간짜리 서명을 50분 동안 들고 쓴다
         ② 같은 사진을 동시에 여러 번 찾으면 한 번만 받는다
         ③ 여러 장은 **한 번에 묶어** 받는다 */
    async photoUrl(path) {
      if (!HAS_SB) return path;               /* 체험 모드는 dataURL 그대로 */
      if (!path) return '';
      if (/^data:/.test(path)) return path;

      const hit = signCache.get(path);
      if (hit && hit.until > Date.now()) return hit.url;
      if (signFlight.has(path)) return signFlight.get(path);

      const job = (async () => {
        try {
          const r = await storageFetch(
            C.SUPABASE_URL + '/storage/v1/object/sign/community/' + path, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ expiresIn: SIGN_SEC })
            });
          const j = await r.json().catch(() => ({}));
          const url = j.signedURL ? C.SUPABASE_URL + '/storage/v1' + j.signedURL : '';
          if (url) { signCache.set(path, { url, until: Date.now() + SIGN_KEEP }); saveSigns(); }
          return url;
        } catch (e) { return ''; }
        finally { signFlight.delete(path); }
      })();
      signFlight.set(path, job);
      return job;
    },

    /* 여러 장을 한 번에 — 서버에 요청 한 번이면 된다 */
    async photoUrls(paths) {
      const list = (paths || []).filter(Boolean);
      const out = {};
      if (!list.length) return out;
      if (!HAS_SB) { list.forEach(x => { out[x] = x; }); return out; }

      const need = [];
      list.forEach(x => {
        if (/^data:/.test(x)) { out[x] = x; return; }
        const hit = signCache.get(x);
        if (hit && hit.until > Date.now()) { out[x] = hit.url; return; }
        if (need.indexOf(x) < 0) need.push(x);
      });
      if (!need.length) return out;

      try {
        const r = await storageFetch(C.SUPABASE_URL + '/storage/v1/object/sign/community', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ paths: need, expiresIn: SIGN_SEC })
        });
        const rows = await r.json().catch(() => []);
        (Array.isArray(rows) ? rows : []).forEach(row => {
          if (!row || !row.signedURL) return;
          /* 돌려주는 경로는 앞에 / 가 붙어 오기도 한다 */
          const key = String(row.path || '').replace(/^\//, '');
          const url = C.SUPABASE_URL + '/storage/v1' + row.signedURL;
          out[key] = url;
          signCache.set(key, { url, until: Date.now() + SIGN_KEEP });
        });
        saveSigns();
      } catch (e) {
        /* 묶어 받기가 안 되면 한 장씩 — 옛 서버에서도 돌게 */
        await Promise.all(need.map(async x => { out[x] = await DB.community.photoUrl(x); }));
      }
      return out;
    },

    /* 내 구성원 id — 서버가 정해준다 */
    async myId() {
      if (!HAS_SB) return myDemoId();
      const v = await rest('rpc/my_member_id', { method: 'POST', body: {} });
      if (!v) throw new Error('명부와 이어진 계정이 아니에요');
      return v;
    }
  };

  /* ============================================================
     사진·영상 콘테스트 — 「내가 찍은 사진이 제일 잘나가 📸」
     ------------------------------------------------------------
     화면은 assets/contest.js 가 그린다. 여기는 **약속한 모양**만 지킨다.
       DB.contest.info()      → { id, title, subtitle, start_at, end_at,
                                  max_entries, title_max, body_max,
                                  entry_count, mine_count,
                                  phase: 'hidden'|'soon'|'open'|'closed',
                                  preview }
       DB.contest.mine()      → [{ id, title, body, media_path, media_kind,
                                   poster_path, shelter, pet_names,
                                   volunteer_id, created_at, updated_at }]
       DB.contest.save(entry) → 새로 내기 / 고치기 (entry.id 가 있으면 고치기)
       DB.contest.remove(id, 지울파일[])
     규칙(개수·기간·글자 수·봉사지·내 것인가)은 **서버가 다시 본다**.
     여기서 미리 보는 것은 사람에게 빨리 알려 주려는 것뿐이다.
     ============================================================ */
  const CONTEST = {
    MAX_ENTRIES: 3,      /* 한 사람이 낼 수 있는 작품 수 */
    TITLE_MAX: 20,
    BODY_MAX: 200,
    SHELTER_MAX: 40,
    PET_MAX: 10,         /* 아이 이름 몇 개까지 */
    PET_NAME_MAX: 20,
    LONG_EDGE: 2048,     /* 사진은 후기(1280)보다 덜 줄인다 */
    PHOTO_Q: 0.85,
    /* 보관함 경로 — contest/<로그인 id>/<작품칸>/파일 */
    DIR: 'contest'
  };

  /* 열쇠 안에 든 내 로그인 id — 보관함 경로에 쓴다 */
  function authUid() {
    if (!HAS_SB) return 'demo';
    if (!session || !session.access_token) return '';
    try {
      const raw = session.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      const txt = decodeURIComponent(Array.prototype.map.call(
        atob(raw + '='.repeat((4 - raw.length % 4) % 4)),
        c => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2)).join(''));
      return String(JSON.parse(txt).sub || '');
    } catch (e) { return ''; }
  }

  /* 체험 모드 저장소 — 설정 한 줄과 작품 칸을 만들어 둔다.
     체험에서는 **지금 열려 있는** 콘테스트로 둔다 (끝까지 해 볼 수 있게) */
  function contestDemo() {
    const d = demoRead();
    if (!d.contest_entries) d.contest_entries = [];
    if (!d.contest) {
      d.contest = {
        id: 'demo-contest',
        title: '내가 찍은 사진이 제일 잘나가 📸',
        subtitle: '발자국 봉사 사진·영상 콘테스트',
        start_at: new Date(Date.now() - 2 * 86400000).toISOString(),
        end_at: '2026-11-30T23:59:59+09:00',
        max_entries: CONTEST.MAX_ENTRIES,
        title_max: CONTEST.TITLE_MAX,
        body_max: CONTEST.BODY_MAX
      };
      demoWrite(d);
    }
    return d;
  }

  /* 지금 어떤 때인가 — 서버 contest_info() 와 **같은 규칙** */
  function contestPhase(c) {
    if (!c || !c.start_at) return 'hidden';
    const now = Date.now();
    if (now < Date.parse(c.start_at)) return 'soon';
    if (c.end_at && now > Date.parse(c.end_at)) return 'closed';
    return 'open';
  }

  /* 서버가 돌려주는 까닭을 사람 말로 */
  function contestWhy(why, c) {
    const cf = c || {};
    const map = {
      nomember: '명부와 이어진 계정이 아니에요',
      noconfig: '콘테스트가 아직 준비 중이에요',
      hidden: '아직 시작하지 않았어요',
      soon: '아직 시작하지 않았어요',
      closed: '마감됐어요. 이제 보기만 할 수 있어요',
      title: '제목을 ' + (cf.title_max || CONTEST.TITLE_MAX) + '자 안으로 적어 주세요',
      body: '설명을 ' + (cf.body_max || CONTEST.BODY_MAX) + '자 안으로 적어 주세요',
      kind: '사진이나 영상만 낼 수 있어요',
      nomedia: '사진 한 장이나 영상 한 개를 올려 주세요',
      shelter: '어느 봉사지인지 적어 주세요',
      shelterlong: '봉사지는 ' + CONTEST.SHELTER_MAX + '자 안으로 적어 주세요',
      shelterbad: '봉사지는 목록에 있는 보호소만 고를 수 있어요',
      pets: '아이 이름은 ' + CONTEST.PET_MAX + '개까지 적을 수 있어요',
      petlong: '아이 이름은 하나에 ' + CONTEST.PET_NAME_MAX + '자까지예요',
      vol: '내가 간 봉사에서만 고를 수 있어요',
      toomany: '작품은 ' + (cf.max_entries || CONTEST.MAX_ENTRIES) + '개까지 낼 수 있어요',
      notmine: '내 작품만 고칠 수 있어요',
      notadmin: '운영진만 할 수 있어요'
    };
    return map[why] || '저장하지 못했어요';
  }

  /* 아이 이름 다듬기 — 앞뒤 공백을 떼고 빈 것은 버린다 (서버와 같은 규칙) */
  const petList = (v) => (Array.isArray(v) ? v : String(v || '').split(','))
    .map(x => String(x).trim()).filter(Boolean);

  DB.contest = {
    MAX: CONTEST,

    async info() {
      if (!HAS_SB) {
        const d = contestDemo(), me = myDemoId(), c = d.contest;
        return Object.assign({}, c, {
          entry_count: (d.contest_entries || []).length,
          mine_count: (d.contest_entries || []).filter(e => e.member_id === me).length,
          phase: contestPhase(c),
          preview: !!(await DB.isAdmin().catch(() => false))
        });
      }
      return await rest('rpc/contest_info', { method: 'POST', body: {} });
    },

    async mine() {
      if (!HAS_SB) {
        const d = contestDemo(), me = myDemoId();
        return (d.contest_entries || []).filter(e => e.member_id === me)
          .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
      }
      const me = await DB.community.myId();
      return await rest('contest_entries?select=id,title,body,media_path,media_kind,' +
        'poster_path,shelter,pet_names,volunteer_id,created_at,updated_at' +
        '&member_id=eq.' + enc(me) + '&order=created_at.asc') || [];
    },

    /* 작품칸 — 사진·영상을 올릴 자리. 저장 전에 먼저 만든다 */
    newKey() {
      return CONTEST.DIR + '/' + (authUid() || 'me') + '/' + uid();
    },

    /* 사진 — 후기와 같은 함수를 쓰고 경로만 contest/… 로 둔다 */
    async uploadPhoto(key, dataUrl) {
      if (!HAS_SB) return { path: dataUrl, thumb: null };
      return await DB.community.uploadPhoto(key, dataUrl, 'c' + Date.now());
    },

    async uploadVideo(key, file) {
      if (!HAS_SB) return URL.createObjectURL(file);
      return await DB.community.uploadVideo(key, file);
    },

    /* 영상 첫 그림 */
    async uploadPoster(key, dataUrl) {
      if (!HAS_SB) return dataUrl;
      const r = await DB.community.uploadPhoto(key, dataUrl, 'poster');
      return r.path;
    },

    /* 사진 주소 — contest.js 가 먼저 이것을 찾는다 (없으면 community.photoUrl) */
    mediaUrl(path) { return DB.community.photoUrl(path); },

    /* ── 투표 · 댓글 (fix-28) — 체험 모드에서는 비어 있다 ── */
    async board() {
      if (!HAS_SB) return { phase: 'demo', entries: [] };
      return await rest('rpc/contest_board', { method: 'POST', body: {} });
    },
    async vote(id, on) {
      if (!HAS_SB) return { ok: false, why: 'demo' };
      return await rest('rpc/contest_vote', { method: 'POST', body: { p_entry: id, p_on: !!on } });
    },
    async comments(id) {
      if (!HAS_SB) return [];
      return (await rest('rpc/contest_comments', { method: 'POST', body: { p_entry: id } })) || [];
    },
    async comment(id, body) {
      if (!HAS_SB) return { ok: false, why: 'demo' };
      return await rest('rpc/contest_comment_add', { method: 'POST', body: { p_entry: id, p_body: body } });
    },
    /* 「내가 투표했다고 알려 주기」 (fix-33) */
    async reveal(id) {
      if (!HAS_SB) return { ok: false, why: 'demo' };
      return await rest('rpc/contest_vote_reveal', { method: 'POST', body: { p_entry: id } });
    },
    async uncomment(cid) {
      if (!HAS_SB) return { ok: false, why: 'demo' };
      return await rest('rpc/contest_comment_remove', { method: 'POST', body: { p_id: cid } });
    },

    async save(entry) {
      let v = entry || {};

      /* ── 화면(contest.js)은 **고른 파일 그대로** 준다:
           media: null(그대로 두기) | { kind:'photo', data:dataURL }
                                   | { kind:'video', file, poster:dataURL }
         올리는 일은 여기서 한다 — 후기 올리기와 같은 함수를 쓰고
         보관함 경로만 contest/<로그인 id>/<작품칸>/ 으로 둔다. */
      if (v.media || (!v.media_path && v.id)) {
        const key = v.media_key || DB.contest.newKey();
        const m = v.media;
        let path = v.media_path || '', kind = v.media_kind || 'photo', poster = v.poster_path || null;

        if (m && m.kind === 'video' && m.file) {
          path = await DB.contest.uploadVideo(key, m.file);
          kind = 'video';
          poster = m.poster ? await DB.contest.uploadPoster(key, m.poster) : null;
        } else if (m && m.data) {
          const r = await DB.contest.uploadPhoto(key, m.data);
          path = r.path; kind = 'photo'; poster = null;
        } else if (!path && v.id) {
          /* 고치기인데 사진을 안 바꿨다 — 전에 낸 것을 그대로 쓴다 */
          const old = (await DB.contest.mine()).find(x => x.id === v.id);
          if (old) { path = old.media_path; kind = old.media_kind; poster = old.poster_path; }
        }
        v = Object.assign({}, v, {
          media: null, media_path: path, media_kind: kind, poster_path: poster
        });
      }
      if (!HAS_SB) {
        const d = contestDemo(), me = myDemoId(), c = d.contest;
        const phase = contestPhase(c);
        const bad = (why) => { throw new Error(contestWhy(why, c)); };
        if (phase !== 'open') bad(phase);
        const title = String(v.title || '').trim();
        const body = String(v.body || '').trim();
        const shelter = String(v.shelter || '').trim();
        const pets = petList(v.pet_names);
        if (!title || title.length > c.title_max) bad('title');
        if (!body || body.length > c.body_max) bad('body');
        if (!String(v.media_path || '').trim()) bad('nomedia');
        if (!shelter) bad('shelter');
        if (shelter.length > CONTEST.SHELTER_MAX) bad('shelterlong');
        if (pets.length > CONTEST.PET_MAX) bad('pets');
        if (pets.some(x => x.length > CONTEST.PET_NAME_MAX)) bad('petlong');

        const row = {
          title, body,
          media_path: String(v.media_path).trim(),
          media_kind: v.media_kind === 'video' ? 'video' : 'photo',
          poster_path: v.poster_path || null,
          shelter, pet_names: pets,
          volunteer_id: v.volunteer_id || null
        };
        if (v.id) {
          const old = (d.contest_entries || []).find(e => e.id === v.id && e.member_id === me);
          if (!old) bad('notmine');
          Object.assign(old, row, { updated_at: new Date().toISOString() });
          demoWrite(d);
          return { ok: true, id: old.id };
        }
        if ((d.contest_entries || []).filter(e => e.member_id === me).length >= c.max_entries)
          bad('toomany');
        const made = Object.assign({
          id: uid(), member_id: me, created_at: new Date().toISOString(), updated_at: null
        }, row);
        d.contest_entries.push(made);
        demoWrite(d);
        return { ok: true, id: made.id };
      }

      const r = await rest('rpc/contest_save', {
        method: 'POST',
        body: {
          p_id: v.id || null,
          p_title: String(v.title || '').trim(),
          p_body: String(v.body || '').trim(),
          p_media_path: String(v.media_path || '').trim(),
          p_media_kind: v.media_kind === 'video' ? 'video' : 'photo',
          p_poster_path: v.poster_path || null,
          p_shelter: String(v.shelter || '').trim(),
          p_pet_names: petList(v.pet_names),
          p_volunteer: v.volunteer_id || null
        }
      });
      if (!r || !r.ok) throw new Error(contestWhy(r && r.why));
      return r;
    },

    /* 지우기 — 파일부터, 그다음 줄. (줄만 지우면 파일이 떠돌아 공간만 먹는다) */
    async remove(id, paths) {
      if (!HAS_SB) {
        const d = contestDemo(), me = myDemoId();
        const n = (d.contest_entries || []).length;
        d.contest_entries = (d.contest_entries || [])
          .filter(e => !(e.id === id && e.member_id === me));
        demoWrite(d);
        if (d.contest_entries.length === n) throw new Error(contestWhy('notmine'));
        return { ok: true };
      }
      for (const p of (paths || []).filter(Boolean)) {
        try {
          await storageFetch(C.SUPABASE_URL + '/storage/v1/object/community/' + p,
            { method: 'DELETE' });
        } catch (e) { /* 파일이 이미 없으면 그냥 간다 */ }
      }
      const r = await rest('rpc/contest_remove', { method: 'POST', body: { p_id: id } });
      if (!r || !r.ok) throw new Error(contestWhy(r && r.why));
      return r;
    },

    /* ---------- 운영진 ---------- */
    /* 낸 작품 전체 (이름만 붙는다 — 연락처·학번은 서버가 안 준다) */
    async all() {
      if (!HAS_SB) {
        const d = contestDemo();
        return (d.contest_entries || []).slice()
          .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
          .map(e => Object.assign({}, e, { author: (demoMember(e.member_id) || {}).name || '' }));
      }
      return await rest('rpc/contest_all', { method: 'POST', body: {} }) || [];
    },

    /* 시작일·마감일 정하기. 보내지 않은 칸은 그대로 둔다 */
    async set(v) {
      const o = v || {};
      if (!HAS_SB) {
        const d = contestDemo();
        if (o.clear_start) d.contest.start_at = null;
        else if (o.start_at) d.contest.start_at = o.start_at;
        if (o.end_at) d.contest.end_at = o.end_at;
        if (o.title) d.contest.title = o.title;
        if (o.subtitle) d.contest.subtitle = o.subtitle;
        if (o.max_entries) d.contest.max_entries = Number(o.max_entries);
        demoWrite(d);
        return { ok: true, id: d.contest.id };
      }
      const r = await rest('rpc/contest_set', {
        method: 'POST',
        body: {
          p_start: o.start_at || null,
          p_end: o.end_at || null,
          p_title: o.title || null,
          p_subtitle: o.subtitle || null,
          p_max: o.max_entries || null,
          p_clear_start: !!o.clear_start
        }
      });
      if (!r || !r.ok) throw new Error(contestWhy(r && r.why));
      return r;
    }
  };

  /* 새 파일(pastvol.js 등)이 서버 함수를 부를 때 — 401 다시 받기·쉬운 말 오류를 그대로 쓴다 */
  DB.rpc = (name, body) => rest('rpc/' + name, { method: 'POST', body: body || {} });
  window.DB = DB;
})();
