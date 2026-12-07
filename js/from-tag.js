/**
 * 지원처 꼬리표: 주소의 ?from=nexon (또는 utm_source)
 * 방문 기록(visits.js)과 따로 둔 파일: 기록 파일이 회사망 · 차단 프로그램에 막혀도 사이트(지원처별 프리셋)는 그대로 열리게
 */
const TAG_KEY = 'pf-from';

export function cleanTag(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}_-]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

/** 한 번 꼬리표 링크로 들어온 브라우저는 나중에 그냥 들어와도 같은 지원처로 집계 */
export function sourceTag() {
  const q = new URLSearchParams(location.search);
  const now = cleanTag(q.get('from') || q.get('utm_source'));
  try {
    if (now) localStorage.setItem(TAG_KEY, now);
    return now || localStorage.getItem(TAG_KEY) || null;
  } catch {
    return now || null;
  }
}
