import { MorphStage, FallbackStage } from './morph.js?v=202612071609';
import { PdfViewer } from './pdf-viewer.js?v=202612071609';
import { renderSkillChart, renderToolBars } from './skills.js?v=202612071609';
import { renderTimeline, timelineItems, careerTotal } from './timeline.js?v=202612071609';
import { initWorks } from './works.js?v=202612071609';
import { initAnalytics, cleanTag } from './analytics.js?v=202612071609';

// 관리자 대시보드의 클릭 히트맵 미리보기용 (?embed): 기록·전환 버튼 없이 화면만
const EMBED = new URLSearchParams(location.search).has('embed');
let onTimelineFocus = null; // 타임라인에서 보는 항목이 바뀔 때 (boot에서 채움)
const TONE_MODE = () => (document.documentElement.dataset.tone === 'mono' ? 3 : 2); // 배경 사진 색보정: 2 청록 회색, 3 모노톤
const SPLASH_MIN = EMBED ? 0 : 2200; // 열리는 화면 최소 표시 시간 (PORTFOLIO 0.7초 + 뒤로 흐르는 작업 이미지를 잠깐 볼 수 있게)
const bootAt = performance.now();
if (EMBED) document.documentElement.classList.add('is-embed');
// 스타일은 Editorial 하나 (예전 페이지가 캐시에 남아 다른 스타일을 고르더라도 덮어씀)
document.documentElement.dataset.theme = 'editorial';
// 색감: 관리자 설정(tone) 또는 미리보기 주소 ?tone=mono|teal. 설정을 읽기 전에도 깜빡이지 않게 지난번 값을 먼저 씀
const TONE_Q = new URLSearchParams(location.search).get('tone');
// 시안 보기: ?menu=dock → 첫 페이지 아래 카드 메뉴
if (new URLSearchParams(location.search).get('menu') === 'dock') document.documentElement.classList.add('menu-dock');
const toneOf = (setting) => (TONE_Q === 'mono' || TONE_Q === 'teal' ? TONE_Q : setting === 'mono' ? 'mono' : 'teal');
try {
  document.documentElement.dataset.tone = toneOf(localStorage.getItem('pf-tone'));
} catch {
  document.documentElement.dataset.tone = toneOf();
}
try {
  localStorage.removeItem('pf-theme');
} catch {}

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const el = (tag, props = {}, ...children) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...children.filter((c) => c != null));
  return n;
};
const pad = (n) => String(n).padStart(2, '0');
// 유튜브 링크 → 영상 ID (watch?v= · youtu.be/ · shorts/ · embed/ · live/)
const ytId = (url) => {
  const m = String(url || '').match(/(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/|v\/)|youtu\.be\/)([\w-]{11})/);
  return m ? m[1] : '';
};
const ytThumb = (id, size = 'hqdefault') => (id ? `https://i.ytimg.com/vi/${id}/${size}.jpg` : null);
// 썸네일이 없으면 유튜브 섬네일을 씀
const thumbOf = (p) => p?.thumb || p?.cover || ytThumb(p?._yt) || null;
const metaOf = (p) => [p?.category, p?.year].filter(Boolean).join(' · ');

/* ------------------------------------------------------------------ */
/* 콘텐츠 렌더링 — 같은 데이터를 스타일마다 다른 모양으로 그림              */
/*   [data-bind]  글자 하나       [data-list] 목록 (data-variant로 모양 선택) */
/* ------------------------------------------------------------------ */
function workItem(p, i, variant) {
  const img = thumbOf(p);
  const ytOnly = !p.thumb && !p.cover && p._yt;
  const pic = (cls) => {
    if (!img) return el('span', { className: cls + ' is-empty', textContent: p.title });
    // 유튜브 섬네일: 고화질(maxres)을 먼저 쓰고 없으면 기본 화질로
    const im = el('img', { className: cls, src: ytOnly ? ytThumb(p._yt, 'maxresdefault') : img, alt: '', loading: 'lazy', decoding: 'async' });
    if (ytOnly) im.addEventListener('error', () => (im.src = img), { once: true });
    return im;
  };
  // 직접 써 볼 수 있는 사이트·툴: 오른쪽 아래 표시
  const siteBadge = () => (/^https?:\/\//i.test(p.link || '') ? el('span', { className: 'card-site', textContent: (p.linkLabel ? p.linkLabel.replace(/\s*\(.*\)\s*$/, '') : '사이트') + ' ↗' }) : null);
  // 유튜브 표시: 가운데 재생 버튼 + 왼쪽 아래 YouTube 로고
  const ytBadges = () =>
    p._yt
      ? [
          el('span', { className: 'card-play', ariaHidden: 'true' }),
          Object.assign(el('span', { className: 'card-yt' }), { innerHTML: (window.linkIconSvg ? window.linkIconSvg('YouTube', '', 14) : '') + '<span>YouTube</span>' }),
        ]
      : [];
  const openLabel = p.pdf && p._yt ? 'PDF · 영상 ↗' : p._yt ? '영상 보기 ↗' : p.pdf ? 'PDF 보기 ↗' : '자세히 보기 ↗';
  let btn;
  if (variant === 'latest') {
    // Editorial 첫 화면 유리 띠: 최근 작업 글
    btn = el(
      'button', { className: 'work-card ed-post', type: 'button' },
      el('span', { className: 'ed-post-head' }, el('b', { textContent: p.title }), el('span', { textContent: p.year || '' })),
      el('span', { className: 'ed-post-text', textContent: p.summary || p.subtitle || '' }),
      el('span', { className: 'ed-post-tags', textContent: (p.tags || []).slice(0, 3).map((t) => '#' + t.replace(/\s+/g, '')).join(' ') })
    );
  } else {
    // 썸네일 카드: 문서 종류 · 제목 · 한 줄 소개 · 장르·연도 (예시 작업물은 '예시' 표시)
    btn = el(
      'button', { className: 'work-card', type: 'button' },
      el(
        'span', { className: 'card-media' }, pic('card-img'),
        el('span', { className: 'card-no', textContent: pad(i + 1) }),
        p.docType || p.sample ? el('span', { className: 'card-doc' }, p.docType || '', p.sample ? el('em', { className: 'card-sample', textContent: '예시' }) : null) : null,
        ...ytBadges(),
        siteBadge(),
        el('span', { className: 'card-open', textContent: openLabel })
      ),
      el('span', { className: 'card-meta' }, el('span', { className: 'card-title', textContent: p.title }), el('span', { className: 'card-info small', textContent: metaOf(p) }), el('span', { className: 'card-sub small', textContent: p.subtitle || p.summary || '' }))
    );
  }
  btn.dataset.index = i;
  btn.setAttribute('aria-label', `${p.title} ${p.pdf ? '기획서' : p._yt ? '영상' : ''} 보기`.replace('  ', ' '));
  return el('li', {}, btn);
}

function render({ settings: s, projects }) {
  document.title = s.siteTitle || `${s.nameKo} — Portfolio`;
  const binds = {
    nameKo: s.nameKo, nameEn: s.nameEn, role: s.role, eyebrow: s.eyebrow, intro: s.intro,
    aboutHeading: s.about?.heading, bio: s.about?.bio, worksIntro: s.worksIntro,
    contactHeading: s.contact?.heading, contactMessage: s.contact?.message, email: s.contact?.email,
    nameEnLines: (s.nameEn || '').trim().split(/\s+/).join('\n'),
    initials: (s.nameEn || s.nameKo || '').trim().split(/\s+/).map((w) => w[0]).join('').slice(0, 3).toUpperCase(),
    year: new Date().getFullYear(),
    skillsHeading: s.skillsHeading || 'Skills',
    skillsIntro: s.skillsIntro || '',
    timelineHeading: s.timelineHeading || 'Timeline',
    timelineIntro: s.timelineIntro || '',
    timelineRange: '',
  };
  const tl = timelineItems(s);
  const years = tl.map((x) => Math.floor(x._k / 100)).filter(Boolean);
  const lo = Math.min(...years), hi = Math.max(...years);
  if (years.length) binds.timelineRange = lo === hi ? String(lo) : `${lo} — ${hi}`;
  if (matchMedia('(hover: none)').matches) binds.worksIntro = String(binds.worksIntro || '').replace(/클릭하면/g, '누르면').replace(/클릭해/g, '눌러');
  $$('[data-bind]').forEach((n) => (n.textContent = binds[n.dataset.bind] ?? ''));
  // 지원처 링크에서 켠 경우: Career 옆에 작은 회색 글씨로 총경력
  const total = s._careerTotal ? careerTotal(tl) : '';
  $$('[data-career-total]').forEach((n) => {
    n.textContent = total;
    n.hidden = !total;
  });
  // 마지막 페이지 큰 제목: 첫 단어만 강조 색 (Thank You → THANK)
  $$('[data-bind="contactHeading"]').forEach((n) => {
    const [first, ...rest] = n.textContent.trim().split(/\s+/);
    if (!first) return;
    n.replaceChildren(Object.assign(document.createElement('span'), { className: 'hl', textContent: first }), rest.length ? ' ' + rest.join(' ') : '');
  });
  $$('[data-bind-href="mailto"]').forEach((n) => {
    n.href = s.contact?.email ? `mailto:${s.contact.email}` : '#';
    n.hidden = !s.contact?.email;
  });

  const links = (s.contact?.links || []).filter((l) => /^https?:\/\//i.test(l.url));
  const skills = s.about?.skills || [];
  const tools = s.about?.tools || [];
  const lists = {
    meta: () =>
      (s.meta || []).map((m, i) => {
        const d = el('div', {}, el('dt', { textContent: m.label }), el('dd', { textContent: m.value }));
        d.style.setProperty('--d', i);
        return d;
      }),
    skills: () => skills.map((t) => el('li', { textContent: t })),
    // 툴 이름으로 로고 찾기 (스킬 차트와 같은 아이콘 모음): 키나 이름이 같으면, 'Unreal Engine' → unreal 처럼
    career: () =>
      tl.filter((x) => x.type !== '교육').map((x) => el('li', {}, el('time', { textContent: x.period || '' }), el('div', {}, el('strong', { textContent: x.title || '' }), x.org ? el('span', { textContent: x.org }) : null))),
    education: () =>
      tl.filter((x) => x.type === '교육').map((x) => el('li', {}, el('time', { textContent: x.period || '' }), el('div', {}, el('strong', { textContent: x.title || '' }), x.org ? el('span', { textContent: x.org }) : null))),
    tools: () =>
      tools.map((t) => {
        const icons = window.SKILL_ICONS || {};
        const norm = String(t).toLowerCase().replace(/\s+/g, '');
        const alias = { unrealengine: 'unreal', googlesheets: 'sheets', 'c#': 'csharp', 'c++': 'cpp', ms_excel: 'excel', 'microsoftexcel': 'excel', powerpoint: 'powerpoint', ppt: 'powerpoint' };
        const key = icons[alias[norm]] ? alias[norm] : Object.keys(icons).find((k) => (icons[k].logo || icons[k].made) && (k === norm || icons[k].label.toLowerCase().replace(/\s+/g, '') === norm));
        const ic = el('span', { className: 'tool-icon' });
        if (key && window.skillIconSvg) ic.innerHTML = window.skillIconSvg(key, 18);
        if (key && window.skillBrand?.(key)) ic.style.color = window.skillBrand(key);
        return el('li', {}, ic, el('span', { textContent: t }));
      }),
    links: () => links.map((l) => el('li', {}, el('a', { href: l.url, target: '_blank', rel: 'noopener', textContent: l.label + ' ↗' }))),
    'links-plain': () => links.map((l) => el('li', {}, el('a', { href: l.url, target: '_blank', rel: 'noopener', textContent: l.label }))),
    // 왼쪽 레일: 링크를 로고 아이콘으로
    'links-icons': () =>
      links.map((l) => {
        const a = el('a', { href: l.url, target: '_blank', rel: 'noopener', title: l.label });
        a.setAttribute('aria-label', l.label);
        a.innerHTML = window.linkIconSvg ? window.linkIconSvg(l.label, l.url, 18) : '';
        if (!a.innerHTML) a.textContent = l.label;
        return el('li', {}, a);
      }),
    'works-count': (v, node) => [node.tagName === 'SUP' ? `(${pad(projects.length)})` : pad(projects.length)],
    works: (v) => {
      if (!projects.length) return [el('li', { className: 'works-empty small', textContent: '아직 등록된 포트폴리오가 없습니다.' })];
      return (v === 'latest' ? projects.slice(0, 2) : projects).map((p, i) => workItem(p, i, v));
    },
  };
  $$('[data-list]').forEach((node) => {
    const fn = lists[node.dataset.list];
    if (fn) node.replaceChildren(...fn(node.dataset.variant, node));
  });

  renderSkillChart($('#skill-chart'), s.skillChart);
  renderToolBars($('#tool-bars'), (s.skillChart || []).filter((x) => x.group === 'tool'));
  initWorks($('#works'), projects, s.docTypes || []);
  // 아래 카드 메뉴의 미리보기: 이 링크(프리셋)에서 보이는 작업 · 연혁으로
  const dockImg = (sel, src) => {
    const im = $(sel);
    if (im && src) im.src = src;
  };
  dockImg('.hd-card.c1 img', projects.find((p) => p.thumb || p.cover)?.thumb || projects.find((p) => p.cover)?.cover);
  dockImg('.hd-card.c3 img', tl.find((x) => x.image)?.image);
  renderTimeline($('#timeline-track'), tl, { onFocus: (it) => onTimelineFocus?.(it) });

  // 박스 안의 정지 이미지 (Pixel 스타일에서 캔버스가 없는 섹션에 보임)
  $$('img.slot-img[data-img]').forEach((img) => {
    const im = s.images?.[img.dataset.img];
    if (im?.src) {
      img.src = im.src;
      img.style.objectPosition = `${(im.focusX ?? 0.5) * 100}% 50%`;
    }
  });
}

/* ------------------------------------------------------------------ */
/* 풀페이지 스크롤 컨트롤러                                               */
/* ------------------------------------------------------------------ */
class Deck {
  constructor(deckEl, onChange) {
    this.el = deckEl;
    this.panels = $$('.panel', deckEl);
    this.index = 0;
    this.onChange = onChange;
    this.enabled = true;
    this.lockUntil = 0;
    this.navTime = 0;
    this.lastWheel = 0;
    this.lastDelta = 0;
    this.innerScrollAt = 0;

    this._setVh();
    window.addEventListener('resize', () => {
      this._setVh();
      this._apply(false);
    });
    window.addEventListener('wheel', (e) => this._onWheel(e), { passive: false });
    window.addEventListener('keydown', (e) => this._onKey(e));
    this._bindTouch();
    window.addEventListener('hashchange', () => this.goToHash());
    // 앵커 이동·포커스 등으로 생기는 브라우저 기본 스크롤을 막고, 덱 위치만 사용
    const resetScroll = () => {
      if (window.scrollY || window.scrollX) window.scrollTo(0, 0);
      this.panels.forEach((p) => p.scrollTop && (p.scrollTop = 0));
    };
    window.addEventListener('scroll', resetScroll);
    this.panels.forEach((p) => p.addEventListener('scroll', resetScroll));
    // 키보드 Tab으로 다른 섹션의 요소에 포커스가 가면 그 섹션으로 이동
    deckEl.addEventListener('focusin', (e) => {
      const i = this.panels.indexOf(e.target.closest('.panel'));
      if (i > -1 && i !== this.index && this.enabled) this.go(i);
      resetScroll();
    });
  }

  _setVh() {
    this.vh = window.innerHeight;
    document.documentElement.style.setProperty('--vh', this.vh + 'px');
  }
  _apply(animate = true) {
    this.el.classList.toggle('no-anim', !animate);
    this.el.style.transform = `translate3d(0, ${-this.index * this.vh}px, 0)`;
    if (!animate) requestAnimationFrame(() => this.el.classList.remove('no-anim'));
  }
  go(i, { animate = true, step = false } = {}) {
    i = Math.max(0, Math.min(this.panels.length - 1, i));
    if (i === this.index && animate) return;
    const prev = this.index;
    this.index = i;
    this.navDir = Math.sign(i - prev); // 마지막으로 넘어간 방향
    this.navTime = performance.now();
    // 1↔2페이지는 배경이 같으니, 내용이 스크롤되듯 길고 부드럽게 이어 내려감 (글이 사라졌다 다시 나타나지 않음)
    const flow = Math.max(prev, i) <= 1 && prev !== i;
    document.body.classList.toggle('is-flow', flow);
    this.lockUntil = this.navTime + 950;
    this._apply(animate);
    // 지금 페이지와 바로 옆 페이지만 그림 (+ 넘어가는 동안은 떠나는 페이지도).
    // 여섯 페이지를 한 장으로 계속 그리면 큰 화면·그래픽 메모리가 빠듯한 PC에서 배경만 뜨고 글이 안 그려지는 일이 있음
    const near = (k, from) => Math.abs(k - i) <= 1 || k === from;
    this.el.classList.add('has-near', 'is-moving');
    this.panels.forEach((p, k) => p.classList.toggle('is-near', near(k, prev)));
    clearTimeout(this._nearT);
    this._nearT = setTimeout(() => {
      this.el.classList.remove('is-moving');
      this.panels.forEach((p, k) => p.classList.toggle('is-near', near(k, -1)));
    }, animate ? 1100 : 50);
    const panel = this.panels[i];
    this.panels.forEach((p, k) => {
      p.classList.toggle('is-active', k === i);
      p._h?.activate(k === i, step && i < prev); // 타임라인: 아래 페이지에서 한 칸 올라오면 마지막 항목부터
    });
    panel.querySelectorAll('[data-scroll]').forEach((s) => (s.scrollTop = 0));
    history.replaceState(null, '', '#' + panel.id);
    this.onChange?.(i, panel);
  }
  goToHash() {
    const i = this.panels.findIndex((p) => '#' + p.id === location.hash);
    if (i > -1 && i !== this.index) this.go(i);
    window.scrollTo(0, 0);
  }

  _scrollable(target, dir) {
    let n = target instanceof Element ? target.closest('[data-scroll]') : null;
    while (n) {
      const max = n.scrollHeight - n.clientHeight;
      const oy = getComputedStyle(n).overflowY;
      const canScroll = (oy === 'auto' || oy === 'scroll') && n.offsetParent !== null;
      // 몇십 px만 넘치는 건 안쪽 스크롤로 치지 않음 (그만큼 내리고 '멈췄다 다시 굴리기'를 기다리느라 걸린 것처럼 느껴짐)
      if (canScroll && max > 40 && (dir > 0 ? n.scrollTop < max - 2 : n.scrollTop > 2)) return n;
      n = n.parentElement?.closest('[data-scroll]');
    }
    return null;
  }
  _onWheel(e) {
    if (!this.enabled || e.ctrlKey) return;
    // 열림 화면(PORTFOLIO)이 끝나기 전에는 움직이지 않음 — 로딩 중 굴린 휠 때문에 다른 페이지에서 시작하던 문제
    if (!document.body.classList.contains('is-ready')) {
      // 로딩 중에 시작한 굴림은 다 쓴 것으로 표시해, 화면이 뜬 직후 이어지는 휠로 넘어가지 않게
      this.lastWheel = performance.now();
      this.lastDir = Math.sign(e.deltaY) || this.lastDir;
      this.gestureUsed = true;
      this.stepAt = this.lastWheel;
      return e.preventDefault();
    }
    const dy = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : 0;
    const dir = Math.sign(dy);
    if (!dir) return;
    const now = performance.now();
    if (this._scrollable(e.target, dir)) {
      this.innerScrollAt = now; // 내부 목록 스크롤은 그대로 둠
      return;
    }
    e.preventDefault();
    // 한 번의 '굴림'(제스처) = 한 칸 이동. 휠 이벤트가 0.2초 넘게 끊겼거나 방향이 바뀌면 새 굴림.
    // 트랙패드 관성처럼 2초 가까이 이어지는 이벤트도 한 굴림으로 보고, 한 번만 넘김 (여러 페이지를 건너뛰던 문제)
    // 관성은 값이 점점 줄기만 함. 값이 확 커지면 손가락으로 다시 민 것 → 새 굴림 (노트북 터치패드에서 관성 중에 다시 밀어도 안 넘어가던 문제)
    const ad = Math.abs(dy);
    const gap = now - this.lastWheel > 200 || dir !== this.lastDir;
    // 관성의 가장 낮은 값(trough)보다 확 커지면 다시 민 것
    this.trough = gap ? ad : Math.min(this.trough ?? ad, ad);
    const pushed = !gap && ad > this.trough * 2.5 + 10 && now - (this.stepAt || 0) > 350;
    if (pushed) this.trough = ad;
    const fresh = gap || pushed;
    this.lastWheel = now;
    this.lastDir = dir;
    if (fresh) this.gestureUsed = false;
    // 쉬지 않고 계속 세게 굴리는 중이면(관성 꼬리가 아니면) 넘김이 끝난 뒤 한 칸 더
    // (타임라인에서는 하지 않음: 트랙패드 관성·무한 휠 한 번에 연혁이 3~4칸씩 넘어가던 문제. 손을 뗐다 다시 굴려야 다음 항목)
    const onTimeline = this.panels[this.index].id === 'timeline';
    if (!onTimeline && this.gestureUsed && now - (this.stepAt || 0) > 1100 && Math.abs(dy) >= 30) this.gestureUsed = false;
    if (this.gestureUsed) return;
    // 넘어가는 중에는 막되, 반대 방향으로 새로 굴리면 바로 되돌아감
    const reverse = fresh && this.navDir && dir !== this.navDir;
    if (now < this.lockUntil && !reverse) return;
    if (now - this.innerScrollAt < 450) {
      // 목록 끝에 닿은 뒤에도 계속 굴리는 중이면 넘어가지 않음 → 잠깐 멈췄다가 다시 굴리면 다음 섹션
      this.innerScrollAt = now;
      return;
    }
    // 타임라인은 굴릴 때마다 연혁 한 항목씩, 끝에 닿으면 다음·이전 페이지로
    // 앞 항목으로 가는 동안(0.7초)은 같은 방향 굴림을 받지 않음 — 휠을 빠르게 여러 칸 굴리면 2023 → 2025처럼 건너뛰던 문제
    const tl = this.panels[this.index].id === 'timeline' ? this.panels[this.index]._h : null;
    if (tl && now < (this.tlLockUntil || 0) && dir === this.tlDir) {
      this.gestureUsed = true;
      return;
    }
    this.gestureUsed = true;
    this.stepAt = now;
    // 위아래 모두 연혁 한 항목씩 (중간 항목을 다시 보려고 올릴 때 바로 이전 페이지로 가 버리던 문제). 첫·마지막 항목에서 더 굴리면 이전·다음 페이지
    if (tl && tl.page(dir)) {
      this.tlLockUntil = now + 450;
      this.tlDir = dir;
      return;
    }
    this.go(this.index + dir, { step: true });
  }
  _onKey(e) {
    if (!this.enabled || e.altKey || e.metaKey || e.ctrlKey) return;
    if (!document.body.classList.contains('is-ready')) return;
    if (e.target.closest?.('input, textarea, select, [contenteditable]')) return;
    const map = { ArrowDown: 1, PageDown: 1, ' ': 1, ArrowUp: -1, PageUp: -1 };
    if (e.key === 'Home') return e.preventDefault(), this.go(0);
    if (e.key === 'End') return e.preventDefault(), this.go(this.panels.length - 1);
    const dir = map[e.key];
    const h = this.panels[this.index]._h;
    const hd = { ArrowRight: 1, ArrowLeft: -1 }[e.key] || (this.panels[this.index].id === 'timeline' && !e.shiftKey && dir > 0 ? dir : 0);
    if (h && hd && performance.now() > this.lockUntil - 400 && h.page(hd)) return e.preventDefault();
    if (!dir) return;
    if (e.key === ' ' && e.shiftKey) return e.preventDefault(), this.go(this.index - 1, { step: true });
    if (this._scrollable(document.activeElement, dir) && document.activeElement !== document.body) return;
    e.preventDefault();
    if (performance.now() < this.lockUntil - 400) return;
    this.go(this.index + dir, { step: true });
  }
  _bindTouch() {
    let x0 = 0, y0 = 0, t0 = 0, inner = false, hs = false, target = null;
    window.addEventListener('touchstart', (e) => {
      if (!this.enabled) return;
      x0 = e.touches[0].clientX;
      y0 = e.touches[0].clientY;
      t0 = performance.now();
      target = e.target;
      inner = false;
      hs = !!target.closest?.('[data-hscroll]'); // 가로 타임라인 위: 옆으로 미는 건 브라우저에 맡김
    }, { passive: true });
    window.addEventListener('touchmove', (e) => {
      if (!this.enabled) return;
      const dy = y0 - e.touches[0].clientY;
      const dir = Math.sign(dy);
      if (!inner && dir && this._scrollable(target, dir)) inner = true;
      if (!inner && !hs && e.cancelable) e.preventDefault();
    }, { passive: false });
    window.addEventListener('touchend', (e) => {
      if (!this.enabled || inner || !document.body.classList.contains('is-ready')) return;
      const dy = y0 - e.changedTouches[0].clientY;
      const dx = x0 - e.changedTouches[0].clientX;
      if (hs && Math.abs(dx) > Math.abs(dy)) return;
      const fast = performance.now() - t0 < 400;
      if (Math.abs(dy) > (fast ? 30 : 70) && performance.now() > this.lockUntil - 300) {
        // 타임라인: 위아래로 밀어도 한 항목씩 넘기고, 끝이면 다음·이전 페이지
        const tl = this.panels[this.index].id === 'timeline' ? this.panels[this.index]._h : null;
        if (tl && dy > 0 && tl.page(1)) return;
        this.go(this.index + Math.sign(dy), { step: true });
      }
    }, { passive: true });
  }
}

/* ------------------------------------------------------------------ */
/* 시작                                                                 */
/* ------------------------------------------------------------------ */

/**
 * 지원처별 링크: 주소의 ?from=꼬리표가 관리자에서 만든 링크와 같으면, 그 링크에서 끈 기획서·경력을 빼고 보여 줌
 * (꼬리표가 없거나 모르는 꼬리표면 전부 보여 줌. 통계 꼬리표는 analytics.js가 따로 남김)
 */
/** 링크 프리셋의 작업물: show = 전체에선 비공개지만 이 링크에서만 보일 것, order = 이 링크에서의 순서 */
function presetWorks(data, preset, hideW) {
  const show = new Set(preset.show || []);
  const extra = (data._allProjects || []).filter((p) => show.has(p.id) && !data.projects.includes(p));
  extra.forEach((p) => (p._shown = true));
  data.projects = [...data.projects, ...extra].filter((p) => !hideW.has(p.id));
  const order = preset.order || [];
  if (order.length) {
    const rank = (id) => (order.indexOf(id) < 0 ? 1e6 : order.indexOf(id));
    data.projects = data.projects.map((p, k) => [p, k]).sort((a, b) => rank(a[0].id) - rank(b[0].id) || a[1] - b[1]).map((x) => x[0]);
  }
}

/** 링크 프리셋의 키 컬러(#rrggbb)를 사이트 강조 색 변수에 적용 (밝은 색 --key-hi는 흰색과 35% 섞음) */
function applyKeyColor(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return;
  const n = parseInt(m[1], 16), rgb = [n >> 16, (n >> 8) & 255, n & 255];
  const hi = rgb.map((c) => Math.round(c + (255 - c) * 0.35));
  const st = document.documentElement.style;
  st.setProperty('--key', '#' + m[1]);
  st.setProperty('--key-rgb', rgb.join(', '));
  st.setProperty('--key-hi', `rgb(${hi.join(', ')})`);
  st.setProperty('--pt', '#' + m[1]);
}

function applyLinkPreset(data) {
  const tag = cleanTag(new URLSearchParams(location.search).get('from'));
  const preset = tag && (data.settings?.links || []).find((l) => cleanTag(l.tag) === tag);
  if (!preset) return;
  const hideW = new Set(preset.hide?.works || []);
  const hideT = new Set(preset.hide?.timeline || []);
  presetWorks(data, preset, hideW);
  // 지원처마다 바꾸는 문구 (비어 있으면 사이트 설정 그대로)
  const ov = preset.site || {};
  if (ov.title) data.settings.siteTitle = ov.title;
  if (ov.role) data.settings.role = ov.role;
  if (ov.intro) data.settings.intro = ov.intro;
  if (ov.careerTotal) data.settings._careerTotal = true;
  if (ov.coverLetter) data.settings.about = { ...(data.settings.about || {}), coverLetter: ov.coverLetter };
  if (Array.isArray(data.settings.timeline)) data.settings.timeline = data.settings.timeline.filter((x) => !hideT.has(x.id));
  // 회사 업무 자료(타임라인 PDF 미리보기)를 이 링크에서는 빼기: 사내 자료를 싣지 말라는 지원처용
  if (ov.keyColor) applyKeyColor(ov.keyColor);
  if (ov.noWorkDocs && Array.isArray(data.settings.timeline)) data.settings.timeline = data.settings.timeline.map(({ work, ...x }) => x);
  document.documentElement.dataset.link = tag;
}

/** 관리자 설정 '휴대폰에서도 PC 화면으로': 휴대폰(짧은 변 820px 이하)이면 화면을 PC 너비(1280)로 그림 */
function forceDesktop(on) {
  try {
    localStorage.setItem('pf-desktop', on ? '1' : '0');
  } catch {}
  const phone = Math.min(screen.width, screen.height) <= 820;
  const meta = document.querySelector('meta[name=viewport]');
  if (!meta || !phone) return;
  const want = on ? 'width=1280, viewport-fit=cover' : 'width=device-width, initial-scale=1, viewport-fit=cover';
  if (meta.content !== want) meta.content = want;
  document.documentElement.classList.toggle('is-forced-desktop', on);
  // 세로로 들고 있으면 잠깐 안내 (한 번 열 때 한 번)
  if (on && innerHeight > innerWidth * 1.2) {
    const tip = el('p', { className: 'rotate-tip', textContent: '가로로 돌리면 더 크게 볼 수 있습니다' });
    document.body.append(tip);
    setTimeout(() => tip.classList.add('is-gone'), 4200);
    setTimeout(() => tip.remove(), 5000);
  }
}

// 배포 직후 브라우저에 남은 예전 index.html이 새 main.js를 부르면 화면 일부가 비는 일이 있어 한 번 새로 고침
const BUILD = '?v=202612071609';
function staleHtml() {
  const src = document.querySelector('script[src*="js/main.js"]')?.getAttribute('src') || '';
  const v = (src.match(/\?v=\w+/) || [''])[0];
  if (!v || v === BUILD || BUILD === '?v=0') return false;
  try {
    if (sessionStorage.getItem('pf-reload') === BUILD) return false; // 한 번만
    sessionStorage.setItem('pf-reload', BUILD);
  } catch {
    return false;
  }
  location.reload();
  return true;
}

async function boot() {
  // 다른 사이트 안에 띄워졌으면 그리지 않음 (방문 기록도 남기지 않음)
  if (document.documentElement.classList.contains('is-framed')) return;
  if (staleHtml()) return;
  let data;
  try {
    // GitHub Pages는 CDN 캐시가 있으므로 매번 새로 받아옴
    const res = await fetch('data/site.json?t=' + Date.now(), { cache: 'no-store' });
    if (!res.ok) throw new Error(res.status);
    data = await res.json();
    data._allProjects = data.projects || [];
    data.projects = data._allProjects.filter((p) => p.visible !== false);
    applyLinkPreset(data);
    data.projects.forEach((p) => (p._yt = ytId(p.video)));
    forceDesktop(!!data.settings?.forceDesktop);
    const tone = toneOf(data.settings?.tone);
    document.documentElement.dataset.tone = tone;
    try {
      localStorage.setItem('pf-tone', data.settings?.tone === 'mono' ? 'mono' : 'teal');
    } catch {}
  } catch (e) {
    $('.loader-name').textContent = '데이터를 불러오지 못했습니다.';
    $('.loader-bar').hidden = true;
    return;
  }
  render(data);
  const { settings, projects } = data;
  const images = settings.images || {};
  const state = { section: 'hero' };

  // 모핑 스테이지 — 화면이 정말 느릴 때만 가벼운 사진 전환으로 바꿈
  const canvas = $('#stage');
  const lightStage = () => {
    const box = el('div', { className: 'stage-fallback' });
    document.body.prepend(box);
    const fb = new FallbackStage(box);
    fb.setMode(TONE_MODE());
    return fb;
  };
  let stage;
  try {
    if (!MorphStage.supported(canvas)) throw new Error('no webgl');
    stage = new MorphStage(canvas, {
      onSlow: () => {
        stage.destroy();
        stage = lightStage();
        showSection();
      },
    });
  } catch {
    canvas.remove();
    stage = lightStage();
  }
  stage.preload(Object.values(images).map((i) => i.src));
  // 작업물·연혁 사진은 첫 화면이 다 뜬 뒤에 천천히
  setTimeout(() => stage.preload([...projects.map(thumbOf), ...timelineItems(settings).map((x) => x.image).filter(Boolean)]), 4000);

  stage.setMode(TONE_MODE(), { instant: true }); // Editorial 색보정 (청록 회색 또는 모노톤)

  // Timeline·Skills 사진이 없으면 About 사진을 씀
  // About은 첫 화면 사진을 그대로 써서 1→2페이지 넘어갈 때 배경은 그대로, 글만 바뀜
  const sectionImage = (key) => (key === 'about' ? images.hero || {} : images[key]?.src ? images[key] : key === 'skills' || key === 'timeline' ? images.about || {} : images[key] || {});
  const showSection = (opts) => {
    // 첫 화면은 이름이 오른쪽에 오도록 사진을 좌우 반전
    stage.flip = state.section === 'hero' || state.section === 'about';
    const im = sectionImage(state.section);
    stage.show(im.src, im.focusX ?? 0.5, opts);
  };

  // 타임라인: 보고 있는 항목에 배경 사진이 있으면 그 사진으로 모핑, 없으면 기본 배경
  let tlTimer;
  let tlShown = null;
  onTimelineFocus = (it) => {
    clearTimeout(tlTimer);
    tlTimer = setTimeout(() => {
      if (state.section !== 'timeline') return;
      const src = it?.image || null;
      document.body.classList.toggle('tl-photo', !!src);
      if (src === tlShown) return;
      tlShown = src;
      // 연혁 항목 사진은 흑백이 아닌 어두운 컬러로, 사진이 없는 항목은 원래 색감으로
      stage.setMode(src ? 4 : TONE_MODE());
      if (src) stage.show(src, it.focusX ?? 0.5, { duration: 1200 });
      else showSection({ duration: 1200 });
    }, 260);
  };

  // 풀페이지 덱
  const navLinks = $$('.nav a');
  const dots = $$('.dots button');
  const total = $$('.panel').length;
  $('.pager-total').textContent = pad(total);
  $('.m-total') && ($('.m-total').textContent = '/ ' + pad(total));
  // 왼쪽 레일: 페이지 번호 목록 + 진행 막대 + 지금 페이지 이름
  const railPages = $('.rail-pages');
  const railSteps = navLinks.map((a, k) => {
    const name = a.lastChild?.textContent?.trim() || '';
    const b = el('button', { type: 'button', className: 'rail-step', title: name, textContent: pad(k + 1) });
    b.dataset.go = k;
    b.setAttribute('aria-label', `${pad(k + 1)} ${name}`);
    b._name = name;
    return b;
  });
  const railName = el('p', { className: 'rail-name' });
  // 휴대폰 메뉴: 상단바의 페이지 표시를 누르면 열림
  const mBtn = $('.m-pages');
  const mMenu = $('#m-menu');
  const mItems = navLinks.map((a, k) => {
    const b = el('button', { type: 'button', className: 'm-menu-item' }, el('span', { className: 'm-menu-no', textContent: pad(k + 1) }), el('span', { textContent: a.lastChild?.textContent?.trim() || '' }));
    b.dataset.go = k;
    return el('li', {}, b);
  });
  $('#m-menu-list')?.replaceChildren(...mItems);
  const mOpen = (open) => {
    if (!mMenu || !mBtn) return;
    mMenu.hidden = !open;
    mBtn.setAttribute('aria-expanded', String(open));
    document.body.classList.toggle('m-menu-open', open);
    if (deck) deck.enabled = !open;
  };
  mBtn?.addEventListener('click', () => mOpen(mMenu.hidden));
  mMenu?.addEventListener('click', (e) => {
    if (e.target.closest('[data-go]') || e.target === mMenu) mOpen(false);
  });
  document.addEventListener('keydown', (e) => e.key === 'Escape' && !mMenu?.hidden && mOpen(false));
  if (railPages) {
    railPages.replaceChildren(el('i', { className: 'rail-track' }, el('i', { className: 'rail-fill' })), el('div', { className: 'rail-steps' }, ...railSteps), railName);
    railPages.style.setProperty('--n', total);
  }
  // 인쇄 · PDF: 지금 보는 페이지 내용만 (링크 프리셋으로 들어왔으면 그 프리셋 그대로)
  const PRINT = { hero: ['resume', '이력서 PDF'], about: ['resume', '이력서 PDF'], contact: ['resume', '이력서 PDF'], timeline: ['timeline', '연혁 PDF'], skills: ['skills', '스킬 PDF'], works: ['works', '작업 목록 PDF'] };
  const printHref = (part) => {
    const q = new URLSearchParams({ part });
    if (document.documentElement.dataset.link) q.set('from', document.documentElement.dataset.link);
    return 'print.html?' + q;
  };
  $$('[data-print]').forEach((a) => (a.href = printHref(a.dataset.print)));
  const printBtn = $('#print-btn');
  const setPrint = (key) => {
    const [part, label] = PRINT[key] || PRINT.hero;
    if (!printBtn) return;
    printBtn.href = printHref(part);
    $('#print-label').textContent = label;
    printBtn.setAttribute('aria-label', `${label} — 새 창에서 인쇄하거나 PDF로 저장`);
  };
  const deck = new Deck($('#deck'), (i, panel) => {
    state.section = panel.dataset.key;
    setPrint(state.section);
    document.body.dataset.section = state.section;
    document.body.classList.remove('is-previewing', 'tl-photo');
    if (tlShown) stage.setMode(TONE_MODE()); // 타임라인을 떠나면 원래 색감으로
    tlShown = null;
    navLinks.forEach((a, k) => a.classList.toggle('is-active', k === i));
    dots.forEach((d, k) => d.classList.toggle('is-active', k === i));
    $('#pager-cur').textContent = pad(i + 1);
    $('#pager-fill').style.width = ((i + 1) / total) * 100 + '%';
    railSteps.forEach((b, k) => {
      b.classList.toggle('is-active', k === i);
      b.classList.toggle('is-past', k < i);
      if (k === i) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
    railPages?.style.setProperty('--p', total > 1 ? i / (total - 1) : 1);
    railName.textContent = railSteps[i]?._name || '';
    $('#m-num') && ($('#m-num').textContent = pad(i + 1));
    $('#m-name') && ($('#m-name').textContent = railSteps[i]?._name || '');
    $('#m-fill') && ($('#m-fill').style.width = ((i + 1) / total) * 100 + '%');
    mItems.forEach((li, k) => li.firstChild.toggleAttribute('aria-current', k === i));
    railName.classList.remove('swap');
    void railName.offsetWidth; // 이름이 바뀔 때마다 등장 애니메이션 다시
    railName.classList.add('swap');
    showSection();
  });
  $$('.pager-btn').forEach((b) => b.addEventListener('click', () => deck.go(deck.index + Number(b.dataset.step), { step: true })));
  $$('[data-go]').forEach((a) =>
    a.addEventListener('click', (e) => {
      e.preventDefault();
      deck.go(Number(a.dataset.go));
    })
  );

  // 작업 카드: 마우스를 올리면 모핑, 클릭하면 PDF
  const viewer = new PdfViewer({
    onOpen: () => (deck.enabled = false),
    onClose: () => (deck.enabled = true),
  });
  const previewText = $('[data-preview]');
  // 타임라인 카드의 '업무 자료' 쪽을 누르면 그 쪽부터 PDF로
  window.addEventListener('pf-open-doc', (e) => viewer.open(e.detail.doc, e.detail.opener, e.detail.page));
  let hoverTimer;
  const hover = (i) => {
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(() => {
      if (state.section !== 'works') return;
      // 배경 전체가 커버로 모핑되고, 목록에서 벗어나면 원래 사진으로
      const p = projects[i];
      document.body.classList.toggle('is-previewing', !!p);
      if (p) stage.show(thumbOf(p) || images.works?.src, 0.5, { duration: 1200 });
      else showSection({ duration: 1200 });
      if (previewText) previewText.textContent = p ? p.summary || p.subtitle || '' : '';
    }, i != null ? 90 : 220);
  };
  document.addEventListener('pointerover', (e) => {
    const b = e.target.closest?.('.work-card[data-index]');
    if (b && e.pointerType === 'mouse') hover(Number(b.dataset.index));
  });
  $$('.layout-mono [data-list="works"]').forEach((list) => list.addEventListener('pointerleave', (e) => e.pointerType === 'mouse' && hover(null)));
  document.addEventListener('focusin', (e) => {
    const b = e.target.closest?.('.work-card[data-index]');
    if (b) hover(Number(b.dataset.index));
  });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('.work-card[data-index]');
    if (b) viewer.open(projects[b.dataset.index], b);
  });

  initAiMd(data, deck);
  $('#ai-brief')?.remove(); // 사이트가 그려졌으니 HTML용 텍스트 요약은 치움 (화면 낭독기가 두 번 읽지 않게)

  // 첫 화면
  // 새로 들어오면 항상 첫 페이지부터 (주소에 #about 등이 남아 있어도 무시).
  // 관리자 클릭 히트맵 미리보기(?embed)만 주소의 섹션으로 바로 감
  const start = EMBED ? Math.max(0, $$('.panel').findIndex((p) => '#' + p.id === location.hash)) : 0;
  if (!EMBED && location.hash) history.replaceState(null, '', location.pathname + location.search);
  state.section = $$('.panel')[start].dataset.key;
  await Promise.race([stage.load ? stage.load(sectionImage(state.section).src) : Promise.resolve(), new Promise((r) => setTimeout(r, 1500))]);
  // 회사망에서 유튜브 · PDF가 막혔는지 한 번 확인할 주소 (이 링크에서 보이는 첫 작업 기준)
  const probeYt = projects.find((p) => p._yt)?._yt;
  const probePdf = projects.find((p) => p.pdf)?.pdf;
  initAnalytics(settings.analytics, { yt: ytThumb(probeYt, 'default'), pdf: probePdf ? new URL(probePdf, document.baseURI).href : null });
  deck.go(start, { animate: false });
  const wait = Math.max(0, SPLASH_MIN - (performance.now() - bootAt));
  setTimeout(() => requestAnimationFrame(() => document.body.classList.add('is-ready')), wait);

  // 인쇄본 QR · 링크: ?w=작업id 로 들어오면 Works로 넘어가 그 작업 팝업을 바로 연다
  const wid = new URLSearchParams(location.search).get('w');
  const wi = wid && !EMBED ? projects.findIndex((p) => p.id === wid) : -1;
  if (wi >= 0) setTimeout(() => {
    const wp = $$('.panel').findIndex((p) => p.id === 'works');
    if (wp >= 0) deck.go(wp, { animate: false });
    viewer.open(projects[wi], $(`.work-card[data-index="${wi}"]`));
  }, wait + 300);
}

boot();

/* ---------- AI 요약 팝업 (llms.txt와 같은 마크다운, 지금 링크 기준) ---------- */
function initAiMd(data, deck) {
  const btn = $('#md-btn');
  const dlg = $('#md-dialog');
  if (!btn || !dlg || !window.buildLlms) return;
  const SITE_URL = /^(localhost|127\.)/.test(location.hostname) ? 'https://junhy96.github.io/Portfoliojunhy/' : new URL('./', location.href).href;
  const tag = document.documentElement.dataset.link;
  const linkNote = tag ? `이 요약은 지원처 링크(?from=${tag}) 기준입니다.` : '';
  const pre = $('#md-pre');
  let mode = 'short';
  const text = () => window.buildLlms(data, { full: mode === 'full', base: SITE_URL, linkNote });
  const paint = () => {
    const t = text();
    pre.textContent = t;
    pre.scrollTop = 0;
    $('#md-meta').textContent = `${t.length.toLocaleString()}자 · ${t.split('\n').length}줄`;
    const file = mode === 'full' ? 'llms-full.txt' : 'llms.txt';
    $('#md-open').href = file;
    $('#md-open').textContent = '파일 열기 ↗';
    $('#md-open').title = file + ' 열기';
    $$('[data-md]', dlg).forEach((b) => b.setAttribute('aria-selected', String(b.dataset.md === mode)));
  };
  $$('[data-md]', dlg).forEach((b) => b.addEventListener('click', () => ((mode = b.dataset.md), paint())));
  btn.addEventListener('click', () => {
    paint();
    dlg.showModal();
    if (deck) deck.enabled = false;
  });
  dlg.addEventListener('close', () => deck && (deck.enabled = true));
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg || e.target.closest('[data-md-close]')) dlg.close();
  });
  $('#md-copy').addEventListener('click', async (e) => {
    const b = e.currentTarget;
    try {
      await navigator.clipboard.writeText(text());
      b.textContent = '복사했어요 ✓';
    } catch {
      // 클립보드를 못 쓰면 글을 선택해 둠 (Ctrl+C)
      const r = document.createRange();
      r.selectNodeContents(pre);
      getSelection().removeAllRanges();
      getSelection().addRange(r);
      b.textContent = 'Ctrl+C로 복사';
    }
    setTimeout(() => (b.textContent = '.md 복사'), 1800);
  });
  $('#md-down').addEventListener('click', () => {
    const name = `${(data.settings.nameEn || 'portfolio').replace(/\s+/g, '_')}${tag ? '_' + tag : ''}${mode === 'full' ? '_full' : ''}.md`;
    const a = el('a', { href: URL.createObjectURL(new Blob([text()], { type: 'text/markdown;charset=utf-8' })), download: name });
    document.body.append(a);
    a.click();
    setTimeout(() => (URL.revokeObjectURL(a.href), a.remove()), 1000);
  });
}
