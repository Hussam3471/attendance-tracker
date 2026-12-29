try { process.loadEnvFile(); } catch (_) { /* optional .env */ }
const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');

// Database location (override with DB_PATH). The folder is created on first run.
const dbPath = path.resolve(process.env.DB_PATH || path.join(__dirname, 'data', 'app.db'));
fs.mkdirSync(path.dirname(dbPath), { recursive: true });
const db = new DatabaseSync(dbPath);

// Enable WAL mode for high performance & reliability
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
`);

// Initialize Database Schema
db.exec(`
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS attendance (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL,
    staff_name TEXT NOT NULL,
    time_in TEXT DEFAULT '',
    time_out TEXT DEFAULT '',
    total_minutes INTEGER DEFAULT 0,
    status TEXT DEFAULT 'present',
    notes TEXT DEFAULT '',
    updated_at TEXT DEFAULT (datetime('now', 'localtime')),
    UNIQUE(date, staff_name)
  );

  CREATE INDEX IF NOT EXISTS idx_att_date ON attendance(date);
  CREATE INDEX IF NOT EXISTS idx_att_staff ON attendance(staff_name);

  CREATE TABLE IF NOT EXISTS achievements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL,
    staff_name TEXT NOT NULL,
    summary TEXT DEFAULT '',
    challenges TEXT DEFAULT '',
    tasks TEXT DEFAULT '[]',
    rating_or_progress INTEGER DEFAULT 100,
    hours REAL DEFAULT 0,
    summary_items TEXT DEFAULT '[]',
    created_at TEXT DEFAULT (datetime('now', 'localtime')),
    updated_at TEXT DEFAULT (datetime('now', 'localtime')),
    UNIQUE(date, staff_name)
  );

  CREATE INDEX IF NOT EXISTS idx_ach_date ON achievements(date);
  CREATE INDEX IF NOT EXISTS idx_ach_staff ON achievements(staff_name);
`);

// Migration for existing tables: add hours and summary_items columns if not present
try {
  db.exec(`ALTER TABLE achievements ADD COLUMN hours REAL DEFAULT 0;`);
} catch (_) {}
try {
  db.exec(`ALTER TABLE achievements ADD COLUMN summary_items TEXT DEFAULT '[]';`);
} catch (_) {}

// Password hashing (scrypt with per-password salt). Legacy plain-text values
// are still accepted and transparently upgraded on the next successful login.
const DEFAULT_ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '1234';

function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(pw), salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

function verifyPassword(pw, stored) {
  if (!stored) return false;
  if (!stored.startsWith('scrypt$')) return String(pw) === stored;
  const [, salt, hash] = stored.split('$');
  const candidate = crypto.scryptSync(String(pw), salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
}

// Default Settings initialization
function initSettings() {
  const getSetting = db.prepare('SELECT value FROM settings WHERE key = ?');

  if (!getSetting.get('admin_password')) {
    db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run('admin_password', hashPassword(DEFAULT_ADMIN_PASSWORD));
  }

  if (!getSetting.get('staff_names')) {
    db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run('staff_names', JSON.stringify([]));
  }

  if (!getSetting.get('off_days')) {
    // 5 = الجمعة, 6 = السبت (JavaScript Date.getDay(): 0=الأحد, 1=الاثنين, 2=الثلاثاء, 3=الأربعاء, 4=الخميس, 5=الجمعة, 6=السبت)
    db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run('off_days', JSON.stringify([5, 6]));
  }
}
initSettings();

// Helper: Calculate duration between time_in and time_out (HH:MM)
function calcMinutes(inTime, outTime) {
  if (!inTime || !outTime) return 0;
  const [inH, inM] = inTime.split(':').map(Number);
  const [outH, outM] = outTime.split(':').map(Number);
  if (isNaN(inH) || isNaN(inM) || isNaN(outH) || isNaN(outM)) return 0;
  const inTotal = inH * 60 + inM;
  const outTotal = outH * 60 + outM;
  if (outTotal >= inTotal) {
    return outTotal - inTotal;
  }
  return 0; // Or (24 * 60 - inTotal + outTotal) if overnight shifts
}

function formatMinutes(mins) {
  if (!mins || mins <= 0) return '0 د';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h > 0 && m > 0) return `${h} س و ${m} د`;
  if (h > 0) return `${h} س`;
  return `${m} د`;
}

const dbOps = {
  // --- Settings ---
  getSetting(key) {
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
    return row ? row.value : null;
  },

  setSetting(key, value) {
    const stmt = db.prepare(`
      INSERT INTO settings (key, value) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `);
    stmt.run(key, typeof value === 'string' ? value : JSON.stringify(value));
  },

  getStaffNames() {
    const raw = this.getSetting('staff_names');
    try {
      return raw ? JSON.parse(raw) : [];
    } catch (_) {
      return [];
    }
  },

  setStaffNames(names) {
    const cleaned = (names || []).map(n => String(n).trim()).filter(Boolean);
    this.setSetting('staff_names', cleaned);
    return cleaned;
  },

  getOffDays() {
    const raw = this.getSetting('off_days');
    try {
      return raw ? JSON.parse(raw) : [5, 6];
    } catch (_) {
      return [5, 6];
    }
  },

  setOffDays(offDays) {
    const cleaned = (offDays || []).map(Number).filter(n => !isNaN(n) && n >= 0 && n <= 6);
    this.setSetting('off_days', cleaned);
    return cleaned;
  },

  checkAdminPassword(pw) {
    const stored = this.getSetting('admin_password');
    const ok = verifyPassword(pw ?? '', stored);
    if (ok && !stored.startsWith('scrypt$')) this.setAdminPassword(pw);
    return ok;
  },

  setAdminPassword(newPw) {
    this.setSetting('admin_password', hashPassword(String(newPw).trim()));
  },

  isDefaultPassword() {
    return verifyPassword('1234', this.getSetting('admin_password'));
  },

  // --- Attendance ---
  getAttendanceForDate(date) {
    const rows = db.prepare('SELECT * FROM attendance WHERE date = ?').all(date);
    const map = {};
    rows.forEach(r => {
      map[r.staff_name] = r;
    });
    return map;
  },

  getAttendanceForMonth(yearMonth) {
    // yearMonth like '2026-10'
    const rows = db.prepare(`
      SELECT * FROM attendance 
      WHERE date LIKE ? 
      ORDER BY date ASC, staff_name ASC
    `).all(`${yearMonth}%`);

    // Organize as { [date]: { [staff_name]: row } }
    const byDate = {};
    rows.forEach(r => {
      if (!byDate[r.date]) byDate[r.date] = {};
      byDate[r.date][r.staff_name] = r;
    });
    return byDate;
  },

  getAllAttendanceMap() {
    const rows = db.prepare(`
      SELECT * FROM attendance
      ORDER BY date ASC, staff_name ASC
    `).all();

    const byDate = {};
    rows.forEach(r => {
      if (!byDate[r.date]) byDate[r.date] = {};
      byDate[r.date][r.staff_name] = r;
    });
    return byDate;
  },

  saveAttendance(date, staffName, timeIn, timeOut, notes = '', status = 'present') {
    const mins = calcMinutes(timeIn, timeOut);
    const stmt = db.prepare(`
      INSERT INTO attendance (date, staff_name, time_in, time_out, total_minutes, notes, status, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now', 'localtime'))
      ON CONFLICT(date, staff_name) DO UPDATE SET
        time_in = excluded.time_in,
        time_out = excluded.time_out,
        total_minutes = excluded.total_minutes,
        notes = excluded.notes,
        status = excluded.status,
        updated_at = datetime('now', 'localtime')
    `);
    stmt.run(date, staffName, timeIn || '', timeOut || '', mins, notes || '', status || 'present');

    return db.prepare('SELECT * FROM attendance WHERE date = ? AND staff_name = ?').get(date, staffName);
  },

  saveDailyAttendanceBulk(date, entries) {
    // entries: [ { staff_name, time_in, time_out, notes, status } ]
    const stmt = db.prepare(`
      INSERT INTO attendance (date, staff_name, time_in, time_out, total_minutes, notes, status, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now', 'localtime'))
      ON CONFLICT(date, staff_name) DO UPDATE SET
        time_in = excluded.time_in,
        time_out = excluded.time_out,
        total_minutes = excluded.total_minutes,
        notes = excluded.notes,
        status = excluded.status,
        updated_at = datetime('now', 'localtime')
    `);

    for (const item of entries) {
      if (!item.staff_name) continue;
      const mins = calcMinutes(item.time_in, item.time_out);
      stmt.run(
        date,
        item.staff_name,
        item.time_in || '',
        item.time_out || '',
        mins,
        item.notes || '',
        item.status || 'present'
      );
    }
    return this.getAttendanceForDate(date);
  },

  getMonthStaffTotals(yearMonth) {
    const rows = db.prepare(`
      SELECT staff_name, 
             SUM(total_minutes) as sum_mins, 
             COUNT(CASE WHEN total_minutes > 0 THEN 1 END) as days_attended
      FROM attendance
      WHERE date LIKE ?
      GROUP BY staff_name
    `).all(`${yearMonth}%`);

    const map = {};
    rows.forEach(r => {
      map[r.staff_name] = {
        total_minutes: r.sum_mins || 0,
        formatted: formatMinutes(r.sum_mins || 0),
        days_attended: r.days_attended || 0
      };
    });
    return map;
  },

  // --- Achievements ---
  getAchievement(date, staffName) {
    const row = db.prepare('SELECT * FROM achievements WHERE date = ? AND staff_name = ?').get(date, staffName);
    if (!row) return null;
    try {
      row.tasks = JSON.parse(row.tasks || '[]');
    } catch (_) {
      row.tasks = [];
    }
    try {
      row.summary_items = JSON.parse(row.summary_items || '[]');
    } catch (_) {
      row.summary_items = [];
    }
    return row;
  },

  getAchievementsForDate(date) {
    const rows = db.prepare('SELECT * FROM achievements WHERE date = ? ORDER BY staff_name ASC').all(date);
    return rows.map(r => {
      try {
        r.tasks = JSON.parse(r.tasks || '[]');
      } catch (_) {
        r.tasks = [];
      }
      try {
        r.summary_items = JSON.parse(r.summary_items || '[]');
      } catch (_) {
        r.summary_items = [];
      }
      return r;
    });
  },

  getAchievementsForMonth(yearMonth, staffFilter = null) {
    let sql = `SELECT * FROM achievements WHERE date LIKE ?`;
    const params = [`${yearMonth}%`];
    if (staffFilter && staffFilter !== 'all') {
      sql += ` AND staff_name = ?`;
      params.push(staffFilter);
    }
    sql += ` ORDER BY date DESC, staff_name ASC`;
    const rows = db.prepare(sql).all(...params);
    return rows.map(r => {
      try {
        r.tasks = JSON.parse(r.tasks || '[]');
      } catch (_) {
        r.tasks = [];
      }
      try {
        r.summary_items = JSON.parse(r.summary_items || '[]');
      } catch (_) {
        r.summary_items = [];
      }
      return r;
    });
  },

  getAllAchievements(staffFilter = null) {
    let sql = `SELECT * FROM achievements`;
    const params = [];
    if (staffFilter && staffFilter !== 'all') {
      sql += ` WHERE staff_name = ?`;
      params.push(staffFilter);
    }
    sql += ` ORDER BY date DESC, staff_name ASC`;
    const rows = db.prepare(sql).all(...params);
    return rows.map(r => {
      try {
        r.tasks = JSON.parse(r.tasks || '[]');
      } catch (_) {
        r.tasks = [];
      }
      try {
        r.summary_items = JSON.parse(r.summary_items || '[]');
      } catch (_) {
        r.summary_items = [];
      }
      return r;
    });
  },

  getAvailableAchievementMonths(staffFilter = null) {
    const hasStaff = Boolean(staffFilter && staffFilter !== 'all');
    let sql = `
      SELECT substr(date, 1, 7) AS month,
             COUNT(*) AS count,
             ROUND(COALESCE(SUM(hours), 0), 2) AS total_hours
      FROM achievements
      WHERE length(date) >= 7
    `;
    const params = [];
    if (hasStaff) {
      sql += ` AND staff_name = ?`;
      params.push(staffFilter);
    }
    sql += ` GROUP BY month ORDER BY month DESC`;
    const rows = db.prepare(sql).all(...params);
    return rows.map(r => ({
      month: r.month,
      count: r.count || 0,
      total_hours: r.total_hours || 0
    }));
  },

  getAllStaffNamesForExport() {
    const configured = this.getStaffNames();
    const rows = db.prepare(`
      SELECT DISTINCT staff_name
      FROM achievements
      WHERE staff_name IS NOT NULL AND trim(staff_name) != ''
      ORDER BY staff_name ASC
    `).all();
    const seen = new Set(configured);
    const merged = [...configured];
    rows.forEach(r => {
      if (!seen.has(r.staff_name)) {
        seen.add(r.staff_name);
        merged.push(r.staff_name);
      }
    });
    return merged;
  },

  saveAchievement(date, staffName, data) {
    const summary = String(data.summary || '').trim();
    const challenges = String(data.challenges || '').trim();
    const tasksJson = typeof data.tasks === 'string' ? data.tasks : JSON.stringify(data.tasks || []);
    const summaryItemsJson = typeof data.summary_items === 'string' ? data.summary_items : JSON.stringify(data.summary_items || []);
    const progress = parseInt(data.rating_or_progress ?? 100, 10);
    const hours = Math.round((parseFloat(data.hours) || 0) * 100) / 100;

    const stmt = db.prepare(`
      INSERT INTO achievements (date, staff_name, summary, challenges, tasks, rating_or_progress, hours, summary_items, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now', 'localtime'))
      ON CONFLICT(date, staff_name) DO UPDATE SET
        summary = excluded.summary,
        challenges = excluded.challenges,
        tasks = excluded.tasks,
        rating_or_progress = excluded.rating_or_progress,
        hours = excluded.hours,
        summary_items = excluded.summary_items,
        updated_at = datetime('now', 'localtime')
    `);

    stmt.run(date, staffName, summary, challenges, tasksJson, isNaN(progress) ? 100 : progress, hours, summaryItemsJson);
    return this.getAchievement(date, staffName);
  },

  deleteAchievement(id) {
    const res = db.prepare('DELETE FROM achievements WHERE id = ?').run(Number(id));
    return res.changes > 0;
  },

  // --- Combined Day Details ---
  getDayOverview(date) {
    const staff = this.getStaffNames();
    const attMap = this.getAttendanceForDate(date);
    const achList = this.getAchievementsForDate(date);
    const achMap = {};
    achList.forEach(a => { achMap[a.staff_name] = a; });

    return staff.map(name => {
      const att = attMap[name] || { time_in: '', time_out: '', total_minutes: 0, status: 'present', notes: '' };
      const ach = achMap[name] || null;
      return {
        staff_name: name,
        attendance: att,
        achievement: ach,
        formatted_duration: formatMinutes(att.total_minutes || 0)
      };
    });
  }
};

module.exports = {
  db,
  dbOps,
  calcMinutes,
  formatMinutes
};
