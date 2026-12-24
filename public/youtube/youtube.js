import { $, icon, el, cell, small, mono, label, badge, clockFormat, zone, notify, button } from '/js/common.js';

const limit = 25;
let offset = 0, direction = 'desc', selected, saving = false;
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle:'medium' });
/** @import { YouTubeBookmarkResponse, DownloadProfile, LibraryPage } from '../../modules/youtube/types' */

/**
 * Format a local calendar date.
 * @param {string|null} value - UTC timestamp
 * @returns {HTMLTimeElement|string}
 */
function date(value) {
  if (!value) return '—';
  const node = el('time', '', dateFormat.format(new Date(value)));
  node.title = node.dateTime = value;
  return node;
}
/**
 * Format the playback length.
 * @param {number|null} seconds
 * @returns {string}
 */
function duration(seconds) {
  if (seconds == null) return '—';
  /** @type {(number|string)[]} */
  const parts = [Math.floor(seconds / 60) % 60, seconds % 60].map(n => String(n).padStart(2,'0'));
  if (seconds >= 3600) parts.unshift(Math.floor(seconds / 3600));
  return parts.join(':');
}
/**
 * Lazy-load the thumbnail with an icon fallback.
 * @param {YouTubeBookmarkResponse} item
 * @returns {HTMLDivElement}
 */
function thumbnail(item) {
  const box = el('div', 'thumb', icon('video'));
  const url = URL.parse(item.thumbnail);
  if (url?.protocol === 'https:' && /^(?:[a-z0-9-]+\.)*ytimg\.com$/.test(url.hostname)) {
    const img = new Image();
    img.alt = '';
    img.loading = 'lazy';
    img.referrerPolicy = 'no-referrer';
    /** Replace a missing thumbnail with an icon. */
    img.onerror = () => box.replaceChildren(icon('video'));
    img.src = url.href;
    box.replaceChildren(img);
  }
  return box;
}
/**
 * Build the canonical video URL.
 * @param {YouTubeBookmarkResponse} item
 * @returns {string}
 */
const videoUrl = item => 'https://www.youtube.com/watch?v=' + item.video_id;
/**
 * Link to the video in a new tab.
 * @param {YouTubeBookmarkResponse} item
 * @param {string} [text] - Link label
 * @returns {HTMLAnchorElement}
 */
function external(item, text = '') {
  const link = el('a', '', icon('external'), text);
  link.href = videoUrl(item);
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.title = 'Open on YouTube';
  link.setAttribute('aria-label', 'Open on YouTube · ' + item.title);
  return link;
}
/**
 * Build a copy button with a manual fallback.
 * @param {YouTubeBookmarkResponse} item
 * @param {boolean} [inDialog=false] - Show feedback inline
 * @returns {HTMLButtonElement}
 */
function copy(item, inDialog = false) {
  const btn = button(inDialog ? 'Copy URL' : icon('copy'), 'Copy URL · ' + item.title, async () => {
    try {
      await navigator.clipboard.writeText(videoUrl(item));
      if (!inDialog) return notify('URL copied');
      btn.textContent = 'Copied';
      setTimeout(() => btn.textContent = 'Copy URL', 1800);
    } catch {
      prompt('Copy the video URL', videoUrl(item));
    }
  });
  return btn;
}
/**
 * Build the download status badge.
 * @param {YouTubeBookmarkResponse} item
 * @returns {HTMLSpanElement}
 */
function status(item) {
  const node = badge(item.download_status);
  if (item.download_status === 'completed') node.textContent = 'Downloaded';
  return node;
}
/**
 * Build an interactive library row.
 * @param {YouTubeBookmarkResponse} item
 * @param {'bookmarked_at'|'upload_date'} dateField - Visible date
 * @returns {HTMLTableRowElement}
 */
function row(item, dateField) {
  /** Inspect this bookmark. */
  const open = () => inspect(item);
  const title = button(item.title, 'Inspect ' + item.title, open, 'link');
  title.title = item.title;
  const identity = el('div', 'identity', thumbnail(item), el('div', '', title, small(item.channel?.name || item.video_id)));
  const actions = el('div', 'actions', button(icon('edit'), 'Manage ' + item.title, open), copy(item), external(item));
  const tr = el('tr', '', cell(identity), cell(label(item.download_profile)), cell(mono(duration(item.duration))),
    cell(status(item)), cell(date(item[dateField])), cell(actions));
  /** Inspect the row outside its action controls. */
  tr.onclick = e => {
    if (!e.target.closest('button,a') && !window.getSelection().toString()) open();
  };
  return tr;
}

/**
 * Display metadata and available actions.
 * @param {YouTubeBookmarkResponse} item
 */
function inspect(item) {
  selected = item;
  $('heading').textContent = item.title;
  const fields = {
    Channel: item.channel?.name, 'Video ID': item.video_id, Category: item.category,
    Duration: duration(item.duration), Uploaded: date(item.upload_date), Bookmarked: date(item.bookmarked_at),
    Profile: label(item.download_profile), Status: status(item), Attempts: item.download_attempts,
    'Next retry': item.retry_at && new Date(item.retry_at).toLocaleString(),
    Downloaded: item.downloaded_at && date(item.downloaded_at), File: item.file_path,
    Tags: item.tags?.join(', '),
  };
  const dl = el('dl', '');
  for (const [key, value] of Object.entries(fields)) {
    if (value != null && value !== '') dl.append(el('dt', '', key), el('dd', '', value));
  }
  $('content').replaceChildren(thumbnail(item),
    el('div', 'toolbar', external(item, 'Open on YouTube'), copy(item, true)), dl);
  if (item.download_error) $('content').append(el('pre', 'error', item.download_error));
  if (item.description) $('content').append(el('h3', '', 'Description'), el('p', '', item.description));
  $('switch').hidden = ['completed','downloading'].includes(item.download_status);
  $('switch').textContent = 'Switch to ' + otherProfile(item);
  $('retry').hidden = item.download_status !== 'failed';
  $('remove').disabled = saving || item.download_status === 'downloading';
  $('detail').showModal();
  $('detail').scrollTop = 0;
}
/**
 * Get the alternative download profile.
 * @param {YouTubeBookmarkResponse} item
 * @returns {DownloadProfile}
 */
const otherProfile = item => item.download_profile === 'audio' ? 'video' : 'audio';
/** Clear the current selection. */
$('detail').onclose = () => { selected = null; };

/**
 * Request the YouTube API.
 * @param {string} path - Relative endpoint
 * @param {string} [method] - HTTP verb
 * @param {object} [body] - JSON payload
 * @returns {Promise<any>} JSON or no content.
 */
async function api(path, method = 'GET', body) {
  const response = await fetch('/api/youtube/' + path, {
    method, headers: body ? { 'Content-Type':'application/json' } : {},
    body: JSON.stringify(body), signal: AbortSignal.timeout(10000),
  });
  if (response.status === 204) return;
  if (response.status === 409) throw new Error('Bookmark status changed. Check the latest details.');
  if (response.status === 404) throw new Error('Bookmark no longer exists.');
  if (!response.ok) throw new Error('Request failed (' + response.status + ')');
  return response.json();
}
/**
 * Save a bookmark change and reload the library.
 * @param {string} method - HTTP verb
 * @param {string} path - Action suffix
 * @param {string} message - Success notice
 * @param {object} [body] - JSON payload
 * @returns {Promise<void>}
 */
async function change(method, path, message, body) {
  if (saving || !selected) return;
  const item = selected;
  saving = true;
  const controls = document.querySelectorAll('dialog footer button');
  controls.forEach(btn => btn.disabled = true);
  try {
    await api('bookmarks/' + item.video_id + path, method, body);
    notify(message);
  } catch (error) {
    notify(error.message);
  } finally {
    saving = false;
    controls.forEach(btn => btn.disabled = false);
    $('detail').close();
    refresh();
  }
}
/** Keep the dialog open during a save. */
$('detail').oncancel = e => { if (saving) e.preventDefault(); };
/** Close the dialog when idle. */
$('close').onclick = () => { if (!saving) $('detail').close(); };
/** Confirm removal of the database record. */
$('remove').onclick = () => {
  if (confirm('Remove “' + selected.title + '” from your bookmarks? Downloaded files will stay on disk.')) {
    change('DELETE', '', 'Bookmark removed');
  }
};
/** Switch between audio and video. */
$('switch').onclick = () => {
  const profile = otherProfile(selected);
  change('PATCH', '', 'Profile changed to ' + profile, { download_profile: profile });
};
/** Queue a failed bookmark. */
$('retry').onclick = () => change('POST', '/retry', 'Bookmark queued for retry');


/**
 * Build the current library request path.
 * @returns {string}
 */
function query() {
  const params = new URLSearchParams({ limit, offset, direction, sort: $('sort').value });
  if ($('search').value.trim()) params.set('q', $('search').value.trim());
  for (const key of ['profile','status']) if ($(key).value) params.set(key, $(key).value);
  return 'library?' + params;
}
/**
 * Display a page of bookmarks.
 * @param {LibraryPage} page
 */
function render({ items, total }) {
  const uploaded = $('sort').value === 'upload_date';
  $('date').textContent = uploaded ? 'Uploaded' : 'Bookmarked';
  $('count').textContent = total;
  $('rows').replaceChildren(...items.map(item => row(item, uploaded ? 'upload_date' : 'bookmarked_at')));
  if (!items.length) {
    const empty = cell($('total').textContent === '0' ? 'No bookmarks yet. Save a video with the YouTube widget.' : 'No bookmarks match these filters.');
    empty.colSpan = 6;
    $('rows').append(el('tr', '', empty));
  }
  $('page').textContent = total ? (offset + 1) + '–' + (offset + items.length) + ' of ' + total : '0 results';
  $('previous').disabled = !offset;
  $('next').disabled = offset + limit >= total;
}
let lastKey, lastSuccess, refreshing = false, again = false;
/** Refresh bookmarks and counts without overlapping requests. */
async function refresh() {
  if (document.hidden) return;
  if (refreshing) { again = true; return; }
  refreshing = true;
  $('refresh').disabled = true;
  const path = query();
  try {
    const [stats, data] = await Promise.all([api('stats'), api(path)]);
    for (const key of ['total','completed','pending','failed']) $(key).textContent = stats[key];
    $('active').textContent = stats.downloading + ' downloading';
    if (path === query()) {
      if (offset && offset >= data.total) {
        offset = Math.max(0, Math.ceil(data.total / limit) - 1) * limit;
        again = true;
      } else {
        const key = path + JSON.stringify(data);
        if (key !== lastKey) render(data);
        lastKey = key;
      }
    }
    if (selected && !saving && $('detail').open) {
      const current = data.items.find(item => item.video_id === selected.video_id);
      if (current && JSON.stringify(current) !== JSON.stringify(selected)) {
        const top = $('detail').scrollTop;
        inspect(current);
        $('detail').scrollTop = top;
      } else if (!current) {
        $('detail').close();
        notify('Bookmark no longer on this page.');
      }
    }
    lastSuccess = clockFormat.format(new Date());
    $('connection').className = 'online';
    $('connection').textContent = 'API connected';
    $('connection').title = 'Last refreshed ' + lastSuccess;
    $('stale').hidden = true;
  } catch {
    $('connection').className = 'offline';
    $('connection').textContent = 'API offline';
    $('stale').textContent = lastSuccess ? 'Showing data from ' + lastSuccess + '. Retrying…' : 'Could not load the library. Retrying…';
    $('stale').hidden = false;
  } finally {
    refreshing = false;
    $('refresh').disabled = false;
    if (again) { again = false; refresh(); }
  }
}
/** Return to the first matching page. */
function resetPage() {
  offset = 0;
  refresh();
}
/**
 * Set the sort direction and reload.
 * @param {'asc'|'desc'} value
 */
function order(value) {
  direction = value;
  $('order').textContent = value === 'asc' ? '↑' : '↓';
  $('order').title = value === 'asc' ? 'Sort descending' : 'Sort ascending';
  $('order').setAttribute('aria-label', $('order').title);
  resetPage();
}
let timer;
/** Debounce library searches. */
$('search').oninput = () => {
  clearTimeout(timer);
  timer = setTimeout(resetPage, 250);
};
$('profile').onchange = $('status').onchange = resetPage;
/** Choose the default order for the field. */
$('sort').onchange = () => order($('sort').value === 'title' ? 'asc' : 'desc');
/** Reverse the sort order. */
$('order').onclick = () => order(direction === 'asc' ? 'desc' : 'asc');
/** Load the previous library page. */
$('previous').onclick = () => { offset = Math.max(0, offset - limit); refresh(); };
/** Load the next library page. */
$('next').onclick = () => { offset += limit; refresh(); };
$('refresh').onclick = refresh;
$('clock').title = zone;
/** Update the local clock. */
function tick() { $('clock').textContent = clockFormat.format(new Date()); }
tick();
setInterval(tick, 1000);
document.addEventListener('visibilitychange', refresh);
setInterval(refresh, 5000);
refresh();
