/**
 * Find a page control by ID.
 * @param {string} id
 * @returns {HTMLElement|null}
 */
const $ = id => document.getElementById(id);
const paths = {
  external:'M14 3h7v7M21 3L10 14M10 5H4v15h15v-6',
  copy:'M9 9h12v12H9z M5 15H3V3h12v2',
  calendar:'M4 5h16v16H4z M4 10h16 M8 3v4 M16 3v4 M8 14h2m4 0h2m-8 3h2',
  clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M12 7v5l3 2',
  pulse:'M2 12h5l3-9 4 18 3-9h5',
  layers:'M2 7l10-5 10 5-10 5z M2 12l10 5 10-5 M2 17l10 5 10-5',
  check:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M8 12l3 3 5-6',
  error:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M9 9l6 6m0-6-6 6',
  plus:'M12 5v14M5 12h14', close:'M6 6l12 12M6 18 18 6',
  search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6',
  refresh:'M20 4v6h-6M4 20v-6h6M4 9a8 8 0 0 1 15-2l1 3M4 14l1 3a8 8 0 0 0 15-2',
  filter:'M3 7h5m4 0h9M3 17h10m4 0h4M8 5h4v4H8zM13 15h4v4h-4z',
  play:'M6 4v16l13-8z', edit:'M4 16 16 4q2-2 4 0t0 4L8 20l-5 1z M14 6l4 4',
  arrow:'M9 6l6 6-6 6', video:'M2 8q0-3 3-3h14q3 0 3 3v8q0 3-3 3H5q-3 0-3-3z M10 9l5 3-5 3z',
  cube:'M12 2 3 7v10l9 5 9-5V7z M3 7l9 5 9-5m-9 5v10',
};

/**
 * Build a local SVG icon.
 * @param {string} name - Icon key
 * @returns {SVGSVGElement}
 */
function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  // Only local, constant path data goes into SVG markup.
  svg.innerHTML = '<path d="' + paths[name] + '" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>';
  return svg;
}
document.querySelector('header').innerHTML = `
  <div class="wrap bar">
    <a class="brand" href="/"><img src="/mark.svg" width="32" height="32" alt="">JARVIS</a>
    <nav>
      <a href="/scheduler/"><i data-icon="calendar"></i>Scheduler</a>
      <a href="/youtube/"><i data-icon="video"></i>YouTube</a>
    </nav>
    <span id="connection" role="status">Connecting</span>
    <span class="clock"><i data-icon="clock"></i><time id="clock"></time></span>
  </div>
`;
for (const link of document.querySelectorAll('nav a')) {
  if (location.pathname.startsWith(link.pathname)) link.setAttribute('aria-current', 'page');
}
document.querySelectorAll('[data-icon]').forEach(i => i.replaceWith(icon(i.dataset.icon)));

/**
 * Create an element with safe text or nodes.
 * @template {keyof HTMLElementTagNameMap} K
 * @param {K} tag - Element name
 * @param {string} cls - CSS classes
 * @param {...(Node|string|number)} children - Content
 * @returns {HTMLElementTagNameMap[K]}
 */
function el(tag, cls, ...children) {
  const node = document.createElement(tag);
  node.className = cls;
  node.append(...children);
  return node;
}
/**
 * Build a table cell.
 * @param {...(Node|string|number)} children - Cell content
 * @returns {HTMLTableCellElement}
 */
const cell = (...children) => el('td', '', ...children);
/**
 * Render secondary text.
 * @param {string} text
 * @returns {HTMLElement}
 */
const small = text => el('small', '', text);
/**
 * Render monospaced text.
 * @param {string} text
 * @returns {HTMLSpanElement}
 */
const mono = text => el('span', 'mono', text);
/**
 * Convert a snake_case value to a label.
 * @param {string} value
 * @returns {string}
 */
const label = value => value[0].toUpperCase() + value.slice(1).replaceAll('_', ' ');
/**
 * Build a status badge.
 * @param {string} status - Status key
 * @returns {HTMLSpanElement}
 */
const badge = status => el('span', 'badge ' + status, label(status));
const dateFormat = new Intl.DateTimeFormat(undefined, {
  month:'short', day:'numeric', hour:'2-digit', minute:'2-digit', second:'2-digit', hourCycle:'h23',
});
const clockFormat = new Intl.DateTimeFormat(undefined, { timeStyle:'medium', hourCycle:'h23' });
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
/**
 * Show local time with a UTC tooltip.
 * @param {string|null} value - UTC timestamp
 * @returns {HTMLTimeElement|string}
 */
function timestamp(value) {
  if (!value) return '—';
  const time = el('time', 'mono', dateFormat.format(new Date(value)));
  time.dateTime = time.title = value;
  return time;
}
let toastTimer;
/**
 * Show a temporary message.
 * @param {string} message
 */
function notify(message) {
  const node = $('toast');
  node.textContent = message;
  node.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.hidden = true, 4500);
}
/**
 * Build a labeled action button.
 * @param {Node|string} content - Label or icon
 * @param {string} title - Accessible name
 * @param {(event: MouseEvent) => void} action - Click handler
 * @param {string} [cls] - CSS classes
 * @returns {HTMLButtonElement}
 */
function button(content, title, action, cls = '') {
  const btn = el('button', cls, content);
  btn.title = title;
  btn.setAttribute('aria-label', title);
  btn.onclick = action;
  return btn;
}

export { $, icon, el, cell, small, mono, label, badge, timestamp, zone, clockFormat, notify, button };
