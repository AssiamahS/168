/* 168 — screens and interactions. Everything is stored on this device only. */
(function () {
  'use strict';

  const C = window.Core;
  const KEY = 'bp168';
  const MAX_GOALS = 3;
  const MINI_SCALE = 0.2;
  const TRACK_DAYS = 14;
  const ALL = [0, 1, 2, 3, 4, 5, 6];
  const WEEKDAYS = [1, 2, 3, 4, 5];
  const CATS = {
    sleep: 'Sleep', work: 'Work', commute: 'Commute', workout: 'Workout',
    meals: 'Meals', family: 'Family', date: 'Date night', other: 'Other',
  };
  const QUADS = { income: 'Income', health: 'Health', family: 'Friends & family', partner: 'Relationship' };
  const DN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const MN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const TABS = [['day', 'Today'], ['week', 'Week'], ['goals', 'Goals'], ['track', 'Tracker'], ['checkin', 'Check-in']];

  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const today = () => C.iso(new Date());
  const nowMin = () => {
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  };
  const toMin = (hhmm) => {
    const [h, m] = hhmm.split(':').map(Number);
    return h * 60 + m;
  };
  const toHHMM = (min) => C.pad(Math.floor((min % C.DAY) / 60)) + ':' + C.pad(min % 60);
  const fmtDate = (s) => {
    const d = C.parse(s);
    return MN[d.getMonth()] + ' ' + d.getDate();
  };
  const fmtDay = (s) => DN[C.dow(s)] + ', ' + fmtDate(s);
  const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
  const same = (a, b) => a.length === b.length && a.every((x) => b.includes(x));

  function daysLabel(days) {
    if (days.length === 7) return 'Every day';
    if (same(days, WEEKDAYS)) return 'Weekdays';
    if (same(days, [0, 6])) return 'Weekends';
    return [...days].sort().map((d) => DN[d]).join(' ');
  }

  /* ---------- state ---------- */

  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY));
      if (s && s.v === 1 && Array.isArray(s.goals) && Array.isArray(s.fixed)) return s;
    } catch (e) { /* fall through to a blank plan */ }
    return C.blank(today());
  }
  let S = load();
  const ui = { tab: 'day', date: today(), jump: true };
  let installEvt = null;
  /* Set when the page runs inside the iPhone app, which handles files and the clipboard itself. */
  const native = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.native;

  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(S));
    } catch (e) {
      toast('Could not save. Storage is full or blocked.');
    }
  }
  function commit(msg) {
    save();
    render();
    if (msg) toast(msg);
  }

  const findTask = (id) => C.allTasks(S).find((x) => x.t.id === id);
  const needsFill = () => C.unplacedRec(S).length + C.unplanned(S, today()).length;
  const hasTasks = () => C.allTasks(S).length > 0;

  function runFill() {
    if (!hasTasks()) return 'Add a goal and its steps first.';
    const r = C.fill(S, today(), nowMin());
    const parts = [];
    if (r.noRoom.length) parts.push('No room for: ' + r.noRoom.join(', ') + '.');
    if (r.late.length) parts.push('Booked past the deadline: ' + r.late.join(', ') + '.');
    return parts.length ? parts.join(' ') : 'White space filled. Follow the plan.';
  }

  /* Recurring blocks moved, so goal work is re-planned around the new week. */
  function replanAll() {
    if (!hasTasks()) return '';
    for (const { t } of C.allTasks(S)) if (t.type === 'rec') t.at = {};
    runFill();
    return 'Week changed. Goal work re-planned around it.';
  }

  /* ---------- shared pieces ---------- */

  let toastTimer;
  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('on'), 3600);
  }

  function fillBanner() {
    const n = needsFill();
    if (!n) return '';
    return `<div class="banner"><p><b>${plural(n, 'task')}</b> ${n === 1 ? 'has' : 'have'} no time on the calendar. A deadline is not a plan.</p>
      <button class="btn pri sm" data-act="fill">Fill white space</button></div>`;
  }

  /* Side-by-side columns for anything that overlaps. */
  function lanes(items) {
    const out = [];
    let cluster = [];
    let clusterEnd = -1;
    const flush = () => {
      const ends = [];
      for (const it of cluster) {
        let l = ends.findIndex((e) => e <= it.start);
        if (l < 0) l = ends.push(0) - 1;
        ends[l] = it.end;
        it.lane = l;
      }
      for (const it of cluster) it.lanes = ends.length;
      out.push(...cluster);
      cluster = [];
    };
    for (const it of items) {
      if (cluster.length && it.start >= clusterEnd) flush();
      cluster.push(it);
      clusterEnd = Math.max(clusterEnd, it.end);
    }
    flush();
    return out;
  }

  const colorOf = (it) => (it.kind === 'fixed' ? `var(--c-${it.cat})` : `var(--g${it.gi % MAX_GOALS})`);

  function blockHtml(it) {
    const h = Math.max(it.end - it.start, 15);
    const w = 100 / it.lanes;
    const pos = `top:${it.start}px;height:${h - 1}px;left:calc(${it.lane * w}% + 1px);right:1px;z-index:${it.lane};--c:${colorOf(it)}`;
    const cls = `blk k-${it.kind}${it.done ? ' done' : ''}${h < 34 ? ' tiny' : ''}${it.lane ? ' over' : ''}`;
    const time = `${C.fmtT(it.start)}–${C.fmtT(it.end)}`;
    if (it.kind === 'fixed') {
      return `<button class="${cls}" style="${pos}" data-act="editFixed" data-id="${it.id}" aria-label="${esc(it.name)}, ${time}. Edit">
        <span class="bn">${esc(it.name)}</span><span class="bt">${time}</span></button>`;
    }
    const act = it.kind === 'rec' ? 'togRec' : 'togOnce';
    return `<button class="${cls}" style="${pos}" data-act="${act}" data-id="${it.id}" data-date="${ui.date}" aria-pressed="${it.done}"
      aria-label="${esc(it.name)}, ${time}">
      <span class="tick" aria-hidden="true"></span><span class="bn">${esc(it.name)}</span><span class="bt">${time}</span></button>`;
  }

  /* ---------- Today ---------- */

  function viewDay() {
    const date = ui.date;
    const isToday = date === today();
    const items = lanes(C.dayItems(S, date));
    const free = C.freeRuns(C.busy(S, date), C.WIN[0], C.WIN[1]);
    const white = free.reduce((a, r) => a + r.mins, 0);
    const goalMin = items.filter((i) => i.kind !== 'fixed').reduce((a, i) => a + i.end - i.start, 0);
    const owed = C.recDue(S, date);
    const hit = owed.filter((x) => x.done).length;

    let hours = '';
    for (let h = 0; h < 24; h++) hours += `<div class="hr" style="top:${h * 60}px"><span>${C.fmtT(h * 60)}</span></div>`;
    const gaps = free.filter((r) => r.mins >= 30).map((r) =>
      `<div class="gap" style="top:${r.start}px;height:${r.mins - 1}px">White space · ${C.fmtDur(r.mins)}</div>`).join('');
    const now = isToday ? `<div class="now" id="now" style="top:${nowMin()}px"></div>` : '';

    const empty = !S.fixed.length && !hasTasks()
      ? `<div class="card"><p class="eyebrow">Start here</p><h2 class="h" style="margin-top:8px">Stop freestyling your days.</h2>
          <p class="sub">Block out the things you have to do every week. What is left is the time you spend on your goals.</p>
          <button class="btn pri wide" style="margin-top:14px" data-act="tab" data-tab="week">Map my week</button></div>`
      : '';

    return `
      <div class="datenav">
        <button class="icon-btn" data-act="shift" data-n="-1" aria-label="Previous day">&#8249;</button>
        <div class="h">${isToday ? 'Today' : DN[C.dow(date)]}<div class="sub">${fmtDay(date)}</div></div>
        ${isToday ? '' : '<button class="btn sm" data-act="goto" data-date="' + today() + '">Today</button>'}
        <button class="icon-btn" data-act="shift" data-n="1" aria-label="Next day">&#8250;</button>
      </div>
      <div class="stat">
        <div><b>${C.fmtDur(white)}</b><span>white space</span></div>
        <div><b>${C.fmtDur(goalMin)}</b><span>on goals</span></div>
        <div><b>${owed.length ? hit + '/' + owed.length : '–'}</b><span>recurring done</span></div>
      </div>
      ${empty}${fillBanner()}
      <div class="tl">${hours}<div class="lane">${gaps}${items.map(blockHtml).join('')}</div>${now}</div>`;
  }

  /* ---------- Week ---------- */

  function onboarding() {
    return `
      <p class="eyebrow">Step 1</p>
      <h1 class="h" style="margin-top:8px">There are 168 hours in a week. Block out the ones that are spoken for.</h1>
      <p class="sub">Sleep, work, training, meals. Everything left over is white space for your goals. You can change any of it later.</p>
      <form class="card" data-form="onboard" style="display:grid;gap:14px">
        <div class="two">
          <label>Wake up<input type="time" name="wake" value="07:00" required></label>
          <label>Go to sleep<input type="time" name="bed" value="23:00" required></label>
        </div>
        <label class="check"><input type="checkbox" name="work" checked> I work a set schedule, Monday to Friday</label>
        <div class="two">
          <label>Work starts<input type="time" name="ws" value="09:00"></label>
          <label>Work ends<input type="time" name="we" value="17:00"></label>
        </div>
        <label>Commute each way, in minutes<input type="number" name="com" value="30" min="0" max="180" step="5" inputmode="numeric"></label>
        <div class="two">
          <label>Workout starts<input type="time" name="gym" value="18:00"></label>
          <label>Workout minutes<input type="number" name="gymMin" value="60" min="0" max="240" step="5" inputmode="numeric"></label>
        </div>
        <label class="check"><input type="checkbox" name="meals" checked> Add breakfast, lunch and dinner (30 minutes each)</label>
        <button class="btn pri wide">Build my week</button>
      </form>`;
  }

  function viewWeek() {
    if (!S.fixed.length) return onboarding();
    const a = C.audit(S);
    const hrs = (m) => (Math.round(m / 6) / 10) + 'h';
    const segs = Object.keys(CATS).filter((k) => a.cats[k]).map((k) => ({ label: CATS[k], mins: a.cats[k], color: `var(--c-${k})` }));
    if (a.goals) segs.push({ label: 'Goal work', mins: a.goals, color: 'var(--g0)' });
    const bar = segs.map((s) => `<i style="flex:${s.mins};background:${s.color}"></i>`).join('') +
      (a.white ? `<i class="white" style="flex:${a.white}"></i>` : '');
    const legend = segs.map((s) => `<div><span class="dot" style="--c:${s.color}"></span>${s.label}<b>${hrs(s.mins)}</b></div>`).join('') +
      `<div><span class="dot hollow"></span>White space<b>${hrs(a.white)}</b></div>`;

    const t = today();
    const sunday = C.addDays(t, -C.dow(t));
    const cols = ALL.map((i) => {
      const date = C.addDays(sunday, i);
      const blocks = lanes(C.dayItems(S, date)).map((it) => {
        const w = 100 / it.lanes;
        return `<i class="mb" style="top:${it.start * MINI_SCALE}px;height:${Math.max(1, (it.end - it.start) * MINI_SCALE - 1)}px;left:${it.lane * w}%;right:0;background:${colorOf(it)}"></i>`;
      }).join('');
      return `<button class="mcol${date === t ? ' is-today' : ''}" data-act="goto" data-date="${date}" aria-label="Open ${fmtDay(date)}">
        ${DN[i][0]}<br>${C.parse(date).getDate()}<span class="mbody">${blocks}</span></button>`;
    }).join('');

    const rows = S.fixed.map((f) => `
      <button class="item" data-act="editFixed" data-id="${f.id}">
        <span class="dot" style="--c:var(--c-${f.cat})"></span>
        <span class="grow"><span class="t">${esc(f.name)}</span><br><span class="m">${daysLabel(f.days)} · ${C.fmtT(f.start)}–${C.fmtT(f.end)}</span></span>
        <span class="m">Edit</span>
      </button>`).join('');

    return `
      <p class="eyebrow">Of 168 hours a week</p>
      <div class="big" style="margin-top:8px">${hrs(a.white)}<small>is white space. That is the time you have for your goals.</small></div>
      <div class="bar" role="img" aria-label="How the week is split">${bar}</div>
      <div class="legend">${legend}</div>
      ${fillBanner()}
      <div class="card">
        <p class="eyebrow">This week</p>
        <div class="mini">${cols}</div>
      </div>
      <div class="card">
        <p class="eyebrow">Every week, no matter what</p>
        <div class="list" style="margin-top:8px">${rows}</div>
        <div class="chips">
          <button class="btn sm" data-act="addFixed">+ Block</button>
          <button class="btn sm" data-act="addFixed" data-cat="family">+ Family</button>
          <button class="btn sm" data-act="addFixed" data-cat="date">+ Date night</button>
        </div>
        <p class="hint" style="margin-top:12px">If it is not on the calendar, it is not a priority.</p>
      </div>`;
  }

  /* ---------- Goals ---------- */

  function levels(goal) {
    const once = goal.tasks.filter((t) => t.type === 'once');
    const rec = goal.tasks.filter((t) => t.type === 'rec');
    const placed = rec.every((t) => t.days.every((d) => t.at && t.at[d] != null)) &&
      once.every((t) => t.done || (t.slots || []).length);
    return [
      ['Clear', 'Has a number in it', /\d/.test(goal.title)],
      ['Planned', 'One-time and recurring steps', once.length > 0 && rec.length > 0],
      ['Scheduled', 'Every step has a time', goal.tasks.length > 0 && placed],
    ];
  }

  function recRow(t, goal, gi) {
    const times = [...new Set(t.days.map((d) => (t.at ? t.at[d] : null)))];
    const when = times.includes(null) || times.includes(undefined)
      ? 'not on the calendar yet'
      : (times.length === 1 ? C.fmtT(times[0]) : 'time varies by day');
    const c = C.consistency(S, t, goal, today());
    const pct = c.pct == null ? '' : ` · ${Math.round(c.pct * 100)}%`;
    return `<button class="item" data-act="editTask" data-id="${t.id}">
      <span class="dot" style="--c:var(--g${gi % MAX_GOALS})"></span>
      <span class="grow"><span class="t">${esc(t.title)}</span><br><span class="m">${daysLabel(t.days)} · ${C.fmtDur(t.mins)} · ${when}${pct}</span></span>
      <span class="m">Edit</span></button>`;
  }

  function onceRow(t) {
    const next = (t.slots || []).find((s) => s.date >= today()) || (t.slots || [])[0];
    const last = (t.slots || [])[(t.slots || []).length - 1];
    const late = !t.done && ((last && last.date > t.due) || t.due < today());
    let when = 'no time booked';
    if (t.done) when = 'done';
    else if (next) when = `${fmtDay(next.date)} ${C.fmtT(next.start)}`;
    return `<div class="item">
      <button class="hit" data-act="togOnce" data-id="${t.id}" aria-pressed="${!!t.done}" aria-label="Mark ${esc(t.title)} done"><span class="box${t.done ? ' on' : ''}"></span></button>
      <button class="grow" data-act="editTask" data-id="${t.id}" style="background:none;border:0;padding:0;text-align:left">
        <span class="t${t.done ? ' struck' : ''}">${esc(t.title)}</span><br>
        <span class="m${late ? ' late' : ''}">Due ${fmtDate(t.due)} · ${C.fmtDur(t.mins)} · ${when}${late ? ' · late' : ''}</span>
      </button></div>`;
  }

  function goalCard(goal, gi) {
    const rec = goal.tasks.filter((t) => t.type === 'rec');
    const once = goal.tasks.filter((t) => t.type === 'once');
    const left = C.diffDays(today(), goal.due);
    const lv = levels(goal).map(([name, what, ok]) => `<div class="lv${ok ? ' ok' : ''}"><b>${name}</b>${what}</div>`).join('');
    return `
      <section class="card goal" style="--c:var(--g${gi % MAX_GOALS})">
        <div class="row"><p class="eyebrow grow">${QUADS[goal.quad] || 'Goal'} · ${left >= 0 ? plural(left, 'day') + ' left' : 'past due'}</p>
          <button class="btn sm ghost" data-act="editGoal" data-id="${goal.id}">Edit</button></div>
        <h3>${esc(goal.title)}</h3>
        <div class="levels">${lv}</div>
        <div class="grp"><p class="eyebrow">Recurring · where the progress comes from</p>
          <div class="list">${rec.map((t) => recRow(t, goal, gi)).join('') || '<p class="hint" style="padding:10px 0">Nothing yet. What do you have to do every day or every week?</p>'}</div></div>
        <div class="grp"><p class="eyebrow">One-time · ${once.filter((t) => t.done).length}/${once.length} done</p>
          <div class="list">${once.map(onceRow).join('') || '<p class="hint" style="padding:10px 0">Nothing yet. What do you only have to do once?</p>'}</div></div>
        <button class="btn wide" style="margin-top:12px" data-act="addTask" data-goal="${goal.id}">+ Add a step</button>
      </section>`;
  }

  function viewGoals() {
    const n = S.goals.length;
    const end = C.addDays(S.start, C.RUN_DAYS);
    const nudge = [
      ['Set your first goal', 'If you only pick one, make it income.'],
      ['Add a second goal', 'The second one should be your health.'],
      ['Add a third goal', 'Only if you have to. Three is the limit.'],
    ][n];
    const add = nudge
      ? `<div class="card"><button class="btn ${n ? '' : 'pri '}wide" data-act="addGoal">${nudge[0]}</button><p class="hint" style="margin-top:8px;text-align:center">${nudge[1]}</p></div>`
      : '<p class="hint" style="margin-top:14px;text-align:center">Three goals is the limit. Finish one before you add another.</p>';
    return `
      <p class="eyebrow">90 days · ${fmtDate(S.start)} to ${fmtDate(end)}</p>
      <h1 class="h" style="margin-top:8px">${n ? plural(n, 'goal') + '. No more than three.' : 'Three goals, max. Ninety days out.'}</h1>
      ${fillBanner()}
      ${S.goals.map(goalCard).join('')}
      ${add}
      ${hasTasks() && !needsFill() ? '<button class="btn ghost wide" style="margin-top:12px" data-act="fill">Re-plan the calendar from now</button>' : ''}`;
  }

  /* ---------- Tracker ---------- */

  function viewTrack() {
    const t0 = today();
    const recs = C.allTasks(S).filter((x) => x.t.type === 'rec');
    if (!recs.length) {
      return `<p class="eyebrow">Tracker</p><h1 class="h" style="margin-top:8px">Nothing to track yet.</h1>
        <p class="sub">Add recurring steps to a goal. This page shows exactly how consistent you are with each one.</p>
        <button class="btn pri wide" style="margin-top:14px" data-act="tab" data-tab="goals">Go to goals</button>`;
    }
    let sched = 0;
    let done = 0;
    const cards = recs.map(({ t, goal, gi }) => {
      const c = C.consistency(S, t, goal, t0);
      sched += c.sched;
      done += c.done;
      let dots = '';
      for (let i = TRACK_DAYS - 1; i >= 0; i--) {
        const date = C.addDays(t0, -i);
        const due = t.days.includes(C.dow(date)) && date >= t.created && date <= goal.due;
        const ok = C.isLogged(S, date, t.id);
        const cls = !due ? 'off' : ok ? 'hit-day' : date === t0 ? 'pending' : 'miss';
        const label = `${fmtDay(date)}: ${!due ? 'not scheduled' : ok ? 'done' : date === t0 ? 'not done yet' : 'missed'}`;
        dots += due
          ? `<button class="d ${cls}" data-act="togRec" data-id="${t.id}" data-date="${date}" aria-pressed="${ok}" aria-label="${label}"></button>`
          : `<span class="d ${cls}" role="img" aria-label="${label}"></span>`;
      }
      let math = 'Starts counting once the first day is logged.';
      if (c.pct != null) {
        math = c.daysOff
          ? `<b>${c.done} of ${c.sched}</b> days. Keep that pace and you take <b>${plural(c.daysOff, 'day')} off</b> out of ${c.total} before day 90.`
          : `<b>${c.done} of ${c.sched}</b> days. Zero days off.`;
      }
      return `<section class="card goal" style="--c:var(--g${gi % MAX_GOALS})">
        <div class="row"><div class="grow"><p class="t" style="font-weight:600">${esc(t.title)}</p><p class="m" style="font-size:12px;color:var(--mut)">${daysLabel(t.days)}</p></div>
          <div class="pct">${c.pct == null ? '–' : Math.round(c.pct * 100) + '%'}</div></div>
        <div class="dots">${dots}</div>
        <p class="math">${math}</p></section>`;
    }).join('');
    const overall = sched ? Math.round((done / sched) * 100) + '%' : '–';
    return `
      <p class="eyebrow">Tracker · last ${TRACK_DAYS} days</p>
      <div class="big" style="margin-top:8px">${overall}<small>of your recurring work actually got done. “Most of the time” shows up here as a number.</small></div>
      ${cards}
      <p class="hint" style="margin-top:12px">Tap a square to fix a day you forgot to log.</p>`;
  }

  /* ---------- Check-in ---------- */

  function streak() {
    let n = 0;
    let date = S.checkins[today()] ? today() : C.addDays(today(), -1);
    while (S.checkins[date]) {
      n++;
      date = C.addDays(date, -1);
    }
    return n;
  }

  const onceToday = () => C.allTasks(S).filter(({ t }) =>
    t.type === 'once' && (t.slots || []).some((s) => s.date === today()));
  /* Still booked for later tonight, so the check-in leaves it alone. */
  const stillAhead = (t) => (t.slots || []).some((s) => s.date === today() && s.start + s.mins > nowMin());

  function viewCheckin() {
    const t0 = today();
    const recs = C.recDue(S, t0);
    const todays = onceToday();
    const loose = C.unplanned(S, t0);
    const locked = S.checkins[t0];
    const tomorrow = C.addDays(t0, 1);
    const plan = C.dayItems(S, tomorrow).filter((i) => i.kind !== 'fixed');

    const recHtml = recs.map(({ t, gi, done }) => `<div class="item">
      <button class="hit" data-act="togRec" data-id="${t.id}" data-date="${t0}" aria-pressed="${done}" aria-label="Mark ${esc(t.title)} done"><span class="box${done ? ' on' : ''}"></span></button>
      <span class="dot" style="--c:var(--g${gi % MAX_GOALS})"></span>
      <span class="grow t${done ? ' struck' : ''}">${esc(t.title)}</span></div>`).join('');
    const onceHtml = [...todays, ...loose].map(({ t }) => `<div class="item">
      <button class="hit" data-act="togOnce" data-id="${t.id}" aria-pressed="${!!t.done}" aria-label="Mark ${esc(t.title)} done"><span class="box${t.done ? ' on' : ''}"></span></button>
      <span class="grow"><span class="t${t.done ? ' struck' : ''}">${esc(t.title)}</span><br><span class="m">Due ${fmtDate(t.due)}</span></span>
      ${t.done ? '' : `<button class="btn sm" data-act="move" data-id="${t.id}">Move it</button>`}</div>`).join('');
    const planHtml = plan.map((i) => `<div class="item"><span class="dot" style="--c:${colorOf(i)}"></span>
      <span class="grow t">${esc(i.name)}</span><span class="m">${C.fmtT(i.start)}–${C.fmtT(i.end)}</span></div>`).join('');
    const s = streak();

    return `
      <p class="eyebrow">Nightly check-in · ${fmtDay(t0)}${s ? ' · ' + plural(s, 'night') + ' in a row' : ''}</p>
      <h1 class="h" style="margin-top:8px">${locked ? 'Checked in. Tomorrow is planned.' : 'What got done, and what did not?'}</h1>
      <div class="card"><p class="eyebrow">Recurring · these do not move</p>
        <div class="list" style="margin-top:6px">${recHtml || '<p class="hint" style="padding:10px 0">No recurring goal work was owed today.</p>'}</div>
        <p class="hint" style="margin-top:8px">A missed day cannot be made up tomorrow. It stays a miss on the tracker.</p></div>
      <div class="card"><p class="eyebrow">One-time · move it, never drop it</p>
        <div class="list" style="margin-top:6px">${onceHtml || '<p class="hint" style="padding:10px 0">No one-time work was booked for today.</p>'}</div></div>
      <div class="card"><label>What got in the way?
        <textarea id="note" placeholder="Optional. One line is enough.">${esc(locked ? locked.note : '')}</textarea></label>
        <div class="actions" style="margin-top:12px">
          <button class="btn pri" data-act="lock">${locked ? 'Update check-in' : 'Lock in the check-in'}</button>
          <button class="btn" data-act="copy">Copy for my AI</button>
        </div>
        <p class="hint" style="margin-top:8px">Locking in moves anything unfinished to the next open time.</p></div>
      <div class="card"><p class="eyebrow">Tomorrow · ${fmtDay(tomorrow)}</p>
        <div class="list" style="margin-top:6px">${planHtml || '<p class="hint" style="padding:10px 0">No goal work is booked for tomorrow.</p>'}</div></div>`;
  }

  function checkinText() {
    const t0 = today();
    const tomorrow = C.addDays(t0, 1);
    const recs = C.recDue(S, t0);
    const once = C.allTasks(S).filter(({ t }) => t.type === 'once');
    const line = (x) => '- ' + x;
    const note = ($('#note') && $('#note').value.trim()) || '';
    const out = [
      `Nightly check-in, ${fmtDay(t0)} (day ${Math.max(1, C.diffDays(S.start, t0) + 1)} of ${C.RUN_DAYS})`,
      '', 'My goals:',
      ...S.goals.map((gl) => line(`${gl.title} (by ${fmtDate(gl.due)})`)),
      '', 'Recurring work done today:',
      ...(recs.filter((x) => x.done).map((x) => line(x.t.title))),
      '', 'Recurring work missed today:',
      ...(recs.filter((x) => !x.done).map((x) => line(x.t.title))),
      '', 'One-time work still open:',
      ...once.filter(({ t }) => !t.done).map(({ t }) => line(`${t.title} (due ${fmtDate(t.due)})`)),
      '', `Tomorrow, ${fmtDay(tomorrow)}:`,
      ...C.dayItems(S, tomorrow).filter((i) => i.kind !== 'fixed').map((i) => line(`${C.fmtT(i.start)}–${C.fmtT(i.end)} ${i.name}`)),
    ];
    if (note) out.push('', 'What got in the way: ' + note);
    out.push('', 'Your job is to keep me accountable. Tell me where I am slipping, then look at tomorrow and tell me what you can do for me before I wake up.');
    return out.join('\n');
  }

  /* ---------- dialogs ---------- */

  function openDlg(html) {
    const d = $('#dlg');
    d.innerHTML = html;
    if (!d.open) d.showModal();
  }
  const closeDlg = () => $('#dlg').open && $('#dlg').close();

  const daysField = (sel) => `<div class="lab">Days<div class="days">${ALL.map((d) =>
    `<label><input type="checkbox" name="days" value="${d}"${sel.includes(d) ? ' checked' : ''} aria-label="${DN[d]}">${DN[d][0]}</label>`).join('')}</div></div>`;

  function fixedDlg(f, cat) {
    const v = f || { name: cat ? CATS[cat] : '', cat: cat || 'other', days: cat === 'date' ? [5] : ALL, start: 1080, end: 1200 };
    openDlg(`<form data-form="fixed">
      <h2 class="h">${f ? 'Edit block' : 'New weekly block'}</h2>
      <input type="hidden" name="id" value="${f ? f.id : ''}">
      <label>Name<input type="text" name="name" value="${esc(v.name)}" required maxlength="40" autocomplete="off"></label>
      <label>Kind<select name="cat">${Object.keys(CATS).map((k) => `<option value="${k}"${k === v.cat ? ' selected' : ''}>${CATS[k]}</option>`).join('')}</select></label>
      ${daysField(v.days)}
      <div class="two"><label>Starts<input type="time" name="start" value="${toHHMM(v.start)}" required></label>
        <label>Ends<input type="time" name="end" value="${toHHMM(v.end)}" required></label></div>
      <div class="actions"><button class="btn pri">Save</button>
        ${f ? `<button type="button" class="btn danger" data-act="delFixed" data-id="${f.id}">Delete</button>` : ''}
        <button type="button" class="btn ghost" data-act="close">Cancel</button></div></form>`);
  }

  function goalDlg(goal) {
    const used = S.goals.map((x) => x.quad);
    const guess = ['income', 'health', 'family', 'partner'].find((q) => !used.includes(q)) || 'income';
    const v = goal || { title: '', quad: guess, due: C.addDays(S.start, C.RUN_DAYS) };
    openDlg(`<form data-form="goal">
      <h2 class="h">${goal ? 'Edit goal' : 'New 90-day goal'}</h2>
      <input type="hidden" name="id" value="${goal ? goal.id : ''}">
      <label>The goal<textarea name="title" required maxlength="140" placeholder="Make $10,000 a month from my business">${esc(v.title)}</textarea>
        <span class="hint">Clear enough that a five-year-old gets it. Put a number in it.</span></label>
      <div class="two"><label>Area<select name="quad">${Object.keys(QUADS).map((k) => `<option value="${k}"${k === v.quad ? ' selected' : ''}>${QUADS[k]}</option>`).join('')}</select></label>
        <label>Deadline<input type="date" name="due" value="${v.due}" required></label></div>
      <div class="actions"><button class="btn pri">Save</button>
        ${goal ? `<button type="button" class="btn danger" data-act="delGoal" data-id="${goal.id}">Delete</button>` : ''}
        <button type="button" class="btn ghost" data-act="close">Cancel</button></div></form>`);
  }

  function taskDlg(goalId, t) {
    const goal = S.goals.find((x) => x.id === goalId);
    const v = t || { type: 'rec', title: '', days: ALL, mins: 30, due: goal.due };
    const seg = (val, label) => `<label><input type="radio" name="type" value="${val}"${v.type === val ? ' checked' : ''}${t ? ' disabled' : ''}>${label}</label>`;
    openDlg(`<form data-form="task" data-type="${v.type}">
      <h2 class="h">${t ? 'Edit step' : 'New step'}</h2>
      <input type="hidden" name="goal" value="${goalId}"><input type="hidden" name="id" value="${t ? t.id : ''}">
      <div class="seg">${seg('rec', 'Recurring')}${seg('once', 'One-time')}</div>
      <label>What is it?<input type="text" name="title" value="${esc(v.title)}" required maxlength="80" autocomplete="off"
        placeholder="Contact 20 leads"></label>
      <div class="only-rec">${daysField(v.days || ALL)}</div>
      <label class="only-once">Deadline, an exact date<input type="date" name="due" value="${v.due || goal.due}"></label>
      <label>How long does it take, in minutes?<input type="number" name="mins" value="${v.mins}" min="5" max="2400" step="5" required inputmode="numeric"></label>
      <div class="actions"><button class="btn pri">Save</button>
        ${t ? `<button type="button" class="btn danger" data-act="delTask" data-id="${t.id}">Delete</button>` : ''}
        <button type="button" class="btn ghost" data-act="close">Cancel</button></div></form>`);
  }

  function settingsDlg() {
    const install = native ? '' : installEvt
      ? '<button type="button" class="btn pri wide" data-act="install">Install 168 on this device</button>'
      : '<p class="hint">To install on iPhone: open this page in Safari, tap Share, then “Add to Home Screen”. On Android or desktop Chrome: browser menu, then “Install app”.</p>';
    openDlg(`<form data-form="settings">
      <h2 class="h">Settings</h2>
      ${install}
      <label>Day 1 of your 90 days<input type="date" name="start" value="${S.start}" required></label>
      <button class="btn">Save start date</button>
      <button type="button" class="btn wide" data-act="ics">Export to Google or Apple Calendar (.ics)</button>
      <div class="two"><button type="button" class="btn" data-act="backup">Back up</button>
        <label class="btn" style="display:grid;place-items:center;color:var(--fg);font-size:15px">Restore<input type="file" id="restore" accept="application/json,.json" hidden></label></div>
      <p class="hint">Your plan lives only in this browser. Back it up before clearing site data or switching phones.</p>
      <div class="actions"><button type="button" class="btn danger" data-act="reset">Erase everything</button>
        <button type="button" class="btn ghost" data-act="close" style="margin-left:auto">Close</button></div></form>`);
  }

  function download(name, text, type) {
    if (native) return native.postMessage({ kind: 'file', name, text });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  async function copyText(text) {
    if (native) return native.postMessage({ kind: 'copy', text });
    try {
      await navigator.clipboard.writeText(text);
    } catch (e) {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
  }

  /* ---------- actions ---------- */

  const actions = {
    tab(el) {
      ui.tab = el.dataset.tab;
      if (ui.tab === 'day') ui.jump = true;
      render(true);
    },
    shift(el) {
      ui.date = C.addDays(ui.date, Number(el.dataset.n));
      render();
    },
    goto(el) {
      ui.date = el.dataset.date;
      ui.tab = 'day';
      ui.jump = true;
      render(true);
    },
    fill() {
      commit(runFill());
    },
    togRec(el) {
      const date = el.dataset.date;
      if (date > today()) return toast('That day has not happened yet.');
      C.setLogged(S, date, el.dataset.id, !C.isLogged(S, date, el.dataset.id));
      commit();
    },
    togOnce(el) {
      const { t } = findTask(el.dataset.id);
      t.done = !t.done;
      if (t.done) t.slots = (t.slots || []).filter((s) => s.date <= today());
      commit(t.done ? '' : 'Reopened. Give it a new time.');
    },
    move(el) {
      const { t } = findTask(el.dataset.id);
      const r = C.placeOnce(S, t, C.addDays(today(), 1), 0);
      const first = t.slots[0];
      commit(first ? `Moved to ${fmtDay(first.date)} at ${C.fmtT(first.start)}${r.late ? ', which is past its deadline' : ''}.` : 'No open time found. Free up the week first.');
    },
    lock() {
      const t0 = today();
      const open = [...onceToday(), ...C.unplanned(S, t0)].map((x) => x.t).filter((t) => !t.done && !stillAhead(t));
      const moved = [...new Set(open)];
      for (const t of moved) C.placeOnce(S, t, C.addDays(t0, 1), 0);
      const recs = C.recDue(S, t0);
      S.checkins[t0] = { note: $('#note').value.trim(), done: recs.filter((x) => x.done).length, total: recs.length };
      commit(moved.length ? `Checked in. ${plural(moved.length, 'task')} moved, nothing dropped.` : 'Checked in.');
    },
    async copy() {
      await copyText(checkinText());
      toast('Copied. Paste it to your AI assistant.');
    },
    addFixed(el) {
      fixedDlg(null, el.dataset.cat);
    },
    editFixed(el) {
      fixedDlg(S.fixed.find((f) => f.id === el.dataset.id));
    },
    delFixed(el) {
      S.fixed = S.fixed.filter((f) => f.id !== el.dataset.id);
      closeDlg();
      commit(replanAll());
    },
    addGoal() {
      if (S.goals.length < MAX_GOALS) goalDlg();
    },
    editGoal(el) {
      goalDlg(S.goals.find((x) => x.id === el.dataset.id));
    },
    delGoal(el) {
      if (!confirm('Delete this goal and every step in it?')) return;
      S.goals = S.goals.filter((x) => x.id !== el.dataset.id);
      closeDlg();
      commit();
    },
    addTask(el) {
      taskDlg(el.dataset.goal);
    },
    editTask(el) {
      const x = findTask(el.dataset.id);
      taskDlg(x.goal.id, x.t);
    },
    delTask(el) {
      const x = findTask(el.dataset.id);
      x.goal.tasks = x.goal.tasks.filter((t) => t.id !== el.dataset.id);
      closeDlg();
      commit();
    },
    settings: settingsDlg,
    close: closeDlg,
    ics() {
      const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
      download('168-plan.ics', C.ics(S, today(), stamp), 'text/calendar');
    },
    backup() {
      download('168-backup-' + today() + '.json', JSON.stringify(S, null, 2), 'application/json');
    },
    reset() {
      if (!confirm('Erase every block, goal and log on this device? This cannot be undone.')) return;
      S = C.blank(today());
      closeDlg();
      commit('Erased. Clean slate.');
    },
    async install() {
      if (!installEvt) return;
      installEvt.prompt();
      await installEvt.userChoice;
      installEvt = null;
      closeDlg();
    },
  };

  const forms = {
    onboard(fd) {
      const wrap = (m) => ((m % C.DAY) + C.DAY) % C.DAY;
      const mk = (name, cat, days, start, end) => ({ id: C.uid(), name, cat, days, start: wrap(start), end: wrap(end) });
      const wake = toMin(fd.get('wake'));
      const bed = toMin(fd.get('bed'));
      const out = [mk('Sleep', 'sleep', ALL, bed, wake)];
      if (fd.get('work')) {
        const ws = toMin(fd.get('ws'));
        const we = toMin(fd.get('we'));
        const com = Number(fd.get('com')) || 0;
        out.push(mk('Work', 'work', WEEKDAYS, ws, we));
        if (com) out.push(mk('Commute in', 'commute', WEEKDAYS, ws - com, ws), mk('Commute home', 'commute', WEEKDAYS, we, we + com));
      }
      const gymMin = Number(fd.get('gymMin')) || 0;
      if (gymMin) out.push(mk('Workout', 'workout', ALL, toMin(fd.get('gym')), toMin(fd.get('gym')) + gymMin));
      if (fd.get('meals')) {
        out.push(mk('Breakfast', 'meals', ALL, wake + 30, wake + 60), mk('Lunch', 'meals', ALL, 750, 780), mk('Dinner', 'meals', ALL, 1170, 1200));
      }
      S.fixed = out;
      commit(replanAll() || 'Week mapped. Now set your goals.');
    },
    fixed(fd) {
      const days = fd.getAll('days').map(Number);
      const start = toMin(fd.get('start'));
      const end = toMin(fd.get('end'));
      if (!days.length) return toast('Pick at least one day.');
      if (start === end) return toast('Start and end cannot be the same time.');
      const v = { name: fd.get('name').trim(), cat: fd.get('cat'), days, start, end };
      const f = S.fixed.find((x) => x.id === fd.get('id'));
      if (f) Object.assign(f, v);
      else S.fixed.push({ id: C.uid(), ...v });
      closeDlg();
      commit(replanAll());
    },
    goal(fd) {
      const v = { title: fd.get('title').trim(), quad: fd.get('quad'), due: fd.get('due') };
      if (!v.title) return toast('Write the goal down.');
      const goal = S.goals.find((x) => x.id === fd.get('id'));
      if (goal) Object.assign(goal, v);
      else if (S.goals.length < MAX_GOALS) S.goals.push({ id: C.uid(), tasks: [], ...v });
      closeDlg();
      commit(goal ? '' : 'Goal set. Now plan every step of it.');
    },
    task(fd, form) {
      const goal = S.goals.find((x) => x.id === fd.get('goal'));
      const existing = goal.tasks.find((t) => t.id === fd.get('id'));
      const type = existing ? existing.type : form.dataset.type;
      const title = fd.get('title').trim();
      const mins = Math.max(5, Number(fd.get('mins')) || 0);
      if (!title) return toast('Give the step a name.');
      if (type === 'rec') {
        const days = fd.getAll('days').map(Number);
        if (!days.length) return toast('Pick at least one day.');
        if (existing) {
          const moved = existing.mins !== mins || !same(existing.days, days);
          Object.assign(existing, { title, days, mins });
          if (moved) existing.at = {};
        } else goal.tasks.push({ id: C.uid(), type, title, days, mins, at: {}, created: today() });
      } else {
        const due = fd.get('due') || goal.due;
        if (existing) {
          const moved = existing.mins !== mins || existing.due !== due;
          Object.assign(existing, { title, due, mins });
          if (moved && !existing.done) existing.slots = [];
        } else goal.tasks.push({ id: C.uid(), type, title, due, mins, done: false, slots: [] });
      }
      closeDlg();
      commit();
    },
    settings(fd) {
      S.start = fd.get('start');
      closeDlg();
      commit('Day 1 is now ' + fmtDate(S.start) + '.');
    },
  };

  /* ---------- render ---------- */

  const views = { day: viewDay, week: viewWeek, goals: viewGoals, track: viewTrack, checkin: viewCheckin };

  function render(top) {
    const y = window.scrollY;
    const t0 = today();
    const dayN = C.diffDays(S.start, t0) + 1;
    $('#count').innerHTML = dayN < 1 ? `Starts ${fmtDate(S.start)}`
      : dayN > C.RUN_DAYS ? '<b>90 days done</b><br>set the next three'
        : `Day <b>${dayN}</b> of ${C.RUN_DAYS}`;
    const pips = { goals: needsFill() > 0, checkin: !S.checkins[t0] && hasTasks() && nowMin() >= 1080 };
    $('#tabs').innerHTML = TABS.map(([id, label]) =>
      `<button class="tab" data-act="tab" data-tab="${id}"${ui.tab === id ? ' aria-current="page"' : ''}>${label}${pips[id] ? '<span class="pip" aria-label="needs attention"></span>' : ''}</button>`).join('');
    $('#view').innerHTML = views[ui.tab]();
    if (ui.tab === 'day' && ui.jump) {
      ui.jump = false;
      const items = C.dayItems(S, ui.date);
      const first = items.find((i) => i.start > 0);
      const target = ui.date === t0 ? nowMin() : (first ? first.start : 0);
      const tlTop = $('.tl').getBoundingClientRect().top + window.scrollY;
      window.scrollTo(0, items.length ? Math.max(0, tlTop + target - 220) : 0);
    } else window.scrollTo(0, top ? 0 : y);
  }

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el || !actions[el.dataset.act]) return;
    e.preventDefault();
    actions[el.dataset.act](el);
  });
  document.addEventListener('submit', (e) => {
    const form = e.target;
    if (!forms[form.dataset.form]) return;
    e.preventDefault();
    forms[form.dataset.form](new FormData(form), form);
  });
  document.addEventListener('change', (e) => {
    if (e.target.name === 'type') e.target.form.dataset.type = e.target.value;
    if (e.target.id === 'restore' && e.target.files[0]) {
      e.target.files[0].text().then((txt) => {
        const s = JSON.parse(txt);
        if (!s || s.v !== 1 || !Array.isArray(s.goals) || !Array.isArray(s.fixed)) throw new Error('bad file');
        S = s;
        closeDlg();
        commit('Plan restored.');
      }).catch(() => toast('That file is not a 168 backup.'));
    }
  });
  $('#dlg').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closeDlg();
  });
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installEvt = e;
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || $('#dlg').open || ui.tab !== 'day') return;
    render();
  });
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');

  render(true);
})();
