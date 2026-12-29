/**
 * Seeds the database with FAKE demo data (fictional staff, attendance and
 * achievements for the current month). Intended for demos and screenshots.
 *
 *   npm run seed
 *
 * Existing records for the same dates/staff are overwritten.
 */
const { dbOps } = require('../db.js');

const STAFF = ['Ahmad Khaled', 'Sara Youssef', 'Layla Hassan', 'Omar Samir', 'Rana Fadi'];

const ITEMS = [
  'Prepared weekly project status report',
  'Reviewed quality assurance checklists',
  'Updated the inventory sheet',
  'Ran a team onboarding session',
  'Responded to client support tickets',
  'Calibrated hardware demo unit',
  'Documented operational procedures',
  'Organized the monthly team review'
];
const TASKS = ['Audit inventory log', 'Fix projector in Meeting Room 4', 'Order new supplies', 'Update SOP checklist', 'Update attendance sheet'];
const STATUSES = ['completed', 'completed', 'in_progress', 'pending'];

// Deterministic pseudo-random generator so the demo looks the same every run
let seed = 42;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const pad = (n) => String(n).padStart(2, '0');

const now = new Date();
const y = now.getFullYear();
const m = now.getMonth() + 1;
const offDays = dbOps.getOffDays();

dbOps.setStaffNames(STAFF);

let days = 0;
for (let d = 1; d <= now.getDate(); d++) {
  const date = `${y}-${pad(m)}-${pad(d)}`;
  if (offDays.includes(new Date(y, m - 1, d).getDay())) continue;
  days++;

  STAFF.forEach((name) => {
    if (rand() < 0.08) {
      dbOps.saveAttendance(date, name, '', '', 'Annual leave', 'leave');
      return;
    }
    const inMin = 7 * 60 + 45 + Math.floor(rand() * 40);
    const outMin = 14 * 60 + Math.floor(rand() * 90);
    const timeIn = `${pad(Math.floor(inMin / 60))}:${pad(inMin % 60)}`;
    const timeOut = `${pad(Math.floor(outMin / 60))}:${pad(outMin % 60)}`;
    dbOps.saveAttendance(date, name, timeIn, timeOut, '', inMin > 8 * 60 + 15 ? 'late' : 'present');

    const items = [pick(ITEMS), pick(ITEMS)].filter((v, i, a) => a.indexOf(v) === i)
      .map((text) => ({ text, hours: pick([1, 1.5, 2, 2.5, 3]) }));
    const tasks = [pick(TASKS), pick(TASKS)].filter((v, i, a) => a.indexOf(v) === i)
      .map((title) => ({ title, hours: pick([0.5, 1, 1.5]), status: pick(STATUSES), notes: '' }));
    dbOps.saveAchievement(date, name, {
      summary: items.map((it) => `• ${it.text} (${it.hours} h)`).join('\n'),
      summary_items: items,
      tasks,
      challenges: rand() < 0.25 ? 'Waiting for replacement equipment delivery' : '',
      rating_or_progress: pick([80, 90, 100, 100]),
      hours: items.reduce((s, it) => s + it.hours, 0)
    });
  });
}

console.log(`Seeded ${STAFF.length} demo staff across ${days} working day(s) of ${y}-${pad(m)}.`);
