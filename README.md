# Daily Checklist Hub

A small, offline-friendly daily checklist that runs entirely in the browser. Open `index.html`; there is no build step.

## Features

- **Today tab**: a recurring checklist grouped by category. Tick tasks off, double-click to edit, and watch the day's progress bar.
- **History tab**: every day's checklist (what was done, what was missed, and when) plus an activity log (added / completed / unchecked / edited / deleted) is saved automatically. History shows one day at a time: use Prev/Next to jump between recorded days, or pick any date.
- **Summary PDFs (optional)**: from the History tab, download a **daily**, **weekly** (Mon–Sun) or **monthly** report for the period around the day you're viewing. It includes completion stats, a per-category breakdown, a day-by-day chart, your most consistent and most-missed tasks, and optional per-day task details and activity logs.
- Dark mode, which is remembered between visits.

## How data is stored

All data is kept in your browser's `localStorage` under `dailyChecklistData`. Nothing is sent anywhere. At midnight (or the next time you open the app), the previous day is finalised in history and today's checkmarks reset. Data from the earlier version of the app is migrated automatically.

## Files

- `index.html`, `styles.css`, `app.js`: the app
- `vendor/jspdf.umd.min.js`: [jsPDF](https://github.com/parallax/jsPDF) 2.5.2 (MIT), bundled locally so PDF export works offline
