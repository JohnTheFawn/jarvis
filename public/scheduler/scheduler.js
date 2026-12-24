import { $, icon, el, cell, small, mono, label, badge, timestamp, zone, clockFormat, notify, button } from '/js/common.js';

/** @import { Job, Run } from '../../scheduler/types' */
/** @import { SchedulePreview } from '../../scheduler/models' */
/** @import { RunPage } from '../../scheduler/dashboard' */

/**
 * Format elapsed milliseconds.
 * @param {number|null} ms
 * @returns {string}
 */
function duration(ms) {
  if (ms == null) return '—';
  if (ms < 1000) return ms + ' ms';
  if (ms < 60000) return (ms / 1000).toFixed(1) + ' s';
  return span(Math.floor(ms / 1000));
}
/**
 * Format seconds as a compact interval.
 * @param {number} s
 * @returns {string}
 */
function span(s) {
  if (s >= 86400) return Math.floor(s/86400) + 'd ' + Math.floor(s/3600%24) + 'h';
  if (s >= 3600) return Math.floor(s/3600) + 'h ' + Math.floor(s/60%60) + 'm';
  return (s >= 60 ? Math.floor(s/60) + 'm ' : '') + (s%60) + 's';
}
/**
 * Create a live timer.
 * @param {string} value - UTC timestamp
 * @param {'next'|'start'} type - Timer mode
 * @returns {HTMLSpanElement}
 */
function live(value, type) {
  const text = mono('');
  text.dataset[type] = Date.parse(value);
  text.title = value;
  return text;
}
let clockOffset = 0;
/** Update the clock and live timers. */
function tick() {
  const now = Date.now() + clockOffset;
  $('clock').textContent = clockFormat.format(now);
  $('clock').title = zone;
  for (const node of document.querySelectorAll('[data-next]')) {
    const seconds = Math.ceil((node.dataset.next - now)/1000);
    node.textContent = seconds > 0 ? 'in ' + span(seconds) : 'Due';
  }
  for (const node of document.querySelectorAll('[data-start]')) {
    node.textContent = span(Math.max(0, Math.floor((now - node.dataset.start)/1000)));
  }
}
tick();
setInterval(tick, 1000);

/**
 * Request the scheduler API.
 * @param {string} route - Endpoint suffix
 * @param {string} [method] - HTTP verb
 * @param {object} [data] - JSON payload
 * @returns {Promise<any>} Parsed JSON.
 */
async function api(route, method = 'GET', data) {
  const response = await fetch('/api/scheduler' + route, {
    method, headers: data ? { 'Content-Type':'application/json' } : {},
    body: JSON.stringify(data), signal: AbortSignal.timeout(10000),
  });
  const body = await response.json();
  if (!response.ok) {
    const issues = body.issues?.map(issue => issue.path.join('.') + ': ' + issue.message);
    throw new Error(issues?.join('; ') || label((body.error || 'Request failed').toLowerCase()));
  }
  return body;
}
/**
 * Show a full-width table message.
 * @param {HTMLElement} body - Table body
 * @param {string} text - Message
 */
function empty(body, text) {
  const message = cell(text);
  message.colSpan = 7;
  body.replaceChildren(el('tr', '', message));
}
/**
 * Build a clickable table row.
 * @param {() => void} action - Open details
 * @param {...HTMLTableCellElement} cells - Row content
 * @returns {HTMLTableRowElement}
 */
function row(action, ...cells) {
  const tr = el('tr', '', ...cells);
  /** Open details unless the click targets a control. */
  tr.onclick = event => {
    if (!event.target.closest('button') && !window.getSelection().toString()) action();
  };
  return tr;
}

let jobs = [], handlers = [], offset = 0, extras = {};
const limit = 10;
const pending = new Set();
/** Display jobs matching the search. */
function renderJobs() {
  const term = $('search').value.trim().toLowerCase();
  const visible = jobs.filter(j => [j.name,j.description,j.handler].some(s => s.toLowerCase().includes(term)));
  $('count').textContent = visible.length;
  if (!visible.length) return empty($('jobs'), term ? 'No jobs match your search.' : 'No scheduled jobs yet.');
  $('jobs').replaceChildren(...visible.map(j => {
    /** Inspect this job. */
    const details = () => show('job', j.id);
    const name = button(j.name, 'Inspect ' + j.name, details, 'link');
    const info = el('div', '', name, small(j.description || j.handler));
    info.title = j.description;
    const toggle = button('', (j.enabled ? 'Disable ' : 'Enable ') + j.name, () => change(j, j.enabled ? 'disable' : 'enable'), 'toggle');
    toggle.setAttribute('role', 'switch');
    toggle.setAttribute('aria-checked', j.enabled);
    toggle.disabled = pending.has(j.id);
    const run = button(icon('play'), 'Run now: ' + j.name, () => change(j, 'run'));
    run.disabled = !j.enabled || ['running','unavailable'].includes(j.state) || pending.has(j.id);
    const edit = button(icon('edit'), 'Edit ' + j.name, () => openEditor(j));
    edit.disabled = j.state === 'running' || pending.has(j.id);
    const next = j.enabled && j.state !== 'running' ? live(j.next_run_at, 'next') : '—';
    const schedule = cell(j.cron_description || j.cron, el('small', 'mono', j.cron));
    schedule.title = j.timezone;
    return row(details,
      cell(el('div', 'identity', icon(j.handler.startsWith('youtube.') ? 'video' : 'cube'), info)),
      cell(badge(j.state)), schedule, cell(next),
      cell(j.last_run_at ? timestamp(j.last_run_at) : 'Never',
        small(j.last_status ? label(j.last_status) + (j.last_duration_ms == null ? '' : ' · ' + duration(j.last_duration_ms)) : '')),
      cell(toggle), cell(el('div', 'actions', run, edit)));
  }));
  tick();
}
/**
 * Display execution history and paging controls.
 * @param {RunPage} data
 */
function renderRuns(data) {
  const rows = data.items.map(r => {
    /** Inspect this execution. */
    const open = () => show('run', r.id);
    return row(open, cell(mono('#' + r.id)),
      cell(button(r.job_name, 'Inspect run #' + r.id, open, 'link')), cell(badge(r.status)),
      cell(el('span', 'trigger', icon(r.manual ? 'play' : 'clock'), r.manual ? 'Manual' : 'Scheduled')),
      cell(timestamp(r.started_at)), cell(r.status === 'running' ? live(r.started_at, 'start') : mono(duration(r.duration_ms))),
      cell(icon('arrow')));
  });
  if (rows.length) $('runs').replaceChildren(...rows);
  else empty($('runs'), 'No executions found.');
  $('page').textContent = 'Page ' + (offset / limit + 1);
  $('previous').disabled = !offset;
  $('next').disabled = !data.has_more;
  tick();
}

let refreshing = false, again = false, lastSuccess, previousRuns;
/**
 * Build the filtered history path.
 * @returns {string}
 */
function runsQuery() {
  const filters = new URLSearchParams({ limit, offset, ...extras });
  if ($('jobFilter').value) filters.set('job_id', $('jobFilter').value);
  if ($('status').value) filters.set('status', $('status').value);
  return '/runs?' + filters;
}
/**
 * Refresh visible scheduler data without overlapping requests.
 * @returns {Promise<void>}
 */
async function refresh() {
  if (document.hidden) return;
  if (refreshing) { again = true; return; }
  refreshing = true;
  $('refresh').disabled = true;
  const query = runsQuery();
  try {
    const [s, list, history, definitions] = await Promise.all([
      api('/stats'), api('/jobs'), api(query), handlers.length ? handlers : api('/handlers'),
    ]);
    handlers = definitions;
    $('create').disabled = !handlers.length;
    clockOffset = Date.parse(s.server_time) - Date.now();
    $('total').textContent = s.total_jobs;
    $('enabled').textContent = s.enabled_jobs + ' enabled';
    $('running').textContent = s.running_jobs;
    $('completed').textContent = s.completed_24h;
    $('failed').textContent = s.failed_24h;
    if (!lastSuccess || JSON.stringify(list) !== JSON.stringify(jobs)) {
      jobs = list;
      const filter = $('jobFilter'), selected = filter.value;
      filter.replaceChildren(new Option('All jobs',''), ...jobs.map(j => new Option(j.name, j.id)));
      filter.value = selected;
      renderJobs();
    }
    const key = query + JSON.stringify(history);
    if (query === runsQuery() && previousRuns !== key) {
      renderRuns(history);
      previousRuns = key;
    }
    if ($('detail').open && selection) await loadDetails(selection);
    lastSuccess = new Date();
    $('connection').textContent = 'API connected';
    $('connection').className = 'online';
    $('connection').title = 'Last refreshed ' + clockFormat.format(lastSuccess);
    $('stale').hidden = true;
  } catch (error) {
    $('connection').textContent = 'API offline';
    $('connection').className = 'offline';
    $('stale').hidden = false;
    $('stale').textContent = lastSuccess ? 'Showing data from ' + clockFormat.format(lastSuccess) + '. Retrying…' : 'Could not load the scheduler. Retrying…';
  } finally {
    refreshing = false;
    $('refresh').disabled = false;
    if (again) { again = false; refresh(); }
  }
}
$('refresh').onclick = refresh;
$('search').oninput = renderJobs;
/** Load the previous history page. */
$('previous').onclick = () => { offset = Math.max(0, offset - limit); refresh(); };
/** Load the next history page. */
$('next').onclick = () => { offset += limit; refresh(); };
/** Restart history at the first matching run. */
$('jobFilter').onchange = $('status').onchange = () => { offset = 0; refresh(); };
/** Toggle advanced filters. */
$('filters').onclick = () => {
  $('extra').hidden = !$('extra').hidden;
  $('filters').setAttribute('aria-expanded', !$('extra').hidden);
};
/** Apply filters using UTC dates. */
$('extra').onsubmit = event => {
  event.preventDefault();
  extras = {};
  for (const [name, value] of new FormData(event.target)) {
    if (value) extras[name] = name === 'worker_id' ? value.trim() : new Date(value).toISOString();
  }
  $('filters').classList.toggle('active', Object.keys(extras).length > 0);
  offset = 0;
  refresh();
};
/** Clear all history filters. */
$('extra').onreset = () => {
  $('status').value = $('jobFilter').value = '';
  extras = {};
  offset = 0;
  $('filters').classList.remove('active');
  refresh();
};

/**
 * Submit a job action once.
 * @param {Job} job
 * @param {'run'|'enable'|'disable'} action
 * @returns {Promise<void>}
 */
async function change(job, action) {
  if (pending.has(job.id)) return;
  if (action === 'run' && !confirm('Run “' + job.name + '” immediately?\n' + job.handler)) return;
  pending.add(job.id);
  renderJobs();
  try {
    const result = await api('/jobs/' + job.id + '/' + action, 'POST', {});
    notify(action === 'run' ? 'Started run #' + result.run_id : job.name + ' ' + action + 'd');
  } catch (error) {
    notify(error.message);
  } finally {
    pending.delete(job.id);
    renderJobs();
    refresh();
  }
}

for (const btn of document.querySelectorAll('[data-close]')) {
  /** Close the containing dialog. */
  btn.onclick = () => btn.closest('dialog').close();
}
/**
 * Build a list of detail fields.
 * @param {Record<string, Node|string|number|null>} values - Label and value pairs
 * @returns {HTMLDListElement}
 */
function fields(values) {
  return el('dl', '', ...Object.entries(values).flatMap(([key, value]) =>
    [el('dt', '', key), el('dd', '', value ?? '—')]));
}
/**
 * Show the next five local run times.
 * @param {SchedulePreview} data
 * @returns {HTMLDetailsElement}
 */
function upcoming(data) {
  return el('details', '', el('summary', '', data.cron_description + ' · Next 5 runs'),
    small('Shown in ' + zone), el('ol', '', ...data.occurrences.map(t => el('li', '', timestamp(t)))));
}
/**
 * Build the job detail panel.
 * @param {Job & SchedulePreview} j - Job with preview
 * @param {RunPage} recent - Recent executions
 * @returns {(Node|string)[]}
 */
function jobDetails(j, recent) {
  const edit = button('Edit job', 'Edit job', () => openEditor(j));
  edit.disabled = j.state === 'running';
  return [
    j.description, fields({
      Status: badge(j.state), Handler: j.handler, Parameters: JSON.stringify(j.parameters),
      Schedule: j.cron + ' · ' + j.timezone, 'Next run': j.enabled ? timestamp(j.next_run_at) : 'Disabled',
      Timeout: span(j.timeout_seconds), Retries: j.retry_count + ' / ' + j.max_retries,
      'Retry delay': span(j.retry_delay_seconds), Worker: j.locked_by,
    }), upcoming(j), edit, el('h3', '', 'Recent executions'),
    ...recent.items.map(r => button(el('span', 'trigger', '#' + r.id, timestamp(r.started_at), badge(r.status)),
      'Inspect run #' + r.id, () => show('run', r.id), 'mini')),
    recent.items.length ? '' : 'No runs yet.',
  ];
}
/**
 * Build the execution detail panel.
 * @param {Run} r - Execution record
 * @returns {(Node|string)[]}
 */
function runDetails(r) {
  return [
    fields({
      Job: button(r.job_name, 'Inspect ' + r.job_name, () => show('job', r.job_id), 'link'),
      Status: badge(r.status), Trigger: r.manual ? 'Manual' : 'Scheduled',
      'Scheduled for': timestamp(r.scheduled_for), Started: timestamp(r.started_at),
      Finished: timestamp(r.finished_at),
      Duration: r.status === 'running' ? live(r.started_at, 'start') : duration(r.duration_ms),
      Worker: r.worker_id,
    }),
    ...(r.error ? [el('h3', '', 'Error'), el('pre', 'error', r.error)] : []),
    ...(r.result == null ? [] : [el('h3', '', 'Result'), el('pre', '', JSON.stringify(r.result, null, 2))]),
  ];
}
let selection;
/**
 * Refresh the selected record while ignoring stale responses.
 * @param {{kind: string, id: string|number, loading?: boolean, key?: string|null}} view - Dialog selection
 * @returns {Promise<void>}
 */
async function loadDetails(view) {
  if (view.loading) return;
  view.loading = true;
  try {
    const isJob = view.kind === 'job';
    const path = (isJob ? '/jobs/' : '/runs/') + view.id;
    const data = await Promise.all([api(path), isJob ? api(path + '/runs?limit=5') : null]);
    const key = JSON.stringify(data);
    if (selection !== view || view.key === key) return;
    const expanded = $('content').querySelector('details')?.open;
    $('heading').textContent = isJob ? data[0].name : 'Run #' + view.id;
    $('content').replaceChildren(...(isJob ? jobDetails(...data) : runDetails(data[0])));
    if (expanded && isJob) $('content').querySelector('details').open = true;
    view.key = key;
    tick();
  } catch (error) {
    if (selection === view) {
      view.key = null;
      $('content').textContent = error.message;
    }
  } finally {
    view.loading = false;
  }
}
/**
 * Open a job or execution.
 * @param {'job'|'run'} kind - Record type
 * @param {string|number} id - Record ID
 */
function show(kind, id) {
  selection = { kind, id };
  $('heading').textContent = label(kind) + ' details';
  $('content').textContent = 'Loading…';
  $('detail').showModal();
  $('detail').scrollTop = 0;
  loadDetails(selection);
}


const form = $('jobForm');
/**
 * Find a job editor control.
 * @param {string} name - Field name
 */
const field = name => form.elements.namedItem(name);
let editing, previewTimer, revision = 0;
$('zones').replaceChildren(...['UTC', ...Intl.supportedValuesOf('timeZone')].map(z => new Option(z,z)));
/** Debounce cron previews and discard stale results. */
function preview() {
  const request = ++revision;
  clearTimeout(previewTimer);
  $('preview').textContent = 'Checking schedule…';
  previewTimer = setTimeout(async () => {
    try {
      const data = await api('/preview', 'POST', { cron: field('cron').value, timezone: field('timezone').value });
      if (request === revision) $('preview').replaceChildren(upcoming(data));
    } catch (error) {
      if (request === revision) $('preview').textContent = error.message;
    }
  }, 300);
}
field('cron').oninput = field('timezone').oninput = preview;
/**
 * Show handler options and default timeout.
 * @param {Record<string, unknown>} [parameters] - Saved options
 */
function configure(parameters = {}) {
  const handler = handlers.find(h => h.name === field('handler').value);
  $('hint').textContent = handler?.description || 'Choose a registered handler.';
  $('parameters').replaceChildren();
  const profiles = handler?.parameters.properties.profile?.enum;
  if (profiles) {
    const select = el('select', '', new Option('All profiles', ''), ...profiles.map(p => new Option(label(p), p)));
    select.name = 'profile';
    select.value = parameters.profile || '';
    $('parameters').append(el('label', '', 'Download profile', select));
  }
  field('timeout_seconds').value = profiles ? 86400 : 30;
}
/** Load options for the chosen handler. */
field('handler').onchange = () => configure();
/**
 * Open the job editor or start a new schedule.
 * @param {Job} [job] - Existing job
 */
function openEditor(job) {
  $('detail').close();
  editing = job;
  form.reset();
  $('editorTitle').textContent = job ? 'Edit job' : 'New job';
  $('formError').textContent = '';
  field('handler').replaceChildren(...handlers.map(h => new Option(h.name, h.name)));
  if (job) field('handler').value = job.handler;
  configure(job?.parameters);
  if (job) {
    for (const key of ['name','description','cron','timezone','timeout_seconds','max_retries','retry_delay_seconds']) {
      field(key).value = job[key];
    }
    field('enabled').checked = job.enabled;
  }
  preview();
  $('editor').showModal();
  $('editor').scrollTop = 0;
}
/** Open a blank job editor. */
$('create').onclick = () => openEditor();
/** Validate and save the schedule. */
form.onsubmit = async event => {
  event.preventDefault();
  if ($('save').disabled) return;
  const { profile, ...data } = Object.fromEntries(new FormData(form));
  data.parameters = profile ? { profile } : {};
  data.enabled = field('enabled').checked;
  for (const key of ['timeout_seconds','max_retries','retry_delay_seconds']) data[key] = Number(data[key]);
  $('formError').textContent = '';
  $('save').disabled = true;
  const job = editing;
  try {
    await api(job ? '/jobs/' + job.id : '/jobs', job ? 'PATCH' : 'POST', data);
    if (editing === job) $('editor').close();
    notify(job ? 'Job updated' : 'Job created');
    refresh();
  } catch (error) {
    $('formError').textContent = error.message;
  } finally {
    $('save').disabled = false;
  }
};

document.addEventListener('visibilitychange', refresh);
setInterval(refresh, 5000);
refresh();
