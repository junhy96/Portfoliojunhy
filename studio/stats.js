/* Studio — 접속 통계 대시보드 (Supabase) */
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const ROOT = '../';
  const AUTH_KEY = 'studio-supabase';
  const DAY = 864e5;
  const WEEK = ['월', '화', '수', '목', '금', '토', '일'];
  const SECTIONS = [['hero', 'Home', 'home'], ['about', 'About', 'about'], ['timeline', 'Timeline', 'timeline'], ['skills', 'Skills', 'skills'], ['works', 'Works', 'works'], ['contact', 'Contact', 'contact']];
  const DEVICES = [['desktop', 'PC'], ['tablet', '태블릿'], ['mobile', '모바일']];
  // 차트 색: 크기 = 사이트 강조 색(연두) 한 가지, 기기 비율만 구분용 3색 (어두운 배경용 단계)
  const C = { bar: '#90de93', grid: 'rgba(244,244,239,.08)', axis: '#85857f', cat: ['#90de93', '#d95926', '#3987e5'], zero: '#202020', lo: [34, 74, 40], hi: [168, 236, 171] }; // 사이트 강조 색 #90DE93 기준

  let cfg = null;
  let auth = null;
  let days = 7;
  let all = [];
  const heat = { section: 'hero', device: 'desktop' };
  // 링크(프리셋)별 보기: '' = 전체, '-' = 꼬리표 없이 들어온 방문, 그 밖 = ?from= 꼬리표
  let tagFilter = '';
  const openVisits = new Set(); // 최근 방문 표에서 펼친 방문 (session id)
  let presetNames = null; // 꼬리표 → 프리셋 이름 (data/site.json의 links)
  const NO_TAG = '-';

  const h = (tag, props = {}, ...kids) => {
    const n = Object.assign(document.createElement(tag), props);
    n.append(...kids.filter((k) => k != null && k !== false));
    return n;
  };
  const svgEl = (tag, attrs = {}) => {
    const n = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.entries(attrs).forEach(([k, v]) => n.setAttribute(k, v));
    return n;
  };
  const fmt = (n) => Number(n).toLocaleString('ko-KR');
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  const pad = (n) => String(n).padStart(2, '0');

  /* ---------------- 화면 상태 ---------------- */
  function show(which) {
    $('#stats-setup').hidden = which !== 'setup';
    $('#stats-login').hidden = which !== 'login';
    $('#stats-body').hidden = which !== 'body';
    $('#stats-toolbar').hidden = which !== 'body';
  }

  let sqlLoaded = false;
  async function loadSql() {
    if (sqlLoaded) return;
    try {
      $('#stats-sql').value = await (await fetch(ROOT + 'supabase/analytics.sql', { cache: 'no-store' })).text();
      sqlLoaded = true;
    } catch {
      $('#stats-sql').value = '-- 저장소의 supabase/analytics.sql 파일 내용을 붙여넣으세요.';
    }
  }
  $('#stats-sql-copy').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText($('#stats-sql').value);
      $('#stats-sql-copy').textContent = '복사됨';
    } catch {
      $('#stats-sql').select();
      document.execCommand('copy');
      $('#stats-sql-copy').textContent = '복사됨';
    }
    setTimeout(() => ($('#stats-sql-copy').textContent = '복사'), 1500);
  });

  // 추가 칸을 만드는 SQL 복사 (체류 시간 · 머문 시간)
  [['#dwell-sql-copy', 'analytics-dwell.sql'], ['#stay-sql-copy', 'analytics-visit.sql']].forEach(([sel, file]) =>
    $(sel)?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      try {
        const sql = await (await fetch(ROOT + 'supabase/' + file, { cache: 'no-store' })).text();
        await navigator.clipboard.writeText(sql);
        btn.textContent = '복사됨';
      } catch {
        btn.textContent = `복사 실패 — supabase/${file} 파일을 열어 복사해주세요`;
      }
      setTimeout(() => (btn.textContent = 'SQL 복사'), 2500);
    })
  );

  /* ---------------- Supabase 로그인 ---------------- */
  const base = () => cfg.url.replace(/\/+$/, '');
  function loadAuth() {
    try {
      const a = JSON.parse(localStorage.getItem(AUTH_KEY) || 'null');
      return a && a.url === base() ? a : null;
    } catch {
      return null;
    }
  }
  function saveAuth(a) {
    auth = a;
    try {
      a ? localStorage.setItem(AUTH_KEY, JSON.stringify(a)) : localStorage.removeItem(AUTH_KEY);
    } catch {}
  }
  async function token(grant, body) {
    const res = await fetch(`${base()}/auth/v1/token?grant_type=${grant}`, {
      method: 'POST',
      headers: { apikey: cfg.key, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error_description || data.msg || data.message || '로그인에 실패했습니다.');
    return { url: base(), access: data.access_token, refresh: data.refresh_token, exp: Date.now() + (data.expires_in || 3600) * 1000, email: data.user?.email || '' };
  }
  async function ensureToken() {
    if (!auth) return null;
    if (auth.exp - 60000 > Date.now()) return auth.access;
    try {
      saveAuth(await token('refresh_token', { refresh_token: auth.refresh }));
      return auth.access;
    } catch {
      saveAuth(null);
      return null;
    }
  }
  async function api(path) {
    const access = await ensureToken();
    if (!access) {
      show('login');
      throw new Error('다시 로그인해주세요.');
    }
    const res = await fetch(base() + path, { headers: { apikey: cfg.key, Authorization: `Bearer ${access}` }, cache: 'no-store' });
    if (res.status === 401) {
      saveAuth(null);
      show('login');
      throw new Error('로그인이 만료되었습니다.');
    }
    if (!res.ok) throw new Error(`통계를 불러오지 못했습니다 (${res.status}). SQL 설정을 확인해주세요.`);
    return res.json();
  }

  $('#stats-login').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const btn = $('button[type=submit]', f);
    btn.disabled = true;
    $('#stats-login-error').textContent = '';
    try {
      saveAuth(await token('password', { email: f.email.value.trim(), password: f.password.value }));
      f.password.value = '';
      await refresh();
    } catch (err) {
      $('#stats-login-error').textContent = /invalid/i.test(err.message) ? '이메일 또는 비밀번호가 올바르지 않습니다.' : err.message;
    } finally {
      btn.disabled = false;
    }
  });
  $('#stats-logout').addEventListener('click', () => {
    saveAuth(null);
    show('login');
  });

  /* ---------------- 데이터 ---------------- */
  // 체류 시간 칸(dur·page·pages)이나 머문 시간 칸(act·auto·ready)이 아직 없는 Supabase면 그 칸 없이 다시 받아옴
  let dwellReady = true;
  let stayReady = true;
  async function fetchSince(since) {
    const cols = 'created_at,visitor,session,type,section,theme,x,y,target,device,referrer';
    const tries = [
      [',vw,vh,tz,lang,dur,page,pages,act,auto,ready', true, true],
      [',vw,vh,tz,lang,dur,page,pages,act,auto', true, false],
      [',vw,vh,tz,lang,dur,page,pages', true, false],
      [',vw,vh,tz,lang', false, false],
      ['', false, false],
    ];
    for (const [extra, dwell, stay] of tries) {
      try {
        const rows = await fetchRows(since, cols + extra);
        dwellReady = dwell;
        stayReady = stay;
        return rows;
      } catch (err) {
        if (!/\(400\)/.test(err.message) || !extra) throw err;
      }
    }
  }
  async function fetchRows(since, cols) {
    const rows = [];
    for (let offset = 0; offset < 60000; offset += 1000) {
      const page = await api(`/rest/v1/events?select=${cols}&created_at=gte.${encodeURIComponent(since)}&order=created_at.asc&limit=1000&offset=${offset}`);
      rows.push(...page);
      if (page.length < 1000) break;
    }
    return rows.map((r) => ({ ...r, t: new Date(r.created_at) }));
  }

  /* ---------------- 로그인 없이 보는 예시 기록 ---------------- */
  let demo = false;
  async function demoRows() {
    let site = { projects: [] };
    try {
      site = await (await fetch(ROOT + 'data/site.json', { cache: 'no-store' })).json();
    } catch {}
    const titles = (site.projects || []).filter((p) => p.visible !== false).map((p) => p.title);
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const pick = (a) => a[Math.floor(rnd() * a.length)];
    const now = Date.now();
    const rows = [];
    const tags = [null, null, null, 'A게임사', 'B게임사', 'C게임사', 'D게임사']; // 예시: 실제 회사 이름은 쓰지 않음
    const refs = [null, null, 'linkedin.com', 'notion.so', 'saramin.co.kr', 'wanted.co.kr'];
    const hero = [['05포트폴리오→', 0.5, 0.51], ['04툴 · 스킬→', 0.64, 0.51], ['03연혁→', 0.77, 0.51], ['PDF이력서↓', 0.9, 0.51], ['05Works', 0.76, 0.05]];
    for (let s = 0; s < 120; s++) {
      const t0 = now - rnd() * days * 2 * DAY;
      const session = 'demo-s' + s;
      const visitor = 'demo-v' + Math.floor(s * 0.8);
      const device = rnd() < 0.72 ? 'desktop' : rnd() < 0.8 ? 'mobile' : 'tablet';
      const base = { visitor, session, device, theme: 'editorial', x: null, y: null, target: null, referrer: null, dur: null, page: null, pages: null, act: null, auto: null, ready: null };
      const readyMs = () => Math.round(2200 + rnd() * 900);
      let t = t0;
      const add = (o) => rows.push({ ...base, ...o, created_at: new Date((t += 2000 + rnd() * 20000)).toISOString() });
      const screen = device === 'mobile' ? [390, 760] : device === 'tablet' ? [820, 1100] : [1920, 969];
      // 예시: 몇몇은 회사 보안 프로그램이 링크를 자동으로 열어 본 방문 · 첫 화면만 보고 닫은 방문
      if (s % 9 === 4) {
        add({ type: 'view', section: 'hero', target: pick(tags), device: 'desktop', vw: 1280, vh: 720, tz: 'UTC', lang: 'en-US' });
        add({ type: 'leave', section: 'hero', device: 'desktop', vw: 1280, vh: 720, dur: 3 + Math.floor(rnd() * 2), act: 0, auto: true, ready: readyMs() });
        continue;
      }
      add({ type: 'view', section: 'hero', target: pick(tags), referrer: pick(refs), vw: screen[0], vh: screen[1], tz: 'Asia/Seoul', lang: 'ko-KR' });
      // 예시: 열리는 화면(LOADING)에서 멈춘 방문 (사이트 파일이 회사망에서 막힘)
      if (s % 23 === 11) {
        t = now - (s / 23) * 1.4 * DAY; // 최근 방문 표에 보이게 최근 시각으로
        rows[rows.length - 1].created_at = new Date(t).toISOString();
        add({ type: 'blocked', section: 'hero', target: 'file:main.js' });
        add({ type: 'leave', section: 'hero', vw: screen[0], vh: screen[1], dur: 12 + Math.floor(rnd() * 20), act: 2 + Math.floor(rnd() * 4) });
        continue;
      }
      if (s % 9 === 7) {
        add({ type: 'leave', section: 'hero', vw: screen[0], vh: screen[1], dur: 1 + Math.floor(rnd() * 3), act: 0, ready: s % 2 ? readyMs() : null });
        if (s % 2) add({ type: 'blocked', section: 'hero', target: 'youtube' });
        continue;
      }
      const depth = 1 + Math.floor(rnd() * 6);
      ['hero', 'about', 'timeline', 'skills', 'works', 'contact'].slice(0, depth).forEach((sec) => add({ type: 'section', section: sec }));
      for (let k = 0; k < 1 + Math.floor(rnd() * 3); k++) {
        const [target, x, y] = pick(hero);
        add({ type: 'click', section: 'hero', target, x: x + (rnd() - 0.5) * 0.06, y: y + (rnd() - 0.5) * 0.06 });
      }
      if (depth >= 5 && titles.length) {
        for (let k = 0; k < 1 + Math.floor(rnd() * 3); k++) {
          const ti = Math.min(titles.length - 1, Math.floor(Math.pow(rnd(), 1.8) * titles.length));
          add({ type: 'click', section: 'works', target: '작업: ' + titles[ti], x: 0.2 + (ti % 4) * 0.2 + (rnd() - 0.5) * 0.05, y: 0.45 + (rnd() - 0.5) * 0.2 });
          add({ type: 'pdf', section: 'works', target: titles[ti] });
          const pages = 10 + Math.floor(rnd() * 30);
          add({ type: 'read', section: 'works', target: titles[ti], dur: Math.round(20 + rnd() * rnd() * 400), page: Math.ceil(pages * (0.2 + rnd() * 0.8)), pages });
        }
      }
      add({ type: 'leave', vw: screen[0], vh: screen[1], dur: Math.round(10 + depth * 25 + rnd() * 200), act: 3 + depth * 4 + Math.floor(rnd() * 30), ready: s % 17 === 5 ? Math.round(8000 + rnd() * 5000) : readyMs() });
    }
    return rows.map((r) => ({ ...r, t: new Date(r.created_at) })).sort((a, b) => a.t - b.t);
  }
  $('#stats-demo').addEventListener('click', () => {
    demo = true;
    refresh();
  });
  $('#stats-demo-exit').addEventListener('click', () => {
    demo = false;
    $('#stats-demo-banner').hidden = true;
    show(cfg ? 'login' : 'setup');
  });

  async function refresh() {
    $('#stats-demo-banner').hidden = !demo;
    $('#stats-logout').hidden = demo;
    if (demo) {
      show('body');
      dwellReady = true;
      stayReady = true;
      all = await demoRows();
      $('#stats-who').textContent = '';
      render();
      return;
    }
    show('body');
    const btn = $('#stats-refresh');
    btn.disabled = true;
    btn.textContent = '불러오는 중…';
    $('#stats-who').textContent = auth?.email ? `${auth.email} 로그인됨` : '';
    try {
      // 이전 기간과 비교하려고 두 배 기간을 받아옴
      all = await fetchSince(new Date(Date.now() - days * 2 * DAY).toISOString());
      if (!all.length) {
        const admins = await api('/rest/v1/admins?select=email');
        if (!admins.length) {
          $('#stats-sub').textContent = `‘${auth.email}’ 계정이 관리자 목록(admins)에 없어서 기록을 볼 수 없어요. SQL 맨 아래 이메일을 확인해주세요.`;
        }
      }
      render();
      if (pulseCfg) pulse(); // 방금 로그인했다면 위쪽 방문자 수도 바로 채움
    } catch (err) {
      $('#stats-sub').textContent = err.message;
    } finally {
      btn.disabled = false;
      btn.textContent = '새로고침';
    }
  }
  $('#stats-refresh').addEventListener('click', refresh);
  $('#stats-range').addEventListener('click', (e) => {
    const b = e.target.closest('[data-days]');
    if (!b) return;
    days = Number(b.dataset.days);
    $$('#stats-range button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    refresh();
  });

  /* ---------------- 집계 ---------------- */
  // 방문(세션)마다 꼬리표: 첫 화면 기록(view)의 target
  function sessionTags(rows) {
    const m = new Map();
    rows.forEach((e) => {
      if (e.type === 'view' && e.target && !m.has(e.session)) m.set(e.session, e.target);
    });
    return m;
  }
  function filtered() {
    if (!tagFilter) return all;
    const tags = sessionTags(all);
    return all.filter((e) => (tags.get(e.session) || NO_TAG) === tagFilter);
  }
  function split() {
    const start = Date.now() - days * DAY;
    const rows = filtered();
    return { cur: rows.filter((e) => +e.t >= start), prev: rows.filter((e) => +e.t < start), start };
  }
  // 고를 수 있는 링크: 기록에 있는 꼬리표 + 만들어 둔 프리셋 (기록이 없어도 보이게)
  async function fillTags() {
    if (!presetNames) {
      presetNames = new Map();
      try {
        const site = await (await fetch(ROOT + 'data/site.json?t=' + Date.now(), { cache: 'no-store' })).json();
        (site.settings?.links || []).forEach((l) => l?.tag && presetNames.set(String(l.tag).toLowerCase(), l.name || l.tag));
      } catch {}
    }
    const start = Date.now() - days * DAY;
    const count = new Map();
    const tags = sessionTags(all);
    let none = 0;
    new Set(all.filter((e) => e.type === 'view' && +e.t >= start).map((e) => e.session)).forEach((sid) => {
      const t = tags.get(sid);
      if (t) count.set(t, (count.get(t) || 0) + 1);
      else none++;
    });
    presetNames.forEach((_, t) => count.has(t) || count.set(t, 0));
    const sel = $('#stats-tag');
    const opt = (value, label) => h('option', { value, textContent: label });
    sel.replaceChildren(
      opt('', '전체 방문'),
      ...[...count.entries()].sort((a, b) => b[1] - a[1]).map(([t, n]) => opt(t, `${presetNames.get(t) ? presetNames.get(t) + ' · ' : ''}?from=${t} (${fmt(n)})`)),
      opt(NO_TAG, `링크 꼬리표 없이 들어온 방문 (${fmt(none)})`)
    );
    if (![...sel.options].some((o) => o.value === tagFilter)) tagFilter = '';
    sel.value = tagFilter;
    sel.closest('.stats-tag').classList.toggle('is-on', !!tagFilter);
  }
  // 링크 프리셋 화면의 '통계 보기': 그 링크만 골라 둠 (아직 통계를 안 열었으면 열 때 적용)
  window.studioStatsFor = (tag) => {
    tagFilter = tag || '';
    if (all.length) render();
  };
  $('#stats-tag').addEventListener('change', (e) => {
    tagFilter = e.target.value;
    e.target.closest('.stats-tag').classList.toggle('is-on', !!tagFilter);
    render();
  });
  function metrics(rows) {
    const views = rows.filter((e) => e.type === 'view');
    return {
      visitors: new Set(views.map((e) => e.visitor)).size,
      sessions: new Set(views.map((e) => e.session)).size,
      views: views.length,
      pdf: rows.filter((e) => e.type === 'pdf').length,
    };
  }
  // 체류 시간: 61 → '1분 1초'
  const fmtDur = (sec) => {
    sec = Math.round(sec || 0);
    if (sec < 60) return `${sec}초`;
    if (sec < 3600) return `${Math.floor(sec / 60)}분${sec % 60 ? ` ${sec % 60}초` : ''}`;
    return `${Math.floor(sec / 3600)}시간${Math.floor((sec % 3600) / 60) ? ` ${Math.floor((sec % 3600) / 60)}분` : ''}`;
  };
  // 방문(세션) × 기획서마다 체류 시간 합 · 가장 뒤로 넘긴 쪽
  function readsOf(rows) {
    const m = new Map();
    rows.filter((e) => e.type === 'read' && e.target).forEach((e) => {
      const k = e.session + '\u0000' + e.target;
      if (!m.has(k)) m.set(k, { session: e.session, title: e.target, sec: 0, page: 0, pages: 0 });
      const r = m.get(k);
      r.sec += e.dur || 0;
      r.page = Math.max(r.page, e.page || 0);
      r.pages = Math.max(r.pages, e.pages || 0);
    });
    return [...m.values()];
  }
  const readKey = (session, title) => session + '\u0000' + title;

  const countBy = (rows, key) => {
    const m = new Map();
    rows.forEach((r) => {
      const k = typeof key === 'function' ? key(r) : r[key];
      m.set(k, (m.get(k) || 0) + 1);
    });
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  };

  /* ---------------- 그리기 ---------------- */
  function render() {
    fillTags();
    const { cur, prev, start } = split();
    const which = !tagFilter ? '' : tagFilter === NO_TAG ? ' · 꼬리표 없이 들어온 방문만' : ` · ?from=${tagFilter} 링크로 들어온 방문만`;
    $('#stats-sub').textContent = demo ? `예시 데이터 · 최근 ${days}일${which}. 실제 방문 기록이 아니에요.` : `최근 ${days}일${which} · 방문 기록 ${fmt(cur.length)}건. 시간은 이 컴퓨터의 시간대 기준입니다.`;
    renderTiles(metrics(cur), metrics(prev));
    renderDaily(cur, start);
    renderDevices(cur);
    renderReferrers(cur);
    renderHours(cur);
    renderSections(cur);
    renderPdfs(cur);
    renderDwell(cur);
    renderHeat();
    renderSources(cur);
    renderVisits(cur);
  }

  function renderTiles(m, p) {
    const items = [
      ['방문자', m.visitors, p.visitors, '명'],
      ['방문', m.sessions, p.sessions, '회'],
      ['페이지뷰', m.views, p.views, '회'],
      ['PDF 열람', m.pdf, p.pdf, '회'],
    ];
    $('#stats-tiles').replaceChildren(
      ...items.map(([label, v, pv, unit]) => {
        let change;
        if (!pv) change = h('span', { className: 'chg', textContent: v ? `지난 ${days}일 기록 없음` : '' });
        else {
          const d = Math.round(((v - pv) / pv) * 100);
          change = h('span', { className: 'chg ' + (d > 0 ? 'up' : d < 0 ? 'down' : ''), textContent: `${d > 0 ? '+' : ''}${d}% · 지난 ${days}일 대비` });
        }
        return h('div', { className: 'tile' }, h('span', { className: 'tile-label', textContent: label }), h('span', { className: 'tile-value' }, fmt(v), h('small', { textContent: unit })), change);
      })
    );
  }

  function empty(el, msg = '아직 기록이 없어요') {
    el.replaceChildren(h('p', { className: 'empty muted sm', textContent: msg }));
  }
  const niceMax = (v) => {
    if (v <= 4) return 4;
    const p = 10 ** Math.floor(Math.log10(v));
    return [1, 2, 2.5, 5, 10].map((k) => k * p).find((k) => k >= v);
  };

  function renderDaily(cur, start) {
    const el = $('#chart-daily');
    const n = days;
    const day0 = new Date(start);
    day0.setHours(0, 0, 0, 0);
    const buckets = Array.from({ length: n + 1 }, (_, i) => ({ d: new Date(+day0 + i * DAY), v: new Set(), s: new Set() }));
    cur.filter((e) => e.type === 'view').forEach((e) => {
      const i = Math.floor((+e.t - +day0) / DAY);
      if (buckets[i]) {
        buckets[i].v.add(e.visitor);
        buckets[i].s.add(e.session);
      }
    });
    const data = buckets.slice(-n);
    const max = Math.max(...data.map((b) => b.v.size));
    if (!max) return empty(el);
    const W = el.clientWidth || 640;
    const H = 220;
    const m = { l: 32, r: 8, t: 12, b: 24 };
    const iw = W - m.l - m.r;
    const ih = H - m.t - m.b;
    const top = niceMax(max);
    const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', 'aria-label': `일별 방문자, 최대 ${max}명` });
    [0, top / 2, top].forEach((tv) => {
      const y = m.t + ih - (tv / top) * ih;
      svg.append(svgEl('line', { x1: m.l, x2: W - m.r, y1: y, y2: y, stroke: C.grid }));
      const t = svgEl('text', { x: m.l - 8, y: y + 4, 'text-anchor': 'end', class: 'axis' });
      t.textContent = fmt(tv);
      svg.append(t);
    });
    const band = iw / n;
    const bw = Math.max(2, Math.min(28, band - 2));
    const every = Math.ceil(n / 8);
    data.forEach((b, i) => {
      const v = b.v.size;
      const x = m.l + i * band + (band - bw) / 2;
      const bh = (v / top) * ih;
      const y = m.t + ih - bh;
      if (v) {
        const r = Math.min(4, bw / 2, bh);
        svg.append(svgEl('path', { d: `M${x},${y + bh}V${y + r}Q${x},${y} ${x + r},${y}H${x + bw - r}Q${x + bw},${y} ${x + bw},${y + r}V${y + bh}Z`, fill: C.bar }));
      }
      const label = `${b.d.getMonth() + 1}월 ${b.d.getDate()}일 (${WEEK[(b.d.getDay() + 6) % 7]}) · 방문자 ${v}명 · 방문 ${b.s.size}회`;
      svg.append(svgEl('rect', { x: m.l + i * band, y: m.t, width: band, height: ih, fill: 'transparent', 'data-tip': label }));
      if (i % every === 0 || i === n - 1) {
        const t = svgEl('text', { x: m.l + i * band + band / 2, y: H - 6, 'text-anchor': 'middle', class: 'axis' });
        t.textContent = `${b.d.getMonth() + 1}.${b.d.getDate()}`;
        svg.append(t);
      }
    });
    el.replaceChildren(svg);
    const best = data.reduce((a, b) => (b.v.size > a.v.size ? b : a));
    $('#daily-note').textContent = `가장 많았던 날 ${best.d.getMonth() + 1}월 ${best.d.getDate()}일 · ${best.v.size}명`;
  }

  function renderHours(cur) {
    const el = $('#chart-hours');
    const grid = Array.from({ length: 7 }, () => Array(24).fill(0));
    cur.filter((e) => e.type === 'view').forEach((e) => grid[(e.t.getDay() + 6) % 7][e.t.getHours()]++);
    const max = Math.max(...grid.flat());
    if (!max) return empty(el);
    const W = el.clientWidth || 640;
    const lw = 24;
    const cell = Math.floor((W - lw) / 24);
    const ch = Math.min(cell, 24);
    const H = 7 * ch + 22 + 28;
    const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', 'aria-label': '요일과 시간대별 방문 수' });
    const mix = (t) => `rgb(${C.lo.map((lo, k) => Math.round(lo + (C.hi[k] - lo) * t)).join(',')})`;
    grid.forEach((row, r) => {
      const t = svgEl('text', { x: 0, y: r * ch + ch / 2 + 4, class: 'axis' });
      t.textContent = WEEK[r];
      svg.append(t);
      row.forEach((v, c) => {
        svg.append(svgEl('rect', {
          x: lw + c * cell + 1, y: r * ch + 1, width: cell - 2, height: ch - 2, rx: 3,
          fill: v ? mix(v / max) : C.zero,
          'data-tip': `${WEEK[r]}요일 ${c}시 · 방문 ${v}회`,
        }));
      });
    });
    [0, 3, 6, 9, 12, 15, 18, 21].forEach((hr) => {
      const t = svgEl('text', { x: lw + hr * cell + 1, y: 7 * ch + 16, class: 'axis' });
      t.textContent = `${hr}시`;
      svg.append(t);
    });
    // 범례: 적음 → 많음
    const ly = 7 * ch + 30;
    const lt = svgEl('text', { x: W - 5 * 18 - 40, y: ly + 10, 'text-anchor': 'end', class: 'axis' });
    lt.textContent = '적음';
    svg.append(lt);
    [0, 0.25, 0.5, 0.75, 1].forEach((t, i) => svg.append(svgEl('rect', { x: W - 5 * 18 - 34 + i * 18, y: ly, width: 16, height: 12, rx: 3, fill: mix(t) })));
    const ht = svgEl('text', { x: W - 30, y: ly + 10, class: 'axis' });
    ht.textContent = '많음';
    svg.append(ht);
    el.replaceChildren(svg);
  }

  function rankList(el, rows, total, fmtValue) {
    if (!rows.length) return empty(el);
    const max = Math.max(...rows.map((r) => r[1]));
    el.replaceChildren(
      ...rows.map(([label, v]) => {
        const li = h('li', {}, h('span', { className: 'rank-label', textContent: label, title: label }), h('span', { className: 'rank-value', textContent: fmtValue ? fmtValue(v) : fmt(v) }), h('i', { className: 'rank-bar' }));
        li.querySelector('.rank-bar').style.setProperty('--w', (v / (total || max)) * 100 + '%');
        return li;
      })
    );
  }

  function renderDevices(cur) {
    const el = $('#chart-device');
    const sessions = new Map();
    cur.filter((e) => e.type === 'view').forEach((e) => sessions.set(e.session, e.device || 'desktop'));
    const total = sessions.size;
    if (!total) return empty(el);
    const counts = DEVICES.map(([k, label], i) => ({ k, label, v: [...sessions.values()].filter((d) => d === k).length, color: C.cat[i] })).filter((d) => d.v);
    const bar = h('div', { className: 'segbar', role: 'img', ariaLabel: counts.map((d) => `${d.label} ${pct(d.v, total)}%`).join(', ') });
    counts.forEach((d) => {
      const s = h('i');
      s.style.flex = d.v;
      s.style.background = d.color;
      s.dataset.tip = `${d.label} · ${d.v}회 (${pct(d.v, total)}%)`;
      bar.append(s);
    });
    const legend = h('ul', { className: 'legend' }, ...counts.map((d) => {
      const sw = h('i');
      sw.style.background = d.color;
      return h('li', {}, sw, h('span', { textContent: d.label }), h('b', { textContent: `${pct(d.v, total)}%` }));
    }));
    el.replaceChildren(bar, legend);
  }

  function renderReferrers(cur) {
    const rows = countBy(cur.filter((e) => e.type === 'view'), (e) => e.referrer || '직접 방문 · 북마크').slice(0, 6);
    rankList($('#list-referrer'), rows);
  }

  function renderSections(cur) {
    const sessions = new Set(cur.filter((e) => e.type === 'view').map((e) => e.session));
    const reached = new Map(SECTIONS.map(([k]) => [k, new Set()]));
    cur.filter((e) => e.type === 'section' && reached.has(e.section)).forEach((e) => reached.get(e.section).add(e.session));
    const total = sessions.size;
    if (!total) return empty($('#list-sections'));
    rankList($('#list-sections'), SECTIONS.map(([k, label]) => [label, Math.min(reached.get(k).size, total)]), total, (v) => `${pct(v, total)}% · ${fmt(v)}회`);
  }

  function renderPdfs(cur) {
    rankList($('#list-pdfs'), countBy(cur.filter((e) => e.type === 'pdf' && e.target), 'target').slice(0, 8), 0, (v) => `${fmt(v)}회`);
  }

  function renderDwell(cur) {
    const tbody = $('#table-dwell');
    const note = $('#dwell-setup');
    note.hidden = dwellReady;
    if (!dwellReady) return tbody.replaceChildren(h('tr', {}, h('td', { colSpan: 6, className: 'muted', textContent: '체류 시간 칸이 아직 없어요. 위 안내대로 SQL을 한 번 실행하면 그때부터 쌓여요' })));
    const reads = readsOf(cur);
    // 연 횟수는 'pdf'(연 기록) 기준, 체류는 'read' 기준
    const opens = new Map();
    cur.filter((e) => e.type === 'pdf' && e.target).forEach((e) => {
      if (!opens.has(e.target)) opens.set(e.target, new Set());
      opens.get(e.target).add(e.session);
    });
    const by = new Map();
    reads.forEach((r) => {
      if (!by.has(r.title)) by.set(r.title, { sessions: new Set(), readers: new Set(), sec: 0, depth: [], done: 0 });
      const g = by.get(r.title);
      g.sessions.add(r.session);
      g.readers.add(r.session);
      g.sec += r.sec;
      if (r.pages) {
        g.depth.push(Math.min(1, r.page / r.pages));
        if (r.page >= r.pages) g.done++;
      }
    });
    opens.forEach((set, title) => {
      if (!by.has(title)) by.set(title, { sessions: new Set(), readers: new Set(), sec: 0, depth: [], done: 0 });
      set.forEach((s) => by.get(title).sessions.add(s));
    });
    const rows = [...by.entries()].sort((a, b) => b[1].sec - a[1].sec || b[1].sessions.size - a[1].sessions.size);
    if (!rows.length) return tbody.replaceChildren(h('tr', {}, h('td', { colSpan: 6, className: 'muted', textContent: '아직 기록이 없어요. 사이트에서 기획서를 열어 보면 그때부터 쌓여요' })));
    const max = Math.max(1, ...rows.map(([, g]) => g.sec));
    tbody.replaceChildren(
      ...rows.map(([title, g]) => {
        const n = g.sessions.size;
        const depth = g.depth.length ? Math.round((g.depth.reduce((a, b) => a + b, 0) / g.depth.length) * 100) : null;
        const bar = h('i', { className: 'dwell-bar' });
        bar.style.setProperty('--w', (g.sec / max) * 100 + '%');
        return h(
          'tr', {},
          h('td', { className: 'dwell-title', textContent: title, title }),
          h('td', { className: 'num', textContent: fmt(n) }),
          // 평균은 체류 기록이 있는 방문만으로 (체류 기록을 모으기 전에 연 방문은 빼고)
          h('td', { className: 'num strong', textContent: g.readers.size && g.sec ? fmtDur(g.sec / g.readers.size) : '—' }),
          h('td', { className: 'dwell-total' }, h('span', { className: 'num', textContent: g.sec ? fmtDur(g.sec) : '—' }), bar),
          h('td', { className: 'num', textContent: depth == null ? '—' : `${depth}%` }),
          h('td', { className: 'num', textContent: g.depth.length ? `${fmt(g.done)} / ${fmt(g.depth.length)}` : '—' })
        );
      })
    );
  }

  function renderVisits(cur) {
    const readTime = new Map(readsOf(cur).map((r) => [readKey(r.session, r.title), r.sec]));
    const bySession = new Map();
    const evOf = new Map(); // 방문(세션)마다 모든 기록 (시간순): 펼쳐서 볼 때 씀
    cur.forEach((e) => {
      if (!evOf.has(e.session)) evOf.set(e.session, []);
      evOf.get(e.session).push(e);
      if (!bySession.has(e.session)) bySession.set(e.session, { id: e.session, t: e.t, device: null, ref: null, tag: null, sections: [], pdfs: [], clicks: 0, left: false, dur: 0, act: 0, auto: false, ready: null, blocked: [] });
      const s = bySession.get(e.session);
      if (e.type === 'view') Object.assign(s, { t: e.t, device: e.device, ref: e.referrer, tag: e.target, vw: e.vw, vh: e.vh, tz: e.tz, lang: e.lang });
      if (e.type === 'section' && !s.sections.includes(e.section)) s.sections.push(e.section);
      if (e.type === 'pdf' && e.target && !s.pdfs.includes(e.target)) s.pdfs.push(e.target);
      if (e.type === 'click') s.clicks++;
      if (e.type === 'leave') Object.assign(s, { left: true, dur: Math.max(s.dur, e.dur || 0), act: Math.max(s.act, e.act || 0), ready: e.ready != null ? Math.min(s.ready ?? Infinity, e.ready) : s.ready });
      if (e.type === 'blocked' && e.target && !s.blocked.includes(e.target)) s.blocked.push(e.target);
      if (e.auto) s.auto = true;
    });
    // 머문 시간 기록이 처음 생긴 때: 그 뒤 방문인데 기록이 없으면 5초도 안 돼 강제로 끊긴 것 (보안 프로그램이 자주 이럼)
    const stayFrom = stayReady ? all.find((e) => e.type === 'leave')?.t : null;
    // 첫 화면이 뜬 시각(ready) 기록이 처음 생긴 때: 그 뒤 방문인데 끝내 안 떴으면 열리는 화면(LOADING)에서 멈춘 것
    const readyFrom = stayReady ? all.find((e) => e.type === 'leave' && e.ready != null)?.t : null;
    const rows = [...bySession.values()].sort((a, b) => b.t - a.t).slice(0, 30);
    const tbody = $('#table-visits');
    $('#stay-setup').hidden = stayReady;
    if (!rows.length) return tbody.replaceChildren(h('tr', {}, h('td', { colSpan: 8, className: 'muted', textContent: '아직 기록이 없어요' })));
    const label = Object.fromEntries(SECTIONS.map(([k, l]) => [k, l]));
    const dev = Object.fromEntries(DEVICES);
    const BLOCKED = { youtube: '유튜브', pdf: 'PDF', 'hero-photo': '첫 화면 사진' };
    const badge = (text, cls, tip) => h('span', { className: `badge v-badge ${cls}`, textContent: text, title: tip || '' });
    // 화면 크기 · 시간대 · 언어: 한국 사람 브라우저와 다르면 눈에 띄게
    const envText = (s) => [s.vw && s.vh ? `${s.vw}×${s.vh}` : '', s.tz && s.tz !== 'Asia/Seoul' ? s.tz : '', s.lang && !/^ko/i.test(s.lang) ? s.lang : ''].filter(Boolean).join(' · ');
    const headlessSize = (s) => (s.vw === 1280 && s.vh === 720) || (s.vw === 800 && s.vh === 600);
    const verdict = (s) => {
      const auto = s.auto ? badge('자동 검사', 'warn', '자동화 브라우저로 열린 방문. 회사 메일 · 채용 시스템의 보안 프로그램이 링크를 미리 열어 본 것일 가능성이 커요') : null;
      // 첫 화면이 끝내 안 뜬 방문: 열리는 화면(LOADING)에서 멈췄거나, 뜨기 전에 닫음
      if (readyFrom && s.t >= readyFrom && s.left && s.ready == null) {
        const load = s.dur >= 8
          ? badge('LOADING에서 멈춤', 'bad', `열리는 화면이 끝나지 않은 채 ${fmtDur(s.dur)} 있다가 나간 방문이에요. 사이트 파일이 회사망에서 막혔거나 오류가 났을 수 있어요 (옆의 막힘 · 오류 표시 참고)`)
          : badge('열리는 중 닫음', 'warn', '열리는 화면(LOADING)이 끝나기 전에, 첫 화면을 보기 전에 닫힌 방문이에요');
        return auto ? [auto, load] : load;
      }
      if (auto) return auto;
      if (s.ready > 6000) return badge(`열리는 데 ${fmtDur(s.ready / 1000)}`, 'warn', '페이지를 연 뒤 첫 화면이 뜨기까지 걸린 시간이에요 (보통 2~3초). 회사망이 느리거나 일부 파일이 늦게 받아진 것일 수 있어요');
      const odd = headlessSize(s) || /^(UTC|Etc\/)/.test(s.tz || '');
      if (s.left) {
        if (!s.act && s.dur <= 3) return badge(odd ? '자동 검사 의심' : '바로 닫음', odd ? 'warn' : '', '3초 안에, 스크롤 · 마우스 조작 없이 닫힌 방문');
        if (!s.act) return badge('조작 없음', '', '스크롤 · 마우스 · 키 조작이 한 번도 없었던 방문');
        return null;
      }
      if (stayFrom && s.t >= stayFrom) return badge('5초 안에 끊김', 'warn', '머문 시간 기록 없이 끝난 방문. 보안 프로그램이 페이지를 열자마자 닫았거나, 회사망이 기록을 막았을 수 있어요');
      if (odd) return badge('자동 검사 의심', 'warn', '자동화 브라우저에서 자주 보이는 화면 크기나 시간대예요');
      return null;
    };
    // 막힘 · 오류 표시 (visits.js의 blocked 행)
    const issueBadge = (b) => {
      if (b === 'hero-text') return badge('첫 화면 글 안 뜸', 'bad', '첫 화면이 뜬 뒤에도 이름 · 소개 글이 비어 있었어요');
      if (b.startsWith('file:')) {
        const file = b.slice(5);
        // 알아보기 쉬운 이름 (글꼴은 막혀도 기본 글꼴로 보이니 주의 정도)
        const [, name, cls] = [[/^pretendard/i, '글꼴(Pretendard)', 'warn'], [/^css2$/, '글꼴(Inter Tight)', 'warn'], [/^main\.js$/, '사이트 본체', 'bad']].find(([re]) => re.test(file)) || [0, file || '파일', 'bad'];
        return badge(`막힘: ${name}`, cls, `사이트 파일 ${file}을(를) 받지 못했어요. 회사망이나 차단 프로그램이 막았을 수 있어요`);
      }
      if (b.startsWith('error:')) return badge('스크립트 오류', 'bad', b.slice(6));
      const name = BLOCKED[b] || b;
      return badge(`막힘: ${name}`, 'bad', `이 방문의 네트워크에서 ${name}이(가) 열리지 않았어요 (회사 보안망일 가능성)`);
    };
    const stayCell = (s) => {
      const cell = h('td', {});
      if (s.left) cell.append(h('span', { className: 'num', textContent: `${fmtDur(s.dur)} · ${s.act ? `조작 ${fmt(s.act)}회` : '조작 없음'}`, title: s.ready != null ? `첫 화면까지 ${(s.ready / 1000).toFixed(1)}초` : '' }));
      else cell.append(h('span', { className: 'muted', textContent: '—' }));
      [verdict(s)].flat().forEach((v) => v && cell.append(v));
      s.blocked.forEach((b) => cell.append(issueBadge(b)));
      return cell;
    };
    // 이 방문에서 한 일 (시간순): 화면 이동 · 클릭한 곳 · 연 PDF · 읽은 시간 · 나감
    const hms = (t) => `${pad(t.getHours())}:${pad(t.getMinutes())}:${pad(t.getSeconds())}`;
    const since = (t, t0) => {
      const sec = Math.max(0, Math.round((t - t0) / 1000));
      return `+${Math.floor(sec / 60)}:${pad(sec % 60)}`;
    };
    const where = (k) => label[k] || k || '';
    const pos = (e) => (e.x != null && e.y != null ? `화면 가로 ${Math.round(e.x * 100)}% · 세로 ${Math.round(e.y * 100)}%` : '');
    const stepOf = (e, s) => {
      switch (e.type) {
        case 'view': return ['들어옴', [s.tag ? `링크 ${s.tag}` : '', dev[e.device] || '', e.vw && e.vh ? `${e.vw}×${e.vh}` : '', e.referrer ? `${e.referrer}에서` : '직접 방문'].filter(Boolean).join(' · ')];
        case 'section': return ['화면', `${where(e.section)}(으)로 이동`];
        case 'click': return ['클릭', `${where(e.section)} 화면: ${e.target || '버튼 아닌 빈 곳'}`, e.target ? '' : pos(e)];
        case 'pdf': return ['PDF', `열기: ${e.target || ''}`];
        case 'read': return ['읽음', `${e.target || ''} · ${fmtDur(e.dur || 0)}${e.pages ? ` · ${e.page || 1}/${e.pages}쪽까지` : ''}`];
        case 'leave': return ['나감', `머문 시간 ${fmtDur(e.dur || 0)} · ${e.act ? `조작 ${fmt(e.act)}회` : '조작 없음'}`];
        case 'blocked': return ['막힘', e.target || ''];
        default: return [e.type || '기록', e.target || ''];
      }
    };
    const detailRow = (s) => {
      const evs = evOf.get(s.id) || [];
      const t0 = evs[0]?.t || s.t;
      const list = h('ol', { className: 'v-steps' });
      evs.forEach((e) => {
        const [kind, text, note] = stepOf(e, s);
        list.append(
          h('li', { className: `v-step k-${e.type}` },
            h('span', { className: 't num', textContent: hms(e.t), title: '처음 들어온 뒤 ' + since(e.t, t0) }),
            h('span', { className: 'd num', textContent: since(e.t, t0) }),
            h('span', { className: 'k', textContent: kind }),
            h('span', { className: 'x', textContent: text }, note ? h('span', { className: 'muted', textContent: ' ' + note }) : ''))
        );
      });
      if (!evs.length) list.append(h('li', { className: 'muted', textContent: '이 기간 안의 기록이 없어요' }));
      const tr = h('tr', { className: 'v-detail' }, h('td', { colSpan: 8 }, list));
      tr.hidden = !openVisits.has(s.id);
      return tr;
    };
    const visitRow = (s, cells) => {
      const tr = h('tr', { className: 'v-row', tabIndex: 0, title: '눌러서 이 방문에서 한 일 보기' }, ...cells);
      const detail = detailRow(s);
      tr.setAttribute('aria-expanded', String(!detail.hidden));
      const toggle = () => {
        detail.hidden = !detail.hidden;
        tr.setAttribute('aria-expanded', String(!detail.hidden));
        if (detail.hidden) openVisits.delete(s.id);
        else openVisits.add(s.id);
      };
      tr.addEventListener('click', toggle);
      tr.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          toggle();
        }
      });
      return [tr, detail];
    };
    tbody.replaceChildren(
      ...rows.flatMap((s) =>
        visitRow(s, [
          h('td', { className: 'num' }, h('span', { className: 'v-caret', textContent: '▸' }), `${s.t.getMonth() + 1}.${s.t.getDate()} ${pad(s.t.getHours())}:${pad(s.t.getMinutes())}`),
          h('td', { className: s.tag ? 'tag' : '', textContent: s.tag || '—' }),
          h('td', { title: [s.vw && s.vh ? `화면 ${s.vw}×${s.vh}` : '', s.tz ? `시간대 ${s.tz}` : '', s.lang ? `언어 ${s.lang}` : ''].filter(Boolean).join(' · ') }, dev[s.device] || '—', envText(s) ? h('span', { className: 'env', textContent: envText(s) }) : ''),
          h('td', { textContent: s.ref || '직접 방문' }),
          h('td', { textContent: s.sections.map((k) => label[k] || k).join(' → ') || '—' }),
          stayCell(s),
          h('td', { textContent: s.pdfs.map((t) => (readTime.get(readKey(s.id, t)) ? `${t} (${fmtDur(readTime.get(readKey(s.id, t)))})` : t)).join(', ') || '—' }),
          h('td', { className: 'num', textContent: fmt(s.clicks) }),
        ])
      )
    );
  }

  function renderSources(cur) {
    // 방문(세션)마다 꼬리표를 붙이고, 같은 방문에서 연 PDF를 모음
    const tagOf = new Map();
    cur.filter((e) => e.type === 'view' && e.target).forEach((e) => tagOf.set(e.session, e.target));
    const groups = new Map();
    tagOf.forEach((tag, session) => {
      if (!groups.has(tag)) groups.set(tag, { visitors: new Set(), sessions: new Set(), pdf: 0, pdfs: new Set(), sec: 0, read: new Map(), last: null });
      groups.get(tag).sessions.add(session);
    });
    cur.forEach((e) => {
      const tag = tagOf.get(e.session);
      if (!tag) return;
      const g = groups.get(tag);
      if (e.type === 'view') {
        g.visitors.add(e.visitor);
        if (!g.last || e.t > g.last) g.last = e.t;
      }
      if (e.type === 'pdf') {
        g.pdf++;
        if (e.target) g.pdfs.add(e.target);
      }
      if (e.type === 'read' && e.target) {
        g.sec += e.dur || 0;
        g.read.set(e.target, (g.read.get(e.target) || 0) + (e.dur || 0));
      }
    });
    const rows = [...groups.entries()].sort((a, b) => b[1].last - a[1].last);
    const tbody = $('#table-sources');
    if (!rows.length) return tbody.replaceChildren(h('tr', {}, h('td', { colSpan: 7, className: 'muted', textContent: '아직 꼬리표 링크로 들어온 방문이 없어요. 위 ‘지원처별 링크 만들기’로 링크를 만들어 지원서에 넣어보세요' })));
    tbody.replaceChildren(
      ...rows.map(([tag, g]) =>
        h(
          'tr', {},
          h('td', { className: 'tag', textContent: tag }),
          h('td', { className: 'num', textContent: fmt(g.visitors.size) }),
          h('td', { className: 'num', textContent: fmt(g.sessions.size) }),
          h('td', { className: 'num', textContent: fmt(g.pdf) }),
          h('td', { className: 'num', textContent: dwellReady && g.sec ? fmtDur(g.sec) : '—' }),
          h('td', { textContent: [...g.pdfs].map((t) => (g.read.get(t) ? `${t} (${fmtDur(g.read.get(t))})` : t)).join(', ') || '—' }),
          h('td', { className: 'num', textContent: `${g.last.getMonth() + 1}.${g.last.getDate()} ${pad(g.last.getHours())}:${pad(g.last.getMinutes())}` })
        )
      )
    );
  }

  /* ---------------- 지원처별 링크 만들기 ---------------- */
  const SITE_URL = new URL('../', location.href).href;
  const cleanTag = (raw) => String(raw || '').trim().toLowerCase().replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  const tagName = $('#tag-name');
  const tagLink = $('#tag-link');
  const tagCopy = $('#tag-copy');
  const updateLink = () => {
    const tag = cleanTag(tagName.value);
    tagLink.value = tag ? `${SITE_URL}?from=${encodeURIComponent(tag)}` : '';
    tagLink.placeholder = `${SITE_URL}?from=…`;
    tagCopy.disabled = !tag;
  };
  tagName.addEventListener('input', updateLink);
  updateLink();
  tagCopy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(tagLink.value);
    } catch {
      tagLink.select();
      document.execCommand('copy');
    }
    tagCopy.textContent = '복사됨';
    setTimeout(() => (tagCopy.textContent = '복사'), 1500);
  });
  const memo = $('#tag-memo');
  try {
    memo.value = localStorage.getItem('studio-tag-memo') || '';
  } catch {}
  memo.addEventListener('input', () => {
    try {
      localStorage.setItem('studio-tag-memo', memo.value);
    } catch {}
  });

  /* ---------------- 클릭 히트맵 ---------------- */
  const REF = { desktop: [1440, 900], mobile: [390, 844] };
  function heatClicks() {
    const { cur } = split();
    return cur.filter((e) => e.type === 'click' && e.section === heat.section && (heat.device === 'mobile' ? e.device === 'mobile' : e.device !== 'mobile') && e.x != null && e.y != null);
  }
  function setSeg(id, value) {
    $$(`#${id} button`).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === value)));
  }
  let lastSrc = '';
  function renderHeat() {
    setSeg('heat-section', heat.section);
    setSeg('heat-device', heat.device);
    const [rw, rh] = REF[heat.device];
    const stage = $('#heat-stage');
    const frame = $('#heat-frame');
    const canvas = $('#heat-canvas');
    const width = Math.min(stage.parentElement.clientWidth - (window.innerWidth > 1100 ? 280 : 0), heat.device === 'mobile' ? 320 : 9999);
    const scale = width / rw;
    stage.style.width = width + 'px';
    stage.style.height = rh * scale + 'px';
    [frame, canvas].forEach((n) => {
      n.style.width = rw + 'px';
      n.style.height = rh + 'px';
      n.style.transform = `scale(${scale})`;
    });
    const id = SECTIONS.find(([k]) => k === heat.section)[2];
    // 방문자가 본 화면과 같게: 고른 링크, 또는 이 화면의 클릭이 모두 한 링크에서 왔으면 그 링크로 (작업물 순서 · 구성이 링크마다 달라서)
    let viewTag = tagFilter && tagFilter !== NO_TAG ? tagFilter : '';
    if (!viewTag) {
      const tags = sessionTags(all);
      const seen = new Set(heatClicks().map((c) => tags.get(c.session) || ''));
      if (seen.size === 1) viewTag = [...seen][0];
    }
    heat.viewTag = viewTag;
    const src = `${ROOT}?embed=1${viewTag ? '&from=' + encodeURIComponent(viewTag) : ''}#${id}`;
    if (src !== lastSrc) {
      frame.src = src;
      lastSrc = src;
    }
    canvas.width = rw;
    canvas.height = rh;
    const clicks = heatClicks();
    $('#heat-count').textContent = clicks.length ? `클릭 ${fmt(clicks.length)}회${heat.viewTag ? ` · ?from=${heat.viewTag} 화면` : ''}` : '이 화면의 클릭 기록이 아직 없어요';
    paintHeat();
    rankList($('#list-targets'), countBy(clicks.filter((c) => c.target), 'target').slice(0, 8), 0, (v) => `${fmt(v)}회`);
  }

  /**
   * 점 찍을 자리
   * - 버튼·카드·링크를 누른 클릭: 미리보기(같은 사이트) 안에서 이름이 같은 요소를 찾아 그 위에 찍음
   *   → 방문자 화면 크기가 달라도 실제로 누른 버튼 위에 모임
   * - 빈 곳을 누른 클릭: 방문자 화면에서의 비율 그대로
   */
  function describeEl(el) {
    const card = el.closest('.work-card');
    if (card) return ('작업: ' + (card.querySelector('.card-title, .px-tile-name, .ed-post-head b')?.textContent || card.getAttribute('aria-label') || '')).slice(0, 120);
    const text = (el.getAttribute('aria-label') || el.textContent || '').replace(/\s+/g, ' ').trim();
    return (text || el.tagName.toLowerCase()).slice(0, 120);
  }
  function targetBoxes(w, hgt) {
    const boxes = new Map();
    let doc;
    try {
      doc = $('#heat-frame').contentDocument;
    } catch {}
    if (!doc?.body) return boxes;
    doc.querySelectorAll('.work-card, a, button, [data-go], [role="button"]').forEach((el) => {
      const label = describeEl(el);
      if (boxes.has(label)) return;
      const r = el.getBoundingClientRect();
      const cs = doc.defaultView.getComputedStyle(el);
      if (r.width < 2 || r.height < 2 || cs.visibility === 'hidden' || cs.display === 'none') return;
      // 미리보기 화면 밖(스크롤해야 보이는 곳)이면 위치 대신 '화면 밖'으로 표시
      boxes.set(label, r.right < 0 || r.bottom < 0 || r.left > w || r.top > hgt ? { off: true } : r);
    });
    return boxes;
  }
  // 같은 요소를 누른 클릭들이 한 점에 겹치지 않게 요소 안에서 조금씩 흩음 (클릭마다 늘 같은 자리)
  const spread = (seed) => {
    let h = 2166136261;
    for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    return [((h >>> 0) % 1000) / 1000, ((h >>> 10) % 1000) / 1000];
  };
  function paintHeat() {
    const [w, hgt] = REF[heat.device];
    const boxes = targetBoxes(w, hgt);
    let offCount = 0;
    const pts = heatClicks().map((c, i) => {
      const b = c.target && boxes.get(c.target);
      // 누른 요소가 미리보기에서 스크롤해야 보이는 곳에 있음: 방문자 화면 비율로 찍으면 다른 카드 위에 찍혀서 빼고 셈
      if (b && b.off) return (offCount++, null);
      if (!b) return { x: c.x * w, y: c.y * hgt };
      const [u, v] = spread(c.session + c.created_at + i);
      return { x: b.left + b.width * (0.3 + u * 0.4), y: b.top + b.height * (0.3 + v * 0.4) };
    });
    drawHeat($('#heat-canvas'), pts.filter(Boolean), w, hgt);
    const note = $('#heat-off');
    if (note) {
      note.hidden = !offCount;
      note.textContent = `미리보기에서 스크롤해야 보이는 곳의 클릭 ${fmt(offCount)}회는 점 대신 오른쪽 목록에만 셉니다`;
    }
  }
  // 미리보기가 다 그려진 뒤(등장 애니메이션 포함) 버튼 위치에 맞춰 다시 찍음
  //   (미리보기는 불러온 뒤에 내용을 채우므로 몇 번 나눠서 다시 찍음)
  let paintTimers = [];
  $('#heat-frame').addEventListener('load', () => {
    paintTimers.forEach(clearTimeout);
    paintTimers = [700, 1600, 3000, 5000].map((ms) => setTimeout(paintHeat, ms));
  });

  function drawHeat(canvas, clicks, w, hgt) {
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, w, hgt);
    if (!clicks.length) return;
    // 1) 밀도를 투명도로 쌓고  2) 투명도를 주황 한 가지 색의 진하기로 바꿈
    const off = document.createElement('canvas');
    off.width = w;
    off.height = hgt;
    const o = off.getContext('2d');
    const r = w > 1000 ? 40 : 28;
    const a = Math.max(0.06, Math.min(0.45, 8 / clicks.length));
    clicks.forEach((c) => {
      const { x, y } = c;
      const g = o.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(0,0,0,${a})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      o.fillStyle = g;
      o.fillRect(x - r, y - r, r * 2, r * 2);
    });
    const img = o.getImageData(0, 0, w, hgt);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const t = d[i + 3] / 255;
      if (!t) continue;
      // 주황 #d95926 → 밝은 주황 #ffcfa3, 많을수록 밝고 진하게
      d[i] = 217 + (255 - 217) * t;
      d[i + 1] = 89 + (207 - 89) * t;
      d[i + 2] = 38 + (163 - 38) * t;
      d[i + 3] = Math.min(235, 60 + t * 300);
    }
    ctx.putImageData(img, 0, 0);
  }
  [['heat-section', 'section'], ['heat-device', 'device']].forEach(([id, key]) =>
    $('#' + id).addEventListener('click', (e) => {
      const b = e.target.closest('[data-v]');
      if (!b) return;
      heat[key] = b.dataset.v;
      renderHeat();
    })
  );

  /* ---------------- 툴팁 · 크기 변경 ---------------- */
  const tip = $('#stats-tip');
  document.addEventListener('pointermove', (e) => {
    const t = e.target.closest?.('#stats-body [data-tip]');
    if (!t) return (tip.hidden = true);
    tip.textContent = t.getAttribute('data-tip');
    tip.hidden = false;
    const x = Math.min(e.clientX + 14, window.innerWidth - tip.offsetWidth - 8);
    tip.style.transform = `translate(${x}px, ${e.clientY + 14}px)`;
  });
  let rt;
  window.addEventListener('resize', () => {
    if ($('#stats-body').hidden || !all) return;
    clearTimeout(rt);
    rt = setTimeout(render, 200);
  });

  /* ---------------- 집계 제외 스위치 ---------------- */
  const notrack = $('#stats-notrack');
  notrack.addEventListener('change', () => {
    try {
      localStorage.setItem('pf-notrack', notrack.checked ? '1' : '0');
    } catch {}
  });

  /* ---------------- 위쪽 막대: 서버 상태 · 오늘/누적 방문자 ---------------- */
  // 1분마다: 사이트(GitHub Pages)가 열리는지, 통계 서버(Supabase)가 답하는지, 방문자 수
  const hhmm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  function setDot(id, state, label) {
    const n = $('#' + id);
    if (!n) return;
    n.dataset.state = state;
    n.title = label;
  }
  async function ping(url, opts) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 8000);
    try {
      const res = await fetch(url, { cache: 'no-store', signal: ctl.signal, ...opts });
      return res.ok;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }
  async function visitorCounts() {
    const seen = new Set();
    const today = new Set();
    const midnight = new Date();
    midnight.setHours(0, 0, 0, 0);
    for (let offset = 0; offset < 200000; offset += 1000) {
      const page = await api(`/rest/v1/events?select=visitor,created_at&type=eq.view&order=created_at.asc&limit=1000&offset=${offset}`);
      page.forEach((r) => {
        seen.add(r.visitor);
        if (new Date(r.created_at) >= midnight) today.add(r.visitor);
      });
      if (page.length < 1000) break;
    }
    return { today: today.size, total: seen.size };
  }
  let pulseCfg = null;
  let pulseTimer = null;
  async function pulse() {
    const t = hhmm(new Date());
    const siteOk = await ping(ROOT + 'index.html?ping=' + Date.now(), { method: 'HEAD' });
    setDot('pulse-site', siteOk ? 'ok' : 'down', siteOk ? `사이트 정상 · ${t} 확인` : `사이트가 열리지 않아요 · ${t} 확인`);
    const c = pulseCfg;
    if (!c) {
      setDot('pulse-db', 'off', '통계 서버가 설정되지 않았어요 (사이트 설정 → 접속 통계)');
      return;
    }
    const dbOk = await ping(c.url.replace(/\/+$/, '') + '/auth/v1/health', { headers: { apikey: c.key } });
    setDot('pulse-db', dbOk ? 'ok' : 'down', dbOk ? `통계 서버(Supabase) 정상 · ${t} 확인` : `통계 서버(Supabase)가 답하지 않아요 · ${t} 확인`);
    const today = $('#pulse-today b');
    const total = $('#pulse-total b');
    if (!dbOk) return;
    cfg ||= c;
    auth ||= loadAuth();
    if (!auth) {
      today.textContent = total.textContent = '–';
      $('#pulse-today').title = $('#pulse-total').title = '접속 통계 탭에서 로그인하면 방문자 수가 보여요';
      return;
    }
    try {
      const n = await visitorCounts();
      today.textContent = fmt(n.today);
      total.textContent = fmt(n.total);
      $('#pulse-today').title = `오늘(자정 이후) 들어온 방문자 ${fmt(n.today)}명 · ${t} 기준`;
      $('#pulse-total').title = `지금까지 들어온 방문자 ${fmt(n.total)}명 · ${t} 기준`;
    } catch {}
  }

  /* ---------------- 시작 ---------------- */
  window.StudioStats = {
    // 운영툴에 들어오면 바로, 그 뒤 1분마다 (창이 보일 때만)
    pulse(c) {
      pulseCfg = c?.url && c?.key ? c : null;
      pulse();
      clearInterval(pulseTimer);
      pulseTimer = setInterval(() => document.visibilityState === 'visible' && pulse(), 60000);
    },
    open(c) {
      try {
        notrack.checked = localStorage.getItem('pf-notrack') === '1';
      } catch {}
      loadSql();
      cfg = c?.url && c?.key ? c : null;
      if (!cfg) return show('setup');
      auth = loadAuth();
      if (!auth) return show('login');
      refresh();
    },
  };
})();
