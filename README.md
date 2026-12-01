# 168

A week has 168 hours. This is a small installable web app for planning all of them against three 90-day goals.

**Open it:** https://assiamahs.github.io/168/

## How it works

1. **Week** – block out what happens every week no matter what (sleep, work, commute, training, meals, family). What is left is white space.
2. **Goals** – three goals max, 90 days out. Each one gets one-time steps with exact deadlines and recurring steps with a cadence.
3. **Fill white space** – recurring goal work is given a standing time, then one-time work is booked into real openings before its deadline.
4. **Today** – the hour-by-hour plan. Tap a goal block when it is done.
5. **Tracker** – how consistent you actually are with each recurring step, and how many days off that pace adds up to over 90 days.
6. **Check-in** – every night: what got done, what did not. Unfinished one-time work is moved to the next opening, never dropped. Recurring misses stay misses.

## Install

- **iPhone / iPad:** open the link in Safari, Share, *Add to Home Screen*.
- **Android / desktop Chrome:** browser menu, *Install app*.

Works offline once installed. The plan is stored only in the browser on that device; use Settings to back it up, restore it, or export it to Google or Apple Calendar as an `.ics` file.

## Development

No build step and no dependencies. `index.html`, `app.js` (screens), `core.js` (planning logic), `sw.js` (offline cache).

```
node test.js
```
