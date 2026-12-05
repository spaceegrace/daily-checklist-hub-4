/* =========================================================
   Daily Checklist Hub
   - Today: recurring daily checklist (resets at midnight)
   - History: every day's checklist + activity log is saved,
     viewable one day at a time, with optional PDF summaries
     (daily / weekly / monthly).
   ========================================================= */

const STORAGE_KEY = 'dailyChecklistData';
const DATA_VERSION = 2;

const CATEGORIES = [
  'Morning Routine',
  'Top 3 Priorities',
  'Focus Blocks',
  'Homework/Tasks',
  'Environment Reset',
  'Evening Review'
];

// Ready-made tasks offered under each category (tap to add).
const SUGGESTIONS = {
  'Morning Routine': ['Make bed', 'Drink a glass of water', 'Take medication', 'Eat breakfast', 'Stretch for 5 minutes', 'Get dressed'],
  'Top 3 Priorities': ['Most important task of the day', 'Reply to important messages', 'Review calendar and deadlines', 'Finish one big task'],
  'Focus Blocks': ['25-minute focus session', '45-minute deep work block', 'Phone on Do Not Disturb', 'Take a 5-minute break'],
  'Homework/Tasks': ['Check assignment due dates', 'Work on homework', 'Study / review notes', 'Pack bag for tomorrow'],
  'Environment Reset': ['Tidy desk', 'Do the dishes', 'Take out the trash', 'Start a load of laundry', '10-minute tidy'],
  'Evening Review': ['Journal', "Plan tomorrow's top 3", 'Lay out clothes for tomorrow', 'Screens off before bed']
};

/* ---------- Date helpers (always local time, never UTC) ---------- */

function pad(n) { return String(n).padStart(2, '0'); }

function dateKey(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function parseKey(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function addDays(key, n) {
  const d = parseKey(key);
  d.setDate(d.getDate() + n);
  return dateKey(d);
}

function formatLongDate(key) {
  return parseKey(key).toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
}

function formatShortDate(key) {
  return parseKey(key).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

function formatTime(iso) {
  return new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

function makeId(prefix = '') {
  return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

/* ---------- Persistence ---------- */

function defaultData() {
  return {
    version: DATA_VERSION,
    tasks: [],
    history: {},
    brainDump: '',   // the current, unsaved draft
    brainNotes: [],  // saved notes: { id, at, text }
    settings: { darkMode: false },
    meta: { lastResetDate: null }
  };
}

function loadData() {
  let data;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    data = raw ? JSON.parse(raw) : null;
  } catch (e) {
    console.error('Could not read saved data; starting fresh.', e);
  }
  return migrate(data);
}

// Upgrade older saved data (v1 had no history) without losing tasks.
function migrate(data) {
  const base = defaultData();
  if (!data || typeof data !== 'object') return base;
  const out = {
    ...data, // keep any fields this version doesn't know about
    version: DATA_VERSION,
    brainDump: typeof data.brainDump === 'string' ? data.brainDump : '',
    brainNotes: Array.isArray(data.brainNotes) ? data.brainNotes.filter(n => n && n.text && n.at) : [],
    tasks: Array.isArray(data.tasks) ? data.tasks : [],
    history: data.history && typeof data.history === 'object' ? data.history : {},
    settings: Object.assign(base.settings, data.settings || {}),
    meta: Object.assign(base.meta, data.meta || {})
  };
  out.tasks = out.tasks
    .filter(t => t && t.text)
    .map(t => ({
      id: t.id || makeId('task-'),
      category: t.category || 'Homework/Tasks',
      text: String(t.text),
      completed: !!t.completed,
      completedAt: t.completedAt || null
    }));
  return out;
}

let state = loadData();

function saveData() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (e) {
    console.error('Failed to save data.', e);
  }
}

/* ---------- History ---------- */

function getDay(key) {
  if (!state.history[key]) state.history[key] = { tasks: [], activity: [] };
  return state.history[key];
}

// Copy the current checklist into the given day's history entry.
// Tasks completed that day and later deleted stay in the record.
function snapshotInto(key) {
  const day = getDay(key);
  const current = new Set(state.tasks.map(t => t.id));
  const keptCompleted = (day.tasks || []).filter(t => t.completed && !current.has(t.id));
  day.tasks = state.tasks.map(t => ({
    id: t.id, category: t.category, text: t.text, completed: t.completed, completedAt: t.completedAt
  })).concat(keptCompleted);
}

function logActivity(type, task, detail) {
  getDay(dateKey()).activity.push({
    at: new Date().toISOString(),
    type,
    text: task.text,
    category: task.category,
    ...(detail ? { detail } : {})
  });
}

// Every change goes through here: snapshot today, save, redraw.
function commit() {
  snapshotInto(dateKey());
  saveData();
  renderAll();
}

function hasDayRecord(key) {
  const d = state.history[key];
  return !!(d && ((d.tasks && d.tasks.length) || (d.activity && d.activity.length)));
}

function noteDay(note) { return dateKey(new Date(note.at)); }

function notesBetween(start, end) {
  return state.brainNotes
    .filter(n => { const k = noteDay(n); return k >= start && k <= end; })
    .sort((a, b) => a.at.localeCompare(b.at));
}

// Days with a checklist record or a saved brain dump note.
function recordedDays() {
  const keys = new Set(Object.keys(state.history).filter(hasDayRecord));
  state.brainNotes.forEach(n => keys.add(noteDay(n)));
  return [...keys].sort();
}

function dayStats(day) {
  const tasks = (day && day.tasks) || [];
  const total = tasks.length;
  const completed = tasks.filter(t => t.completed).length;
  return { total, completed, percent: total ? Math.round((completed / total) * 100) : 0 };
}

/* ---------- Daily rollover ---------- */

function rolloverIfNeeded() {
  const today = dateKey();
  const last = state.meta.lastResetDate;
  if (last === today) return false;

  if (last) {
    // Finalise the previous day before clearing checkmarks.
    snapshotInto(last);
    state.tasks.forEach(t => { t.completed = false; t.completedAt = null; });
  }
  state.meta.lastResetDate = today;
  commit();
  return true;
}

/* ---------- Task actions ---------- */

function addTask(category, text) {
  rolloverIfNeeded();
  text = (text || '').trim();
  if (!text || !category) return;
  const task = { id: makeId('task-'), category, text, completed: false, completedAt: null };
  state.tasks.push(task);
  logActivity('added', task);
  commit();
}

function editTask(id, newText) {
  rolloverIfNeeded();
  const t = state.tasks.find(x => x.id === id);
  newText = (newText || '').trim();
  if (!t || !newText || newText === t.text) return;
  const old = t.text;
  t.text = newText;
  logActivity('edited', t, `was "${old}"`);
  commit();
}

function deleteTask(id) {
  rolloverIfNeeded();
  const t = state.tasks.find(x => x.id === id);
  if (!t) return;
  state.tasks = state.tasks.filter(x => x.id !== id);
  logActivity('deleted', t);
  commit();
}

// Evening Review: delete every task completed today (they stay in History).
function deleteCompletedToday() {
  rolloverIfNeeded();
  const done = state.tasks.filter(t => t.completed);
  if (!done.length) return;
  done.forEach(t => logActivity('deleted', t));
  state.tasks = state.tasks.filter(t => !t.completed);
  commit();
}

// Evening Review: delete all tasks (past History is kept).
function clearAllTasks() {
  rolloverIfNeeded();
  if (!state.tasks.length) return;
  state.tasks.forEach(t => logActivity('deleted', t));
  state.tasks = [];
  commit();
}

let brainDumpTimer = null;
// Keeps the draft in the box safe between visits.
function saveBrainDump(text) {
  state.brainDump = text || '';
  saveData();
}

// "Save note": store the draft as a dated note and clear the box.
function saveBrainNote() {
  const text = (state.brainDump || '').trim();
  if (!text) return false;
  state.brainNotes.push({ id: makeId('note-'), at: new Date().toISOString(), text });
  state.brainDump = '';
  saveData();
  renderAll();
  return true;
}

function deleteBrainNote(id) {
  state.brainNotes = state.brainNotes.filter(n => n.id !== id);
  saveData();
  renderAll();
}

function renderBrainNotes() {
  const list = $('#brainNotesList');
  const notes = [...state.brainNotes].sort((a, b) => b.at.localeCompare(a.at));
  $('#brainNotesCount').textContent = notes.length ? `(${notes.length})` : '';
  list.innerHTML = '';
  if (!notes.length) {
    list.append(h('p', { class: 'empty', text: 'No saved notes yet. Write something above and press Save note.' }));
    return;
  }
  let lastDay = null;
  notes.forEach(n => {
    const k = noteDay(n);
    if (k !== lastDay) { list.append(h('h4', { text: formatLongDate(k) })); lastDay = k; }
    list.append(h('article', { class: 'note' },
      h('div', { class: 'note-head' },
        h('time', { datetime: n.at, text: formatTime(n.at) }),
        h('button', { class: 'btn tiny danger', type: 'button', text: 'Delete', 'aria-label': `Delete note from ${formatTime(n.at)}`, onclick: () => {
          if (confirm('Delete this note?')) deleteBrainNote(n.id);
        } })),
      h('p', { class: 'note-text', text: n.text })));
  });
}

function toggleTaskCompletion(id) {
  rolloverIfNeeded();
  const t = state.tasks.find(x => x.id === id);
  if (!t) return;
  t.completed = !t.completed;
  t.completedAt = t.completed ? new Date().toISOString() : null;
  logActivity(t.completed ? 'completed' : 'unchecked', t);
  commit();
}

/* ---------- DOM helpers ---------- */

const $ = (sel) => document.querySelector(sel);

function h(tag, props = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  children.flat().forEach(c => { if (c != null) e.append(c); });
  return e;
}

function groupByCategory(tasks) {
  const groups = new Map(CATEGORIES.map(c => [c, []]));
  tasks.forEach(t => {
    const c = t.category || 'Other';
    if (!groups.has(c)) groups.set(c, []);
    groups.get(c).push(t);
  });
  return [...groups].filter(([, list]) => list.length);
}

function progressBar(percent) {
  const bar = h('div', { class: 'progress-bar' }, h('div', { class: 'progress-fill' }));
  bar.firstChild.style.width = percent + '%';
  return bar;
}

/* ---------- Today view ---------- */

// Suggestions are shown by default; categories the user collapsed are remembered.
function suggestionsCollapsed(category) {
  return (state.settings.collapsedSuggestions || []).includes(category);
}
function setSuggestionsCollapsed(category, collapsed) {
  const list = new Set(state.settings.collapsedSuggestions || []);
  if (collapsed) list.add(category); else list.delete(category);
  state.settings.collapsedSuggestions = [...list];
  saveData();
}

function renderToday() {
  const container = $('#tasksContainer');
  container.innerHTML = '';
  $('#todayLabel').textContent = formatLongDate(dateKey());

  // Every category is always listed, plus any custom ones that have tasks.
  const groups = new Map(CATEGORIES.map(c => [c, []]));
  state.tasks.forEach(t => {
    if (!groups.has(t.category)) groups.set(t.category, []);
    groups.get(t.category).push(t);
  });

  groups.forEach((tasks, category) => {
    const active = tasks.filter(t => !t.completed);
    const done = tasks.filter(t => t.completed);

    const input = h('input', { class: 'input grow', type: 'text', placeholder: `Add to ${category}`, 'aria-label': `Add task in ${category}`, list: suggestionListId(category) });
    const add = () => { if (input.value.trim()) addTask(category, input.value); };
    input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); add(); } });

    const have = new Set(tasks.map(t => t.text.toLowerCase()));
    const ideas = (SUGGESTIONS[category] || []).filter(sug => !have.has(sug.toLowerCase()));
    let suggestions = null;
    if (ideas.length) {
      suggestions = h('details', { class: 'suggestions', open: !suggestionsCollapsed(category) },
        h('summary', { text: `Suggestions (${ideas.length})` }),
        h('div', { class: 'chips' }, ideas.map(sug =>
          h('button', { class: 'chip', type: 'button', text: `+ ${sug}`, 'aria-label': `Add "${sug}" to ${category}`, onclick: () => addTask(category, sug) }))));
      suggestions.addEventListener('toggle', () => {
        if (suggestions.open === suggestionsCollapsed(category)) setSuggestionsCollapsed(category, !suggestions.open);
      });
    }

    let body;
    if (!tasks.length) body = h('p', { class: 'muted small', text: 'No tasks yet. Add one below or pick a suggestion.' });
    else if (!active.length) body = h('p', { class: 'muted small', text: 'All done here.' });
    else body = h('ul', { class: 'task-list' }, active.map(t => renderTaskItem(t)));

    container.append(h('section', { class: 'category-section', 'aria-label': category },
      h('div', { class: 'category-head' },
        h('h3', { text: category }),
        tasks.length ? h('span', { class: 'pill', text: `${done.length}/${tasks.length}` }) : null),
      body,
      done.length
        ? h('details', { class: 'completed-section' },
            h('summary', { text: `Completed (${done.length})` }),
            h('ul', { class: 'task-list' }, done.map(t => renderTaskItem(t))))
        : null,
      h('div', { class: 'add-task-row' }, input, h('button', { class: 'btn small', type: 'button', text: 'Add', onclick: add })),
      suggestions));
  });
}

function renderEveningReview() {
  const { total, completed, percent } = dayStats({ tasks: state.tasks });
  $('#eveningPercentText').textContent = `${percent}%`;
  $('#eveningProgressFill').style.width = percent + '%';
  $('#resetDayBtn').disabled = completed === 0;
  $('#clearAllBtn').disabled = total === 0;

  const wrap = $('#eveningReview');
  wrap.innerHTML = '';
  const done = state.tasks.filter(t => t.completed)
    .sort((a, b) => (a.completedAt || '').localeCompare(b.completedAt || ''));
  if (!done.length) {
    wrap.append(h('p', { class: 'muted small', text: 'No tasks completed yet today.' }));
    return;
  }
  wrap.append(
    h('h4', { text: `Completed today (${completed} of ${total})` }),
    h('ul', { class: 'history-list' }, done.map(t =>
      h('li', { class: 'done' },
        h('span', { class: 'mark', 'aria-hidden': 'true', text: '✓' }),
        h('span', { class: 'sr-only', text: 'Done: ' }),
        h('span', { text: t.text }),
        h('small', { class: 'muted', text: `${t.category}${t.completedAt ? ' · ' + formatTime(t.completedAt) : ''}` })))));
}

function renderTaskItem(task) {
  const li = h('li', { class: `task-item${task.completed ? ' completed' : ''}`, 'data-id': task.id });
  const checkbox = h('input', { type: 'checkbox', 'aria-label': `Mark "${task.text}" ${task.completed ? 'not done' : 'done'}`, onchange: () => toggleTaskCompletion(task.id) });
  checkbox.checked = task.completed;
  const text = h('span', { class: 'task-text', text: task.text, title: 'Double-click to edit', ondblclick: () => startInlineEdit(task, li) });
  [
    checkbox,
    text,
    task.completed && task.completedAt ? h('small', { class: 'task-meta', text: formatTime(task.completedAt) }) : null,
    h('div', { class: 'task-actions' },
      h('button', { class: 'btn tiny ghost', type: 'button', text: 'Edit', onclick: () => startInlineEdit(task, li) }),
      h('button', { class: 'btn tiny danger', type: 'button', text: 'Delete', onclick: () => { if (confirm(`Delete "${task.text}"? It stays in past history.`)) deleteTask(task.id); } }))
  ].forEach(child => { if (child) li.append(child); });
  return li;
}

function startInlineEdit(task, li) {
  const textSpan = li.querySelector('.task-text');
  if (!textSpan) return;
  const input = h('input', { class: 'input grow', type: 'text', 'aria-label': `Edit ${task.text}` });
  input.value = task.text;
  textSpan.replaceWith(input);
  input.focus();
  input.select();

  let finished = false;
  const finish = (save) => {
    if (finished) return;
    finished = true;
    if (save) editTask(task.id, input.value);
    renderAll();
  };
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); finish(true); }
    if (e.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(true));
}

let lastPercent = 0;
function renderProgress() {
  const { total, completed, percent } = dayStats({ tasks: state.tasks });
  $('#progressCount').textContent = `${completed}/${total} tasks complete`;
  const fill = $('#progressBarFill');
  const label = $('#progressLabel');
  fill.style.width = percent + '%';
  if (percent === lastPercent) { label.textContent = percent + '%'; return; }
  const from = lastPercent, start = performance.now();
  lastPercent = percent;
  const tick = (now) => {
    const t = Math.min(1, (now - start) / 500);
    label.textContent = Math.round(from + (percent - from) * t * (2 - t)) + '%';
    if (t < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/* ---------- History view (one day at a time) ---------- */

let viewedDay = dateKey();

const ACTIVITY_LABELS = {
  added: 'Added', completed: 'Completed', unchecked: 'Unchecked', edited: 'Edited', deleted: 'Deleted'
};

function renderHistory() {
  const today = dateKey();
  const days = recordedDays();
  const dateInput = $('#histDate');
  dateInput.value = viewedDay;
  dateInput.max = today;
  if (days.length) dateInput.min = days[0];

  const prev = days.filter(d => d < viewedDay).pop();
  const next = days.find(d => d > viewedDay);
  $('#histPrev').disabled = !prev;
  $('#histNext').disabled = !next;
  $('#histToday').disabled = viewedDay === today;
  const idx = days.indexOf(viewedDay);
  $('#histPosition').textContent = days.length
    ? (idx >= 0 ? `Day ${idx + 1} of ${days.length} recorded` : `${days.length} day${days.length === 1 ? '' : 's'} recorded`)
    : 'No history yet';

  const box = $('#historyDay');
  box.innerHTML = '';
  const day = state.history[viewedDay];
  const isToday = viewedDay === today;

  box.append(h('div', { class: 'day-title' },
    h('h2', { text: formatLongDate(viewedDay) }),
    isToday ? h('span', { class: 'pill live', text: 'In progress' }) : null));

  const dayNotes = notesBetween(viewedDay, viewedDay);
  if (!hasDayRecord(viewedDay) && !dayNotes.length) {
    box.append(h('p', { class: 'empty', text: 'Nothing was recorded on this day.' }));
  } else if (hasDayRecord(viewedDay)) {
    const s = dayStats(day);
    box.append(
      h('div', { class: 'day-stats' },
        h('strong', { text: `${s.completed}/${s.total} completed` }),
        h('span', { text: `${s.percent}%` })),
      progressBar(s.percent));

    const cols = h('div', { class: 'history-cols' });

    const tasksCol = h('div', {}, h('h3', { text: 'Checklist' }));
    if (!day.tasks.length) tasksCol.append(h('p', { class: 'muted small', text: 'No tasks.' }));
    groupByCategory(day.tasks).forEach(([cat, list]) => {
      tasksCol.append(
        h('h4', { text: cat }),
        h('ul', { class: 'history-list' }, list.map(t =>
          h('li', { class: t.completed ? 'done' : 'missed' },
            h('span', { class: 'mark', 'aria-hidden': 'true', text: t.completed ? '✓' : '○' }),
            h('span', { class: 'sr-only', text: t.completed ? 'Done: ' : 'Not done: ' }),
            h('span', { text: t.text }),
            t.completed && t.completedAt ? h('small', { class: 'muted', text: formatTime(t.completedAt) }) : null))));
    });

    const actCol = h('div', {}, h('h3', { text: 'Activity' }));
    if (!day.activity.length) actCol.append(h('p', { class: 'muted small', text: 'No activity logged.' }));
    else actCol.append(h('ol', { class: 'timeline' }, [...day.activity].reverse().map(a =>
      h('li', {},
        h('time', { datetime: a.at, text: formatTime(a.at) }),
        h('span', { class: `tag tag-${a.type}`, text: ACTIVITY_LABELS[a.type] || a.type }),
        h('span', { text: a.text + (a.detail ? ` (${a.detail})` : '') })))));

    cols.append(tasksCol, actCol);
    box.append(cols);

    if (!isToday) {
      box.append(h('div', { class: 'day-footer' },
        h('button', { class: 'btn tiny danger', type: 'button', text: 'Delete this day from history', onclick: () => {
          if (!confirm(`Remove ${formatLongDate(viewedDay)} from history? This can't be undone.`)) return;
          delete state.history[viewedDay];
          saveData();
          renderHistory();
        } })));
    }
  }
  if (dayNotes.length) {
    box.append(h('div', { class: 'day-notes' },
      h('h3', { text: `Brain Dump notes (${dayNotes.length})` }),
      dayNotes.map(n => h('article', { class: 'note' },
        h('time', { datetime: n.at, text: formatTime(n.at) }),
        h('p', { class: 'note-text', text: n.text })))));
  }
  renderSummaryRange();
}

function showDay(key) {
  const today = dateKey();
  viewedDay = key > today ? today : key;
  renderHistory();
}

/* ---------- Summary periods ---------- */

function selectedPeriod() {
  const r = document.querySelector('input[name="period"]:checked');
  return r ? r.value : 'daily';
}

function periodRange(period, key) {
  if (period === 'weekly') {
    const d = parseKey(key);
    const offset = (d.getDay() + 6) % 7; // Monday = 0
    const start = addDays(key, -offset);
    return { start, end: addDays(start, 6) };
  }
  if (period === 'monthly') {
    const d = parseKey(key);
    return {
      start: dateKey(new Date(d.getFullYear(), d.getMonth(), 1)),
      end: dateKey(new Date(d.getFullYear(), d.getMonth() + 1, 0))
    };
  }
  return { start: key, end: key };
}

function rangeLabel(period, range) {
  if (period === 'monthly') return parseKey(range.start).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  if (period === 'weekly') return `${formatShortDate(range.start)} – ${formatShortDate(range.end)}, ${parseKey(range.end).getFullYear()}`;
  return formatLongDate(range.start);
}

function renderSummaryRange() {
  const period = selectedPeriod();
  const range = periodRange(period, viewedDay);
  const n = recordedDays().filter(d => d >= range.start && d <= range.end).length;
  $('#summaryRange').textContent = `${rangeLabel(period, range)} · ${n} recorded day${n === 1 ? '' : 's'}`;
  $('#downloadPdf').disabled = n === 0;
  $('#optTasks').closest('label').hidden = period === 'daily';
}

function buildSummary(period, key) {
  const range = periodRange(period, key);
  const keys = Object.keys(state.history).filter(k => hasDayRecord(k) && k >= range.start && k <= range.end).sort();
  const days = keys.map(k => ({ key: k, ...state.history[k], stats: dayStats(state.history[k]) }));

  const categories = new Map();
  const taskCounts = new Map();
  let total = 0, completed = 0, perfect = 0, activityCount = 0;
  days.forEach(d => {
    total += d.stats.total;
    completed += d.stats.completed;
    activityCount += d.activity.length;
    if (d.stats.total && d.stats.completed === d.stats.total) perfect++;
    d.tasks.forEach(t => {
      const c = categories.get(t.category) || { total: 0, completed: 0 };
      c.total++; if (t.completed) c.completed++;
      categories.set(t.category, c);
      const id = `${t.category}::${t.text}`;
      const tc = taskCounts.get(id) || { text: t.text, category: t.category, total: 0, completed: 0 };
      tc.total++; if (t.completed) tc.completed++;
      taskCounts.set(id, tc);
    });
  });

  const withTasks = days.filter(d => d.stats.total);
  const best = withTasks.slice().sort((a, b) => b.stats.percent - a.stats.percent || b.stats.completed - a.stats.completed)[0];
  const tasks = [...taskCounts.values()];

  return {
    period, range, label: rangeLabel(period, range), days,
    notes: notesBetween(range.start, range.end),
    totals: {
      daysTracked: days.length,
      total, completed,
      percent: total ? Math.round((completed / total) * 100) : 0,
      perfect, activityCount,
      best: best ? best.key : null
    },
    categories: [...categories].map(([name, c]) => ({ name, ...c, percent: c.total ? Math.round((c.completed / c.total) * 100) : 0 })),
    mostConsistent: tasks.filter(t => t.completed).sort((a, b) => b.completed / b.total - a.completed / a.total || b.completed - a.completed).slice(0, 5),
    mostMissed: tasks.filter(t => t.completed < t.total).sort((a, b) => (b.total - b.completed) - (a.total - a.completed)).slice(0, 5)
  };
}

/* ---------- PDF generation (jsPDF, bundled in /vendor) ---------- */

// Built-in PDF fonts only cover Latin-1: normalise smart punctuation and drop emoji etc.
function pdfText(s) {
  return String(s)
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/…/g, '...')
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/gu, '')
    .replace(/ {2,}/g, ' ').trim();
}

function generatePdf(summary, opts) {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: 'pt', format: 'letter' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 48;
  const CW = W - M * 2;
  const ACCENT = [214, 51, 127], MUTED = [142, 90, 118], TEXT = [74, 44, 61], GREEN = [42, 125, 56], LINE = [249, 207, 224];
  let y = M;

  const setFont = (size, style = 'normal', color = TEXT) => { doc.setFont('helvetica', style); doc.setFontSize(size); doc.setTextColor(...color); };
  const ensure = (needed) => { if (y + needed > H - M) { doc.addPage(); y = M; } };
  const para = (text, size = 10, style = 'normal', color = TEXT, x = M, width = CW) => {
    setFont(size, style, color);
    const lines = doc.splitTextToSize(pdfText(text), width);
    const lh = size * 1.35;
    lines.forEach(line => { ensure(lh); doc.text(line, x, y + size); y += lh; });
  };
  const heading = (text) => {
    ensure(80); // keep a heading together with its first lines
    y += 10;
    setFont(13, 'bold', ACCENT);
    doc.text(pdfText(text), M, y + 13);
    y += 20;
    doc.setDrawColor(...LINE); doc.setLineWidth(0.75); doc.line(M, y, W - M, y);
    y += 8;
  };
  const bar = (x, yy, w, percent) => {
    doc.setFillColor(255, 225, 238); doc.roundedRect(x, yy, w, 6, 3, 3, 'F');
    if (percent > 0) { doc.setFillColor(...ACCENT); doc.roundedRect(x, yy, Math.max(6, w * percent / 100), 6, 3, 3, 'F'); }
  };
  const checkbox = (x, yy, done) => {
    doc.setLineWidth(0.8);
    doc.setDrawColor(...(done ? GREEN : MUTED));
    doc.rect(x, yy, 8, 8);
    if (done) { doc.setDrawColor(...GREEN); doc.setLineWidth(1.4); doc.line(x + 1.6, yy + 4.2, x + 3.4, yy + 6.2); doc.line(x + 3.4, yy + 6.2, x + 6.6, yy + 1.8); }
  };

  // Title
  const periodName = { daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly' }[summary.period];
  setFont(20, 'bold'); doc.text(`${periodName} Summary`, M, y + 20); y += 28;
  setFont(11, 'normal', MUTED); doc.text(pdfText(summary.label), M, y + 11); y += 16;
  setFont(8, 'normal', MUTED); doc.text(pdfText(`Daily Checklist Hub · generated ${new Date().toLocaleString()}`), M, y + 8); y += 22;

  // Stat tiles
  const t = summary.totals;
  const tiles = summary.period === 'daily'
    ? [['Completed', `${t.completed}/${t.total}`], ['Completion', `${t.percent}%`], ['Activity entries', String(t.activityCount)]]
    : [['Days tracked', String(t.daysTracked)], ['Tasks completed', `${t.completed}/${t.total}`], ['Avg completion', `${t.percent}%`], ['Perfect days', String(t.perfect)]];
  const gap = 10, tw = (CW - gap * (tiles.length - 1)) / tiles.length;
  tiles.forEach(([label, value], i) => {
    const x = M + i * (tw + gap);
    doc.setFillColor(255, 240, 246); doc.roundedRect(x, y, tw, 52, 6, 6, 'F');
    setFont(18, 'bold'); doc.text(value, x + 12, y + 26);
    setFont(8, 'normal', MUTED); doc.text(label.toUpperCase(), x + 12, y + 42);
  });
  y += 64;
  bar(M, y, CW, t.percent); y += 16;
  if (summary.period !== 'daily' && t.best) {
    const b = summary.days.find(d => d.key === t.best);
    para(`Best day: ${formatLongDate(t.best)} (${b.stats.completed}/${b.stats.total}, ${b.stats.percent}%)`, 10, 'normal', MUTED);
  }

  // Category breakdown
  if (summary.categories.length) {
    heading('By category');
    summary.categories.forEach(c => {
      ensure(18);
      setFont(10); doc.text(pdfText(c.name), M, y + 10);
      setFont(10, 'normal', MUTED); doc.text(`${c.completed}/${c.total}  ${c.percent}%`, M + 230, y + 10, { align: 'right' });
      bar(M + 245, y + 4, CW - 245, c.percent);
      y += 18;
    });
  }

  // Day-by-day table for multi-day reports
  if (summary.period !== 'daily') {
    heading('Day by day');
    summary.days.forEach(d => {
      ensure(18);
      setFont(10); doc.text(pdfText(formatLongDate(d.key)), M, y + 10);
      setFont(10, 'normal', MUTED); doc.text(`${d.stats.completed}/${d.stats.total}  ${d.stats.percent}%`, M + 330, y + 10, { align: 'right' });
      bar(M + 345, y + 4, CW - 345, d.stats.percent);
      y += 18;
    });

    if (summary.mostConsistent.length) {
      heading('Most consistent');
      summary.mostConsistent.forEach(x => para(`${x.text}  -  done ${x.completed} of ${x.total} days (${x.category})`, 10));
    }
    if (summary.mostMissed.length) {
      heading('Most often missed');
      summary.mostMissed.forEach(x => para(`${x.text}  -  missed ${x.total - x.completed} of ${x.total} days (${x.category})`, 10));
    }
  }

  // Task details
  const showTasks = summary.period === 'daily' || opts.includeTasks;
  if (showTasks || opts.includeActivity) {
    summary.days.forEach(d => {
      heading(summary.period === 'daily' ? 'Checklist' : `${formatLongDate(d.key)}  (${d.stats.completed}/${d.stats.total})`);
      if (showTasks) {
        if (!d.tasks.length) para('No tasks recorded.', 10, 'italic', MUTED);
        groupByCategory(d.tasks).forEach(([cat, list]) => {
          ensure(30);
          setFont(10, 'bold', MUTED); doc.text(pdfText(cat), M, y + 10); y += 15;
          list.forEach(task => {
            setFont(10, 'normal', task.completed ? TEXT : MUTED);
            const lines = doc.splitTextToSize(pdfText(task.text), CW - 90);
            ensure(lines.length * 13.5 + 2);
            checkbox(M + 6, y + 2, task.completed);
            lines.forEach((line, i) => doc.text(line, M + 22, y + 10 + i * 13.5));
            if (task.completed && task.completedAt) { setFont(8, 'normal', MUTED); doc.text(pdfText(formatTime(task.completedAt)), W - M, y + 10, { align: 'right' }); }
            y += lines.length * 13.5 + 2;
          });
          y += 4;
        });
      }
      if (opts.includeActivity && d.activity.length) {
        ensure(30);
        setFont(10, 'bold', MUTED); doc.text('Activity log', M, y + 10); y += 15;
        d.activity.forEach(a => {
          setFont(9, 'normal', MUTED);
          ensure(13);
          doc.text(pdfText(formatTime(a.at)), M + 6, y + 9);
          setFont(9, 'bold', TEXT); doc.text(pdfText(ACTIVITY_LABELS[a.type] || a.type), M + 62, y + 9);
          para(a.text + (a.detail ? ` (${a.detail})` : ''), 9, 'normal', TEXT, M + 130, CW - 130);
        });
      }
    });
  }

  if (opts.includeNotes && summary.notes.length) {
    heading(`Brain Dump notes (${summary.notes.length})`);
    summary.notes.forEach(n => {
      ensure(40);
      const when = summary.period === 'daily' ? formatTime(n.at) : `${formatShortDate(noteDay(n))}, ${formatTime(n.at)}`;
      para(when, 8, 'bold', MUTED);
      n.text.split(/\n/).forEach(line => { if (line.trim()) para(line, 10); else y += 6; });
      y += 8;
    });
  }

  // Page numbers
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    setFont(8, 'normal', MUTED);
    doc.text(`Page ${i} of ${pages}`, W - M, H - 24, { align: 'right' });
    doc.text(pdfText(`${periodName} summary · ${summary.label}`), M, H - 24);
  }

  const r = summary.range;
  const name = summary.period === 'daily' ? `daily-${r.start}`
    : summary.period === 'weekly' ? `weekly-${r.start}_to_${r.end}`
    : `monthly-${r.start.slice(0, 7)}`;
  doc.save(`checklist-summary-${name}.pdf`);
}

function downloadPdf(period, key, opts, status) {
  if (!window.jspdf || !window.jspdf.jsPDF) {
    status.textContent = 'PDF library failed to load (vendor/jspdf.umd.min.js).';
    return;
  }
  const summary = buildSummary(period, key);
  if (!summary.days.length && !(opts.includeNotes && summary.notes.length)) { status.textContent = 'Nothing recorded in this period.'; return; }
  try {
    generatePdf(summary, opts);
    status.textContent = 'PDF downloaded.';
  } catch (e) {
    console.error(e);
    status.textContent = 'Could not create the PDF.';
  }
}

function onDownloadPdf() {
  downloadPdf(selectedPeriod(), viewedDay, {
    includeTasks: $('#optTasks').checked,
    includeActivity: $('#optActivity').checked,
    includeNotes: $('#optBrainDump').checked
  }, $('#summaryStatus'));
}

// Evening Review "Export PDF": today's daily summary plus today's brain dump notes.
function onExportToday() {
  snapshotInto(dateKey());
  downloadPdf('daily', dateKey(), { includeActivity: true, includeNotes: true }, $('#eveningStatus'));
}

/* ---------- Tabs ---------- */

let activeTab = 'today';

function switchTab(name) {
  activeTab = name;
  document.querySelectorAll('.tab').forEach(tab => {
    const on = tab.dataset.tab === name;
    tab.setAttribute('aria-selected', String(on));
    tab.tabIndex = on ? 0 : -1;
    $(`#panel-${tab.dataset.tab}`).hidden = !on;
  });
  if (name === 'history') renderHistory();
}

/* ---------- Wiring ---------- */

function renderAll() {
  renderToday();
  renderProgress();
  renderEveningReview();
  renderPickList();
  renderBrainNotes();
  if (activeTab === 'history') renderHistory();
}

// One <datalist> per category so every add box offers a dropdown of options.
function suggestionListId(category) {
  const i = CATEGORIES.indexOf(category);
  return i >= 0 ? `suggest-${i}` : null;
}

function buildSuggestionLists() {
  CATEGORIES.forEach(c => document.body.append(
    h('datalist', { id: suggestionListId(c) }, (SUGGESTIONS[c] || []).map(sug => h('option', { value: sug })))));
}

// Global form: "Pick a suggested task" dropdown for the chosen category.
function renderPickList() {
  const category = $('#globalCategory').value;
  const pick = $('#globalSuggestion');
  const have = new Set(state.tasks.filter(t => t.category === category).map(t => t.text.toLowerCase()));
  const ideas = (SUGGESTIONS[category] || []).filter(sug => !have.has(sug.toLowerCase()));
  pick.innerHTML = '';
  pick.append(h('option', { value: '', text: ideas.length ? `Pick a suggested task (${ideas.length})` : 'All suggestions added' }));
  ideas.forEach(sug => pick.append(h('option', { value: sug, text: sug })));
  pick.disabled = !ideas.length;
  $('#globalTaskText').setAttribute('list', suggestionListId(category));
}

function initEvents() {
  const select = $('#globalCategory');
  CATEGORIES.forEach(c => select.append(h('option', { text: c })));
  buildSuggestionLists();
  select.addEventListener('change', renderPickList);
  $('#globalSuggestion').addEventListener('change', e => {
    if (e.target.value) addTask(select.value, e.target.value);
  });

  $('#globalAddTaskForm').addEventListener('submit', e => {
    e.preventDefault();
    const input = $('#globalTaskText');
    if (input.value.trim()) { addTask(select.value, input.value); input.value = ''; input.focus(); }
  });

  const tabs = [...document.querySelectorAll('.tab')];
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => switchTab(tab.dataset.tab));
    tab.addEventListener('keydown', e => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
      next.focus(); switchTab(next.dataset.tab);
    });
  });

  $('#histPrev').addEventListener('click', () => { const p = recordedDays().filter(d => d < viewedDay).pop(); if (p) showDay(p); });
  $('#histNext').addEventListener('click', () => { const n = recordedDays().find(d => d > viewedDay); if (n) showDay(n); });
  $('#histToday').addEventListener('click', () => showDay(dateKey()));
  $('#histDate').addEventListener('change', e => { if (e.target.value) showDay(e.target.value); });
  document.querySelectorAll('input[name="period"]').forEach(r => r.addEventListener('change', renderSummaryRange));
  $('#downloadPdf').addEventListener('click', onDownloadPdf);

  // Brain dump: the draft autosaves as you type; "Save note" files it below.
  const brain = $('#brainDumpInput');
  const brainStatus = $('#brainDumpStatus');
  brain.value = state.brainDump || '';
  brain.addEventListener('input', () => {
    brainStatus.textContent = 'Saving draft...';
    clearTimeout(brainDumpTimer);
    brainDumpTimer = setTimeout(() => { saveBrainDump(brain.value); brainStatus.textContent = 'Draft saved'; }, 600);
  });
  const saveNote = () => {
    clearTimeout(brainDumpTimer);
    saveBrainDump(brain.value);
    if (saveBrainNote()) { brain.value = ''; brainStatus.textContent = 'Note saved'; }
    else brainStatus.textContent = 'Write something first';
    brain.focus();
  };
  $('#saveBrainDumpBtn').addEventListener('click', saveNote);
  brain.addEventListener('keydown', e => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); saveNote(); }
  });
  $('#clearBrainDumpBtn').addEventListener('click', () => {
    if (brain.value.trim() && !confirm('Clear what you have written? (Saved notes are not affected.)')) return;
    clearTimeout(brainDumpTimer);
    brain.value = '';
    saveBrainDump('');
    brainStatus.textContent = '';
  });

  // Evening Review actions
  $('#exportEveningBtn').addEventListener('click', onExportToday);
  $('#resetDayBtn').addEventListener('click', () => {
    const n = state.tasks.filter(t => t.completed).length;
    if (n && confirm(`Delete the ${n} task${n === 1 ? '' : 's'} completed today? They stay recorded in History.`)) deleteCompletedToday();
  });
  $('#clearAllBtn').addEventListener('click', () => {
    if (state.tasks.length && confirm(`Delete all ${state.tasks.length} tasks? Past History is kept.`)) clearAllTasks();
  });

  const dark = $('#darkModeToggle');
  dark.checked = !!state.settings.darkMode;
  document.body.classList.toggle('dark-mode', dark.checked);
  dark.addEventListener('change', e => {
    state.settings.darkMode = e.target.checked;
    document.body.classList.toggle('dark-mode', e.target.checked);
    saveData();
  });

  // Catch midnight even if the tab was asleep, and pick up changes from other tabs.
  setInterval(rolloverIfNeeded, 30 * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) rolloverIfNeeded(); });
  window.addEventListener('storage', e => {
    if (e.key !== STORAGE_KEY) return;
    state = loadData();
    if (document.activeElement !== brain) brain.value = state.brainDump || '';
    renderAll();
  });
}

function init() {
  initEvents();
  if (!rolloverIfNeeded()) { snapshotInto(dateKey()); saveData(); renderAll(); }
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

window.DailyChecklistHub = {
  get state() { return state; },
  addTask, editTask, deleteTask, toggleTaskCompletion, buildSummary, renderAll
};
