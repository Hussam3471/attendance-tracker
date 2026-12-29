// Load optional .env file (Node >= 20.12 / 21.7)
try { process.loadEnvFile(); } catch (_) { /* no .env file - use defaults */ }

const express = require('express');
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const QRCode = require('qrcode');
const { dbOps, formatMinutes } = require('./db.js');
const { generateMonthlyExcel, generateAchievementsExcel, getDaysInMonth } = require('./excel.js');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const ORG_NAME = String(process.env.ORG_NAME || 'Your Organization').trim();

// Middlewares
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

// Admin session store
const adminSessions = new Set();

function isAdmin(req) {
  const token = req.headers['x-admin-token'] || req.query.token;
  return Boolean(token && adminSessions.has(token));
}

function requireAdmin(req, res, next) {
  if (!isAdmin(req)) {
    return res.status(401).json({ success: false, error: 'غير مصرّح، يلزم تسجيل الدخول كإدارة' });
  }
  next();
}

// Detect LAN IPs for mobile network access
const VIRTUAL = /(vethernet|virtualbox|vmware|hyper-v|wsl|docker|loopback|tailscale|zerotier|hamachi|vpn|tap|tun|bluetooth)/i;
function isPrivate(ip) {
  return /^10\./.test(ip) || /^192\.168\./.test(ip) || /^172\.(1[6-9]|2\d|3[01])\./.test(ip);
}

function lanUrls() {
  const list = [];
  const ifaces = os.networkInterfaces();
  for (const [name, addrs] of Object.entries(ifaces)) {
    for (const a of addrs || []) {
      if (a.family !== 'IPv4' || a.internal || a.address.startsWith('169.254.')) continue;
      const score = (VIRTUAL.test(name) ? 0 : 2) + (isPrivate(a.address) ? 1 : 0) + (/^192\.168\./.test(a.address) ? 0.5 : 0);
      list.push({ name, ip: a.address, url: `http://${a.address}:${PORT}`, score });
    }
  }
  list.sort((x, y) => y.score - x.score);
  return list.map(({ score, ...rest }, i) => ({ ...rest, primary: i === 0 }));
}

// Helpers for dates
function getTodayIso() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getThisMonthIso() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

// ==========================================
// API ROUTES
// ==========================================

// 1. Initial Bootstrap Data
app.get('/api/bootstrap', (req, res) => {
  try {
    const today = getTodayIso();
    const thisMonth = getThisMonthIso();
    const staffNames = dbOps.getStaffNames();
    const offDays = dbOps.getOffDays();
    const admin = isAdmin(req);

    res.json({
      success: true,
      data: {
        today,
        thisMonth,
        staffNames,
        offDays,
        orgName: ORG_NAME,
        isAdmin: admin
      }
    });
  } catch (err) {
    console.error('Bootstrap error:', err);
    res.status(500).json({ success: false, error: 'فشل تحميل الإعدادات الأولية' });
  }
});

// 2. Auth: Login & Logout
app.post('/api/login', (req, res) => {
  const { password } = req.body || {};
  if (dbOps.checkAdminPassword(password)) {
    const token = crypto.randomBytes(24).toString('hex');
    adminSessions.add(token);
    return res.json({ success: true, token });
  }
  res.status(401).json({ success: false, error: 'كلمة المرور غير صحيحة' });
});

app.post('/api/logout', (req, res) => {
  const token = req.headers['x-admin-token'];
  if (token) adminSessions.delete(token);
  res.json({ success: true });
});

app.get('/api/me', (req, res) => {
  res.json({ success: true, isAdmin: isAdmin(req) });
});

// 3. Staff Attendance Endpoints
app.post('/api/attendance', (req, res) => {
  try {
    const { date, staff_name, time_in, time_out, notes, status } = req.body || {};
    if (!date || !staff_name) {
      return res.status(400).json({ success: false, error: 'التاريخ واسم الموظف مطلوبان' });
    }

    const saved = dbOps.saveAttendance(date, staff_name, time_in, time_out, notes, status);
    res.json({
      success: true,
      data: saved,
      formatted_duration: formatMinutes(saved.total_minutes)
    });
  } catch (err) {
    console.error('Save attendance error:', err);
    res.status(500).json({ success: false, error: 'حدث خطأ أثناء حفظ الدوام' });
  }
});

app.post('/api/attendance/bulk', requireAdmin, (req, res) => {
  try {
    const { date, entries } = req.body || {};
    if (!date || !Array.isArray(entries)) {
      return res.status(400).json({ success: false, error: 'البيانات غير مكتملة' });
    }

    const updated = dbOps.saveDailyAttendanceBulk(date, entries);
    res.json({ success: true, data: updated });
  } catch (err) {
    console.error('Bulk attendance error:', err);
    res.status(500).json({ success: false, error: 'فشل حفظ جدول اليوم' });
  }
});

// 4. Daily Achievement Endpoints
app.get('/api/achievement', (req, res) => {
  try {
    const { date, staff } = req.query;
    if (!date || !staff) {
      return res.status(400).json({ success: false, error: 'التاريخ واسم الموظف مطلوبان' });
    }
    const ach = dbOps.getAchievement(date, staff);
    res.json({ success: true, data: ach });
  } catch (err) {
    res.status(500).json({ success: false, error: 'فشل جلب الإنجاز' });
  }
});

app.post('/api/achievement', (req, res) => {
  try {
    const { date, staff_name, summary, challenges, tasks, rating_or_progress, hours, summary_items } = req.body || {};
    if (!date || !staff_name) {
      return res.status(400).json({ success: false, error: 'التاريخ واسم الموظف مطلوبان' });
    }

    const parsedItems = Array.isArray(summary_items) ? summary_items : [];
    
    // If summary_items are provided, validate them
    if (parsedItems.length > 0) {
      for (let i = 0; i < parsedItems.length; i++) {
        const item = parsedItems[i];
        if (!item.text || !String(item.text).trim()) {
          return res.status(400).json({ success: false, error: `يرجى كتابة نص الإنجاز للبند رقم ${i + 1}` });
        }
        const itHours = parseFloat(item.hours);
        if (item.hours === undefined || item.hours === null || isNaN(itHours) || itHours <= 0) {
          return res.status(400).json({ success: false, error: `يرجى تحديد أو اختيار عدد الساعات للبند رقم ${i + 1} ("${item.text}")` });
        }
      }
    }

    // Format summary from items if items exist
    let formattedSummary = String(summary || '').trim();
    if (parsedItems.length > 0) {
      formattedSummary = parsedItems.map(it => `• ${it.text.trim()} (${it.hours} س)`).join('\n');
    }

    if (!formattedSummary) {
      return res.status(400).json({ success: false, error: 'يرجى كتابة ملخص أو إضافة بنود الإنجاز العام لليوم' });
    }

    // Calculate or validate total hours
    let parsedHours = parseFloat(hours);
    if (isNaN(parsedHours) || parsedHours <= 0) {
      if (parsedItems.length > 0) {
        parsedHours = parsedItems.reduce((acc, it) => acc + (parseFloat(it.hours) || 0), 0);
      }
    }

    if (isNaN(parsedHours) || parsedHours <= 0) {
      return res.status(400).json({ success: false, error: 'عدد ساعات الإنجاز اليومي مطلوب ويجب أن يكون أكبر من الصفر' });
    }

    // Validate tasks: if tasks provided, validate them
    const parsedTasks = Array.isArray(tasks) ? tasks : [];
    for (let i = 0; i < parsedTasks.length; i++) {
      const t = parsedTasks[i];
      if (t.title && String(t.title).trim()) {
        const tHours = parseFloat(t.hours);
        if (t.hours === undefined || t.hours === null || isNaN(tHours) || tHours <= 0) {
          return res.status(400).json({ success: false, error: `يرجى تحديد عدد الساعات للمهمة: "${t.title}" (يجب أن يكون أكبر من 0)` });
        }
      }
    }

    const saved = dbOps.saveAchievement(date, staff_name, {
      summary: formattedSummary,
      summary_items: parsedItems,
      challenges,
      tasks: parsedTasks,
      rating_or_progress,
      hours: Math.round(parsedHours * 100) / 100
    });

    res.json({ success: true, data: saved });
  } catch (err) {
    console.error('Save achievement error:', err);
    res.status(500).json({ success: false, error: 'حدث خطأ أثناء حفظ الإنجاز' });
  }
});

// Combined day overview. Admins get every staff member; the public staff
// portal must pass ?staff= and only receives that person's own record.
app.get('/api/day', (req, res) => {
  try {
    const date = req.query.date || getTodayIso();
    const staff = String(req.query.staff || '').trim();
    if (!isAdmin(req) && !staff) {
      return res.status(401).json({ success: false, error: 'غير مصرّح، يلزم تسجيل الدخول كإدارة' });
    }
    let overview = dbOps.getDayOverview(date);
    if (staff) overview = overview.filter(x => x.staff_name === staff);
    res.json({ success: true, date, data: overview });
  } catch (err) {
    res.status(500).json({ success: false, error: 'فشل جلب تفاصيل اليوم' });
  }
});

// Monthly Schedule Matrix & Totals
app.get('/api/schedule', requireAdmin, (req, res) => {
  try {
    const month = req.query.month || getThisMonthIso();
    const days = getDaysInMonth(month);
    const staffNames = dbOps.getStaffNames();
    const offDays = dbOps.getOffDays();
    const attendance = dbOps.getAttendanceForMonth(month);
    const totals = dbOps.getMonthStaffTotals(month);

    res.json({
      success: true,
      month,
      days,
      staffNames,
      offDays,
      attendance,
      totals
    });
  } catch (err) {
    console.error('Schedule fetch error:', err);
    res.status(500).json({ success: false, error: 'فشل جلب بيانات الجدول الشهري' });
  }
});

// List Achievements with filters (for Admin report view)
app.get('/api/achievements', requireAdmin, (req, res) => {
  try {
    const { month, date, staff } = req.query;
    if (date) {
      const list = dbOps.getAchievementsForDate(date);
      return res.json({ success: true, data: list });
    }
    const targetMonth = month || getThisMonthIso();
    const list = dbOps.getAchievementsForMonth(targetMonth, staff);
    res.json({ success: true, month: targetMonth, data: list });
  } catch (err) {
    res.status(500).json({ success: false, error: 'فشل جلب قائمة الإنجازات' });
  }
});

app.delete('/api/achievements/:id', requireAdmin, (req, res) => {
  try {
    const ok = dbOps.deleteAchievement(req.params.id);
    res.json({ success: ok });
  } catch (err) {
    res.status(500).json({ success: false, error: 'فشل حذف السجل' });
  }
});

// List available months that have achievements (optionally filtered by staff)
app.get('/api/achievements/months', requireAdmin, (req, res) => {
  try {
    const staff = String(req.query.staff || 'all').trim() || 'all';
    const months = dbOps.getAvailableAchievementMonths(staff);
    const staffList = dbOps.getAllStaffNamesForExport();
    res.json({ success: true, data: months, staffList });
  } catch (err) {
    console.error('Available months error:', err);
    res.status(500).json({ success: false, error: 'فشل جلب قائمة الأشهر المتاحة' });
  }
});

// 5. Excel Export
app.get('/api/export/excel', requireAdmin, async (req, res) => {
  try {
    const month = req.query.month || getThisMonthIso();
    const workbook = await generateMonthlyExcel(month, ORG_NAME);

    const filename = `Work_Achievement_${month}.xlsx`;
    const encodedFilename = encodeURIComponent(`جدول_الدوام_والإنجاز_${month}.xlsx`);

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"; filename*=UTF-8''${encodedFilename}`);

    await workbook.xlsx.write(res);
    res.end();
  } catch (err) {
    console.error('Excel export error:', err);
    res.status(500).send('فشل تصدير ملف الإكسل');
  }
});

// 5.1 Complete Achievements Excel Export (All months or specific month, all staff or specific staff)
app.get('/api/export/achievements', requireAdmin, async (req, res) => {
  try {
    const scope = req.query.scope;
    const rawMonth = req.query.month;
    const staff = String(req.query.staff || 'all').trim() || 'all';
    const hasStaff = staff !== 'all';

    let target = 'all';
    if (scope === 'month' || (rawMonth && rawMonth !== 'all')) {
      if (rawMonth && /^\d{4}-\d{2}$/.test(rawMonth)) {
        target = rawMonth;
      } else {
        target = getThisMonthIso();
      }
    }

    const workbook = await generateAchievementsExcel(target, staff, ORG_NAME);

    const isAll = target === 'all';
    const periodAscii = isAll ? 'All_Months' : target;
    const staffAscii = hasStaff ? 'Staff' : 'All_Staff';
    const filename = `Achievements_${periodAscii}_${staffAscii}.xlsx`;

    const periodAr = isAll ? 'جميع_الأشهر' : target;
    const staffSafeAr = hasStaff
      ? staff.replace(/[/\\:*?"<>|]/g, '').replace(/\s+/g, '_')
      : 'كل_الموظفين';
    const arName = `سجل_الإنجاز_الكامل_${periodAr}_${staffSafeAr}.xlsx`;
    const encodedFilename = encodeURIComponent(arName);

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"; filename*=UTF-8''${encodedFilename}`);

    await workbook.xlsx.write(res);
    res.end();
  } catch (err) {
    console.error('Achievements Excel export error:', err);
    res.status(500).send('فشل تصدير ملف الإنجازات');
  }
});

// 6. Settings Management (Admin Only)
app.put('/api/settings/names', requireAdmin, (req, res) => {
  try {
    const names = req.body.names;
    if (!Array.isArray(names)) {
      return res.status(400).json({ success: false, error: 'قائمة الأسماء غير صحيحة' });
    }
    const updated = dbOps.setStaffNames(names);
    res.json({ success: true, data: updated });
  } catch (err) {
    res.status(500).json({ success: false, error: 'فشل حفظ الأسماء' });
  }
});

app.put('/api/settings/off-days', requireAdmin, (req, res) => {
  try {
    const offDays = req.body.offDays;
    if (!Array.isArray(offDays)) {
      return res.status(400).json({ success: false, error: 'بيانات أيام العطلة غير صحيحة' });
    }
    const updated = dbOps.setOffDays(offDays);
    res.json({ success: true, data: updated });
  } catch (err) {
    res.status(500).json({ success: false, error: 'فشل حفظ أيام العطلة' });
  }
});

app.put('/api/settings/password', requireAdmin, (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    if (!dbOps.checkAdminPassword(currentPassword)) {
      return res.status(400).json({ success: false, error: 'كلمة المرور الحالية غير صحيحة' });
    }
    if (!newPassword || String(newPassword).trim().length < 4) {
      return res.status(400).json({ success: false, error: 'كلمة المرور الجديدة يجب أن تكون 4 أحرف على الأقل' });
    }
    dbOps.setAdminPassword(newPassword);
    res.json({ success: true, message: 'تم تحديث كلمة المرور بنجاح' });
  } catch (err) {
    res.status(500).json({ success: false, error: 'فشل تحديث كلمة المرور' });
  }
});

// 7. Network & QR Code
app.get('/api/network', (req, res) => {
  const host = os.hostname();
  res.json({
    success: true,
    urls: lanUrls(),
    hostname: host,
    hostUrl: `http://${host}:${PORT}`,
    port: PORT
  });
});

app.get('/api/qr.svg', async (req, res) => {
  try {
    const primaryUrl = (lanUrls()[0] && lanUrls()[0].url) || `http://localhost:${PORT}`;
    const targetUrl = req.query.url || primaryUrl;
    const svg = await QRCode.toString(targetUrl, {
      type: 'svg',
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#0f172a', light: '#ffffff' }
    });
    res.type('image/svg+xml').set('Cache-Control', 'no-store').send(svg);
  } catch (err) {
    res.status(500).send('فشل توليد رمز QR');
  }
});

// Start Server
app.listen(PORT, HOST, () => {
  console.log('\n======================================================');
  console.log(`  Attendance Tracker - ${ORG_NAME}`);
  console.log('======================================================');
  console.log(`  Local:      http://localhost:${PORT}`);
  for (const u of lanUrls()) {
    console.log(`  LAN:        ${u.url}${u.primary ? '  (recommended)' : ''}`);
  }
  if (dbOps.isDefaultPassword()) {
    console.log('  Admin password is still the default (1234) - change it in Settings.');
  }
  console.log('======================================================\n');
});
