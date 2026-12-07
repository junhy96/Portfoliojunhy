/**
 * 전체화면 PDF 뷰어 (pdf.js)
 * - 페이지를 화면에 맞춰 세로 스크롤로 표시, 보이는 페이지만 지연 렌더링
 * - 확대/축소, 맞춤, 현재 페이지 표시, 다운로드, 설명 토글
 */
const PDFJS = 'vendor/pdfjs/pdf.min.js';
const WORKER = new URL('vendor/pdfjs/pdf.worker.min.js', document.baseURI).href;
const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3];

let pdfjsPromise;

// 회사망에서 유튜브가 막혔는지: 썸네일 서버(i.ytimg.com)가 열리는지로 한 번만 확인
// 막혔으면 영상 칸을 검은 상자로 두지 않고, 작업 대표 이미지 위에 안내와 YouTube 링크를 보여 줌
let ytOk;
const ytReachable = (id) =>
  (ytOk ||= new Promise((res) => {
    const img = new Image();
    const t = setTimeout(() => res(false), 10000);
    img.onload = () => (clearTimeout(t), res(true));
    img.onerror = () => (clearTimeout(t), res(false));
    img.src = `https://i.ytimg.com/vi/${id}/default.jpg`;
  }));
function ytFallback(iframe, id, poster) {
  ytReachable(id).then((ok) => {
    if (ok || !iframe.isConnected) return;
    const note = Object.assign(document.createElement('div'), { className: 'video-blocked' });
    if (poster) note.append(Object.assign(document.createElement('img'), { src: poster, alt: '' }));
    const msg = document.createElement('div');
    msg.append(
      Object.assign(document.createElement('b'), { textContent: '영상을 불러오지 못했어요' }),
      Object.assign(document.createElement('p'), { textContent: '회사망에서 유튜브가 막혀 있을 수 있어요. 휴대폰이나 다른 인터넷에서는 아래 링크로 볼 수 있어요.' }),
      Object.assign(document.createElement('a'), { className: 'vbtn', href: `https://www.youtube.com/watch?v=${id}`, target: '_blank', rel: 'noopener', textContent: 'YouTube에서 보기 ↗' })
    );
    note.append(msg);
    iframe.replaceWith(note);
  });
}
function loadPdfJs() {
  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
  pdfjsPromise ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = PDFJS;
    s.onload = () => {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = WORKER;
      resolve(window.pdfjsLib);
    };
    s.onerror = () => reject(new Error('pdf.js를 불러오지 못했습니다.'));
    document.head.appendChild(s);
  });
  return pdfjsPromise;
}

const $ = (id) => document.getElementById(id);

export class PdfViewer {
  constructor({ onOpen, onClose } = {}) {
    this.root = $('viewer');
    this.scroller = $('viewer-scroll');
    this.pagesEl = $('viewer-pages');
    this.statusEl = $('viewer-status');
    this.descEl = $('viewer-desc');
    this.onOpen = onOpen;
    this.onClose = onClose;
    this.zoomIndex = 2;
    this.pages = [];
    this.doc = null;
    this.session = 0;

    // 창 바깥(뒤 배경)을 누르면 닫기
    this.backdrop = $('viewer-backdrop');
    this.backdrop?.addEventListener('click', () => this.close());
    this.root.addEventListener('click', (e) => {
      const g = e.target.closest('.vg-item');
      if (g) return this.showLight(Number(g.dataset.index));
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      const act = btn.dataset.act;
      if (act === 'close') this.close();
      if (act === 'zoom-in') this.setZoom(this.zoomIndex + 1);
      if (act === 'zoom-out') this.setZoom(this.zoomIndex - 1);
      if (act === 'fit') this.setZoom(2);
      if (act === 'desc') this.toggleDesc();
      if (act === 'tab-pdf') this.setMode('pdf');
      if (act === 'tab-video') this.setMode('video');
      if (act === 'plan') this.setMode(this.mode === 'pdf' ? 'video' : 'pdf');
      if (act === 'light-close') this.closeLight();
      if (act === 'light-prev') this.showLight(this.lightIndex - 1);
      if (act === 'light-next') this.showLight(this.lightIndex + 1);
    });
    $('viewer-light').addEventListener('click', (e) => {
      if (e.target.id === 'viewer-light') this.closeLight(); // 이미지 바깥(어두운 곳)을 누르면 닫힘
    });
    this.root.addEventListener('keydown', (e) => {
      // 크게 보기 중: Esc는 크게 보기만 닫고, ← →로 넘김
      if (!$('viewer-light').hidden) {
        if (e.key === 'Escape') this.closeLight();
        if (e.key === 'ArrowLeft') this.showLight(this.lightIndex - 1);
        if (e.key === 'ArrowRight') this.showLight(this.lightIndex + 1);
        e.stopPropagation();
        return;
      }
      if (e.key === 'Escape') this.close();
      if (this.mode === 'video') return e.key === 'Tab' && this._trapFocus(e);
      if (e.key === '+' || e.key === '=') this.setZoom(this.zoomIndex + 1);
      if (e.key === '-') this.setZoom(this.zoomIndex - 1);
      if (e.key === 'Tab') this._trapFocus(e);
    });
    this.scroller.addEventListener('scroll', () => this._schedulePageIndicator(), { passive: true });
    window.addEventListener('resize', () => {
      if (!this.isOpen) return;
      clearTimeout(this._rt);
      this._rt = setTimeout(() => this._layout(true), 150);
    });

    this.io = new IntersectionObserver(
      (entries) => entries.forEach((en) => en.isIntersecting && this._renderPage(Number(en.target.dataset.page))),
      { root: this.scroller, rootMargin: '120% 0px' }
    );
  }

  get isOpen() {
    return !this.root.hidden;
  }

  async open(project, opener, startPage = 1) {
    this._planShown = false;
    this.opener = opener || document.activeElement;
    const session = ++this.session;
    this.project = project;
    $('viewer-kicker').textContent = [project.docType, project.category, project.year].filter(Boolean).join(' · ');
    $('viewer-title').textContent = project.title;
    $('viewer-summary').textContent = project.summary || project.subtitle || '';
    $('viewer-description').textContent = project.description || project.summary || '';
    // 제목 아래 띠: 왜 만들었는지(불편)와 의도
    const stack = (Array.isArray(project.stack) ? project.stack : []).filter(Boolean);
    $('viewer-why').hidden = !(project.why || project.intent || stack.length);
    $('viewer-stack').hidden = !stack.length;
    $('viewer-stack-list').replaceChildren(...stack.map((t) => Object.assign(document.createElement('li'), { textContent: t })));
    $('viewer-why-a').hidden = !project.why;
    $('viewer-why-b').hidden = !project.intent;
    // 한 줄 = 한 항목 (줄글보다 빨리 읽히게)
    const items = (t) => String(t || '').split('\n').map((x) => x.replace(/^[·•-]\s*/, '').trim()).filter(Boolean).map((x) => Object.assign(document.createElement('li'), { textContent: x }));
    $('viewer-why-text').replaceChildren(...items(project.why));
    $('viewer-intent-text').replaceChildren(...items(project.intent));
    const tags = $('viewer-tags');
    tags.replaceChildren(...(project.tags || []).map((t) => Object.assign(document.createElement('li'), { textContent: t })));
    const dl = $('viewer-download');
    dl.hidden = !project.pdf;
    if (project.pdf) {
      dl.href = project.pdf;
      dl.setAttribute('download', project.pdfName || project.title + '.pdf');
    }
    this.descEl.hidden = true;
    this.root.querySelector('[data-act="desc"]').setAttribute('aria-expanded', 'false');
    this.root.querySelector('[data-act="desc"]').hidden = !(project.description || project.tags?.length);
    if (project.showDesc && project.description) {
      this.descEl.hidden = false;
      this.root.querySelector('[data-act="desc"]').setAttribute('aria-expanded', 'true');
    }

    this.zoomIndex = 2;
    $('viewer-zoom').textContent = '100%';
    this._clear();
    this.root.hidden = false;
    document.body.classList.add('viewer-open');
    if (this.backdrop) this.backdrop.hidden = false;
    requestAnimationFrame(() => {
      this.root.classList.add('is-open');
      this.backdrop?.classList.add('is-open');
    });
    this.root.querySelector('[data-act="close"]').focus({ preventScroll: true });
    this.onOpen?.();

    // 유튜브 영상: PDF와 둘 다 있으면 위쪽 탭으로 오감 (기획서 먼저), 영상만 있으면 바로 재생
    const yt = project._yt;
    // 소개 이미지: 영상 아래(쇼츠면 옆)에 작은 이미지 줄, 누르면 크게
    this.gallery = (Array.isArray(project.gallery) ? project.gallery : []).filter((g) => g && g.src);
    this._renderGallery();
    const media = yt || this.gallery.length;
    // 영상·화면과 기획서가 둘 다 있으면: 처음엔 영상 + 화면 미리보기(기획 워크벤치와 같은 구성), 기획서는 위쪽 버튼으로
    // (화면 미리보기가 없는 카드는 예전처럼 위쪽 '기획서 / 영상' 탭, 기획서 먼저)
    const showcase = this.gallery.length > 0;
    $('viewer-tabs').hidden = showcase || this._stripVideo || !(media && project.pdf);
    $('viewer-plan').hidden = !(showcase && project.pdf);
    this.root.querySelector('.vtab[data-act="tab-video"]').textContent = yt ? '영상' : '화면';
    // 인쇄 · PDF: 기획서가 있으면 그 PDF를, 없으면 이 작업 요약(설명 · 소개 이미지 · 링크)을 새 창에서
    const pr = $('viewer-print');
    if (project.pdf) {
      pr.href = project.pdf;
      pr.textContent = '인쇄용 PDF ↗';
    } else {
      const q = new URLSearchParams({ part: 'work', id: project.id || '' });
      if (document.documentElement.dataset.link) q.set('from', document.documentElement.dataset.link);
      pr.href = 'print.html?' + q;
      pr.textContent = '인쇄 · PDF';
    }
    pr.hidden = !project.pdf && !project.id;
    // 직접 만든 툴·사이트: 위쪽에 '사이트 열기' (새 탭)
    const site = $('viewer-site');
    const link = /^https?:\/\//i.test(project.link || '') ? project.link : '';
    site.hidden = !link;
    if (link) site.href = link;
    site.textContent = (project.linkLabel || '사이트 열기') + ' ↗';
    // 추가 링크(예: 오벙없의 메이플 길드 봇 영상)
    $('viewer-extra').replaceChildren(...(Array.isArray(project.extraLinks) ? project.extraLinks : []).filter((l) => /^https?:\/\//.test(l?.url || '')).map((l) => Object.assign(document.createElement('a'), { className: 'vbtn yt-link', href: l.url, target: '_blank', rel: 'noopener', textContent: (l.label || '링크') + ' ↗' })));
    const ytLink = $('viewer-yt');
    ytLink.hidden = !yt;
    if (yt) ytLink.href = `https://www.youtube.com/watch?v=${yt}`;
    this.setMode(showcase || (media && !project.pdf) ? 'video' : 'pdf');
    if (!project.pdf) {
      if (!media) this._noPdf(project);
      return;
    }
    this.statusEl.textContent = '기획서를 불러오는 중…';
    try {
      const pdfjs = await loadPdfJs();
      const doc = await pdfjs.getDocument({ url: project.pdf }).promise;
      if (session !== this.session) return doc.destroy();
      this.doc = doc;
      const first = await doc.getPage(1);
      const vp = first.getViewport({ scale: 1 });
      this.ratio = vp.height / vp.width;
      this.pages = Array.from({ length: doc.numPages }, (_, i) => {
        const el = document.createElement('div');
        el.className = 'pdf-page is-placeholder';
        el.dataset.page = i + 1;
        el.style.aspectRatio = `${vp.width} / ${vp.height}`;
        this.pagesEl.appendChild(el);
        return { el, rendered: 0, task: null, page: i === 0 ? first : null };
      });
      this.statusEl.textContent = '';
      this._layout(false);
      this.pages.forEach((p) => this.io.observe(p.el));
      this._updatePageIndicator();
      if (startPage > 1 && this.pages[startPage - 1]) requestAnimationFrame(() => this.pages[startPage - 1].el.scrollIntoView({ block: 'start' }));
      this.scroller.focus({ preventScroll: true });
    } catch (err) {
      if (session !== this.session) return;
      console.error(err);
      this.statusEl.innerHTML = '';
      const a = Object.assign(document.createElement('a'), { href: project.pdf, target: '_blank', rel: 'noopener', textContent: '새 창에서 PDF 열기 ↗' });
      this.statusEl.append('PDF를 표시하지 못했습니다. ', a);
    }
  }

  _noPdf(project) {
    const src = project.thumb || project.cover;
    if (src) {
      const img = Object.assign(document.createElement('img'), { src, alt: project.title, className: 'viewer-cover' });
      this.pagesEl.appendChild(img);
      this.pagesEl.style.width = `min(100%, 1200px)`;
    }
    this.statusEl.textContent = /^https?:\/\//i.test(project.link || '') ? (project.linkLabel ? `위쪽 ‘${project.linkLabel}’로 원본을 볼 수 있어요.` : '위쪽 ‘사이트 열기’로 직접 써 볼 수 있어요.') : '등록된 PDF가 없습니다.';
    $('viewer-page').textContent = '– / –';
    this.descEl.hidden = false;
  }

  _renderGallery() {
    const box = $('viewer-gallery');
    const sideBox = $('viewer-side');
    // side 표시가 붙은 이미지는 영상과 화면 미리보기 사이 가운데 칸으로 (영상이 없으면 한 줄로 합침)
    const hasSide = this.gallery.some((g) => g.side);
    // 영상 + 이미지: 영상은 위 '만든 이유' 띠 왼쪽으로, 이미지는 아래 두 열(각자 스크롤)
    const two = !!this.project?._yt && this.gallery.length > 1;
    const useSide = two;
    const inSide = (g, i) => (hasSide ? !!g.side : i % 2 === 1);
    const item = (g, i) => {
      // 원래 폭이 좁은 캡처(카톡 화면 등)는 묶음 칸에서 두 장씩 한 줄로
      const b = Object.assign(document.createElement('button'), { type: 'button', className: 'vg-item' + (Number(g.w) && Number(g.w) <= 900 ? ' is-small' : '') });
      b.dataset.index = i;
      b.setAttribute('role', 'listitem');
      b.setAttribute('aria-label', `${g.caption || '소개 이미지 ' + (i + 1)} 크게 보기`);
      // 원래 화면에서의 폭(w)으로 보여 줘서 누르지 않아도 글자가 읽히게 (모르면 900px)
      b.style.setProperty('--w', `${Math.max(320, Math.min(1400, Number(g.w) || 900))}px`);
      b.append(Object.assign(document.createElement('img'), { src: g.src, alt: g.caption || '', loading: i < 2 ? 'eager' : 'lazy', decoding: 'async' }));
      if (g.caption) b.append(Object.assign(document.createElement('span'), { textContent: g.caption }));
      return b;
    };
    const all = this.gallery.map((g, i) => [g, i]);
    box.replaceChildren(...all.filter(([g, i]) => !(useSide && inSide(g, i))).map(([g, i]) => item(g, i)));
    sideBox.replaceChildren(
      ...(useSide ? [Object.assign(document.createElement('p'), { className: 'vside-title', textContent: hasSide ? this.project.sideTitle || '함께 쓰는 도구' : '화면 미리보기  ·  누르면 크게' })] : []),
      ...(useSide ? all.filter(([g, i]) => inSide(g, i)).map(([g, i]) => item(g, i)) : [])
    );
    sideBox.hidden = !useSide;
    sideBox.classList.toggle('is-group', useSide && hasSide); // 따로 묶은 이미지(원래 크기)인지, 화면 미리보기를 두 열로 나눈 것인지
    sideBox.scrollTop = 0;
    $('viewer-video').classList.toggle('has-side', useSide);
    $('viewer-video').classList.toggle('is-two', two);
    // 영상 칸 옮기기: 두 열이면 '만든 이유' 띠 왼쪽, 아니면 원래 자리
    const frame = $('viewer-frame');
    const why = $('viewer-why');
    // 기획서 + 영상(이미지 없음, 예: 벨리알): 기획서는 아래, 영상은 위 '만든 이유' 띠 왼쪽 (탭으로 오가지 않게)
    const stripPdf = !!this.project?._yt && !!this.project?.pdf && !this.gallery.length;
    this._stripVideo = two || stripPdf;
    if (two || stripPdf) {
      why.prepend(frame);
      why.hidden = false;
    } else if (frame.parentElement !== $('viewer-video')) $('viewer-video').prepend(frame);
    why.classList.toggle('has-video', two || stripPdf);
    this.root.classList.toggle('has-strip', two || stripPdf); // 영상이 위 띠에 있으면 기획서를 볼 때도 사이트 · 영상 링크를 보임
    // 추가 링크 중 유튜브 영상이 있으면 띠에 두 번째 플레이어를 나란히 (예: 오벙없 + 메이플 길드 봇)
    why.querySelector('.video-frame.is-extra')?.remove();
    const ex = (two || stripPdf) && (this.project?.extraLinks || []).map((l) => /(?:youtu\.be\/|v=|shorts\/)([\w-]{11})/.exec(l?.url || '')).find(Boolean);
    why.classList.toggle('has-2video', !!ex);
    if (ex) {
      const f2 = Object.assign(document.createElement('div'), { className: 'video-frame is-extra' });
      const ifr = Object.assign(document.createElement('iframe'), { src: `https://www.youtube-nocookie.com/embed/${ex[1]}?autoplay=0&mute=1&rel=0&playsinline=1&modestbranding=1`, title: '추가 영상', allowFullscreen: true, referrerPolicy: 'strict-origin-when-cross-origin' });
      ifr.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen';
      f2.append(ifr);
      frame.after(f2);
      ytFallback(ifr, ex[1], null);
    }
    box.hidden = !this.gallery.length;
    $('viewer-video').scrollTop = 0; // 다른 카드에서 내려 둔 위치가 남지 않게
    box.scrollTop = 0;
    const shorts = /youtube\.com\/shorts\//i.test(this.project?.video || '');
    $('viewer-video').classList.toggle('has-gallery', !!this.gallery.length);
    $('viewer-video').classList.toggle('is-shorts', shorts && !!this.gallery.length);
    $('viewer-video').classList.toggle('no-video', !this.project?._yt);
    this.closeLight();
  }

  showLight(i) {
    const n = this.gallery?.length || 0;
    if (!n) return;
    this.lightIndex = (i + n) % n;
    const g = this.gallery[this.lightIndex];
    const box = $('viewer-light');
    $('viewer-light-img').src = g.src;
    $('viewer-light-img').alt = g.caption || '';
    $('viewer-light-cap').textContent = `${this.lightIndex + 1} / ${n}${g.caption ? '  ·  ' + g.caption : ''}`;
    box.querySelectorAll('.prev, .next').forEach((b) => (b.hidden = n < 2));
    if (box.hidden) {
      this.lightOpener = document.activeElement;
      box.hidden = false;
      box.querySelector('.shut').focus({ preventScroll: true });
    }
  }

  closeLight() {
    const box = $('viewer-light');
    if (box.hidden) return;
    box.hidden = true;
    $('viewer-light-img').removeAttribute('src');
    this.lightOpener?.focus?.({ preventScroll: true });
  }

  /** 'pdf' | 'video' — 영상 칸은 열 때만 iframe을 넣고, 닫거나 탭을 바꾸면 빼서 소리가 멈추게 */
  setMode(mode) {
    this.mode = mode;
    const yt = this.project?._yt;
    const video = mode === 'video' && (yt || this.gallery?.length);
    this.root.classList.toggle('is-video', !!video);
    $('viewer-video').hidden = !video;
    this.scroller.hidden = !!video;
    this.root.querySelectorAll('.vtab').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.act === 'tab-' + mode)));
    const plan = $('viewer-plan');
    if (plan) {
      plan.textContent = mode === 'pdf' ? (this.project?._yt ? '← 영상 · 화면으로' : '← 화면으로') : '기획서 보기';
      plan.classList.toggle('is-back', mode === 'pdf');
    }
    // 숨겨져 있던 기획서를 처음 펼치면 크기를 다시 재고 1쪽부터
    if (mode === 'pdf' && this.doc)
      requestAnimationFrame(() => {
        this._layout(true);
        if (!this._planShown) this.scroller.scrollTop = 0;
        this._planShown = true;
        this._updatePageIndicator();
      });
    const frame = $('viewer-frame');
    frame.classList.toggle('is-shorts', /youtube\.com\/shorts\//i.test(this.project?.video || ''));
    frame.hidden = !yt;
    if ((video || this._stripVideo) && yt) {
      if (!frame.firstChild) {
        const f = document.createElement('iframe');
        // 기획서를 읽는 동안 옆에 둔 영상은 자동 재생하지 않음 (썸네일 + 재생 버튼)
        const auto = video ? 1 : 0;
        f.src = `https://www.youtube-nocookie.com/embed/${yt}?autoplay=${auto}&mute=1&rel=0&playsinline=1&modestbranding=1`;
        f.title = (this.project.title || '') + ' 영상';
        f.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen';
        f.allowFullscreen = true;
        f.referrerPolicy = 'strict-origin-when-cross-origin';
        frame.append(f);
        ytFallback(f, yt, this.project.thumb || this.project.cover || null);
      }
    } else frame.replaceChildren();
  }

  close() {
    if (!this.isOpen) return;
    this.session++;
    this.closeLight();
    $('viewer-frame').replaceChildren();
    this.root.classList.remove('is-open');
    this.backdrop?.classList.remove('is-open');
    document.body.classList.remove('viewer-open');
    setTimeout(() => {
      if (this.root.classList.contains('is-open')) return;
      this.root.hidden = true;
      if (this.backdrop) this.backdrop.hidden = true;
      this._clear();
    }, 450);
    this.onClose?.();
    this.opener?.focus?.({ preventScroll: true });
  }

  _clear() {
    this.io.disconnect();
    this.pages.forEach((p) => p.task?.cancel());
    this.pages = [];
    this.doc?.destroy();
    this.doc = null;
    this.pagesEl.replaceChildren();
    this.pagesEl.style.width = '';
    this.statusEl.textContent = '';
    this.scroller.scrollTop = 0;
    $('viewer-page').textContent = '– / –';
  }

  toggleDesc() {
    const btn = this.root.querySelector('[data-act="desc"]');
    const open = this.descEl.hidden;
    this.descEl.hidden = !open;
    btn.setAttribute('aria-expanded', String(open));
    if (this.doc) this._layout(true);
  }

  /** 기본(100%) = 가로 슬라이드는 한 페이지가 화면 안에 통째로 들어오는 크기,
   *  세로 문서(A4 등)는 통째로 넣으면 글자가 읽기 힘들 만큼 작아지므로 읽기 좋은 폭(최대 1000px)까지 넓히고 스크롤 */
  _baseWidth() {
    const cs = getComputedStyle(this.scroller);
    const w = this.scroller.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const h = this.scroller.clientHeight - parseFloat(cs.paddingTop) - 28;
    const fitPage = h / (this.ratio || 0.5625);
    const base = this.ratio > 1 ? Math.max(fitPage, 1000) : fitPage;
    return Math.max(200, Math.min(w, base, 1800));
  }

  _layout(rerender) {
    if (!this.pages.length) return;
    const current = this._currentPage();
    const w = Math.round(this._baseWidth() * ZOOMS[this.zoomIndex]);
    this.pagesEl.style.width = w + 'px';
    if (rerender) {
      this.pages.forEach((p) => (p.rendered = 0));
      this._scrollToPage(current);
      // 보이는 페이지 다시 그리기
      const top = this.scroller.scrollTop, bottom = top + this.scroller.clientHeight * 2;
      this.pages.forEach((p, i) => {
        const y = p.el.offsetTop;
        if (y + p.el.offsetHeight > top - this.scroller.clientHeight && y < bottom) this._renderPage(i + 1);
      });
    }
  }

  setZoom(i) {
    if (!this.doc) return;
    const next = Math.max(0, Math.min(ZOOMS.length - 1, i));
    if (next === this.zoomIndex) return;
    this.zoomIndex = next;
    $('viewer-zoom').textContent = Math.round(ZOOMS[next] * 100) + '%';
    this._layout(true);
  }

  async _renderPage(n) {
    const p = this.pages[n - 1];
    if (!p || !this.doc) return;
    const cssW = p.el.clientWidth;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const target = Math.round(cssW * dpr);
    if (p.rendered === target) return;
    p.rendered = target;
    const session = this.session;
    try {
      p.page ||= await this.doc.getPage(n);
      if (session !== this.session) return;
      const base = p.page.getViewport({ scale: 1 });
      p.el.style.aspectRatio = `${base.width} / ${base.height}`;
      const vp = p.page.getViewport({ scale: target / base.width });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(vp.width);
      canvas.height = Math.round(vp.height);
      p.task?.cancel();
      p.task = p.page.render({ canvasContext: canvas.getContext('2d', { alpha: false }), viewport: vp });
      await p.task.promise;
      if (session !== this.session || p.rendered !== target) return;
      p.el.replaceChildren(canvas);
      p.el.classList.remove('is-placeholder');
      requestAnimationFrame(() => p.el.classList.add('is-rendered'));
    } catch (err) {
      if (err?.name !== 'RenderingCancelledException') console.warn(err);
    }
  }

  _currentPage() {
    const mid = this.scroller.scrollTop + this.scroller.clientHeight / 2;
    let best = 1;
    this.pages.forEach((p, i) => {
      if (p.el.offsetTop <= mid) best = i + 1;
    });
    return best;
  }
  _scrollToPage(n) {
    const p = this.pages[n - 1];
    if (p) this.scroller.scrollTop = p.el.offsetTop - 20;
  }
  _schedulePageIndicator() {
    if (this._pi) return;
    this._pi = requestAnimationFrame(() => {
      this._pi = null;
      this._updatePageIndicator();
    });
  }
  _updatePageIndicator() {
    if (!this.pages.length) return;
    $('viewer-page').textContent = `${this._currentPage()} / ${this.pages.length}`;
  }
  _trapFocus(e) {
    const f = [...this.root.querySelectorAll('button:not([hidden]), a[href]:not([hidden]), [tabindex="0"]')].filter((el) => el.offsetParent);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
}
