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

  if (!document.querySelector('link[rel="icon"]')) {
    const fav = document.createElement('link');
    fav.rel = 'icon';
    fav.type = 'image/png';
    fav.href = '/images/logo.png?v=2';
    document.head.appendChild(fav);
  }

  mount.innerHTML = `
    <nav class="navbar">
      <div class="navbar-inner">
        <a href="/index.html" class="brand">
          <img src="/images/logo.png?v=2" alt="โลโก้ อิสกร การนวดแผนไทย" class="brand-logo">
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

/**
 * Thai Spa Minimal SVG Icons for Service Categories
 */
const SERVICE_ICONS = {
  // ดอกบัวสปา — นวดแผนไทย
  thai: `<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M12 4C10 7.2 9.5 11 12 15C14.5 11 14 7.2 12 4Z"/>
    <path d="M12 15C8.5 13.8 6.3 10.7 6.5 7C9 8.2 10.7 10.8 12 15Z"/>
    <path d="M12 15C15.5 13.8 17.7 10.7 17.5 7C15 8.2 13.3 10.8 12 15Z"/>
    <path d="M12 15C7.8 15.2 4.4 13.5 3 10.5C5.6 10.5 8.5 12 12 15Z"/>
    <path d="M12 15C16.2 15.2 19.6 13.5 21 10.5C18.4 10.5 15.5 12 12 15Z"/>
    <path d="M5 18.5C7.5 19.8 16.5 19.8 19 18.5"/>
  </svg>`,

  // ฝ่าเท้ากดจุดสะท้อน — นวดฝ่าเท้า
  foot: `<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M10.5 8.5C8.4 8.5 7.2 10.3 7.6 12.6C7.9 14.3 8.7 15.7 8.5 17.4C8.3 19.2 9.5 20.5 11.2 20.5C12.9 20.5 13.9 19.1 13.9 17.5C13.9 15.4 14.8 13.8 14.6 11.5C14.4 9.7 12.6 8.5 10.5 8.5Z"/>
    <circle cx="8.3" cy="5.8" r="1.1"/>
    <circle cx="10.8" cy="4.8" r="1"/>
    <circle cx="13.2" cy="5.3" r="0.9"/>
    <circle cx="15.2" cy="6.6" r="0.8"/>
    <circle cx="11.2" cy="13" r="0.8" fill="currentColor"/>
  </svg>`,

  // หยดน้ำมันหอมระเหย — นวดน้ำมันอโรมา
  aroma: `<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M12 3.2C12 3.2 6.2 9.8 6.2 14.4C6.2 17.7 8.8 20.3 12 20.3C15.2 20.3 17.8 17.7 17.8 14.4C17.8 9.8 12 3.2 12 3.2Z"/>
    <path d="M9.6 15.2C10.2 16.5 11.5 17.2 13 17"/>
    <path d="M15.5 4.5L17 3M18.5 7L20.2 6.2"/>
  </svg>`,

  // สรีระคอ บ่า ไหล่ — แก้ออฟฟิศซินโดรม
  shoulder: `<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <circle cx="12" cy="6.2" r="2.8"/>
    <path d="M4.5 19.2C4.9 15.3 7.8 13 12 13C16.2 13 19.1 15.3 19.5 19.2"/>
    <path d="M10.4 9.2V12.8M13.6 9.2V12.8"/>
    <circle cx="8" cy="15.2" r="1" fill="currentColor"/>
    <circle cx="16" cy="15.2" r="1" fill="currentColor"/>
  </svg>`,

  // ลูกประคบสมุนไพรอุ่น — นวดประคบสมุนไพร
  herbal: `<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M10.3 6.5L9.5 3.5H14.5L13.7 6.5"/>
    <path d="M9.2 8.5H14.8"/>
    <path d="M10 6.5H14L14.6 10.5C16.8 11.6 18 13.7 18 16C18 18.8 15.4 20.5 12 20.5C8.6 20.5 6 18.8 6 16C6 13.7 7.2 11.6 9.4 10.5L10 6.5Z"/>
    <path d="M18.5 6.5C19.3 5.7 19.3 4.5 18.5 3.7"/>
    <path d="M5.5 6.5C4.7 5.7 4.7 4.5 5.5 3.7"/>
  </svg>`,

  // หินสปาผ่อนคลาย — บริการสปาทั่วไป
  spa: `<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <ellipse cx="12" cy="17.5" rx="7" ry="2.7"/>
    <ellipse cx="12" cy="12.5" rx="5.2" ry="2.2"/>
    <ellipse cx="12" cy="8.2" rx="3.3" ry="1.6"/>
  </svg>`
};

const SERVICE_ICON_OPTIONS = [
  { key: 'thai', label: 'ดอกบัวสปา (นวดแผนไทย)' },
  { key: 'foot', label: 'ฝ่าเท้ากดจุด (นวดฝ่าเท้า)' },
  { key: 'aroma', label: 'หยดน้ำมันหอมระเหย (นวดน้ำมันอโรมา)' },
  { key: 'shoulder', label: 'สรีระคอ บ่า ไหล่ (ออฟฟิศซินโดรม)' },
  { key: 'herbal', label: 'ลูกประคบสมุนไพร (นวดประคบ)' },
  { key: 'spa', label: 'หินสปาผ่อนคลาย (สปาทั่วไป)' }
];

function resolveServiceIconKey(iconKey, serviceName = '') {
  const name = String(serviceName || '');
  if (iconKey && SERVICE_ICONS[iconKey] && iconKey !== 'thai') {
    return iconKey;
  }
  if (name.includes('เท้า')) return 'foot';
  if (name.includes('น้ำมัน') || name.includes('อโรมา')) return 'aroma';
  if (name.includes('คอ') || name.includes('บ่า') || name.includes('ไหล่')) return 'shoulder';
  if (name.includes('ประคบ') || name.includes('สมุนไพร')) return 'herbal';
  if (iconKey && SERVICE_ICONS[iconKey]) return iconKey;
  return 'thai';
}

function getServiceIconSvg(iconKey, serviceName = '') {
  const key = resolveServiceIconKey(iconKey, serviceName);
  return SERVICE_ICONS[key] || SERVICE_ICONS.thai;
}

/**
 * Reusable 24-Hour Thai Time Combobox (พิมพ์เวลาเองได้ทุกนาที + มีตัวเลือกทุกๆ 5 นาที ไม่มี AM/PM)
 */
function initThaiTimePicker(containerId, hiddenInputId, options = {}) {
  const container = document.getElementById(containerId);
  const hiddenInput = document.getElementById(hiddenInputId);
  if (!container || !hiddenInput) return null;

  let minHour = options.minHour !== undefined ? Number(options.minHour) : 0;
  let maxHour = options.maxHour !== undefined ? Number(options.maxHour) : 23;
  const minuteStep = options.minuteStep || 5;
  const pad = (n) => String(n).padStart(2, '0');

  container.innerHTML = `
    <svg class="thai-time-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9"/>
      <path d="M12 7v5l3 2"/>
    </svg>
    <input type="text" class="thai-time-input" inputmode="numeric" maxlength="5" placeholder="HH:MM" autocomplete="off" aria-label="ระบุเวลา 24 ชั่วโมง">
    <span class="thai-time-unit">น.</span>
    <button type="button" class="thai-time-toggle" title="เลือกเวลาทุกๆ ${minuteStep} นาที" aria-label="เปิดรายการเวลาทุกๆ ${minuteStep} นาที">▾</button>
    <div class="thai-time-dropdown" role="listbox"></div>
  `;

  const textEl = container.querySelector('.thai-time-input');
  const toggleBtn = container.querySelector('.thai-time-toggle');
  const dropdownEl = container.querySelector('.thai-time-dropdown');

  function parseValidTime(raw) {
    const str = String(raw || '').trim();
    // รองรับทั้ง "13:45", "9:15", "1345", "915"
    let h, m;
    if (/^\d{1,2}:\d{2}$/.test(str)) {
      [h, m] = str.split(':').map(Number);
    } else if (/^\d{4}$/.test(str)) {
      h = Number(str.slice(0, 2));
      m = Number(str.slice(2, 4));
    } else if (/^\d{3}$/.test(str)) {
      h = Number(str.slice(0, 1));
      m = Number(str.slice(1, 3));
    } else {
      return null;
    }
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return `${pad(h)}:${pad(m)}`;
    }
    return null;
  }

  function buildTimeOptions() {
    const items = [];
    for (let h = minHour; h <= maxHour; h++) {
      for (let m = 0; m < 60; m += minuteStep) {
        items.push(`${pad(h)}:${pad(m)}`);
      }
    }
    return items;
  }

  function renderDropdown(filterText = '') {
    const all = buildTimeOptions();
    const cleanFilter = String(filterText || '').trim();
    const filtered = cleanFilter && !/^\d{2}:\d{2}$/.test(cleanFilter)
      ? all.filter((t) => t.startsWith(cleanFilter) || t.replace(':', '').startsWith(cleanFilter.replace(':', '')))
      : all;
    const list = filtered.length > 0 ? filtered : all;
    const current = hiddenInput.value;

    dropdownEl.innerHTML = list.map((t) => `
      <button type="button" class="thai-time-option ${t === current ? 'active' : ''}" data-time="${t}">
        <span>${t} น.</span>
      </button>
    `).join('');

    dropdownEl.querySelectorAll('.thai-time-option').forEach((btn) => {
      btn.addEventListener('mousedown', (e) => {
        e.preventDefault(); // ป้องกัน blur ก่อนคลิกติด
        setValue(btn.dataset.time, true);
        closeDropdown();
      });
    });
  }

  function openDropdown(filterText = '') {
    renderDropdown(filterText);
    dropdownEl.classList.add('open');
    const activeEl = dropdownEl.querySelector('.thai-time-option.active');
    if (activeEl) {
      activeEl.scrollIntoView({ block: 'center' });
    }
  }

  function closeDropdown() {
    dropdownEl.classList.remove('open');
  }

  function setValue(hhmm, triggerChange = false) {
    const valid = parseValidTime(formatTimeShort(hhmm));
    if (valid) {
      textEl.value = valid;
      hiddenInput.value = valid;
      if (triggerChange && typeof options.onChange === 'function') {
        options.onChange(valid);
      }
    }
  }

  function setHourRange(newMinH, newMaxH) {
    minHour = Math.max(0, Math.min(23, Number(newMinH)));
    maxHour = Math.max(minHour, Math.min(23, Number(newMaxH)));
    if (dropdownEl.classList.contains('open')) {
      renderDropdown();
    }
  }

  // จัดรูปแบบระหว่างพิมพ์: อนุญาตเฉพาะตัวเลขและ : พร้อมเติม : อัตโนมัติเมื่อพิมพ์ครบ 4 หลัก
  textEl.addEventListener('input', () => {
    let val = textEl.value.replace(/[^0-9:]/g, '');
    if (/^\d{4}$/.test(val)) {
      val = `${val.slice(0, 2)}:${val.slice(2, 4)}`;
      textEl.value = val;
    } else if (val !== textEl.value) {
      textEl.value = val;
    }

    const valid = parseValidTime(val);
    if (valid) {
      hiddenInput.value = valid;
      if (typeof options.onChange === 'function') {
        options.onChange(valid);
      }
    } else {
      hiddenInput.value = val;
    }

    if (dropdownEl.classList.contains('open')) {
      renderDropdown(val);
    }
  });

  textEl.addEventListener('focus', () => {
    openDropdown('');
  });

  textEl.addEventListener('blur', () => {
    setTimeout(() => {
      const valid = parseValidTime(textEl.value);
      if (valid) {
        textEl.value = valid;
        hiddenInput.value = valid;
      }
      closeDropdown();
    }, 120);
  });

  textEl.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeDropdown();
    } else if (e.key === 'ArrowDown' && !dropdownEl.classList.contains('open')) {
      openDropdown('');
    }
  });

  toggleBtn.addEventListener('click', (e) => {
    e.preventDefault();
    if (dropdownEl.classList.contains('open')) {
      closeDropdown();
    } else {
      openDropdown('');
      textEl.focus();
    }
  });

  document.addEventListener('click', (e) => {
    if (!container.contains(e.target)) {
      closeDropdown();
    }
  });

  setValue(options.defaultValue || hiddenInput.value || `${pad(minHour)}:00`);

  return {
    getValue: () => hiddenInput.value,
    setValue,
    setHourRange
  };
}
