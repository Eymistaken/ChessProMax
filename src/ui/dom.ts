type Attrs = Record<string, string | number | boolean | ((e: any) => void) | undefined | null>;
type Child = Node | string | number | null | undefined | false | Child[];

/** Tiny hyperscript helper. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') {
      el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
    } else if (k === 'class') {
      el.className = String(v);
    } else if (k === 'html') {
      el.innerHTML = String(v);
    } else if (k === 'style') {
      el.setAttribute('style', String(v));
    } else if (v === true) {
      el.setAttribute(k, '');
    } else {
      el.setAttribute(k, String(v));
    }
  }
  append(el, children);
  return el;
}

function append(el: Element, children: Child[]): void {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else if (c instanceof Node) el.appendChild(c);
    else el.appendChild(document.createTextNode(String(c)));
  }
}

export function clear(el: Element): void {
  while (el.firstChild) el.removeChild(el.firstChild);
}

const ICONS: Record<string, string> = {
  undo: '<path d="M9 7H4V2" /><path d="M4.5 7.2A8 8 0 1 1 4 13" />',
  draw: '<path d="M4 20 20 4" /><text x="4.5" y="10.5" font-size="8" fill="currentColor" stroke="none" font-family="Oswald Variable, sans-serif" font-weight="600">1</text><text x="13.5" y="20" font-size="8" fill="currentColor" stroke="none" font-family="Oswald Variable, sans-serif" font-weight="600">2</text>',
  flag: '<path d="M5 21V4" /><path d="M5 4h11l-2 4 2 4H5" />',
  gear: '<circle cx="12" cy="12" r="3.2" /><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" />',
  home: '<path d="M3 11 12 4l9 7" /><path d="M6 10v10h12V10" />',
  full: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />',
  pause: '<path d="M8 5v14M16 5v14" />',
  play: '<path d="M7 4.5v15L19 12z" />',
  close: '<path d="M5 5l14 14M19 5 5 19" />',
  film: '<rect x="3" y="5" width="18" height="14" rx="1.5" /><path d="M7 5v14M17 5v14M3 9h4M3 15h4M17 9h4M17 15h4" />',
  copy: '<rect x="8" y="8" width="12" height="12" rx="1.5" /><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" />',
  skip: '<path d="M5 5l9 7-9 7z" /><path d="M18 5v14" />',
  sound: '<path d="M4 9h4l5-4v14l-5-4H4z" /><path d="M16.5 8.5a5 5 0 0 1 0 7" />',
  more: '<path d="M4 7h16M4 12h16M4 17h11" />',
  rematch: '<path d="M4 12a8 8 0 0 1 14-5.3L20 9" /><path d="M20 4v5h-5" /><path d="M20 12a8 8 0 0 1-14 5.3L4 15" /><path d="M4 20v-5h5" />',
  first: '<path d="M6 5v14" /><path d="M18 5 10 12l8 7" />',
  prev: '<path d="M15 5 8 12l7 7" />',
  next: '<path d="m9 5 7 7-7 7" />',
  last: '<path d="M18 5v14" /><path d="m6 5 8 7-8 7" />',
  board: '<rect x="4" y="4" width="16" height="16" rx="1" /><path d="M4 12h16M12 4v16" /><path d="M4 4h8v8H4zM12 12h8v8h-8z" fill="currentColor" fill-opacity="0.35" stroke="none" />',
  lines: '<path d="M3 6h7M3 11h5M3 16h8" /><circle cx="15.5" cy="10.5" r="4.5" /><path d="m18.8 13.8 3 3" />',
  review: '<path d="M4 19V5" /><path d="M4 19h16" /><path d="m7 14 4-4 3 3 5-6" />',
  chat: '<path d="M4 5h16v11H9l-5 4z" /><path d="M8 9.5h8M8 12.5h5" />',
  tv: '<rect x="3" y="6" width="18" height="13" rx="1.5" /><path d="m8 2.5 4 3.5 4-3.5" /><circle cx="17.5" cy="10" r="1" fill="currentColor" stroke="none" />',
  external: '<path d="M14 4h6v6" /><path d="M20 4 11 13" /><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />',
  knight: '<path d="M7 20h11" /><path d="M8.5 20c0-4 2.5-5.5 3-8-1.5.5-3 1.3-4.3 2.6L5 12.4c1.2-3.6 3.3-6.5 6.3-8.4l1.2 1.6c3.5.7 5.5 3.8 5.5 8.2V20" /><circle cx="12.2" cy="8.3" r=".8" fill="currentColor" stroke="none" />',
};

export function icon(name: keyof typeof ICONS | string, size = 22): SVGSVGElement {
  const wrap = document.createElement('span');
  wrap.innerHTML = `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] ?? ''}</svg>`;
  return wrap.firstElementChild as SVGSVGElement;
}

export function fmtClock(ms: number): string {
  if (!isFinite(ms)) return '∞';
  const total = Math.max(0, ms);
  if (total < 10_000) {
    const s = Math.floor(total / 1000);
    const d = Math.floor((total % 1000) / 100);
    return `0:0${s}.${d}`;
  }
  const secs = Math.ceil(total / 1000);
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}
