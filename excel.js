const ExcelJS = require('exceljs');
const { dbOps, formatMinutes } = require('./db.js');

const WEEKDAY_NAMES = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

// Generate days for a month (excluding or including off-days)
function getDaysInMonth(yearMonth) {
  const [y, m] = yearMonth.split('-').map(Number);
  const count = new Date(y, m, 0).getDate();
  const days = [];
  for (let d = 1; d <= count; d++) {
    const dayStr = String(d).padStart(2, '0');
    const iso = `${yearMonth}-${dayStr}`;
    const dt = new Date(`${iso}T12:00:00`);
    days.push({
      iso,
      dayNumber: d,
      dayIndex: dt.getDay(),
      dayName: WEEKDAY_NAMES[dt.getDay()]
    });
  }
  return days;
}

// Prefix used in sheet titles, e.g. "Acme Academy - "
const orgPrefix = (orgName) => (orgName ? `${orgName} - ` : '');

async function generateMonthlyExcel(yearMonth, orgName = '') {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = orgName || 'Attendance Tracker';
  workbook.created = new Date();

  const [y, m] = yearMonth.split('-');
  const monthTitle = `${m} / ${y}`;

  const staffNames = dbOps.getStaffNames();
  const offDays = dbOps.getOffDays();
  const allDays = getDaysInMonth(yearMonth);
  // filter working days or show all days with offDays marked
  const attendanceMap = dbOps.getAttendanceForMonth(yearMonth);
  const monthTotals = dbOps.getMonthStaffTotals(yearMonth);
  const achievements = dbOps.getAchievementsForMonth(yearMonth);

  // ==========================================
  // SHEET 1: جدول الدوام الشهري
  // ==========================================
  const schedSheet = workbook.addWorksheet('جدول الدوام الشهري', {
    views: [{ rightToLeft: true }]
  });

  // Title Row
  schedSheet.mergeCells('A1:J1');
  const titleCell = schedSheet.getCell('A1');
  titleCell.value = `${orgPrefix(orgName)}جدول دوام الموظفين - لشهر ${monthTitle}`;
  titleCell.font = { name: 'Arial', size: 16, bold: true, color: { argb: 'FFFFFFFF' } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'center' };
  schedSheet.getRow(1).height = 40;

  // We organize days in groups or columns
  // Layout matching executive Work Schedule:
  // Row 3: Header 1 (التاريخ / Date) -> Merged 3 cols for each working day
  // Row 4: Header 2 (الاسم | In | Out | Tot | In | Out | Tot ... | إجمالي الشهر)
  // Working days only or all days
  const workDays = allDays.filter(d => !offDays.includes(d.dayIndex));

  // Build columns
  const headerCols = ['A', 'B']; // Staff name col is A
  schedSheet.getColumn(1).width = 22; // Name
  schedSheet.getCell('A3').value = 'اليوم / التاريخ';
  schedSheet.getCell('A4').value = 'اسم الموظف';
  schedSheet.getCell('A3').font = { bold: true, name: 'Arial' };
  schedSheet.getCell('A4').font = { bold: true, name: 'Arial' };
  schedSheet.getCell('A3').alignment = { vertical: 'middle', horizontal: 'center' };
  schedSheet.getCell('A4').alignment = { vertical: 'middle', horizontal: 'center' };
  schedSheet.getCell('A3').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
  schedSheet.getCell('A4').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };

  let colIdx = 2; // Column B
  workDays.forEach(day => {
    const startCol = colIdx;
    const endCol = colIdx + 2;

    schedSheet.mergeCells(3, startCol, 3, endCol);
    const dayCell = schedSheet.getCell(3, startCol);
    dayCell.value = `${day.dayName} (${day.dayNumber}/${m})`;
    dayCell.font = { bold: true, size: 10, color: { argb: 'FF0F172A' } };
    dayCell.alignment = { vertical: 'middle', horizontal: 'center' };
    dayCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };

    // Sub headers: In, Out, Tot
    const inCell = schedSheet.getCell(4, startCol);
    inCell.value = 'دخول In';
    inCell.font = { bold: true, size: 9 };
    inCell.alignment = { horizontal: 'center' };
    inCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
    schedSheet.getColumn(startCol).width = 10;

    const outCell = schedSheet.getCell(4, startCol + 1);
    outCell.value = 'خروج Out';
    outCell.font = { bold: true, size: 9 };
    outCell.alignment = { horizontal: 'center' };
    outCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
    schedSheet.getColumn(startCol + 1).width = 10;

    const totCell = schedSheet.getCell(4, startCol + 2);
    totCell.value = 'المجموع Tot';
    totCell.font = { bold: true, size: 9, color: { argb: 'FF1E3A8A' } };
    totCell.alignment = { horizontal: 'center' };
    totCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDBEAFE' } };
    schedSheet.getColumn(startCol + 2).width = 12;

    colIdx += 3;
  });

  // Grand Total Column
  const grandTotCol = colIdx;
  schedSheet.mergeCells(3, grandTotCol, 4, grandTotCol);
  const gTotHead = schedSheet.getCell(3, grandTotCol);
  gTotHead.value = 'إجمالي ساعات الشهر';
  gTotHead.font = { bold: true, size: 11, color: { argb: 'FFFFFFFF' } };
  gTotHead.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF16A34A' } };
  gTotHead.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  schedSheet.getColumn(grandTotCol).width = 18;

  schedSheet.getRow(3).height = 24;
  schedSheet.getRow(4).height = 22;

  // Fill Staff Rows
  let curRow = 5;
  if (staffNames.length === 0) {
    schedSheet.mergeCells(5, 1, 5, grandTotCol);
    const emptyCell = schedSheet.getCell(5, 1);
    emptyCell.value = 'لا توجد أسماء موظفين مسجلة لهذا الشهر. يرجى إضافتهم من لوحة الإدارة.';
    emptyCell.alignment = { vertical: 'middle', horizontal: 'center' };
    emptyCell.font = { italic: true, size: 10, color: { argb: 'FF64748B' } };
    schedSheet.getRow(5).height = 30;
    curRow = 6;
  } else {
    staffNames.forEach((name, sIdx) => {
      schedSheet.getRow(curRow).height = 22;
      const nameCell = schedSheet.getCell(curRow, 1);
      nameCell.value = name;
      nameCell.font = { bold: true, size: 10 };
      nameCell.alignment = { vertical: 'middle', horizontal: 'right', indent: 1 };
      nameCell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: sIdx % 2 === 0 ? 'FFFFFFFF' : 'FFF8FAFC' }
      };

      let staffCol = 2;
      workDays.forEach(day => {
        const att = (attendanceMap[day.iso] && attendanceMap[day.iso][name]) || null;
        const inVal = att ? att.time_in : '';
        const outVal = att ? att.time_out : '';
        const mins = att ? att.total_minutes : 0;

        const cIn = schedSheet.getCell(curRow, staffCol);
        cIn.value = inVal || '-';
        cIn.alignment = { horizontal: 'center', vertical: 'middle' };

        const cOut = schedSheet.getCell(curRow, staffCol + 1);
        cOut.value = outVal || '-';
        cOut.alignment = { horizontal: 'center', vertical: 'middle' };

        const cTot = schedSheet.getCell(curRow, staffCol + 2);
        cTot.value = mins > 0 ? formatMinutes(mins) : '-';
        cTot.alignment = { horizontal: 'center', vertical: 'middle' };
        cTot.font = { bold: mins > 0, color: { argb: mins > 0 ? 'FF1E40AF' : 'FF94A3B8' } };

        const bg = sIdx % 2 === 0 ? 'FFFFFFFF' : 'FFF8FAFC';
        cIn.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
        cOut.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
        cTot.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: mins > 0 ? 'FFEFF6FF' : bg } };

        staffCol += 3;
      });

      // Month Total Cell
      const totData = monthTotals[name];
      const cGrand = schedSheet.getCell(curRow, grandTotCol);
      cGrand.value = totData && totData.total_minutes > 0 ? totData.formatted : '0 س';
      cGrand.font = { bold: true, size: 10, color: { argb: 'FF166534' } };
      cGrand.alignment = { horizontal: 'center', vertical: 'middle' };
      cGrand.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } };

      curRow++;
    });
  }

  // Borders for Schedule Sheet
  for (let r = 3; r < curRow; r++) {
    for (let c = 1; c <= grandTotCol; c++) {
      schedSheet.getCell(r, c).border = {
        top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        right: { style: 'thin', color: { argb: 'FFCBD5E1' } }
      };
    }
  }

  // ==========================================
  // SHEET 2: سجل الإنجازات اليومية
  // ==========================================
  const achSheet = workbook.addWorksheet('سجل الإنجاز اليومي والمهام', {
    views: [{ rightToLeft: true }]
  });

  // Title Row
  achSheet.mergeCells('A1:H1');
  const achTitle = achSheet.getCell('A1');
  achTitle.value = `${orgPrefix(orgName)}تقرير الإنجازات اليومية والمهام التفصيلية - لشهر ${monthTitle}`;
  achTitle.font = { name: 'Arial', size: 16, bold: true, color: { argb: 'FFFFFFFF' } };
  achTitle.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0D9488' } }; // Teal
  achTitle.alignment = { vertical: 'middle', horizontal: 'center' };
  achSheet.getRow(1).height = 40;

  // Header columns
  const achHeaders = [
    { header: 'التاريخ', key: 'date', width: 14 },
    { header: 'اليوم', key: 'day_name', width: 12 },
    { header: 'اسم الموظف', key: 'staff_name', width: 20 },
    { header: 'ساعات الدوام (حضوري)', key: 'work_time', width: 16 },
    { header: 'ساعات الإنجاز الإجمالية', key: 'ach_hours', width: 18 },
    { header: 'ملخص الإنجاز العام', key: 'summary', width: 35 },
    { header: 'تفاصيل المهام والبنود المنجزة', key: 'tasks', width: 45 },
    { header: 'الصعوبات والملاحظات', key: 'challenges', width: 30 }
  ];

  const achHeadRow = achSheet.getRow(3);
  achHeadRow.height = 28;
  achHeaders.forEach((col, idx) => {
    achSheet.getColumn(idx + 1).width = col.width;
    const c = achHeadRow.getCell(idx + 1);
    c.value = col.header;
    c.font = { name: 'Arial', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } };
    c.alignment = { vertical: 'middle', horizontal: 'center' };
    c.border = {
      top: { style: 'thin', color: { argb: 'FF94A3B8' } },
      left: { style: 'thin', color: { argb: 'FF94A3B8' } },
      bottom: { style: 'medium', color: { argb: 'FF042F2E' } },
      right: { style: 'thin', color: { argb: 'FF94A3B8' } }
    };
  });

  // Populate Achievements
  let achRowIdx = 4;
  if (achievements.length === 0) {
    achSheet.mergeCells('A4:H4');
    const emptyCell = achSheet.getCell('A4');
    emptyCell.value = 'لا توجد سجلات إنجاز مدخلة لهذا الشهر حتى الآن.';
    emptyCell.alignment = { vertical: 'middle', horizontal: 'center' };
    emptyCell.font = { italic: true, color: { argb: 'FF64748B' } };
    achSheet.getRow(4).height = 30;
  } else {
    achievements.forEach((ach, index) => {
      const dt = new Date(`${ach.date}T12:00:00`);
      const dayName = WEEKDAY_NAMES[dt.getDay()] || '';
      const att = (attendanceMap[ach.date] && attendanceMap[ach.date][ach.staff_name]) || null;
      const workTimeStr = att && att.total_minutes > 0 ? formatMinutes(att.total_minutes) : '-';

      // Format Tasks into bullet points
      let tasksText = '';
      if (Array.isArray(ach.tasks) && ach.tasks.length > 0) {
        tasksText = ach.tasks.map((t, ti) => {
          const statusMap = {
            completed: '✓ مكتمل',
            in_progress: '⏳ قيد التنفيذ',
            pending: '⚠️ معلق'
          };
          const st = statusMap[t.status] || '✓';
          const title = t.title || t.text || '';
          const hoursStr = (t.hours !== undefined && t.hours !== null && t.hours !== '') ? ` (${t.hours} س)` : '';
          const note = t.notes ? ` - ${t.notes}` : '';
          return `${ti + 1}. [${st}] ${title}${hoursStr}${note}`;
        }).join('\n');
      } else {
        tasksText = 'لم تحدد بنود منفصلة';
      }

      const row = achSheet.getRow(achRowIdx);
      const bg = index % 2 === 0 ? 'FFFFFFFF' : 'FFF0FDFA'; // White and Teal-50
      
      const cDate = row.getCell(1);
      cDate.value = ach.date;
      cDate.alignment = { horizontal: 'center', vertical: 'middle' };

      const cDay = row.getCell(2);
      cDay.value = dayName;
      cDay.alignment = { horizontal: 'center', vertical: 'middle' };

      const cName = row.getCell(3);
      cName.value = ach.staff_name;
      cName.font = { bold: true };
      cName.alignment = { horizontal: 'right', vertical: 'middle', indent: 1 };

      const cWork = row.getCell(4);
      cWork.value = workTimeStr;
      cWork.alignment = { horizontal: 'center', vertical: 'middle' };
      cWork.font = { bold: att && att.total_minutes > 0, color: { argb: 'FF0F766E' } };

      const cAchHours = row.getCell(5);
      cAchHours.value = (ach.hours !== undefined && ach.hours !== null && ach.hours > 0) ? `${ach.hours} س` : '-';
      cAchHours.alignment = { horizontal: 'center', vertical: 'middle' };
      cAchHours.font = { bold: true, color: { argb: 'FF0D9488' } };

      const cSum = row.getCell(6);
      cSum.value = ach.summary || '-';
      cSum.alignment = { horizontal: 'right', vertical: 'top', wrapText: true };

      const cTasks = row.getCell(7);
      cTasks.value = tasksText;
      cTasks.alignment = { horizontal: 'right', vertical: 'top', wrapText: true };

      const cChal = row.getCell(8);
      cChal.value = ach.challenges || '-';
      cChal.alignment = { horizontal: 'right', vertical: 'top', wrapText: true };

      // Apply backgrounds and borders
      for (let c = 1; c <= 8; c++) {
        const cell = row.getCell(c);
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
        cell.border = {
          top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          right: { style: 'thin', color: { argb: 'FFE2E8F0' } }
        };
      }

      // Dynamic row height based on content
      const taskLineCount = (tasksText.match(/\n/g) || []).length + 1;
      const sumLineCount = Math.ceil((ach.summary || '').length / 30);
      const estHeight = Math.max(26, Math.max(taskLineCount, sumLineCount) * 18);
      row.height = Math.min(150, estHeight);

      achRowIdx++;
    });
  }

  // Enable AutoFilter on achievements
  achSheet.autoFilter = {
    from: { row: 3, column: 1 },
    to: { row: Math.max(4, achRowIdx - 1), column: 7 }
  };

  return workbook;
}

function estimateLines(text, charsPerLine = 38) {
  if (!text || text === '-') return 1;
  return String(text).split('\n').reduce((acc, line) => {
    return acc + Math.max(1, Math.ceil(line.length / charsPerLine));
  }, 0);
}

function formatAchievementSummary(ach) {
  if (ach.summary && String(ach.summary).trim()) {
    return String(ach.summary).trim();
  }
  if (Array.isArray(ach.summary_items) && ach.summary_items.length > 0) {
    return ach.summary_items
      .map(it => `• ${(it.text || '').trim()} (${it.hours || 0} س)`)
      .join('\n');
  }
  return '-';
}

function formatAchievementTasks(tasks) {
  if (!Array.isArray(tasks) || tasks.length === 0) return '-';
  const statusMap = {
    completed: '✓ مكتمل',
    in_progress: '⏳ قيد التنفيذ',
    pending: '⚠️ معلق'
  };
  return tasks.map((t, ti) => {
    const st = statusMap[t.status] || '✓';
    const title = t.title || t.text || '';
    const hoursStr = (t.hours !== undefined && t.hours !== null && t.hours !== '') ? ` (${t.hours} س)` : '';
    const note = t.notes ? ` - ${t.notes}` : '';
    return `${ti + 1}. [${st}] ${title}${hoursStr}${note}`;
  }).join('\n');
}

function roundHours(val) {
  return Math.round((Number(val) || 0) * 100) / 100;
}

function styleTableHeaderRow(sheet, rowNum, headers, fillArgb = 'FF0F766E') {
  const row = sheet.getRow(rowNum);
  row.height = 28;
  headers.forEach((col, idx) => {
    if (col.width) {
      const currentWidth = sheet.getColumn(idx + 1).width || 0;
      if (col.width > currentWidth) sheet.getColumn(idx + 1).width = col.width;
    }
    const c = row.getCell(idx + 1);
    c.value = col.header;
    c.font = { name: 'Arial', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fillArgb } };
    c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    c.border = {
      top: { style: 'thin', color: { argb: 'FF94A3B8' } },
      left: { style: 'thin', color: { argb: 'FF94A3B8' } },
      bottom: { style: 'medium', color: { argb: 'FF042F2E' } },
      right: { style: 'thin', color: { argb: 'FF94A3B8' } }
    };
  });
}

async function generateAchievementsExcel(monthOrAll = 'all', staffFilter = 'all', orgName = '') {
  const isAll = !monthOrAll || monthOrAll === 'all';
  const hasStaffFilter = Boolean(staffFilter && staffFilter !== 'all');

  const workbook = new ExcelJS.Workbook();
  workbook.creator = orgName || 'Attendance Tracker';
  workbook.created = new Date();

  const achievements = isAll
    ? dbOps.getAllAchievements(hasStaffFilter ? staffFilter : null)
    : dbOps.getAchievementsForMonth(monthOrAll, hasStaffFilter ? staffFilter : null);

  const attendanceMap = isAll
    ? dbOps.getAllAttendanceMap()
    : dbOps.getAttendanceForMonth(monthOrAll);

  let periodLabel = 'جميع الأشهر';
  if (!isAll) {
    const [y, m] = String(monthOrAll).split('-');
    periodLabel = (y && m) ? `لشهر ${m} / ${y}` : monthOrAll;
  }

  const grandTotalAchHours = roundHours(
    achievements.reduce((sum, a) => sum + (parseFloat(a.hours) || 0), 0)
  );
  const now = new Date();
  const exportDateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

  // ==========================================
  // SHEET 1: سجل الإنجازات الشامل
  // ==========================================
  const achSheet = workbook.addWorksheet('سجل الإنجازات الشامل', {
    views: [{ rightToLeft: true, state: 'frozen', ySplit: 3 }]
  });

  const staffLabel = hasStaffFilter ? staffFilter : 'كل الموظفين';

  achSheet.mergeCells('A1:J1');
  const titleCell = achSheet.getCell('A1');
  titleCell.value = `${orgPrefix(orgName)}تقرير الإنجازات اليومية الشامل - ${periodLabel} - ${staffLabel}`;
  titleCell.font = { name: 'Arial', size: 16, bold: true, color: { argb: 'FFFFFFFF' } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0D9488' } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'center' };
  achSheet.getRow(1).height = 40;

  achSheet.mergeCells('A2:J2');
  const subCell = achSheet.getCell('A2');
  subCell.value = `الموظف: ${staffLabel}  |  إجمالي السجلات: ${achievements.length} سجل  |  إجمالي ساعات الإنجاز: ${grandTotalAchHours} س  |  تاريخ التصدير: ${exportDateStr}`;
  subCell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF115E59' } };
  subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFCCFBF1' } };
  subCell.alignment = { vertical: 'middle', horizontal: 'center' };
  achSheet.getRow(2).height = 24;

  const achHeaders = [
    { header: 'الشهر', width: 12 },
    { header: 'التاريخ', width: 14 },
    { header: 'اليوم', width: 12 },
    { header: 'اسم الموظف', width: 22 },
    { header: 'ساعات الدوام (حضوري)', width: 18 },
    { header: 'ساعات الإنجاز', width: 15 },
    { header: 'نسبة الإنجاز', width: 14 },
    { header: 'بنود وملخص الإنجاز', width: 48 },
    { header: 'المهام التفصيلية', width: 42 },
    { header: 'الصعوبات والملاحظات', width: 30 }
  ];
  styleTableHeaderRow(achSheet, 3, achHeaders, 'FF0F766E');

  let achRowIdx = 4;
  if (achievements.length === 0) {
    achSheet.mergeCells('A4:J4');
    const emptyCell = achSheet.getCell('A4');
    emptyCell.value = isAll
      ? (hasStaffFilter
        ? `لا توجد سجلات إنجاز مدخلة للموظف (${staffFilter}) حتى الآن.`
        : 'لا توجد سجلات إنجاز مدخلة في النظام حتى الآن.')
      : (hasStaffFilter
        ? `لا توجد سجلات إنجاز مدخلة للموظف (${staffFilter}) ${periodLabel} حتى الآن.`
        : `لا توجد سجلات إنجاز مدخلة ${periodLabel} حتى الآن.`);
    emptyCell.alignment = { vertical: 'middle', horizontal: 'center' };
    emptyCell.font = { italic: true, size: 11, color: { argb: 'FF64748B' } };
    achSheet.getRow(4).height = 32;
    achRowIdx = 5;
  } else {
    achievements.forEach((ach, index) => {
      const monthKey = String(ach.date || '').slice(0, 7);
      const dt = new Date(`${ach.date}T12:00:00`);
      const dayName = WEEKDAY_NAMES[dt.getDay()] || '';
      const att = (attendanceMap[ach.date] && attendanceMap[ach.date][ach.staff_name]) || null;
      const workTimeStr = att && att.total_minutes > 0 ? formatMinutes(att.total_minutes) : '-';
      const summaryText = formatAchievementSummary(ach);
      const tasksText = formatAchievementTasks(ach.tasks);
      const chalText = (ach.challenges && String(ach.challenges).trim()) ? String(ach.challenges).trim() : '-';

      const row = achSheet.getRow(achRowIdx);
      const bg = index % 2 === 0 ? 'FFFFFFFF' : 'FFF0FDFA';

      const cMonth = row.getCell(1);
      cMonth.value = monthKey;
      cMonth.alignment = { horizontal: 'center', vertical: 'middle' };
      cMonth.font = { bold: true, color: { argb: 'FF334155' } };

      const cDate = row.getCell(2);
      cDate.value = ach.date;
      cDate.alignment = { horizontal: 'center', vertical: 'middle' };

      const cDay = row.getCell(3);
      cDay.value = dayName;
      cDay.alignment = { horizontal: 'center', vertical: 'middle' };

      const cName = row.getCell(4);
      cName.value = ach.staff_name;
      cName.font = { bold: true };
      cName.alignment = { horizontal: 'right', vertical: 'middle', indent: 1 };

      const cWork = row.getCell(5);
      cWork.value = workTimeStr;
      cWork.alignment = { horizontal: 'center', vertical: 'middle' };
      cWork.font = { bold: Boolean(att && att.total_minutes > 0), color: { argb: 'FF0F766E' } };

      const cAchHours = row.getCell(6);
      cAchHours.value = (ach.hours !== undefined && ach.hours !== null && ach.hours > 0) ? `${roundHours(ach.hours)} س` : '-';
      cAchHours.alignment = { horizontal: 'center', vertical: 'middle' };
      cAchHours.font = { bold: true, color: { argb: 'FF0D9488' } };

      const cProg = row.getCell(7);
      cProg.value = `${ach.rating_or_progress ?? 100}%`;
      cProg.alignment = { horizontal: 'center', vertical: 'middle' };
      cProg.font = { bold: true, color: { argb: 'FF1E40AF' } };

      const cSum = row.getCell(8);
      cSum.value = summaryText;
      cSum.alignment = { horizontal: 'right', vertical: 'top', wrapText: true };

      const cTasks = row.getCell(9);
      cTasks.value = tasksText;
      cTasks.alignment = { horizontal: 'right', vertical: 'top', wrapText: true };

      const cChal = row.getCell(10);
      cChal.value = chalText;
      cChal.alignment = { horizontal: 'right', vertical: 'top', wrapText: true };

      for (let c = 1; c <= 10; c++) {
        const cell = row.getCell(c);
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
        cell.border = {
          top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          right: { style: 'thin', color: { argb: 'FFE2E8F0' } }
        };
      }

      const maxLines = Math.max(
        estimateLines(summaryText, 40),
        estimateLines(tasksText, 36),
        estimateLines(chalText, 26)
      );
      row.height = Math.min(260, Math.max(26, maxLines * 19 + 8));

      achRowIdx++;
    });
  }

  achSheet.autoFilter = {
    from: { row: 3, column: 1 },
    to: { row: Math.max(4, achRowIdx - 1), column: 10 }
  };

  // ==========================================
  // SHEET 2: ملخص الإنجاز والإحصائيات
  // ==========================================
  const sumSheet = workbook.addWorksheet('ملخص الإنجاز والإحصائيات', {
    views: [{ rightToLeft: true }]
  });

  sumSheet.mergeCells('A1:F1');
  const sumTitle = sumSheet.getCell('A1');
  sumTitle.value = `ملخص إحصائيات الإنجاز - ${periodLabel} - ${staffLabel}`;
  sumTitle.font = { name: 'Arial', size: 15, bold: true, color: { argb: 'FFFFFFFF' } };
  sumTitle.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
  sumTitle.alignment = { vertical: 'middle', horizontal: 'center' };
  sumSheet.getRow(1).height = 38;

  // Aggregate attendance minutes per staff and per (month, staff)
  const attMinsByStaff = {};
  const attMinsByMonth = {};
  const attMinsByMonthStaff = {};
  for (const [dateStr, staffMap] of Object.entries(attendanceMap)) {
    const mKey = String(dateStr).slice(0, 7);
    for (const [sName, attRow] of Object.entries(staffMap)) {
      if (hasStaffFilter && sName !== staffFilter) continue;
      const mins = Number(attRow.total_minutes) || 0;
      attMinsByStaff[sName] = (attMinsByStaff[sName] || 0) + mins;
      attMinsByMonth[mKey] = (attMinsByMonth[mKey] || 0) + mins;
      const msKey = `${mKey}__${sName}`;
      attMinsByMonthStaff[msKey] = (attMinsByMonthStaff[msKey] || 0) + mins;
    }
  }

  // Aggregate achievements per staff, per month, and per (month, staff)
  const staffStats = new Map();
  const monthStats = new Map();
  const monthStaffStats = new Map();

  achievements.forEach(ach => {
    const mKey = String(ach.date || '').slice(0, 7);
    const name = ach.staff_name;
    const hrs = parseFloat(ach.hours) || 0;
    const prog = Number(ach.rating_or_progress ?? 100);
    const itemsCount = (Array.isArray(ach.summary_items) && ach.summary_items.length > 0)
      ? ach.summary_items.length
      : (ach.summary ? String(ach.summary).split('\n').filter(Boolean).length : 0);

    if (!staffStats.has(name)) {
      staffStats.set(name, { name, days: 0, hours: 0, progSum: 0, itemsCount: 0 });
    }
    const st = staffStats.get(name);
    st.days += 1;
    st.hours += hrs;
    st.progSum += prog;
    st.itemsCount += itemsCount;

    if (!monthStats.has(mKey)) {
      monthStats.set(mKey, { month: mKey, days: 0, hours: 0, progSum: 0, itemsCount: 0, staffSet: new Set() });
    }
    const ms = monthStats.get(mKey);
    ms.days += 1;
    ms.hours += hrs;
    ms.progSum += prog;
    ms.itemsCount += itemsCount;
    ms.staffSet.add(name);

    const msKey = `${mKey}__${name}`;
    if (!monthStaffStats.has(msKey)) {
      monthStaffStats.set(msKey, { month: mKey, name, days: 0, hours: 0, progSum: 0 });
    }
    const mst = monthStaffStats.get(msKey);
    mst.days += 1;
    mst.hours += hrs;
    mst.progSum += prog;
  });

  // Table 1: Per-Staff Summary
  let sRow = 3;
  sumSheet.mergeCells(sRow, 1, sRow, 6);
  const t1Banner = sumSheet.getCell(sRow, 1);
  t1Banner.value = `أولاً: إجمالي الإنجاز لكل موظف (${periodLabel})`;
  t1Banner.font = { name: 'Arial', size: 12, bold: true, color: { argb: 'FF1E3A8A' } };
  t1Banner.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDBEAFE' } };
  t1Banner.alignment = { vertical: 'middle', horizontal: 'right', indent: 1 };
  sumSheet.getRow(sRow).height = 26;
  sRow++;

  styleTableHeaderRow(sumSheet, sRow, [
    { header: 'اسم الموظف', width: 24 },
    { header: 'عدد أيام الإنجاز', width: 18 },
    { header: 'عدد بنود الإنجاز', width: 18 },
    { header: 'إجمالي ساعات الإنجاز', width: 22 },
    { header: 'إجمالي ساعات الدوام (حضوري)', width: 26 },
    { header: 'متوسط نسبة إنجاز الخطة', width: 22 }
  ], 'FF1E40AF');
  sRow++;

  const sortedStaff = Array.from(staffStats.values()).sort((a, b) => b.hours - a.hours);
  if (sortedStaff.length === 0) {
    sumSheet.mergeCells(sRow, 1, sRow, 6);
    const empty = sumSheet.getCell(sRow, 1);
    empty.value = 'لا توجد بيانات إحصائية للعرض.';
    empty.alignment = { horizontal: 'center', vertical: 'middle' };
    empty.font = { italic: true, color: { argb: 'FF64748B' } };
    sumSheet.getRow(sRow).height = 26;
    sRow++;
  } else {
    let totalDays = 0;
    let totalItems = 0;
    let totalAchHrs = 0;
    let totalAttMins = 0;
    let totalProgSum = 0;

    sortedStaff.forEach((st, idx) => {
      const attMins = attMinsByStaff[st.name] || 0;
      const avgProg = st.days > 0 ? Math.round(st.progSum / st.days) : 0;
      totalDays += st.days;
      totalItems += st.itemsCount;
      totalAchHrs += st.hours;
      totalAttMins += attMins;
      totalProgSum += st.progSum;

      const row = sumSheet.getRow(sRow);
      row.height = 24;
      const bg = idx % 2 === 0 ? 'FFFFFFFF' : 'FFF8FAFC';

      const vals = [
        st.name,
        st.days,
        st.itemsCount,
        `${roundHours(st.hours)} س`,
        attMins > 0 ? formatMinutes(attMins) : '-',
        `${avgProg}%`
      ];
      vals.forEach((v, cIdx) => {
        const cell = row.getCell(cIdx + 1);
        cell.value = v;
        cell.alignment = { horizontal: cIdx === 0 ? 'right' : 'center', vertical: 'middle', indent: cIdx === 0 ? 1 : 0 };
        cell.font = { bold: cIdx === 0 || cIdx === 3, color: { argb: cIdx === 3 ? 'FF0D9488' : 'FF0F172A' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
        cell.border = {
          top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          right: { style: 'thin', color: { argb: 'FFCBD5E1' } }
        };
      });
      sRow++;
    });

    // Grand Total row
    const gRow = sumSheet.getRow(sRow);
    gRow.height = 26;
    const gAvgProg = totalDays > 0 ? Math.round(totalProgSum / totalDays) : 0;
    const gVals = [
      'المجموع الكلي',
      totalDays,
      totalItems,
      `${roundHours(totalAchHrs)} س`,
      totalAttMins > 0 ? formatMinutes(totalAttMins) : '-',
      `${gAvgProg}%`
    ];
    gVals.forEach((v, cIdx) => {
      const cell = gRow.getCell(cIdx + 1);
      cell.value = v;
      cell.alignment = { horizontal: cIdx === 0 ? 'right' : 'center', vertical: 'middle', indent: cIdx === 0 ? 1 : 0 };
      cell.font = { bold: true, size: 11, color: { argb: 'FF166534' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } };
      cell.border = {
        top: { style: 'medium', color: { argb: 'FF16A34A' } },
        left: { style: 'thin', color: { argb: 'FF86EFAC' } },
        bottom: { style: 'medium', color: { argb: 'FF16A34A' } },
        right: { style: 'thin', color: { argb: 'FF86EFAC' } }
      };
    });
    sRow++;
  }

  // Table 2 & 3 (only when exporting ALL months and there is data)
  if (isAll && monthStats.size > 0) {
    sRow += 2;
    sumSheet.mergeCells(sRow, 1, sRow, 6);
    const t2Banner = sumSheet.getCell(sRow, 1);
    t2Banner.value = 'ثانياً: ملخص الإنجاز حسب كل شهر';
    t2Banner.font = { name: 'Arial', size: 12, bold: true, color: { argb: 'FF0F766E' } };
    t2Banner.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFCCFBF1' } };
    t2Banner.alignment = { vertical: 'middle', horizontal: 'right', indent: 1 };
    sumSheet.getRow(sRow).height = 26;
    sRow++;

    styleTableHeaderRow(sumSheet, sRow, [
      { header: 'الشهر' },
      { header: hasStaffFilter ? 'عدد بنود الإنجاز' : 'عدد الموظفين المسجلين' },
      { header: 'عدد سجلات الإنجاز' },
      { header: 'إجمالي ساعات الإنجاز' },
      { header: 'إجمالي ساعات الدوام (حضوري)' },
      { header: 'متوسط نسبة الإنجاز' }
    ], 'FF0F766E');
    sRow++;

    const sortedMonths = Array.from(monthStats.values()).sort((a, b) => b.month.localeCompare(a.month));
    sortedMonths.forEach((ms, idx) => {
      const row = sumSheet.getRow(sRow);
      row.height = 24;
      const bg = idx % 2 === 0 ? 'FFFFFFFF' : 'FFF0FDFA';
      const attMins = attMinsByMonth[ms.month] || 0;
      const avgProg = ms.days > 0 ? Math.round(ms.progSum / ms.days) : 0;

      const vals = [
        ms.month,
        hasStaffFilter ? ms.itemsCount : ms.staffSet.size,
        ms.days,
        `${roundHours(ms.hours)} س`,
        attMins > 0 ? formatMinutes(attMins) : '-',
        `${avgProg}%`
      ];
      vals.forEach((v, cIdx) => {
        const cell = row.getCell(cIdx + 1);
        cell.value = v;
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
        cell.font = { bold: cIdx === 0 || cIdx === 3, color: { argb: cIdx === 3 ? 'FF0D9488' : 'FF0F172A' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
        cell.border = {
          top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          right: { style: 'thin', color: { argb: 'FFCBD5E1' } }
        };
      });
      sRow++;
    });

    // Table 3: Monthly breakdown per staff (only when exporting all staff)
    if (!hasStaffFilter) {
      sRow += 2;
      sumSheet.mergeCells(sRow, 1, sRow, 6);
      const t3Banner = sumSheet.getCell(sRow, 1);
      t3Banner.value = 'ثالثاً: تفصيل الإنجاز حسب الشهر والموظف';
      t3Banner.font = { name: 'Arial', size: 12, bold: true, color: { argb: 'FF334155' } };
      t3Banner.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
      t3Banner.alignment = { vertical: 'middle', horizontal: 'right', indent: 1 };
      sumSheet.getRow(sRow).height = 26;
      sRow++;

      styleTableHeaderRow(sumSheet, sRow, [
        { header: 'الشهر' },
        { header: 'اسم الموظف' },
        { header: 'عدد أيام الإنجاز' },
        { header: 'إجمالي ساعات الإنجاز' },
        { header: 'إجمالي ساعات الدوام (حضوري)' },
        { header: 'متوسط نسبة الإنجاز' }
      ], 'FF334155');
      sRow++;

      const sortedMonthStaff = Array.from(monthStaffStats.values()).sort((a, b) => {
        const cmp = b.month.localeCompare(a.month);
        return cmp !== 0 ? cmp : a.name.localeCompare(b.name, 'ar');
      });

      sortedMonthStaff.forEach((mst, idx) => {
        const row = sumSheet.getRow(sRow);
        row.height = 23;
        const bg = idx % 2 === 0 ? 'FFFFFFFF' : 'FFF8FAFC';
        const attMins = attMinsByMonthStaff[`${mst.month}__${mst.name}`] || 0;
        const avgProg = mst.days > 0 ? Math.round(mst.progSum / mst.days) : 0;

        const vals = [
          mst.month,
          mst.name,
          mst.days,
          `${roundHours(mst.hours)} س`,
          attMins > 0 ? formatMinutes(attMins) : '-',
          `${avgProg}%`
        ];
        vals.forEach((v, cIdx) => {
          const cell = row.getCell(cIdx + 1);
          cell.value = v;
          cell.alignment = { horizontal: cIdx === 1 ? 'right' : 'center', vertical: 'middle', indent: cIdx === 1 ? 1 : 0 };
          cell.font = { bold: cIdx === 0 || cIdx === 1 || cIdx === 3, color: { argb: cIdx === 3 ? 'FF0D9488' : 'FF0F172A' } };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
          cell.border = {
            top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
            left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
            bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
            right: { style: 'thin', color: { argb: 'FFCBD5E1' } }
          };
        });
        sRow++;
      });
    }
  }

  return workbook;
}

module.exports = {
  generateMonthlyExcel,
  generateAchievementsExcel,
  getDaysInMonth,
  WEEKDAY_NAMES
};
