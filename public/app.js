// ==============================================
// State & Variables
// ==============================================
let BOOTSTRAP = {
  today: new Date().toISOString().split('T')[0],
  thisMonth: new Date().toISOString().slice(0, 7),
  staffNames: [],
  offDays: [5, 6],
  isAdmin: false
};

const WEEKDAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
let currentAdminSchedule = null;
let currentAdminDay = null;
let achExportScope = 'all';
let achExportStaffScope = 'all';
let modalAchExportScope = 'all';
let modalAchExportStaffScope = 'all';
let exportStaffList = [];
let achAvailableMonthsCard = [];
let achAvailableMonthsModal = [];

// ==============================================
// Helper Functions
// ==============================================
function toast(msg, isError = false) {
  const container = document.getElementById('toastContainer');
  const t = document.createElement('div');
  t.className = `toast ${isError ? 'error' : 'success'}`;
  t.innerHTML = `<span>${isError ? '⚠️' : '✓'}</span> <span>${msg}</span>`;
  container.appendChild(t);
  setTimeout(() => {
    t.style.opacity = '0';
    t.style.transition = 'opacity 0.3s';
    setTimeout(() => t.remove(), 300);
  }, 3500);
}

async function api(path, options = {}) {
  const token = localStorage.getItem('adminToken');
  const headers = Object.assign({ 'Content-Type': 'application/json' }, options.headers || {});
  if (token) headers['x-admin-token'] = token;

  const res = await fetch(path, { ...options, headers });
  if (res.status === 401 && options.requireAuth) {
    localStorage.removeItem('adminToken');
    showAdminGate();
    throw new Error('انتهت الجلسة، يرجى تسجيل الدخول مجدداً');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'حدث خطأ في الاتصال');
  }
  return data;
}

function toMinutes(hhmm) {
  if (!hhmm) return null;
  const [h, m] = hhmm.split(':').map(Number);
  if (isNaN(h) || isNaN(m)) return null;
  return h * 60 + m;
}

function formatMinutes(mins) {
  if (!mins || mins <= 0) return '0 س و 0 د';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h > 0 && m > 0) return `${h} س و ${m} د`;
  if (h > 0) return `${h} س`;
  return `${m} د`;
}

function getNowTimeStr() {
  const now = new Date();
  const h = String(now.getHours()).padStart(2, '0');
  const m = String(now.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

// ==============================================
// Theme Toggle
// ==============================================
function initTheme() {
  const saved = localStorage.getItem('theme') || 'light';
  document.documentElement.setAttribute('data-theme', saved);
  updateThemeIcon(saved);
}

function toggleTheme() {
  const cur = document.documentElement.getAttribute('data-theme') || 'light';
  const next = cur === 'light' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', next);
  localStorage.setItem('theme', next);
  updateThemeIcon(next);
}

function updateThemeIcon(theme) {
  const btn = document.getElementById('themeToggleBtn');
  if (btn) btn.textContent = theme === 'dark' ? '☀️' : '🌙';
}

// ==============================================
// Main Navigation
// ==============================================
function switchMainView(view) {
  const staffView = document.getElementById('staffView');
  const adminView = document.getElementById('adminView');
  const navStaffBtn = document.getElementById('navStaffBtn');
  const navAdminBtn = document.getElementById('navAdminBtn');

  if (view === 'staff') {
    staffView.classList.add('active');
    adminView.classList.remove('active');
    navStaffBtn.classList.add('active');
    navAdminBtn.classList.remove('active');
  } else {
    staffView.classList.remove('active');
    adminView.classList.add('active');
    navStaffBtn.classList.remove('active');
    navAdminBtn.classList.add('active');
    checkAdminAccess();
  }
}

// ==============================================
// 1. STAFF PORTAL LOGIC
// ==============================================
function initStaffPortal() {
  const staffSelect = document.getElementById('staffSelect');
  if (!BOOTSTRAP.staffNames || BOOTSTRAP.staffNames.length === 0) {
    staffSelect.innerHTML = '<option value="">-- لا يوجد موظفون مضافون بعد (يرجى إضافتهم من لوحة الإدارة) --</option>';
  } else {
    staffSelect.innerHTML = '<option value="">-- اختر اسمك من القائمة --</option>';
    BOOTSTRAP.staffNames.forEach(name => {
      const opt = document.createElement('option');
      opt.value = name;
      opt.textContent = name;
      staffSelect.appendChild(opt);
    });
  }

  const savedStaff = localStorage.getItem('myStaffName');
  if (savedStaff && BOOTSTRAP.staffNames.includes(savedStaff)) {
    staffSelect.value = savedStaff;
  }

  const dateInput = document.getElementById('staffDate');
  dateInput.value = BOOTSTRAP.today;

  onStaffChanged();
}

async function onStaffChanged() {
  const staff = document.getElementById('staffSelect').value;
  const date = document.getElementById('staffDate').value;
  const greeting = document.getElementById('staffGreeting');

  if (staff) {
    localStorage.setItem('myStaffName', staff);
    greeting.textContent = `أهلاً بك ${staff} 👋 يمكنك تسجيل أوقات دوامك وبنود إنجازك لهذا اليوم أدناه.`;
    greeting.classList.remove('hidden');
  } else {
    greeting.classList.add('hidden');
  }

  loadStaffDataForDay(date, staff);
}

function onStaffDateChanged() {
  const staff = document.getElementById('staffSelect').value;
  const date = document.getElementById('staffDate').value;
  loadStaffDataForDay(date, staff);
}

async function loadStaffDataForDay(date, staff) {
  if (!staff || !date) {
    resetStaffInputs();
    return;
  }

  try {
    // 1. Load Day Details from API
    const res = await api(`/api/day?date=${date}&staff=${encodeURIComponent(staff)}`);
    const myItem = (res.data || []).find(x => x.staff_name === staff);

    if (myItem && myItem.attendance) {
      document.getElementById('timeIn').value = myItem.attendance.time_in || '';
      document.getElementById('timeOut').value = myItem.attendance.time_out || '';
      document.getElementById('attStatus').value = myItem.attendance.status || 'present';
      document.getElementById('attNotes').value = myItem.attendance.notes || '';
      updateDurationLive();
    } else {
      document.getElementById('timeIn').value = '';
      document.getElementById('timeOut').value = '';
      document.getElementById('attStatus').value = 'present';
      document.getElementById('attNotes').value = '';
      updateDurationLive();
    }

    if (myItem && myItem.achievement) {
      const ach = myItem.achievement;
      document.getElementById('achChallenges').value = ach.challenges || '';
      const prog = ach.rating_or_progress ?? 100;
      document.getElementById('achProgress').value = prog;
      document.getElementById('progressValBadge').textContent = `${prog}%`;

      if (Array.isArray(ach.summary_items) && ach.summary_items.length > 0) {
        renderAchItems(ach.summary_items);
      } else if (ach.summary) {
        // Parse legacy bullet points or plain text
        const lines = String(ach.summary).split('\n').map(l => l.replace(/^[•\-\*]\s*/, '').trim()).filter(Boolean);
        if (lines.length > 0) {
          const parsed = lines.map(line => {
            const m = line.match(/\(([\d\.]+)\s*س/);
            const h = m ? parseFloat(m[1]) : 0;
            const cleanText = line.replace(/\([\d\.]+\s*س.*?\)/, '').trim();
            return { text: cleanText || line, hours: h || Math.round((ach.hours / lines.length) * 10) / 10 || 1 };
          });
          renderAchItems(parsed);
        } else {
          renderAchItems([{ text: ach.summary, hours: ach.hours || 1 }]);
        }
      } else {
        renderAchItems([]);
      }

      renderTaskItems(Array.isArray(ach.tasks) ? ach.tasks : []);
    } else {
      // Check local draft
      const draftKey = `draft_${date}_${staff}`;
      const draftRaw = localStorage.getItem(draftKey);
      if (draftRaw) {
        try {
          const draft = JSON.parse(draftRaw);
          document.getElementById('achChallenges').value = draft.challenges || '';
          const prog = draft.rating_or_progress ?? 100;
          document.getElementById('achProgress').value = prog;
          document.getElementById('progressValBadge').textContent = `${draft.rating_or_progress ?? 100}%`;
          if (Array.isArray(draft.summary_items) && draft.summary_items.length > 0) {
            renderAchItems(draft.summary_items);
          } else {
            renderAchItems([]);
          }
          renderTaskItems(draft.tasks || []);
        } catch (_) {
          resetAchInputs();
        }
      } else {
        resetAchInputs();
      }
    }
  } catch (err) {
    console.error('Error loading staff day:', err);
  }
}

function resetStaffInputs() {
  document.getElementById('timeIn').value = '';
  document.getElementById('timeOut').value = '';
  document.getElementById('attStatus').value = 'present';
  document.getElementById('attNotes').value = '';
  document.getElementById('liveDurationBadge').textContent = '0 س و 0 د';
  resetAchInputs();
}

function resetAchInputs() {
  document.getElementById('achChallenges').value = '';
  document.getElementById('achProgress').value = 100;
  document.getElementById('progressValBadge').textContent = '100%';
  const hiddenHours = document.getElementById('achHours');
  if (hiddenHours) hiddenHours.value = 0;
  const liveBadge = document.getElementById('liveAchHoursBadge');
  if (liveBadge) liveBadge.textContent = '0 س إنجاز';
  renderAchItems([]);
  document.getElementById('tasksContainer').innerHTML = '';
  // Start with 1 blank task row
  addTaskRow();
}

function setNow(fieldId) {
  document.getElementById(fieldId).value = getNowTimeStr();
  updateDurationLive();
}

function updateDurationLive() {
  const tin = document.getElementById('timeIn').value;
  const tout = document.getElementById('timeOut').value;
  const badge = document.getElementById('liveDurationBadge');

  const inM = toMinutes(tin);
  const outM = toMinutes(tout);

  if (inM !== null && outM !== null && outM >= inM) {
    const diff = outM - inM;
    badge.textContent = `مدة الدوام: ${formatMinutes(diff)}`;
    badge.className = 'badge badge-success';
  } else if (inM !== null && outM !== null && outM < inM) {
    badge.textContent = 'وقت الخروج قبل الدخول!';
    badge.className = 'badge badge-danger';
  } else {
    badge.textContent = '0 س و 0 د';
    badge.className = 'badge badge-neutral';
  }
}

function onProgressSlider(val) {
  document.getElementById('progressValBadge').textContent = `${val}%`;
}

// ==============================================
// 1.1 ACHIEVEMENT ITEMS (بنود الإنجاز وساعاتها)
// ==============================================
function addAchItemRow(data = {}) {
  const container = document.getElementById('achItemsContainer');
  if (!container) return;
  const idx = container.children.length + 1;

  const row = document.createElement('div');
  row.className = 'ach-item-card';

  const textVal = data.text || data.title || '';
  const hoursVal = (data.hours !== undefined && data.hours !== null && data.hours !== '') ? Number(data.hours) : '';

  const predefined = ['0.5', '1', '1.5', '2', '2.5', '3', '3.5', '4', '4.5', '5', '6', '7', '8'];
  const isPredefined = predefined.includes(String(hoursVal));
  const selectVal = isPredefined ? String(hoursVal) : (hoursVal ? 'custom' : '');

  row.innerHTML = `
    <div class="ach-item-main">
      <span class="ach-item-idx">${idx}.</span>
      <input type="text" class="form-control ach-item-text" placeholder="اكتب ما أنجزته هنا (مثال: تدريب الشعبة الأولى على التطبيق)..." value="${escapeHtml(textVal)}" required>
      <div class="ach-hours-picker-wrap" title="اختر أو حدد عدد الساعات المستغرقة">
        <span class="ach-hours-icon">⏱️</span>
        <select class="form-control ach-hours-select" onchange="onAchItemSelectHours(this)">
          <option value="">اختر الساعات *</option>
          <option value="0.5" ${selectVal === '0.5' ? 'selected' : ''}>0.5 ساعة (30 د)</option>
          <option value="1" ${selectVal === '1' ? 'selected' : ''}>1 ساعة</option>
          <option value="1.5" ${selectVal === '1.5' ? 'selected' : ''}>1.5 ساعة</option>
          <option value="2" ${selectVal === '2' ? 'selected' : ''}>2 ساعة</option>
          <option value="2.5" ${selectVal === '2.5' ? 'selected' : ''}>2.5 ساعة</option>
          <option value="3" ${selectVal === '3' ? 'selected' : ''}>3 ساعات</option>
          <option value="3.5" ${selectVal === '3.5' ? 'selected' : ''}>3.5 ساعة</option>
          <option value="4" ${selectVal === '4' ? 'selected' : ''}>4 ساعات</option>
          <option value="4.5" ${selectVal === '4.5' ? 'selected' : ''}>4.5 ساعة</option>
          <option value="5" ${selectVal === '5' ? 'selected' : ''}>5 ساعات</option>
          <option value="6" ${selectVal === '6' ? 'selected' : ''}>6 ساعات</option>
          <option value="7" ${selectVal === '7' ? 'selected' : ''}>7 ساعات</option>
          <option value="8" ${selectVal === '8' ? 'selected' : ''}>8 ساعات</option>
          <option value="custom" ${selectVal === 'custom' ? 'selected' : ''}>أخرى (يدوي)...</option>
        </select>
        <input type="number" step="0.25" min="0.1" max="24" class="form-control ach-hours-custom ${selectVal === 'custom' ? '' : 'hidden'}" placeholder="ساعات *" value="${selectVal === 'custom' ? hoursVal : ''}" oninput="recalcAchItemsTotalHours()">
        <span class="ach-hours-unit">س</span>
      </div>
      <button type="button" class="ach-item-delete-btn" onclick="removeAchItemRow(this)" title="حذف هذا الإنجاز">&times;</button>
    </div>
  `;

  container.appendChild(row);
  reIndexAchItems();
  recalcAchItemsTotalHours();
}

function onAchItemSelectHours(selectEl) {
  const wrap = selectEl.closest('.ach-hours-picker-wrap');
  const customInp = wrap.querySelector('.ach-hours-custom');
  if (selectEl.value === 'custom') {
    customInp.classList.remove('hidden');
    customInp.focus();
  } else {
    customInp.classList.add('hidden');
    customInp.value = '';
  }
  recalcAchItemsTotalHours();
  saveLocalDraft();
}

function getAchItemHours(rowEl) {
  const selectEl = rowEl.querySelector('.ach-hours-select');
  if (!selectEl) return 0;
  if (selectEl.value === 'custom') {
    const customInp = rowEl.querySelector('.ach-hours-custom');
    return parseFloat(customInp ? customInp.value : 0) || 0;
  }
  return parseFloat(selectEl.value) || 0;
}

function removeAchItemRow(btn) {
  const row = btn.closest('.ach-item-card');
  if (row) row.remove();
  const container = document.getElementById('achItemsContainer');
  if (container && container.children.length === 0) {
    addAchItemRow();
  } else {
    reIndexAchItems();
    recalcAchItemsTotalHours();
  }
  saveLocalDraft();
}

function reIndexAchItems() {
  const container = document.getElementById('achItemsContainer');
  if (!container) return;
  Array.from(container.children).forEach((child, i) => {
    const idxEl = child.querySelector('.ach-item-idx');
    if (idxEl) idxEl.textContent = `${i + 1}.`;
  });
}

function recalcAchItemsTotalHours() {
  const container = document.getElementById('achItemsContainer');
  if (!container) return;
  let total = 0;
  container.querySelectorAll('.ach-item-card').forEach(row => {
    total += getAchItemHours(row);
  });
  total = Math.round(total * 100) / 100;

  const totalBadge = document.getElementById('achItemsTotalBadge');
  if (totalBadge) {
    totalBadge.textContent = `⏱️ إجمالي ساعات الإنجاز: ${total} س`;
    totalBadge.className = total > 0 ? 'badge badge-primary' : 'badge badge-neutral';
  }

  const liveBadge = document.getElementById('liveAchHoursBadge');
  if (liveBadge) {
    liveBadge.textContent = `${total} س إنجاز`;
    liveBadge.className = total > 0 ? 'badge badge-primary' : 'badge badge-neutral';
  }

  const hiddenHours = document.getElementById('achHours');
  if (hiddenHours) hiddenHours.value = total;
}

function collectAchItemsData() {
  const container = document.getElementById('achItemsContainer');
  if (!container) return [];
  const items = [];
  container.querySelectorAll('.ach-item-card').forEach(row => {
    const textInp = row.querySelector('.ach-item-text');
    const text = textInp ? textInp.value.trim() : '';
    const hours = getAchItemHours(row);
    if (text || hours > 0) {
      items.push({ text, hours });
    }
  });
  return items;
}

function renderAchItems(items) {
  const container = document.getElementById('achItemsContainer');
  if (!container) return;
  container.innerHTML = '';
  if (!items || items.length === 0) {
    addAchItemRow();
    return;
  }
  items.forEach(it => addAchItemRow(it));
  recalcAchItemsTotalHours();
}

function copyAchItemsToTasks() {
  const achItems = collectAchItemsData();
  if (!achItems || achItems.length === 0) {
    toast('لا توجد بنود إنجاز لنسخها!', true);
    return;
  }
  const tasksContainer = document.getElementById('tasksContainer');
  tasksContainer.innerHTML = '';
  achItems.forEach(it => {
    addTaskRow({
      title: it.text,
      hours: it.hours,
      status: 'completed',
      notes: ''
    });
  });
  toast('تم نسخ بنود الإنجاز إلى جدول المهام بنجاح! ✓');
  saveLocalDraft();
}

// ==============================================
// 1.2 TASKS MANIPULATION (بنود المهام وحالاتها)
// ==============================================
function addTaskRow(data = {}) {
  const container = document.getElementById('tasksContainer');
  const idx = container.children.length + 1;

  const item = document.createElement('div');
  item.className = 'task-item';

  const defaultStatus = data.status || 'completed';
  const hoursVal = (data.hours !== undefined && data.hours !== null && data.hours !== '') ? data.hours : '';

  item.innerHTML = `
    <div class="task-top-row">
      <span class="task-idx">${idx}.</span>
      <input type="text" class="form-control task-input" placeholder="اسم المهمة أو البند المنجز..." value="${escapeHtml(data.title || '')}">
      <div class="task-hours-wrap" title="عدد ساعات المهمة">
        <span class="task-hours-icon">⏱️</span>
        <input type="number" step="0.25" min="0.1" max="24" class="form-control task-hours-input" placeholder="الساعات" value="${hoursVal}" oninput="recalcTasksTotalHours()">
        <span class="task-hours-unit">س</span>
      </div>
      <button type="button" class="task-delete-btn" onclick="removeTaskRow(this)" title="حذف المهمة">&times;</button>
    </div>
    <div class="task-bottom-row">
      <div class="status-chips-group">
        <button type="button" class="status-chip completed ${defaultStatus === 'completed' ? 'active' : ''}" onclick="pickStatus(this, 'completed')">✓ مكتمل</button>
        <button type="button" class="status-chip in_progress ${defaultStatus === 'in_progress' ? 'active' : ''}" onclick="pickStatus(this, 'in_progress')">⏳ قيد التنفيذ</button>
        <button type="button" class="status-chip pending ${defaultStatus === 'pending' ? 'active' : ''}" onclick="pickStatus(this, 'pending')">⚠️ معلق</button>
      </div>
      <input type="text" class="form-control task-note-input" placeholder="ملاحظة إضافية عن البند (اختياري)..." value="${escapeHtml(data.notes || '')}">
    </div>
  `;

  container.appendChild(item);
  reIndexTasks();
  recalcTasksTotalHours();
}

function removeTaskRow(btn) {
  const row = btn.closest('.task-item');
  if (row) row.remove();
  reIndexTasks();
  recalcTasksTotalHours();
  saveLocalDraft();
}

function reIndexTasks() {
  const container = document.getElementById('tasksContainer');
  Array.from(container.children).forEach((child, i) => {
    const idxEl = child.querySelector('.task-idx');
    if (idxEl) idxEl.textContent = `${i + 1}.`;
  });
}

function pickStatus(btn, status) {
  const group = btn.closest('.status-chips-group');
  group.querySelectorAll('.status-chip').forEach(c => c.classList.remove('active'));
  btn.classList.add('active');
  saveLocalDraft();
}

function renderTaskItems(tasks) {
  const container = document.getElementById('tasksContainer');
  container.innerHTML = '';
  if (!tasks || tasks.length === 0) {
    return;
  }
  tasks.forEach(t => addTaskRow(t));
  recalcTasksTotalHours();
}

function collectTasksData() {
  const container = document.getElementById('tasksContainer');
  const tasks = [];
  container.querySelectorAll('.task-item').forEach(item => {
    const title = item.querySelector('.task-input').value.trim();
    if (!title) return;
    const hours = parseFloat(item.querySelector('.task-hours-input').value) || 0;
    const activeChip = item.querySelector('.status-chip.active');
    const status = activeChip ? (activeChip.classList.contains('completed') ? 'completed' : activeChip.classList.contains('in_progress') ? 'in_progress' : 'pending') : 'completed';
    const notes = item.querySelector('.task-note-input').value.trim();
    tasks.push({ title, hours, status, notes });
  });
  return tasks;
}

function recalcTasksTotalHours() {
  const container = document.getElementById('tasksContainer');
  let total = 0;
  container.querySelectorAll('.task-hours-input').forEach(inp => {
    const v = parseFloat(inp.value);
    if (!isNaN(v) && v > 0) {
      total += v;
    }
  });

  total = Math.round(total * 100) / 100;
  const badge = document.getElementById('tasksHoursBadge');
  if (badge) {
    badge.textContent = `ساعات المهام: ${total} س`;
    badge.className = total > 0 ? 'badge badge-primary' : 'badge badge-neutral';
  }
}

function escapeHtml(str) {
  return String(str || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

async function saveStaffWorkAndAchievement() {
  const staff = document.getElementById('staffSelect').value;
  const date = document.getElementById('staffDate').value;
  const timeIn = document.getElementById('timeIn').value;
  const timeOut = document.getElementById('timeOut').value;
  const status = document.getElementById('attStatus').value;
  const attNotes = document.getElementById('attNotes').value;

  const challenges = document.getElementById('achChallenges').value.trim();
  const rating_or_progress = parseInt(document.getElementById('achProgress').value, 10);
  
  const achItems = collectAchItemsData();
  let tasks = collectTasksData();

  if (!staff) {
    toast('يرجى اختيار اسم الموظف أولاً', true);
    document.getElementById('staffSelect').focus();
    return;
  }
  if (!date) {
    toast('يرجى تحديد التاريخ', true);
    return;
  }
  if (!achItems || achItems.length === 0) {
    toast('⚠️ إجباري: يرجى إضافة بند إنجاز واحد على الأقل', true);
    return;
  }
  for (let i = 0; i < achItems.length; i++) {
    const it = achItems[i];
    if (!it.text) {
      toast(`⚠️ إجباري: يرجى كتابة نص الإنجاز للبند رقم ${i + 1}`, true);
      return;
    }
    if (!it.hours || it.hours <= 0) {
      toast(`⚠️ إجباري: يرجى اختيار أو كتابة عدد الساعات للبند رقم ${i + 1} ("${it.text}")`, true);
      return;
    }
  }

  const totalAchHours = Math.round(achItems.reduce((acc, it) => acc + it.hours, 0) * 100) / 100;

  // لا نكرر بنود الإنجاز إلى المهام نهائياً - المهام للمهام الفعلية فقط إذا أضافها الموظف
  if (!tasks) {
    tasks = [];
  }
  for (let i = 0; i < tasks.length; i++) {
    if (tasks[i].title && (!tasks[i].hours || tasks[i].hours <= 0)) {
      toast(`⚠️ يرجى تحديد عدد الساعات للمهمة: "${tasks[i].title}"`, true);
      return;
    }
  }

  const btn = document.getElementById('saveStaffAllBtn');
  btn.disabled = true;
  btn.innerHTML = '<span>⏳</span> جاري الحفظ...';

  try {
    // 1. Save Attendance
    await api('/api/attendance', {
      method: 'POST',
      body: JSON.stringify({
        date,
        staff_name: staff,
        time_in: timeIn,
        time_out: timeOut,
        status,
        notes: attNotes
      })
    });

    // 2. Save Achievement
    await api('/api/achievement', {
      method: 'POST',
      body: JSON.stringify({
        date,
        staff_name: staff,
        summary_items: achItems,
        challenges,
        rating_or_progress,
        hours: totalAchHours,
        tasks
      })
    });

    // Clear local draft
    localStorage.removeItem(`draft_${date}_${staff}`);
    toast('تم حفظ الدوام والإنجاز اليومي بنجاح! ✓');
  } catch (err) {
    toast(err.message || 'فشل الحفظ', true);
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<span>💾</span> حفظ الدوام والإنجاز اليومي';
  }
}

// ==============================================
// 2. ADMIN PORTAL LOGIC
// ==============================================
async function checkAdminAccess() {
  const token = localStorage.getItem('adminToken');
  if (!token) {
    showAdminGate();
    return;
  }
  try {
    const res = await api('/api/me');
    if (res.isAdmin) {
      showAdminContent();
    } else {
      showAdminGate();
    }
  } catch (_) {
    showAdminGate();
  }
}

function showAdminGate() {
  document.getElementById('adminLoginGate').classList.remove('hidden');
  document.getElementById('adminContent').classList.add('hidden');
  document.getElementById('adminPasswordInput').focus();
}

function showAdminContent() {
  document.getElementById('adminLoginGate').classList.add('hidden');
  document.getElementById('adminContent').classList.remove('hidden');

  document.getElementById('adminMonthPicker').value = BOOTSTRAP.thisMonth;
  document.getElementById('exportMonthPicker').value = BOOTSTRAP.thisMonth;
  document.getElementById('printDatePicker').value = BOOTSTRAP.today;
  const achMonthPicker = document.getElementById('achExportMonthPicker');
  if (achMonthPicker) achMonthPicker.value = BOOTSTRAP.thisMonth;
  const modalAchMonthPicker = document.getElementById('modalAchExportMonthPicker');
  if (modalAchMonthPicker) modalAchMonthPicker.value = BOOTSTRAP.thisMonth;

  populateAchExportStaffSelectors();
  loadAdminSchedule();
  loadAvailableAchMonthsFor('both');
}

async function handleAdminLogin(e) {
  e.preventDefault();
  const pw = document.getElementById('adminPasswordInput').value;
  if (!pw) return;

  try {
    const res = await api('/api/login', {
      method: 'POST',
      body: JSON.stringify({ password: pw })
    });
    if (res.token) {
      localStorage.setItem('adminToken', res.token);
      toast('مرحباً بك في لوحة الإدارة');
      showAdminContent();
    }
  } catch (err) {
    toast(err.message || 'كلمة المرور غير صحيحة', true);
  }
}

async function handleAdminLogout() {
  try {
    await api('/api/logout', { method: 'POST' });
  } catch (_) {}
  localStorage.removeItem('adminToken');
  showAdminGate();
  toast('تم تسجيل الخروج بنجاح');
}

function switchAdminTab(subTab) {
  document.querySelectorAll('.subtab-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.sub === subTab);
  });
  document.querySelectorAll('.subtab-content').forEach(c => {
    c.classList.remove('active');
  });

  if (subTab === 'sched') {
    document.getElementById('subTabSched').classList.add('active');
    loadAdminSchedule();
  } else if (subTab === 'ach') {
    document.getElementById('subTabAch').classList.add('active');
    loadAdminAchievements();
  } else if (subTab === 'export') {
    document.getElementById('subTabExport').classList.add('active');
    populateAchExportStaffSelectors();
    loadAvailableAchMonthsFor('card');
  } else if (subTab === 'settings') {
    document.getElementById('subTabSettings').classList.add('active');
    loadSettingsTab();
  }
}

// ----------------------------------------------
// Admin Schedule Tab
// ----------------------------------------------
async function loadAdminSchedule() {
  const month = document.getElementById('adminMonthPicker').value || BOOTSTRAP.thisMonth;
  try {
    const data = await api(`/api/schedule?month=${month}`);
    currentAdminSchedule = data;

    // Setup Day Dropdown
    const daySelect = document.getElementById('adminDaySelect');
    daySelect.innerHTML = '';

    const workingDays = (data.days || []).filter(d => !data.offDays.includes(d.dayIndex));
    workingDays.forEach(d => {
      const opt = document.createElement('option');
      opt.value = d.iso;
      // Count attended
      const attMap = data.attendance[d.iso] || {};
      const attendedCount = Object.values(attMap).filter(a => a.time_in || a.time_out).length;
      opt.textContent = `${d.dayName} ${d.iso} ${attendedCount > 0 ? `(${attendedCount} حضور)` : ''}`;
      daySelect.appendChild(opt);
    });

    // Default select today if in this month, or first day
    if (!currentAdminDay || !workingDays.some(d => d.iso === currentAdminDay)) {
      const hasToday = workingDays.some(d => d.iso === BOOTSTRAP.today);
      currentAdminDay = hasToday ? BOOTSTRAP.today : (workingDays[0] ? workingDays[0].iso : null);
    }

    if (currentAdminDay) {
      daySelect.value = currentAdminDay;
    }

    renderAdminDayTable();
    renderMonthTotals(data.totals);
  } catch (err) {
    toast(err.message, true);
  }
}

function changeAdminMonth(step) {
  const picker = document.getElementById('adminMonthPicker');
  const [y, m] = picker.value.split('-').map(Number);
  const dt = new Date(y, m - 1 + step, 1);
  picker.value = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
  loadAdminSchedule();
}

function stepAdminDay(step) {
  const select = document.getElementById('adminDaySelect');
  const nextIdx = select.selectedIndex + step;
  if (nextIdx >= 0 && nextIdx < select.options.length) {
    select.selectedIndex = nextIdx;
    onAdminDayChanged();
  }
}

function onAdminDayChanged() {
  currentAdminDay = document.getElementById('adminDaySelect').value;
  renderAdminDayTable();
}

function renderAdminDayTable() {
  if (!currentAdminSchedule || !currentAdminDay) return;
  const dayObj = currentAdminSchedule.days.find(d => d.iso === currentAdminDay);
  document.getElementById('currentDayTitle').textContent = `حضور وانصراف: ${dayObj ? dayObj.dayName : ''} ${currentAdminDay}`;

  const tbody = document.getElementById('dayAttendanceTbody');
  tbody.innerHTML = '';

  if (!currentAdminSchedule.staffNames || currentAdminSchedule.staffNames.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;padding:25px;color:var(--text-muted)">لا يوجد موظفون مضافون بعد. يرجى التوجه إلى تبويب <strong>«الإعدادات والأسماء»</strong> لإضافة أسماء الموظفين.</td></tr>';
    return;
  }

  const dayAttMap = currentAdminSchedule.attendance[currentAdminDay] || {};

  currentAdminSchedule.staffNames.forEach(name => {
    const att = dayAttMap[name] || { time_in: '', time_out: '', total_minutes: 0, notes: '', status: 'present' };
    const tr = document.createElement('tr');
    tr.dataset.staff = name;

    tr.innerHTML = `
      <td><strong>${escapeHtml(name)}</strong></td>
      <td>
        <input type="time" class="form-control att-in" value="${att.time_in || ''}" onchange="recalcRowDuration(this)">
      </td>
      <td>
        <input type="time" class="form-control att-out" value="${att.time_out || ''}" onchange="recalcRowDuration(this)">
      </td>
      <td>
        <span class="duration-chip">${formatMinutes(att.total_minutes)}</span>
      </td>
      <td>
        <input type="text" class="form-control att-note" placeholder="ملاحظة..." value="${escapeHtml(att.notes || '')}">
      </td>
    `;
    tbody.appendChild(tr);
  });
}

function recalcRowDuration(input) {
  const tr = input.closest('tr');
  const inVal = tr.querySelector('.att-in').value;
  const outVal = tr.querySelector('.att-out').value;
  const chip = tr.querySelector('.duration-chip');

  const inM = toMinutes(inVal);
  const outM = toMinutes(outVal);
  if (inM !== null && outM !== null && outM >= inM) {
    chip.textContent = formatMinutes(outM - inM);
    chip.style.background = 'var(--primary-light)';
    chip.style.color = 'var(--primary)';
  } else if (inM !== null && outM !== null && outM < inM) {
    chip.textContent = 'خطأ بالوقت';
    chip.style.background = 'var(--danger-light)';
    chip.style.color = 'var(--danger)';
  } else {
    chip.textContent = '0 س و 0 د';
  }
}

async function saveAdminDayAttendance() {
  if (!currentAdminDay) return;
  const tbody = document.getElementById('dayAttendanceTbody');
  const entries = [];

  tbody.querySelectorAll('tr').forEach(tr => {
    const staff_name = tr.dataset.staff;
    const time_in = tr.querySelector('.att-in').value;
    const time_out = tr.querySelector('.att-out').value;
    const notes = tr.querySelector('.att-note').value;
    entries.push({ staff_name, time_in, time_out, notes });
  });

  try {
    await api('/api/attendance/bulk', {
      method: 'POST',
      body: JSON.stringify({ date: currentAdminDay, entries })
    });
    toast('تم حفظ جدول اليوم وتحديث المجموع بنجاح! ✓');
    loadAdminSchedule(); // Reload to refresh totals
  } catch (err) {
    toast(err.message, true);
  }
}

function renderMonthTotals(totals) {
  const container = document.getElementById('monthTotalsContainer');
  container.innerHTML = '';
  const month = document.getElementById('adminMonthPicker').value || BOOTSTRAP.thisMonth;
  document.getElementById('monthTotalsBadge').textContent = `شهر ${month}`;

  const entries = Object.entries(totals || {});
  if (entries.length === 0) {
    container.innerHTML = '<p class="muted" style="padding:10px 0;">لا توجد بيانات دوام مسجلة لهذا الشهر.</p>';
    return;
  }

  entries.forEach(([name, data]) => {
    const card = document.createElement('div');
    card.className = 'total-chip-card';
    card.innerHTML = `
      <div>
        <strong>${escapeHtml(name)}</strong>
        <div style="font-size:11px;color:var(--text-muted)">داوم ${data.days_attended || 0} يوم</div>
      </div>
      <span>${data.formatted}</span>
    `;
    container.appendChild(card);
  });
}

// ----------------------------------------------
// Admin Achievements Tab
// ----------------------------------------------
async function loadAdminAchievements() {
  const date = document.getElementById('achFilterDate').value;
  const staff = document.getElementById('achFilterStaff').value;
  const month = document.getElementById('adminMonthPicker').value || BOOTSTRAP.thisMonth;

  // Populate staff filter if empty
  const filterSel = document.getElementById('achFilterStaff');
  if (filterSel.options.length <= 1) {
    filterSel.innerHTML = '<option value="all">كل الموظفين</option>';
    BOOTSTRAP.staffNames.forEach(name => {
      const opt = document.createElement('option');
      opt.value = name;
      opt.textContent = name;
      filterSel.appendChild(opt);
    });
  }

  let url = `/api/achievements?month=${month}`;
  if (date) url += `&date=${date}`;
  if (staff && staff !== 'all') url += `&staff=${encodeURIComponent(staff)}`;

  try {
    const res = await api(url);
    renderAchievementsList(res.data || []);
  } catch (err) {
    toast(err.message, true);
  }
}

function clearAchFilters() {
  document.getElementById('achFilterDate').value = '';
  document.getElementById('achFilterStaff').value = 'all';
  loadAdminAchievements();
}

function renderAchievementsList(list) {
  const container = document.getElementById('achievementsListContainer');
  container.innerHTML = '';

  if (!list || list.length === 0) {
    container.innerHTML = `
      <div class="card" style="text-align:center;padding:40px;">
        <span style="font-size:36px">📭</span>
        <h4 style="margin-top:10px;">لا توجد سجلات إنجاز مطابقة للبحث</h4>
        <p class="muted">لم يتم إدخال إنجازات في التاريخ أو للموظف المحدد بعد.</p>
      </div>
    `;
    return;
  }

  list.forEach(ach => {
    const dt = new Date(`${ach.date}T12:00:00`);
    const dayName = WEEKDAYS[dt.getDay()] || '';

    const card = document.createElement('div');
    card.className = 'ach-card';

    // Tasks list HTML
    let tasksHtml = '';
    if (Array.isArray(ach.tasks) && ach.tasks.length > 0) {
      tasksHtml = `
        <div style="margin-top:10px;">
          <strong style="font-size:12px;color:var(--text-muted);display:block;margin-bottom:4px;">المهام التفصيلية:</strong>
          <ul class="ach-tasks-list">
            ${ach.tasks.map(t => {
              const stMap = {
                completed: '<span class="badge badge-success">✓ مكتمل</span>',
                in_progress: '<span class="badge badge-primary">⏳ قيد التنفيذ</span>',
                pending: '<span class="badge badge-warning">⚠️ معلق</span>'
              };
              const hoursBadge = (t.hours !== undefined && t.hours !== null && t.hours !== '') 
                ? `<span class="badge badge-neutral" style="font-weight:700;font-size:11px;">⏱️ ${t.hours} س</span>` 
                : '';
              return `
                <li class="ach-task-row">
                  ${stMap[t.status] || ''}
                  <strong>${escapeHtml(t.title)}</strong>
                  ${hoursBadge}
                  ${t.notes ? `<span class="muted">(${escapeHtml(t.notes)})</span>` : ''}
                </li>
              `;
            }).join('')}
          </ul>
        </div>
      `;
    }

    let summaryHtml = '';
    if (Array.isArray(ach.summary_items) && ach.summary_items.length > 0) {
      summaryHtml = `
        <div class="ach-summary-text">
          <strong>بنود الإنجاز لليوم:</strong>
          <ul class="ach-summary-items-list" style="margin:6px 0 0 0; padding-right:20px; list-style-type:circle;">
            ${ach.summary_items.map(it => `
              <li style="margin-bottom:4px;">
                <strong>${escapeHtml(it.text)}</strong>
                <span class="badge badge-neutral" style="font-weight:700;font-size:11px;margin-right:6px;">⏱️ ${it.hours} س</span>
              </li>
            `).join('')}
          </ul>
        </div>
      `;
    } else {
      summaryHtml = `
        <div class="ach-summary-text">
          <strong>الملخص العام:</strong> ${escapeHtml(ach.summary || '-')}
        </div>
      `;
    }

    card.innerHTML = `
      <div class="ach-card-header">
        <div class="ach-card-staff">
          <h4>${escapeHtml(ach.staff_name)}</h4>
          <span class="badge badge-neutral">📅 ${dayName} ${ach.date}</span>
        </div>
        <div class="ach-card-meta">
          <span class="badge badge-primary">إنجاز الخطة: ${ach.rating_or_progress ?? 100}%</span>
          <button class="btn btn-outline small" style="color:var(--danger);border-color:transparent" onclick="deleteAchRecord(${ach.id})">حذف 🗑️</button>
        </div>
      </div>
      ${summaryHtml}
      ${tasksHtml}
      ${ach.challenges ? `
        <div class="ach-challenges-box">
          <strong>معوقات أو ملاحظات:</strong> ${escapeHtml(ach.challenges)}
        </div>
      ` : ''}
    `;

    container.appendChild(card);
  });
}

async function deleteAchRecord(id) {
  if (!confirm('هل أنت متأكد من حذف هذا السجل نهائياً؟')) return;
  try {
    await api(`/api/achievements/${id}`, { method: 'DELETE' });
    toast('تم حذف السجل');
    loadAdminAchievements();
  } catch (err) {
    toast(err.message, true);
  }
}

// ----------------------------------------------
// Print & Export
// ----------------------------------------------
function downloadExcel() {
  const month = document.getElementById('exportMonthPicker').value || BOOTSTRAP.thisMonth;
  window.location.href = `/api/export/excel?month=${month}&token=${encodeURIComponent(localStorage.getItem('adminToken') || '')}`;
}

function getEffectiveExportStaffList() {
  const merged = [];
  const seen = new Set();
  const sources = [BOOTSTRAP.staffNames || [], exportStaffList || []];
  sources.forEach(list => {
    list.forEach(name => {
      const clean = String(name || '').trim();
      if (clean && !seen.has(clean)) {
        seen.add(clean);
        merged.push(clean);
      }
    });
  });
  return merged;
}

function populateAchExportStaffSelectors() {
  const staffList = getEffectiveExportStaffList();
  ['achExportStaffPicker', 'modalAchExportStaffPicker'].forEach(selectId => {
    const sel = document.getElementById(selectId);
    if (!sel) return;
    const prevVal = sel.value;
    sel.innerHTML = '<option value="">-- اختر الموظف --</option>';
    staffList.forEach(name => {
      const opt = document.createElement('option');
      opt.value = name;
      opt.textContent = name;
      sel.appendChild(opt);
    });
    if (prevVal && staffList.includes(prevVal)) {
      sel.value = prevVal;
    }
  });
}

function getTargetExportConfig(target) {
  const isModal = target === 'modal';
  const monthScope = isModal ? modalAchExportScope : achExportScope;
  const staffScope = isModal ? modalAchExportStaffScope : achExportStaffScope;
  const monthPicker = document.getElementById(isModal ? 'modalAchExportMonthPicker' : 'achExportMonthPicker');
  const staffPicker = document.getElementById(isModal ? 'modalAchExportStaffPicker' : 'achExportStaffPicker');
  const staff = staffScope === 'one' ? (staffPicker ? staffPicker.value : '') : 'all';
  return {
    isModal,
    monthScope,
    staffScope,
    month: monthPicker ? monthPicker.value : '',
    staff,
    monthPickerId: isModal ? 'modalAchExportMonthPicker' : 'achExportMonthPicker',
    chipsId: isModal ? 'modalAchAvailableMonthsChips' : 'achAvailableMonthsChips',
    summaryId: isModal ? 'modalAchExportAllSummary' : 'achExportAllSummary',
    btnId: isModal ? 'modalDownloadAchExcelBtn' : 'downloadAchExcelBtn'
  };
}

async function loadAvailableAchMonthsFor(target = 'both') {
  if (target === 'both') {
    await Promise.all([loadAvailableAchMonthsFor('card'), loadAvailableAchMonthsFor('modal')]);
    return;
  }

  const cfg = getTargetExportConfig(target);
  const queryStaff = cfg.staffScope === 'one' && cfg.staff ? cfg.staff : 'all';

  try {
    const res = await api(`/api/achievements/months?staff=${encodeURIComponent(queryStaff)}`);
    const months = Array.isArray(res.data) ? res.data : [];
    if (Array.isArray(res.staffList)) {
      exportStaffList = res.staffList;
      populateAchExportStaffSelectors();
    }
    if (cfg.isModal) {
      achAvailableMonthsModal = months;
    } else {
      achAvailableMonthsCard = months;
    }
    renderAchExportUI(target);
  } catch (err) {
    console.warn('Failed to load available achievement months:', err);
  }
}

function renderMonthQuickChips(containerId, pickerId, monthsList, onPickCallback) {
  const container = document.getElementById(containerId);
  const picker = document.getElementById(pickerId);
  if (!container || !picker) return;

  container.innerHTML = '';
  if (!monthsList || !monthsList.length) return;

  monthsList.forEach(item => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `month-quick-chip ${picker.value === item.month ? 'active' : ''}`;
    btn.textContent = `${item.month} (${item.count})`;
    btn.title = `شهر ${item.month}: ${item.count} سجل (${item.total_hours} س)`;
    btn.onclick = () => {
      picker.value = item.month;
      if (typeof onPickCallback === 'function') onPickCallback();
    };
    container.appendChild(btn);
  });
}

function renderAchExportUI(target) {
  const cfg = getTargetExportConfig(target);
  const monthsList = cfg.isModal ? achAvailableMonthsModal : achAvailableMonthsCard;
  const summaryEl = document.getElementById(cfg.summaryId);
  const btn = document.getElementById(cfg.btnId);
  const staffLabel = cfg.staffScope === 'one' ? (cfg.staff || '') : 'كل الموظفين';

  // Render quick-select month chips
  renderMonthQuickChips(
    cfg.chipsId,
    cfg.monthPickerId,
    monthsList,
    () => renderAchExportUI(target)
  );

  // Update summary hint box
  if (summaryEl) {
    if (cfg.staffScope === 'one' && !cfg.staff) {
      summaryEl.textContent = 'يرجى اختيار الموظف المطلوب من القائمة أعلاه.';
    } else if (cfg.monthScope === 'all') {
      const totalRecords = monthsList.reduce((acc, m) => acc + (m.count || 0), 0);
      const totalHours = Math.round(monthsList.reduce((acc, m) => acc + (m.total_hours || 0), 0) * 100) / 100;
      if (monthsList.length > 0) {
        summaryEl.textContent = cfg.staffScope === 'one'
          ? `متاح للموظف (${cfg.staff}): ${monthsList.length} شهر — إجمالي ${totalRecords} سجل إنجاز (${totalHours} س)`
          : `متاح لكل الموظفين: ${monthsList.length} شهر — إجمالي ${totalRecords} سجل إنجاز (${totalHours} س)`;
      } else {
        summaryEl.textContent = cfg.staffScope === 'one'
          ? `لا توجد سجلات إنجاز مسجلة للموظف (${cfg.staff}) بعد.`
          : 'لا توجد سجلات إنجاز مسجلة في النظام بعد.';
      }
    } else {
      const mVal = cfg.month || BOOTSTRAP.thisMonth;
      const found = monthsList.find(item => item.month === mVal);
      if (found) {
        summaryEl.textContent = `شهر ${mVal} (${staffLabel}): ${found.count} سجل إنجاز (${found.total_hours} س)`;
      } else {
        summaryEl.textContent = `لا توجد سجلات إنجاز لشهر ${mVal} (${staffLabel}).`;
      }
    }
  }

  // Update action button label
  if (btn) {
    if (cfg.staffScope === 'one' && !cfg.staff) {
      btn.innerHTML = cfg.monthScope === 'all'
        ? '<span>📥</span> تنزيل الإنجاز (اختر الموظف)'
        : `<span>📥</span> تنزيل إنجاز شهر ${cfg.month || BOOTSTRAP.thisMonth} (اختر الموظف)`;
    } else if (cfg.monthScope === 'all') {
      btn.innerHTML = cfg.staffScope === 'one'
        ? `<span>📥</span> تنزيل إنجاز ${escapeHtml(cfg.staff)} (كل الأشهر)`
        : '<span>📥</span> تنزيل الإنجاز كاملاً (كل الأشهر - كل الموظفين)';
    } else {
      const mVal = cfg.month || BOOTSTRAP.thisMonth;
      btn.innerHTML = cfg.staffScope === 'one'
        ? `<span>📥</span> تنزيل إنجاز ${escapeHtml(cfg.staff)} - شهر ${mVal}`
        : `<span>📥</span> تنزيل إنجاز شهر ${mVal} (كل الموظفين)`;
    }
  }
}

function setAchExportScope(scope) {
  achExportScope = scope === 'month' ? 'month' : 'all';
  const allBtn = document.getElementById('achScopeAllBtn');
  const monthBtn = document.getElementById('achScopeMonthBtn');
  const monthGroup = document.getElementById('achExportMonthGroup');

  if (allBtn) allBtn.classList.toggle('active', achExportScope === 'all');
  if (monthBtn) monthBtn.classList.toggle('active', achExportScope === 'month');
  if (monthGroup) monthGroup.classList.toggle('hidden', achExportScope !== 'month');

  if (achExportScope === 'month') {
    const picker = document.getElementById('achExportMonthPicker');
    if (picker && !picker.value) {
      picker.value = (achAvailableMonthsCard[0] && achAvailableMonthsCard[0].month) || BOOTSTRAP.thisMonth;
    }
  }
  renderAchExportUI('card');
}

function setAchExportStaffScope(scope) {
  achExportStaffScope = scope === 'one' ? 'one' : 'all';
  const allBtn = document.getElementById('achStaffScopeAllBtn');
  const oneBtn = document.getElementById('achStaffScopeOneBtn');
  const staffGroup = document.getElementById('achExportStaffGroup');
  const staffPicker = document.getElementById('achExportStaffPicker');

  if (allBtn) allBtn.classList.toggle('active', achExportStaffScope === 'all');
  if (oneBtn) oneBtn.classList.toggle('active', achExportStaffScope === 'one');
  if (staffGroup) staffGroup.classList.toggle('hidden', achExportStaffScope !== 'one');

  populateAchExportStaffSelectors();
  if (achExportStaffScope === 'one' && staffPicker && !staffPicker.value && staffPicker.options.length > 1) {
    staffPicker.selectedIndex = 1;
  }

  loadAvailableAchMonthsFor('card');
}

function onAchExportFilterChanged() {
  renderAchExportUI('card');
}

function onAchExportStaffChanged() {
  loadAvailableAchMonthsFor('card');
}

function executeAchievementsDownload(target) {
  const cfg = getTargetExportConfig(target);
  if (cfg.monthScope === 'month' && !cfg.month) {
    toast('يرجى تحديد الشهر المطلوب أولاً', true);
    return false;
  }
  if (cfg.staffScope === 'one' && !cfg.staff) {
    toast('يرجى اختيار الموظف المطلوب أولاً', true);
    return false;
  }

  const params = new URLSearchParams();
  params.set('scope', cfg.monthScope);
  if (cfg.monthScope === 'month') {
    params.set('month', cfg.month);
  }
  params.set('staff', cfg.staffScope === 'one' ? cfg.staff : 'all');
  params.set('token', localStorage.getItem('adminToken') || '');

  window.location.href = `/api/export/achievements?${params.toString()}`;

  const periodTxt = cfg.monthScope === 'all' ? 'كل الأشهر' : `شهر ${cfg.month}`;
  const staffTxt = cfg.staffScope === 'one' ? `الموظف ${cfg.staff}` : 'كل الموظفين';
  toast(`جاري تنزيل سجل الإنجاز (${periodTxt} - ${staffTxt})... 📥`);
  return true;
}

function downloadAchievementsExcel() {
  executeAchievementsDownload('card');
}

function openAchExportModal() {
  const modal = document.getElementById('achExportModal');
  if (!modal) return;
  modal.classList.remove('hidden');
  populateAchExportStaffSelectors();

  const picker = document.getElementById('modalAchExportMonthPicker');
  if (picker && !picker.value) {
    picker.value = document.getElementById('adminMonthPicker').value || BOOTSTRAP.thisMonth;
  }

  // Sync initial staff filter from Tab 2 if a specific employee is currently filtered
  const tab2Staff = document.getElementById('achFilterStaff') ? document.getElementById('achFilterStaff').value : 'all';
  const modalStaffPicker = document.getElementById('modalAchExportStaffPicker');
  if (tab2Staff && tab2Staff !== 'all' && modalStaffPicker) {
    modalStaffPicker.value = tab2Staff;
    modalAchExportStaffScope = 'one';
  } else {
    modalAchExportStaffScope = 'all';
  }

  setModalAchExportScope('all');
  setModalAchExportStaffScope(modalAchExportStaffScope);
}

function closeAchExportModal() {
  const modal = document.getElementById('achExportModal');
  if (modal) modal.classList.add('hidden');
}

function setModalAchExportScope(scope) {
  modalAchExportScope = scope === 'month' ? 'month' : 'all';
  const allBtn = document.getElementById('modalAchScopeAllBtn');
  const monthBtn = document.getElementById('modalAchScopeMonthBtn');
  const monthGroup = document.getElementById('modalAchExportMonthGroup');

  if (allBtn) allBtn.classList.toggle('active', modalAchExportScope === 'all');
  if (monthBtn) monthBtn.classList.toggle('active', modalAchExportScope === 'month');
  if (monthGroup) monthGroup.classList.toggle('hidden', modalAchExportScope !== 'month');

  if (modalAchExportScope === 'month') {
    const picker = document.getElementById('modalAchExportMonthPicker');
    if (picker && !picker.value) {
      picker.value = (achAvailableMonthsModal[0] && achAvailableMonthsModal[0].month) || BOOTSTRAP.thisMonth;
    }
  }
  renderAchExportUI('modal');
}

function setModalAchExportStaffScope(scope) {
  modalAchExportStaffScope = scope === 'one' ? 'one' : 'all';
  const allBtn = document.getElementById('modalAchStaffScopeAllBtn');
  const oneBtn = document.getElementById('modalAchStaffScopeOneBtn');
  const staffGroup = document.getElementById('modalAchExportStaffGroup');
  const staffPicker = document.getElementById('modalAchExportStaffPicker');

  if (allBtn) allBtn.classList.toggle('active', modalAchExportStaffScope === 'all');
  if (oneBtn) oneBtn.classList.toggle('active', modalAchExportStaffScope === 'one');
  if (staffGroup) staffGroup.classList.toggle('hidden', modalAchExportStaffScope !== 'one');

  populateAchExportStaffSelectors();
  if (modalAchExportStaffScope === 'one' && staffPicker && !staffPicker.value && staffPicker.options.length > 1) {
    staffPicker.selectedIndex = 1;
  }

  loadAvailableAchMonthsFor('modal');
}

function onModalAchExportFilterChanged() {
  renderAchExportUI('modal');
}

function onModalAchExportStaffChanged() {
  loadAvailableAchMonthsFor('modal');
}

function downloadModalAchievementsExcel() {
  if (executeAchievementsDownload('modal')) {
    closeAchExportModal();
  }
}

function printTodayAchievements() {
  window.print();
}

function printSelectedDate() {
  const date = document.getElementById('printDatePicker').value || BOOTSTRAP.today;
  // Switch to achievements tab filtered by that date then trigger print
  switchAdminTab('ach');
  document.getElementById('achFilterDate').value = date;
  loadAdminAchievements().then(() => {
    setTimeout(() => window.print(), 300);
  });
}

// ----------------------------------------------
// Settings Tab Logic
// ----------------------------------------------
function loadSettingsTab() {
  renderSettingsNames();
  renderOffDaysChips();
}

function renderSettingsNames() {
  const container = document.getElementById('settingsNamesList');
  container.innerHTML = '';
  if (!BOOTSTRAP.staffNames || BOOTSTRAP.staffNames.length === 0) {
    container.innerHTML = '<p class="muted" style="padding:8px 0;font-size:13px;">لا يوجد موظفون مسجلون حالياً. اكتب اسم الموظف أدناه واضغط «إضافة ➕» ثم «حفظ قائمة الأسماء».</p>';
    return;
  }
  BOOTSTRAP.staffNames.forEach((name, idx) => {
    const row = document.createElement('div');
    row.className = 'name-item-row';
    row.innerHTML = `
      <span>${idx + 1}.</span>
      <input type="text" value="${escapeHtml(name)}" class="settings-name-val">
      <button type="button" class="btn btn-outline small" style="color:var(--danger)" onclick="this.closest('.name-item-row').remove()">&times;</button>
    `;
    container.appendChild(row);
  });
}

function addStaffNameFromSettings() {
  const inp = document.getElementById('newStaffNameInput');
  const val = inp.value.trim();
  if (!val) return;
  const container = document.getElementById('settingsNamesList');
  const idx = container.children.length + 1;
  const row = document.createElement('div');
  row.className = 'name-item-row';
  row.innerHTML = `
    <span>${idx}.</span>
    <input type="text" value="${escapeHtml(val)}" class="settings-name-val">
    <button type="button" class="btn btn-outline small" style="color:var(--danger)" onclick="this.closest('.name-item-row').remove()">&times;</button>
  `;
  container.appendChild(row);
  inp.value = '';
}

async function saveStaffNamesSettings() {
  const container = document.getElementById('settingsNamesList');
  const names = [];
  container.querySelectorAll('.settings-name-val').forEach(input => {
    const v = input.value.trim();
    if (v) names.push(v);
  });

  try {
    const res = await api('/api/settings/names', {
      method: 'PUT',
      body: JSON.stringify({ names })
    });
    BOOTSTRAP.staffNames = res.data;
    initStaffPortal();
    populateAchExportStaffSelectors();
    toast('تم حفظ وتحديث قائمة الأسماء بنجاح! ✓');
  } catch (err) {
    toast(err.message, true);
  }
}

function renderOffDaysChips() {
  const container = document.getElementById('offDaysChips');
  container.innerHTML = '';
  WEEKDAYS.forEach((w, i) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `chip-btn ${BOOTSTRAP.offDays.includes(i) ? 'active' : ''}`;
    btn.textContent = w;
    btn.onclick = () => toggleOffDay(i, btn);
    container.appendChild(btn);
  });
}

async function toggleOffDay(dayIdx, btn) {
  let off = [...BOOTSTRAP.offDays];
  if (off.includes(dayIdx)) {
    off = off.filter(x => x !== dayIdx);
  } else {
    off.push(dayIdx);
  }

  try {
    const res = await api('/api/settings/off-days', {
      method: 'PUT',
      body: JSON.stringify({ offDays: off })
    });
    BOOTSTRAP.offDays = res.data;
    btn.classList.toggle('active', BOOTSTRAP.offDays.includes(dayIdx));
    toast('تم تحديث أيام العطلة الأسبوعية');
  } catch (err) {
    toast(err.message, true);
  }
}

async function updateAdminPassword() {
  const cur = document.getElementById('curPasswordInput').value;
  const next = document.getElementById('newPasswordInput').value;
  if (!cur || !next) {
    toast('يرجى ملء حقلي كلمة المرور', true);
    return;
  }
  try {
    await api('/api/settings/password', {
      method: 'PUT',
      body: JSON.stringify({ currentPassword: cur, newPassword: next })
    });
    toast('تم تغيير كلمة المرور بنجاح! 🔒');
    document.getElementById('curPasswordInput').value = '';
    document.getElementById('newPasswordInput').value = '';
  } catch (err) {
    toast(err.message, true);
  }
}

// ----------------------------------------------
// QR & Quick Modals
// ----------------------------------------------
async function openQrModal() {
  const modal = document.getElementById('qrModal');
  modal.classList.remove('hidden');
  try {
    const net = await api('/api/network');
    const primary = (net.urls && net.urls[0]) ? net.urls[0].url : window.location.origin;
    document.getElementById('qrUrlInput').value = primary;
    document.getElementById('qrImg').src = `/api/qr.svg?url=${encodeURIComponent(primary)}`;
  } catch (_) {
    document.getElementById('qrUrlInput').value = window.location.origin;
  }
}

function closeQrModal() {
  document.getElementById('qrModal').classList.add('hidden');
}

function copyQrUrl() {
  const inp = document.getElementById('qrUrlInput');
  inp.select();
  navigator.clipboard.writeText(inp.value).then(() => {
    toast('تم نسخ الرابط! يمكنك مشاركته مع فريق العمل');
  }).catch(() => {
    document.execCommand('copy');
    toast('تم نسخ الرابط!');
  });
}

function openStaffNamesModal() {
  const modal = document.getElementById('staffModal');
  modal.classList.remove('hidden');
  const container = document.getElementById('modalNamesList');
  container.innerHTML = '';
  if (!BOOTSTRAP.staffNames || BOOTSTRAP.staffNames.length === 0) {
    container.innerHTML = '<p class="muted" style="padding:8px 0;font-size:13px;">لا يوجد موظفون مسجلون حالياً. اكتب اسم الموظف أدناه واضغط «إضافة ➕» ثم «حفظ التعديلات».</p>';
  }
  BOOTSTRAP.staffNames.forEach((name, idx) => {
    const row = document.createElement('div');
    row.className = 'name-item-row';
    row.innerHTML = `
      <span>${idx + 1}.</span>
      <input type="text" value="${escapeHtml(name)}" class="modal-name-val">
      <button type="button" class="btn btn-outline small" style="color:var(--danger)" onclick="this.closest('.name-item-row').remove()">&times;</button>
    `;
    container.appendChild(row);
  });
}

function closeStaffModal() {
  document.getElementById('staffModal').classList.add('hidden');
}

function addModalName() {
  const inp = document.getElementById('modalNewName');
  const val = inp.value.trim();
  if (!val) return;
  const container = document.getElementById('modalNamesList');
  const idx = container.children.length + 1;
  const row = document.createElement('div');
  row.className = 'name-item-row';
  row.innerHTML = `
    <span>${idx}.</span>
    <input type="text" value="${escapeHtml(val)}" class="modal-name-val">
    <button type="button" class="btn btn-outline small" style="color:var(--danger)" onclick="this.closest('.name-item-row').remove()">&times;</button>
  `;
  container.appendChild(row);
  inp.value = '';
}

async function saveModalNames() {
  const container = document.getElementById('modalNamesList');
  const names = [];
  container.querySelectorAll('.modal-name-val').forEach(input => {
    const v = input.value.trim();
    if (v) names.push(v);
  });

  try {
    const res = await api('/api/settings/names', {
      method: 'PUT',
      body: JSON.stringify({ names })
    });
    BOOTSTRAP.staffNames = res.data;
    closeStaffModal();
    initStaffPortal();
    populateAchExportStaffSelectors();
    loadAdminSchedule();
    toast('تم تحديث قائمة الأسماء بنجاح!');
  } catch (err) {
    toast(err.message, true);
  }
}

// Autosave draft on typing in staff view
function setupAutosaveDraft() {
  const inputs = ['achChallenges', 'achProgress'];
  inputs.forEach(id => {
    const el = document.getElementById(id);
    if (el) {
      el.addEventListener('input', () => {
        saveLocalDraft();
      });
    }
  });

  const achCont = document.getElementById('achItemsContainer');
  if (achCont) {
    achCont.addEventListener('input', () => {
      saveLocalDraft();
    });
  }

  const tasksCont = document.getElementById('tasksContainer');
  if (tasksCont) {
    tasksCont.addEventListener('input', () => {
      saveLocalDraft();
    });
  }
}

function saveLocalDraft() {
  const staff = document.getElementById('staffSelect').value;
  const date = document.getElementById('staffDate').value;
  if (!staff || !date) return;

  const draft = {
    summary_items: collectAchItemsData(),
    challenges: document.getElementById('achChallenges').value,
    rating_or_progress: document.getElementById('achProgress').value,
    tasks: collectTasksData()
  };
  localStorage.setItem(`draft_${date}_${staff}`, JSON.stringify(draft));
}

// Show the configurable organization name (ORG_NAME) in the header and title
function applyOrgName(name) {
  if (!name) return;
  const el = document.getElementById('orgNameLabel');
  if (el) el.textContent = name;
  document.title = `${document.title} | ${name}`;
}

// ==============================================
// Boot
// ==============================================
(async function boot() {
  initTheme();
  setupAutosaveDraft();

  try {
    const res = await api('/api/bootstrap');
    if (res.data) {
      BOOTSTRAP = Object.assign(BOOTSTRAP, res.data);
    }
  } catch (err) {
    console.warn('Bootstrap load fallback:', err);
  }

  applyOrgName(BOOTSTRAP.orgName);
  initStaffPortal();
})();
