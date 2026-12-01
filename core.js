/* 168 — planning logic. No DOM in here so it can be tested with node. */
(function (g) {
  'use strict';

  const DAY = 1440;
  const STEP = 15;
  const SLOTS = DAY / STEP;
  const WIN = [360, 1380]; // goal work is only ever placed between 6:00a and 11:00p
  const HORIZON = 180;
  const MIN_CHUNK = 30;
  const GOOD_CHUNK = 60;
  const RUN_DAYS = 90;

  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const parse = (s) => {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d);
  };
  const addDays = (s, n) => {
    const d = parse(s);
    d.setDate(d.getDate() + n);
    return iso(d);
  };
  const dow = (s) => parse(s).getDay();
  const diffDays = (a, b) => Math.round((parse(b) - parse(a)) / 864e5);
  const uid = () => Math.random().toString(36).slice(2, 10);

  function fmtT(m) {
    m = ((m % DAY) + DAY) % DAY;
    const h = Math.floor(m / 60);
    const mm = m % 60;
    return (h % 12 || 12) + (mm ? ':' + pad(mm) : '') + (h < 12 ? 'a' : 'p');
  }
  function fmtDur(m) {
    const h = Math.floor(m / 60);
    const mm = Math.round(m % 60);
    if (!h) return mm + 'm';
    return h + 'h' + (mm ? ' ' + mm + 'm' : '');
  }

  function blank(today) {
    return { v: 1, start: today, fixed: [], goals: [], log: {}, checkins: {} };
  }

  const isLogged = (state, date, id) => !!(state.log[date] && state.log[date][id]);
  function setLogged(state, date, id, on) {
    if (on) (state.log[date] = state.log[date] || {})[id] = 1;
    else if (state.log[date]) {
      delete state.log[date][id];
      if (!Object.keys(state.log[date]).length) delete state.log[date];
    }
  }

  const recActive = (t, goal, date) => date >= t.created && date <= goal.due;

  /* A recurring block that ends at or before its start runs past midnight. */
  function fixedSpans(f, d) {
    const prev = (d + 6) % 7;
    const wrap = f.end <= f.start;
    const out = [];
    if (f.days.includes(d)) out.push([f.start, wrap ? DAY : f.end]);
    if (wrap && f.end > 0 && f.days.includes(prev)) out.push([0, f.end]);
    return out;
  }

  /* Everything on the calendar for one date, sorted by start. */
  function dayItems(state, date) {
    const d = dow(date);
    const out = [];
    for (const f of state.fixed) {
      for (const [start, end] of fixedSpans(f, d)) {
        out.push({ kind: 'fixed', id: f.id, name: f.name, cat: f.cat, start, end });
      }
    }
    state.goals.forEach((goal, gi) => {
      for (const t of goal.tasks) {
        if (t.type === 'rec') {
          if (!recActive(t, goal, date) || !t.days.includes(d)) continue;
          const at = t.at ? t.at[d] : null;
          if (at == null) continue;
          out.push({
            kind: 'rec', id: t.id, goalId: goal.id, gi, name: t.title,
            start: at, end: Math.min(DAY, at + t.mins), done: isLogged(state, date, t.id),
          });
        } else {
          for (const s of t.slots || []) {
            if (s.date !== date) continue;
            out.push({
              kind: 'once', id: t.id, goalId: goal.id, gi, name: t.title,
              start: s.start, end: Math.min(DAY, s.start + s.mins), done: !!t.done, due: t.due,
            });
          }
        }
      }
    });
    return out.sort((a, b) => a.start - b.start || a.end - b.end);
  }

  function mark(occ, start, end) {
    const to = Math.min(SLOTS, Math.ceil(end / STEP));
    for (let i = Math.floor(start / STEP); i < to; i++) occ[i] = 1;
  }

  function busy(state, date) {
    const occ = new Uint8Array(SLOTS);
    for (const it of dayItems(state, date)) mark(occ, it.start, it.end);
    return occ;
  }

  /* Open stretches between lo and hi (minutes). This is the white space. */
  function freeRuns(occ, lo, hi) {
    const out = [];
    const a = Math.ceil(lo / STEP);
    const b = Math.floor(hi / STEP);
    let run = -1;
    for (let i = a; i <= b; i++) {
      const open = i < b && !occ[i];
      if (open && run < 0) run = i;
      if (!open && run >= 0) {
        out.push({ start: run * STEP, mins: (i - run) * STEP });
        run = -1;
      }
    }
    return out;
  }

  /* Weekly template for one weekday: recurring blocks plus placed recurring goal tasks. */
  function templateBusy(state, d, skipId) {
    const occ = new Uint8Array(SLOTS);
    for (const f of state.fixed) for (const [s, e] of fixedSpans(f, d)) mark(occ, s, e);
    for (const goal of state.goals) {
      for (const t of goal.tasks) {
        if (t.type !== 'rec' || t.id === skipId || !t.days.includes(d)) continue;
        const at = t.at ? t.at[d] : null;
        if (at != null) mark(occ, at, at + t.mins);
      }
    }
    return occ;
  }

  function fits(occ, start, mins) {
    if (start < WIN[0] || start + mins > WIN[1]) return false;
    const to = Math.ceil((start + mins) / STEP);
    for (let i = Math.floor(start / STEP); i < to; i++) if (occ[i]) return false;
    return true;
  }

  /* Same time every day when the week allows it, otherwise the earliest opening per day. */
  function placeRec(state, t) {
    t.at = t.at || {};
    const need = t.days.filter((d) => t.at[d] == null);
    if (!need.length) return { placed: 0, missing: 0 };
    const occ = {};
    for (const d of need) occ[d] = templateBusy(state, d, t.id);
    let placed = 0;
    for (let s = WIN[0]; s + t.mins <= WIN[1]; s += STEP) {
      if (need.every((d) => fits(occ[d], s, t.mins))) {
        for (const d of need) t.at[d] = s;
        return { placed: need.length, missing: 0 };
      }
    }
    for (const d of need) {
      for (let s = WIN[0]; s + t.mins <= WIN[1]; s += STEP) {
        if (fits(occ[d], s, t.mins)) {
          t.at[d] = s;
          placed++;
          break;
        }
      }
    }
    return { placed, missing: need.length - placed };
  }

  function bookOnce(state, t, fromDate, fromMin, chunk) {
    t.slots = [];
    let left = t.mins;
    for (let i = 0; i < HORIZON && left > 0; i++) {
      const date = addDays(fromDate, i);
      const lo = i === 0 ? Math.max(WIN[0], Math.ceil((fromMin || 0) / STEP) * STEP) : WIN[0];
      for (const run of freeRuns(busy(state, date), lo, WIN[1])) {
        if (left <= 0) break;
        if (run.mins < Math.min(left, chunk)) continue;
        const take = Math.min(left, run.mins);
        t.slots.push({ date, start: run.start, mins: take });
        left -= take;
      }
    }
    const last = t.slots[t.slots.length - 1];
    return { ok: left <= 0, late: !!(last && t.due && last.date > t.due) };
  }

  /* Books real time for a one-time task. Hour-long sittings first; half-hour crumbs only if that is what it takes to beat the deadline. */
  function placeOnce(state, t, fromDate, fromMin) {
    const r = bookOnce(state, t, fromDate, fromMin, GOOD_CHUNK);
    return r.ok && !r.late ? r : bookOnce(state, t, fromDate, fromMin, MIN_CHUNK);
  }

  const allTasks = (state) => state.goals.flatMap((goal, gi) => goal.tasks.map((t) => ({ t, goal, gi })));

  /* One-time tasks that are not finished and have no time left on the calendar. */
  function unplanned(state, today) {
    return allTasks(state).filter(({ t }) =>
      t.type === 'once' && !t.done && !(t.slots || []).some((s) => s.date >= today));
  }
  function unplacedRec(state) {
    return allTasks(state).filter(({ t }) =>
      t.type === 'rec' && t.days.some((d) => !t.at || t.at[d] == null));
  }

  /* Fill the white space: recurring goal work first, then one-time work by deadline. */
  function fill(state, today, nowMin) {
    const res = { rec: 0, once: 0, noRoom: [], late: [] };
    for (const { t } of allTasks(state)) {
      if (t.type !== 'rec') continue;
      const r = placeRec(state, t);
      res.rec += r.placed;
      if (r.missing) res.noRoom.push(t.title);
    }
    const todo = allTasks(state).map((x) => x.t).filter((t) => t.type === 'once' && !t.done);
    for (const t of todo) t.slots = [];
    todo.sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'));
    for (const t of todo) {
      const r = placeOnce(state, t, today, nowMin);
      if (!r.ok) res.noRoom.push(t.title);
      else res.once++;
      if (r.late) res.late.push(t.title);
    }
    return res;
  }

  /* Recurring goal tasks owed on a date, placed on the calendar or not. */
  function recDue(state, date) {
    const d = dow(date);
    return allTasks(state)
      .filter(({ t, goal }) => t.type === 'rec' && recActive(t, goal, date) && t.days.includes(d))
      .map(({ t, goal, gi }) => ({ t, goal, gi, at: t.at ? t.at[d] : null, done: isLogged(state, date, t.id) }));
  }

  /* "Most of the time" turned into a number. Today only counts once it is done. */
  function consistency(state, t, goal, today) {
    let sched = 0;
    let done = 0;
    const end = today < goal.due ? today : goal.due;
    for (let date = t.created; date <= end; date = addDays(date, 1)) {
      if (!t.days.includes(dow(date))) continue;
      const ok = isLogged(state, date, t.id);
      if (date === today && !ok) continue;
      sched++;
      if (ok) done++;
    }
    const pct = sched ? done / sched : null;
    const total = Math.round((t.days.length * RUN_DAYS) / 7);
    return { sched, done, pct, total, daysOff: pct == null ? null : Math.round((1 - pct) * total) };
  }

  /* Where the 168 hours go, measured from the weekly template. */
  function audit(state) {
    const cats = {};
    let goals = 0;
    let white = 0;
    for (let d = 0; d < 7; d++) {
      const grid = new Array(SLOTS).fill(null);
      const paint = (s, e, key) => {
        const to = Math.min(SLOTS, Math.ceil(e / STEP));
        for (let i = Math.floor(s / STEP); i < to; i++) if (!grid[i]) grid[i] = key;
      };
      for (const f of state.fixed) for (const [s, e] of fixedSpans(f, d)) paint(s, e, f.cat);
      for (const { t } of allTasks(state)) {
        if (t.type !== 'rec' || !t.days.includes(d)) continue;
        const at = t.at ? t.at[d] : null;
        if (at != null) paint(at, at + t.mins, '*goal');
      }
      for (const key of grid) {
        if (!key) white += STEP;
        else if (key === '*goal') goals += STEP;
        else cats[key] = (cats[key] || 0) + STEP;
      }
    }
    return { cats, goals, white };
  }

  function ics(state, today, stamp) {
    const BY = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
    const text = (s) => String(s).replace(/([\\;,])/g, '\\$1').replace(/\n/g, '\\n');
    const dt = (date, min) => {
      const d = addDays(date, Math.floor(min / DAY));
      const m = min % DAY;
      return d.replace(/-/g, '') + 'T' + pad(Math.floor(m / 60)) + pad(m % 60) + '00';
    };
    const firstOn = (from, days) => {
      for (let i = 0; i < 7; i++) if (days.includes(dow(addDays(from, i)))) return addDays(from, i);
      return from;
    };
    const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//168//Battle Plan//EN', 'CALSCALE:GREGORIAN'];
    const ev = (id, name, date, start, mins, rule) => {
      L.push('BEGIN:VEVENT', 'UID:' + id + '@168', 'DTSTAMP:' + stamp,
        'DTSTART:' + dt(date, start), 'DTEND:' + dt(date, start + mins), 'SUMMARY:' + text(name));
      if (rule) L.push('RRULE:' + rule);
      L.push('END:VEVENT');
    };
    const weekly = (days, until) => 'FREQ=WEEKLY;BYDAY=' + days.map((d) => BY[d]).join(',') +
      (until ? ';UNTIL=' + until.replace(/-/g, '') + 'T235959' : '');
    for (const f of state.fixed) {
      if (!f.days.length) continue;
      const mins = f.end > f.start ? f.end - f.start : DAY - f.start + f.end;
      ev('f' + f.id, f.name, firstOn(today, f.days), f.start, mins, weekly(f.days));
    }
    for (const { t, goal } of allTasks(state)) {
      if (t.type === 'rec') {
        const byTime = {};
        for (const d of t.days) {
          const at = t.at ? t.at[d] : null;
          if (at != null) (byTime[at] = byTime[at] || []).push(d);
        }
        for (const at of Object.keys(byTime)) {
          ev('r' + t.id + at, t.title, firstOn(today, byTime[at]), Number(at), t.mins, weekly(byTime[at], goal.due));
        }
      } else if (!t.done) {
        (t.slots || []).forEach((s, i) => {
          if (s.date >= today) ev('o' + t.id + i, t.title, s.date, s.start, s.mins);
        });
      }
    }
    L.push('END:VCALENDAR');
    return L.join('\r\n') + '\r\n';
  }

  g.Core = {
    DAY, STEP, WIN, RUN_DAYS,
    pad, iso, parse, addDays, dow, diffDays, uid, fmtT, fmtDur,
    blank, isLogged, setLogged, dayItems, busy, freeRuns, placeRec, placeOnce,
    allTasks, unplanned, unplacedRec, fill, recDue, consistency, audit, ics,
  };
})(typeof window !== 'undefined' ? window : globalThis);
