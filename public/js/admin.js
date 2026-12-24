(async function initAdminDashboard() {
  const user = await renderNavbar('admin');
  if (!user || user.role !== 'admin') {
    window.location.href = '/login.html?next=/admin/dashboard.html';
    return;
  }

  // Tabs switching
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.tab-panel').forEach((p) => (p.style.display = 'none'));
      btn.classList.add('active');
      document.getElementById(`tab-${btn.dataset.tab}`).style.display = 'block';
    });
  });

  // Default report dates (first day of current month to today)
  const today = todayISO();
  document.getElementById('rep-start').value = `${today.slice(0, 7)}-01`;
  document.getElementById('rep-end').value = today;

  // ================= REPORTS =================
  async function loadReports() {
    const start = document.getElementById('rep-start').value;
    const end = document.getElementById('rep-end').value;
    try {
      const data = await apiFetch(`/api/admin/reports?start_date=${start}&end_date=${end}`);
      const s = data.summary || {};

      document.getElementById('rep-kpi-grid').innerHTML = `
        <div class="kpi-card">
          <div class="kpi-label">รายได้รวมสุทธิ</div>
          <div class="kpi-value" style="color:var(--accent-dark);">${formatMoney(s.total_revenue)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">คิวทั้งหมด / สำเร็จ</div>
          <div class="kpi-value">${s.total_bookings || 0} <span style="font-size:1rem; color:var(--success);">(${s.completed_bookings || 0} สำเร็จ)</span></div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">ยกเลิก / ไม่มาตามนัด</div>
          <div class="kpi-value" style="color:var(--danger);">${s.cancelled_bookings || 0}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">คิวที่มีการขยายเวลา (ฟรี)</div>
          <div class="kpi-value">${s.extended_completed_count || 0} คิว</div>
        </div>
      `;

      document.getElementById('rep-payment-breakdown').innerHTML = `
        <div class="bar-row">
          <div class="bar-label"><span>สแกน QR พร้อมเพย์</span><strong>${formatMoney(s.promptpay_revenue)}</strong></div>
          <div class="bar-track"><div class="bar-fill" style="width:${s.total_revenue > 0 ? Math.round((s.promptpay_revenue / s.total_revenue) * 100) : 0}%;"></div></div>
        </div>
        <div class="bar-row">
          <div class="bar-label"><span>โอนบัญชีธนาคาร</span><strong>${formatMoney(s.bank_transfer_revenue)}</strong></div>
          <div class="bar-track"><div class="bar-fill" style="width:${s.total_revenue > 0 ? Math.round((s.bank_transfer_revenue / s.total_revenue) * 100) : 0}%;"></div></div>
        </div>
        <div class="bar-row">
          <div class="bar-label"><span>เงินสดหน้าร้าน</span><strong>${formatMoney(s.cash_revenue)}</strong></div>
          <div class="bar-track"><div class="bar-fill" style="width:${s.total_revenue > 0 ? Math.round((s.cash_revenue / s.total_revenue) * 100) : 0}%;"></div></div>
        </div>
      `;

      const bySvc = data.by_service || [];
      const maxRev = Math.max(1, ...bySvc.map((x) => Number(x.revenue || 0)));
      document.getElementById('rep-service-bars').innerHTML = bySvc.length === 0
        ? '<div class="text-muted">ยังไม่มีข้อมูลในช่วงวันที่เลือก</div>'
        : bySvc.map((x) => `
          <div class="bar-row">
            <div class="bar-label">
              <span>${escapeHtml(x.service_name)} (${x.completed_count}/${x.total_count} คิว)</span>
              <strong>${formatMoney(x.revenue)}</strong>
            </div>
            <div class="bar-track"><div class="bar-fill" style="width:${Math.round((Number(x.revenue) / maxRev) * 100)}%;"></div></div>
          </div>
        `).join('');

      const byTh = data.by_therapist || [];
      document.getElementById('rep-therapist-tbody').innerHTML = byTh.length === 0
        ? '<tr><td colspan="5" class="text-muted">ยังไม่มีข้อมูล</td></tr>'
        : byTh.map((t) => `
          <tr>
            <td><strong>${escapeHtml(t.nickname)}</strong> (${escapeHtml(t.therapist_name)})</td>
            <td>${t.total_count}</td>
            <td>${t.completed_count}</td>
            <td>${t.total_minutes} นาที</td>
            <td><strong>${formatMoney(t.revenue)}</strong></td>
          </tr>
        `).join('');

      const hist = data.history || [];
      document.getElementById('rep-history-tbody').innerHTML = hist.length === 0
        ? '<tr><td colspan="9" class="text-muted">ไม่มีประวัติการจองในช่วงเวลานี้</td></tr>'
        : hist.map((h) => `
          <tr>
            <td><strong>${escapeHtml(h.booking_code)}</strong></td>
            <td>${escapeHtml(h.booking_date)} ${formatTimeShort(h.start_time)}</td>
            <td>${escapeHtml(h.customer_name)}</td>
            <td>${escapeHtml(h.service_name)}</td>
            <td>${escapeHtml(h.therapist_nickname)} / ${escapeHtml(h.bed_name)}</td>
            <td>${h.base_duration_minutes} น.${h.extended_minutes > 0 ? ` (+${h.extended_minutes})` : ''}</td>
            <td>${formatMoney(h.total_price)}</td>
            <td>${escapeHtml(PAYMENT_LABELS[h.payment_method] || '-')}</td>
            <td>${statusBadge(h.status)}</td>
          </tr>
        `).join('');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  document.getElementById('btn-load-report').addEventListener('click', loadReports);
  document.getElementById('btn-export-csv').addEventListener('click', () => {
    const start = document.getElementById('rep-start').value;
    const end = document.getElementById('rep-end').value;
    window.location.href = `/api/admin/reports/export?start_date=${start}&end_date=${end}`;
  });

  // ================= SERVICES CRUD =================
  let servicesList = [];
  async function loadServices() {
    const res = await apiFetch('/api/admin/services');
    servicesList = res.services || [];
    document.getElementById('admin-services-tbody').innerHTML = servicesList.map((s) => `
      <tr>
        <td>
          <div class="flex-row" style="align-items:flex-start; flex-wrap:nowrap;">
            <div class="service-icon-box" style="width:40px; height:40px; border-radius:10px;">${getServiceIconSvg(s.icon_key, s.name)}</div>
            <div>
              <strong>${escapeHtml(s.name)}</strong><br>
              <span class="text-muted" style="font-size:0.8rem;">${escapeHtml(s.description || '')}</span>
            </div>
          </div>
        </td>
        <td><span class="badge ${s.is_active ? 'badge-in_progress' : 'badge-cancelled'}">${s.is_active ? 'เปิดใช้งาน' : 'ปิดใช้งาน'}</span></td>
        <td><button class="btn btn-soft btn-sm edit-svc" data-id="${s.id}">แก้ไข</button></td>
      </tr>
    `).join('');

    document.querySelectorAll('.edit-svc').forEach((btn) => {
      btn.addEventListener('click', () => {
        const s = servicesList.find((x) => String(x.id) === String(btn.dataset.id));
        if (!s) return;
        document.getElementById('svc-form-title').textContent = 'แก้ไขประเภทบริการ';
        document.getElementById('svc-id').value = s.id;
        document.getElementById('svc-name').value = s.name;
        document.getElementById('svc-icon').value = resolveServiceIconKey(s.icon_key, s.name);
        document.getElementById('svc-desc').value = s.description || '';
        document.getElementById('svc-active').checked = Boolean(s.is_active);
      });
    });
  }

  function resetSvcForm() {
    document.getElementById('svc-form-title').textContent = 'เพิ่มประเภทบริการใหม่';
    document.getElementById('svc-form').reset();
    document.getElementById('svc-id').value = '';
    document.getElementById('svc-icon').value = 'thai';
    document.getElementById('svc-active').checked = true;
  }
  document.getElementById('svc-reset').addEventListener('click', resetSvcForm);

  document.getElementById('svc-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('svc-id').value;
    const payload = {
      name: document.getElementById('svc-name').value.trim(),
      icon_key: document.getElementById('svc-icon').value,
      description: document.getElementById('svc-desc').value.trim(),
      is_active: document.getElementById('svc-active').checked
    };
    try {
      if (id) await apiFetch(`/api/admin/services/${id}`, { method: 'PUT', body: payload });
      else await apiFetch('/api/admin/services', { method: 'POST', body: payload });
      showToast('บันทึกข้อมูลบริการเรียบร้อยแล้ว');
      resetSvcForm();
      await loadServices();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // ================= THERAPISTS CRUD =================
  let therapistsList = [];
  async function loadTherapists() {
    const res = await apiFetch('/api/admin/therapists');
    therapistsList = res.therapists || [];
    const stLabels = { available: 'ว่างพร้อมบริการ', busy: 'กำลังติดคิว', off_duty: 'หยุดพัก' };
    document.getElementById('admin-therapists-tbody').innerHTML = therapistsList.map((t) => `
      <tr>
        <td><strong>${escapeHtml(t.nickname)}</strong><br><span class="text-muted" style="font-size:0.82rem;">${escapeHtml(t.name)}</span></td>
        <td>${escapeHtml(t.specialty || '-')}</td>
        <td>${escapeHtml(t.phone || '-')}</td>
        <td><span class="badge ${t.is_active && t.status === 'available' ? 'badge-in_progress' : 'badge-pending'}">${escapeHtml(stLabels[t.status] || t.status)}</span></td>
        <td><button class="btn btn-soft btn-sm edit-th" data-id="${t.id}">แก้ไข</button></td>
      </tr>
    `).join('');

    document.querySelectorAll('.edit-th').forEach((btn) => {
      btn.addEventListener('click', () => {
        const t = therapistsList.find((x) => String(x.id) === String(btn.dataset.id));
        if (!t) return;
        document.getElementById('th-form-title').textContent = 'แก้ไขข้อมูลหมอนวด';
        document.getElementById('th-id').value = t.id;
        document.getElementById('th-name').value = t.name;
        document.getElementById('th-nickname').value = t.nickname;
        document.getElementById('th-specialty').value = t.specialty || '';
        document.getElementById('th-phone').value = t.phone || '';
        document.getElementById('th-status').value = t.status;
        document.getElementById('th-active').checked = Boolean(t.is_active);
      });
    });
  }

  function resetThForm() {
    document.getElementById('th-form-title').textContent = 'เพิ่มข้อมูลหมอนวด';
    document.getElementById('th-form').reset();
    document.getElementById('th-id').value = '';
    document.getElementById('th-active').checked = true;
  }
  document.getElementById('th-reset').addEventListener('click', resetThForm);

  document.getElementById('th-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('th-id').value;
    const payload = {
      name: document.getElementById('th-name').value.trim(),
      nickname: document.getElementById('th-nickname').value.trim(),
      specialty: document.getElementById('th-specialty').value.trim(),
      phone: document.getElementById('th-phone').value.trim(),
      status: document.getElementById('th-status').value,
      is_active: document.getElementById('th-active').checked
    };
    try {
      if (id) await apiFetch(`/api/admin/therapists/${id}`, { method: 'PUT', body: payload });
      else await apiFetch('/api/admin/therapists', { method: 'POST', body: payload });
      showToast('บันทึกข้อมูลหมอนวดเรียบร้อยแล้ว');
      resetThForm();
      await loadTherapists();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // ================= BEDS CRUD =================
  let bedsList = [];
  async function loadBeds() {
    const res = await apiFetch('/api/admin/beds');
    bedsList = res.beds || [];
    const stLabels = { available: 'ว่างพร้อมใช้', occupied: 'กำลังใช้งาน', maintenance: 'ปิดปรับปรุง' };
    document.getElementById('admin-beds-tbody').innerHTML = bedsList.map((b) => `
      <tr>
        <td><strong>${escapeHtml(b.bed_code)}</strong> — ${escapeHtml(b.name)}</td>
        <td>${escapeHtml(b.zone || '-')}</td>
        <td>${b.esp32_device_id ? `<code>${escapeHtml(b.esp32_device_id)}</code>` : '<span class="text-muted">-</span>'}</td>
        <td><span class="badge ${b.status === 'available' ? 'badge-in_progress' : b.status === 'occupied' ? 'badge-confirmed' : 'badge-cancelled'}">${escapeHtml(stLabels[b.status] || b.status)}</span></td>
        <td><button class="btn btn-soft btn-sm edit-bed" data-id="${b.id}">แก้ไข</button></td>
      </tr>
    `).join('');

    document.querySelectorAll('.edit-bed').forEach((btn) => {
      btn.addEventListener('click', () => {
        const b = bedsList.find((x) => String(x.id) === String(btn.dataset.id));
        if (!b) return;
        document.getElementById('bed-form-title').textContent = 'แก้ไขเตียงนวด';
        document.getElementById('bed-id').value = b.id;
        document.getElementById('bed-code').value = b.bed_code;
        document.getElementById('bed-name').value = b.name;
        document.getElementById('bed-zone').value = b.zone || '';
        document.getElementById('bed-esp32').value = b.esp32_device_id || '';
        document.getElementById('bed-status').value = b.status;
        document.getElementById('bed-active').checked = Boolean(b.is_active);
      });
    });
  }

  function resetBedForm() {
    document.getElementById('bed-form-title').textContent = 'เพิ่มเตียงนวด';
    document.getElementById('bed-form').reset();
    document.getElementById('bed-id').value = '';
    document.getElementById('bed-active').checked = true;
  }
  document.getElementById('bed-reset').addEventListener('click', resetBedForm);

  document.getElementById('bed-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('bed-id').value;
    const payload = {
      bed_code: document.getElementById('bed-code').value.trim(),
      name: document.getElementById('bed-name').value.trim(),
      zone: document.getElementById('bed-zone').value.trim(),
      esp32_device_id: document.getElementById('bed-esp32').value.trim() || null,
      status: document.getElementById('bed-status').value,
      is_active: document.getElementById('bed-active').checked
    };
    try {
      if (id) await apiFetch(`/api/admin/beds/${id}`, { method: 'PUT', body: payload });
      else await apiFetch('/api/admin/beds', { method: 'POST', body: payload });
      showToast('บันทึกข้อมูลเตียงนวดเรียบร้อยแล้ว');
      resetBedForm();
      await loadBeds();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // ================= USERS CRUD =================
  async function loadUsers() {
    const res = await apiFetch('/api/admin/users');
    const roleLabels = { admin: 'ผู้ดูแลระบบ', staff: 'พนักงาน', customer: 'ลูกค้า' };
    document.getElementById('admin-users-tbody').innerHTML = (res.users || []).map((u) => `
      <tr>
        <td><strong>${escapeHtml(u.full_name)}</strong></td>
        <td>${escapeHtml(u.email)}</td>
        <td>${escapeHtml(u.phone)}</td>
        <td><span class="badge ${u.role === 'admin' ? 'badge-cancelled' : u.role === 'staff' ? 'badge-confirmed' : 'badge-completed'}">${escapeHtml(roleLabels[u.role] || u.role)}</span></td>
        <td>${u.is_active ? 'ปกติ' : 'ระงับ'}</td>
      </tr>
    `).join('');
  }

  document.getElementById('user-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/users', {
        method: 'POST',
        body: {
          full_name: document.getElementById('u-name').value.trim(),
          email: document.getElementById('u-email').value.trim(),
          phone: document.getElementById('u-phone').value.trim(),
          password: document.getElementById('u-password').value,
          role: document.getElementById('u-role').value
        }
      });
      showToast('สร้างบัญชีผู้ใช้เรียบร้อยแล้ว');
      document.getElementById('user-form').reset();
      await loadUsers();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // ================= SETTINGS =================
  const openTimePicker = initThaiTimePicker('set-open-picker', 'set-open', {
    minHour: 0,
    maxHour: 23,
    minuteStep: 5,
    defaultValue: '09:00'
  });
  const closeTimePicker = initThaiTimePicker('set-close-picker', 'set-close', {
    minHour: 0,
    maxHour: 23,
    minuteStep: 5,
    defaultValue: '21:00'
  });

  const qrFileInput = document.getElementById('set-qr-file');
  const qrPreviewFrame = document.getElementById('qr-preview-frame');
  const btnUploadQr = document.getElementById('btn-upload-qr');
  const btnDeleteQr = document.getElementById('btn-delete-qr');
  let pendingQrDataUrl = null;

  function renderQrPreview(srcUrl, isPersisted = false) {
    if (srcUrl) {
      qrPreviewFrame.innerHTML = `<img src="${escapeHtml(srcUrl)}" alt="QR Code ชำระเงิน">`;
      btnDeleteQr.style.display = isPersisted ? 'inline-flex' : 'none';
    } else {
      qrPreviewFrame.innerHTML = '<span>ยังไม่ได้อัปโหลด<br>รูป QR Code</span>';
      btnDeleteQr.style.display = 'none';
    }
  }

  qrFileInput.addEventListener('change', () => {
    const file = qrFileInput.files && qrFileInput.files[0];
    if (!file) {
      pendingQrDataUrl = null;
      btnUploadQr.disabled = true;
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      showToast('ขนาดไฟล์รูปภาพต้องไม่เกิน 3 MB', 'warning');
      qrFileInput.value = '';
      pendingQrDataUrl = null;
      btnUploadQr.disabled = true;
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      pendingQrDataUrl = String(reader.result || '');
      renderQrPreview(pendingQrDataUrl, false);
      btnUploadQr.disabled = false;
    };
    reader.readAsDataURL(file);
  });

  async function uploadPendingQr() {
    if (!pendingQrDataUrl) return false;
    btnUploadQr.disabled = true;
    const res = await apiFetch('/api/admin/settings/qr-image', {
      method: 'POST',
      body: { image_data: pendingQrDataUrl }
    });
    pendingQrDataUrl = null;
    qrFileInput.value = '';
    renderQrPreview(res.qr_image_url, true);
    showToast(res.message);
    return true;
  }

  btnUploadQr.addEventListener('click', async () => {
    try {
      await uploadPendingQr();
    } catch (err) {
      btnUploadQr.disabled = false;
      showToast(err.message, 'error');
    }
  });

  btnDeleteQr.addEventListener('click', async () => {
    if (!confirm('ยืนยันลบรูปภาพ QR Code ชำระเงินนี้ใช่หรือไม่?')) return;
    try {
      const res = await apiFetch('/api/admin/settings/qr-image', { method: 'DELETE' });
      pendingQrDataUrl = null;
      qrFileInput.value = '';
      btnUploadQr.disabled = true;
      renderQrPreview(null, false);
      showToast(res.message);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  async function loadSettings() {
    const res = await apiFetch('/api/admin/settings');
    const st = res.settings;
    document.getElementById('set-shop-name').value = st.shop_name || '';
    document.getElementById('set-phone').value = st.phone || '';
    document.getElementById('set-tagline').value = st.shop_tagline || '';
    document.getElementById('set-address').value = st.address || '';
    if (openTimePicker) openTimePicker.setValue(formatTimeShort(st.open_time));
    else document.getElementById('set-open').value = formatTimeShort(st.open_time);
    if (closeTimePicker) closeTimePicker.setValue(formatTimeShort(st.close_time));
    else document.getElementById('set-close').value = formatTimeShort(st.close_time);
    document.getElementById('set-near-end').value = st.near_end_alert_minutes || 20;
    document.getElementById('set-bank-name').value = st.bank_name || '';
    document.getElementById('set-bank-acc').value = st.bank_account_number || '';
    document.getElementById('set-bank-owner').value = st.bank_account_name || '';
    document.getElementById('set-pp-id').value = st.promptpay_id || '';
    document.getElementById('set-pp-name').value = st.promptpay_name || '';
    renderQrPreview(st.qr_image_url || null, Boolean(st.qr_image_url));
  }

  document.getElementById('settings-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      if (pendingQrDataUrl) {
        await uploadPendingQr();
      }
      await apiFetch('/api/admin/settings', {
        method: 'PUT',
        body: {
          shop_name: document.getElementById('set-shop-name').value.trim(),
          phone: document.getElementById('set-phone').value.trim(),
          shop_tagline: document.getElementById('set-tagline').value.trim(),
          address: document.getElementById('set-address').value.trim(),
          open_time: document.getElementById('set-open').value,
          close_time: document.getElementById('set-close').value,
          near_end_alert_minutes: Number(document.getElementById('set-near-end').value),
          bank_name: document.getElementById('set-bank-name').value.trim(),
          bank_account_number: document.getElementById('set-bank-acc').value.trim(),
          bank_account_name: document.getElementById('set-bank-owner').value.trim(),
          promptpay_id: document.getElementById('set-pp-id').value.trim(),
          promptpay_name: document.getElementById('set-pp-name').value.trim()
        }
      });
      showToast('บันทึกการตั้งค่าร้านเรียบร้อยแล้ว');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  await Promise.all([loadReports(), loadServices(), loadTherapists(), loadBeds(), loadUsers(), loadSettings()]);
})();
