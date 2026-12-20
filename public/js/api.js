/**
 * Shared Frontend API & Formatting Helpers
 * ร้านอิสกร การนวดแผนไทย
 */

const STATUS_LABELS = {
  pending: 'รอยืนยันคิว',
  confirmed: 'ยืนยันคิวแล้ว',
  in_progress: 'กำลังให้บริการ',
  completed: 'เสร็จสิ้น',
  cancelled: 'ยกเลิกแล้ว',
  no_show: 'ไม่มาตามนัด'
};

const PAYMENT_LABELS = {
  cash: 'เงินสด',
  bank_transfer: 'โอนบัญชีธนาคาร',
  promptpay_qr: 'สแกน QR พร้อมเพย์'
};

const LED_LABELS = {
  idle: 'ว่าง (LED ปิด)',
  in_service: 'กำลังนวด (LED เขียว)',
  near_end: 'ใกล้หมดเวลา ≤ 20 นาที (LED เหลืองกะพริบ)',
  time_up: 'ครบกำหนดเวลาแล้ว (LED แดงกะพริบ)'
};

async function apiFetch(url, options = {}) {
  const opts = {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options
  };
  if (opts.body && typeof opts.body !== 'string') {
    opts.body = JSON.stringify(opts.body);
  }
  const res = await fetch(url, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || 'เกิดข้อผิดพลาดในการเชื่อมต่อ');
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

function showToast(message, type = 'info') {
  let container = document.getElementById('toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toast-container';
    document.body.appendChild(container);
  }
  const el = document.createElement('div');
  el.className = `toast ${type === 'error' ? 'toast-error' : type === 'warning' ? 'toast-warning' : ''}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => el.remove(), 4200);
}

function formatMoney(amount) {
  return Number(amount || 0).toLocaleString('th-TH', { minimumFractionDigits: 0, maximumFractionDigits: 2 }) + ' บาท';
}

function formatTimeShort(t) {
  return t ? String(t).slice(0, 5) : '-';
}

function formatCountdown(seconds) {
  const neg = seconds < 0;
  const abs = Math.abs(Math.floor(seconds));
  const hrs = Math.floor(abs / 3600);
  const mins = Math.floor((abs % 3600) / 60);
  const secs = abs % 60;
  const pad = (n) => String(n).padStart(2, '0');
  const text = hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
  return neg ? `เกินเวลา ${text}` : text;
}

function todayISO() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function statusBadge(status) {
  return `<span class="badge badge-${escapeHtml(status)}">${escapeHtml(STATUS_LABELS[status] || status)}</span>`;
}

async function getCurrentUser() {
  try {
    const res = await apiFetch('/api/auth/me');
    return res.user;
  } catch (_) {
    return null;
  }
}

async function logoutUser() {
  try {
    await apiFetch('/api/auth/logout', { method: 'POST' });
  } catch (_) {}
  window.location.href = '/login.html';
}

/**
 * Render consistent navigation bar across all pages
 */
async function renderNavbar(activeKey = '') {
  const mount = document.getElementById('navbar-mount');
  if (!mount) return null;
  const user = await getCurrentUser();

  let roleLinks = '';
  if (user && (user.role === 'staff' || user.role === 'admin')) {
    roleLinks += `<a href="/staff/dashboard.html" class="${activeKey === 'staff' ? 'active' : ''}">หน้าจอพนักงาน</a>`;
  }
  if (user && user.role === 'admin') {
    roleLinks += `<a href="/admin/dashboard.html" class="${activeKey === 'admin' ? 'active' : ''}">ผู้ดูแลระบบ</a>`;
  }

  const authLinks = user
    ? `
      <a href="/my-bookings.html" class="${activeKey === 'my-bookings' ? 'active' : ''}">คิวของฉัน</a>
      ${roleLinks}
      <span class="nav-user-pill">${escapeHtml(user.full_name)}</span>
      <button class="btn btn-soft btn-sm" id="btn-logout">ออกจากระบบ</button>
    `
    : `
      <a href="/login.html" class="${activeKey === 'login' ? 'active' : ''}">เข้าสู่ระบบ</a>
      <a href="/register.html" class="btn btn-primary btn-sm">สมัครสมาชิก</a>
    `;

  mount.innerHTML = `
    <nav class="navbar">
      <div class="navbar-inner">
        <a href="/index.html" class="brand">
          <div class="brand-mark">อ</div>
          <div>
            <div class="brand-title">อิสกร การนวดแผนไทย</div>
            <div class="brand-sub">เปิดบริการ 09:00 – 21:00 น.</div>
          </div>
        </a>
        <div class="nav-links">
          <a href="/index.html" class="${activeKey === 'home' ? 'active' : ''}">หน้าแรก</a>
          <a href="/booking.html" class="${activeKey === 'booking' ? 'active' : ''}">จองคิวออนไลน์</a>
          ${authLinks}
        </div>
      </div>
    </nav>
  `;

  const logoutBtn = document.getElementById('btn-logout');
  if (logoutBtn) logoutBtn.addEventListener('click', logoutUser);
  return user;
}

/**
 * Generate official Thai PromptPay EMVCo payload string (CRC16-CCITT)
 */
function buildPromptPayPayload(promptpayId, amount) {
  const cleanId = String(promptpayId || '').replace(/[^0-9]/g, '');
  let targetField = '';
  if (cleanId.length === 10 && cleanId.startsWith('0')) {
    const intl = '0066' + cleanId.slice(1);
    targetField = '01' + String(intl.length).padStart(2, '0') + intl;
  } else {
    targetField = '02' + String(cleanId.length).padStart(2, '0') + cleanId;
  }
  const aid = '0016A000000677010111';
  const merchantInfo = aid + targetField;
  const tag29 = '29' + String(merchantInfo.length).padStart(2, '0') + merchantInfo;

  let payload = '000201010212' + tag29 + '5303764';
  if (Number(amount) > 0) {
    const amtStr = Number(amount).toFixed(2);
    payload += '54' + String(amtStr.length).padStart(2, '0') + amtStr;
  }
  payload += '5802TH6304';

  // CRC16-CCITT (0x1021)
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) : (crc << 1);
      crc &= 0xffff;
    }
  }
  return payload + crc.toString(16).toUpperCase().padStart(4, '0');
}
