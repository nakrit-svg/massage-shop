(async function initStaffDashboard() {
  const user = await renderNavbar('staff');
  if (!user || !['staff', 'admin'].includes(user.role)) {
    window.location.href = '/login.html?next=/staff/dashboard.html';
    return;
  }

  const dateInput = document.getElementById('staff-date');
  dateInput.value = todayISO();

  let dashboardData = null;
  let nearEndMinutes = 20;
  let activeModalBooking = null;
  let extCanProceed = false;
  let selectedPaymentMethod = 'promptpay_qr';

  // Modal helpers
  function openModal(id) {
    document.getElementById(id).classList.add('open');
  }
  function closeModal(id) {
    document.getElementById(id).classList.remove('open');
  }
  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
  });

  async function loadDashboard() {
    try {
      dashboardData = await apiFetch(`/api/staff/dashboard?date=${encodeURIComponent(dateInput.value)}`);
      nearEndMinutes = Number(dashboardData.near_end_alert_minutes || 20);
      renderBeds();
      renderQueueTable();
      renderNotifications();
      await loadIoTDevices();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function renderBeds() {
    const grid = document.getElementById('live-beds-grid');
    const beds = dashboardData.beds || [];
    if (beds.length === 0) {
      grid.innerHTML = '<div class="text-muted">ยังไม่มีข้อมูลเตียงนวด</div>';
      return;
    }

    grid.innerHTML = beds.map((bed) => {
      const b = bed.active_booking;
      const state = b ? bed.live_timer.alert_state : 'idle';
      const ledColor = b ? bed.live_timer.led_color : 'off';

      if (!b) {
        return `
          <div class="bed-card">
            <div>
              <div class="flex-row justify-between">
                <strong>${escapeHtml(bed.name)} (${escapeHtml(bed.bed_code)})</strong>
                <span class="badge badge-completed">${bed.status === 'maintenance' ? 'ปิดปรับปรุง' : 'ว่าง'}</span>
              </div>
              <div class="text-muted" style="font-size:0.84rem;">${escapeHtml(bed.zone || '')}</div>
            </div>
            <div class="text-muted" style="font-size:0.9rem; padding:0.75rem 0;">พร้อมรับคิวถัดไป</div>
            <div class="led-row">
              <span class="led-bulb"></span>
              <span>${bed.esp32_device_id ? `${escapeHtml(bed.esp32_device_id)} • LED ปิด` : 'ไม่มีอุปกรณ์ ESP32'}</span>
            </div>
          </div>
        `;
      }

      const stateBadge = state === 'time_up'
        ? '<span class="badge badge-time_up">ครบกำหนดเวลาแล้ว!</span>'
        : state === 'near_end'
          ? `<span class="badge badge-near_end">ใกล้หมดเวลา (≤ ${nearEndMinutes} น.)</span>`
          : '<span class="badge badge-in_progress">กำลังให้บริการ</span>';

      return `
        <div class="bed-card state-${state}" data-bed-card="${bed.id}" data-expected-end="${escapeHtml(b.expected_end_at)}">
          <div>
            <div class="flex-row justify-between mb-1">
              <strong>${escapeHtml(bed.name)}</strong>
              ${stateBadge}
            </div>
            <div style="font-size:0.88rem;">
              <strong>${escapeHtml(b.booking_code)}</strong> — ${escapeHtml(b.customer_name)}<br>
              <span class="text-muted">${escapeHtml(b.service_name)} • หมอ: ${escapeHtml(b.therapist_nickname)}</span>
            </div>
            ${b.extended_minutes > 0 ? `<div style="font-size:0.82rem; color:var(--primary); font-weight:600; margin-top:0.25rem;">ขยายเวลาไว้แล้ว +${b.extended_minutes} นาที (0 บาท)</div>` : ''}
          </div>

          <div>
            <div class="text-muted" style="font-size:0.78rem;">เวลาคงเหลือ (สิ้นสุด ${formatTimeShort(b.end_time)} น.)</div>
            <div class="countdown-display" data-countdown-end="${escapeHtml(b.expected_end_at)}">--:--</div>
          </div>

          <div class="led-row">
            <span class="led-bulb led-${ledColor}" data-led-bulb></span>
            <span data-led-text>${escapeHtml(LED_LABELS[state] || state)}</span>
          </div>

          <div class="flex-row" style="gap:0.4rem;">
            <button class="btn btn-warning btn-sm btn-open-extend" data-id="${b.id}" style="flex:1;">ขยายเวลา</button>
            <button class="btn btn-success btn-sm btn-open-complete" data-id="${b.id}" style="flex:1;">สิ้นสุดบริการ</button>
          </div>
          ${b.extended_minutes > 0 ? `
            <button class="btn btn-soft btn-sm btn-cancel-ext" data-id="${b.id}" style="width:100%; margin-top:0.25rem;">
              ยกเลิกการขยายเวลา (+${b.extended_minutes} น.)
            </button>
          ` : ''}
        </div>
      `;
    }).join('');

    bindBedButtons();
    tickLiveTimers();
  }

  function bindBedButtons() {
    document.querySelectorAll('.btn-open-extend').forEach((btn) => {
      btn.addEventListener('click', () => {
        const b = dashboardData.bookings.find((x) => String(x.id) === String(btn.dataset.id));
        if (b) openExtendModal(b);
      });
    });

    document.querySelectorAll('.btn-open-complete').forEach((btn) => {
      btn.addEventListener('click', () => {
        const b = dashboardData.bookings.find((x) => String(x.id) === String(btn.dataset.id));
        if (b) openCompleteModal(b);
      });
    });

    document.querySelectorAll('.btn-cancel-ext').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!confirm('ยืนยันยกเลิกการขยายเวลา (กรณีบริการเสร็จก่อนกำหนดขยายเวลา) ใช่หรือไม่?')) return;
        try {
          const res = await apiFetch(`/api/staff/bookings/${btn.dataset.id}/cancel-extension`, {
            method: 'POST',
            body: { reason: 'บริการเสร็จก่อนกำหนดขยายเวลาให้บริการ' }
          });
          showToast(res.message);
          await loadDashboard();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
  }

  function renderQueueTable() {
    const tbody = document.getElementById('staff-queue-tbody');
    const bookings = dashboardData.bookings || [];
    document.getElementById('queue-count-label').textContent = `ทั้งหมด ${bookings.length} รายการ`;

    if (bookings.length === 0) {
      tbody.innerHTML = '<tr><td colspan="7" class="text-muted">ยังไม่มีรายการจองในวันที่เลือก</td></tr>';
      return;
    }

    tbody.innerHTML = bookings.map((b) => {
      let actions = '';
      if (b.status === 'pending') {
        actions = `
          <button class="btn btn-outline btn-sm act-confirm" data-id="${b.id}">ยืนยันคิว</button>
          <button class="btn btn-primary btn-sm act-start" data-id="${b.id}">เริ่มนวด</button>
          <button class="btn btn-soft btn-sm act-edit" data-id="${b.id}">แก้ไข</button>
          <button class="btn btn-danger btn-sm act-cancel" data-id="${b.id}">ยกเลิก</button>
        `;
      } else if (b.status === 'confirmed') {
        actions = `
          <button class="btn btn-primary btn-sm act-start" data-id="${b.id}">เริ่มให้บริการ</button>
          <button class="btn btn-soft btn-sm act-edit" data-id="${b.id}">แก้ไข</button>
          <button class="btn btn-danger btn-sm act-cancel" data-id="${b.id}">ยกเลิก</button>
        `;
      } else if (b.status === 'in_progress') {
        actions = `
          <button class="btn btn-warning btn-sm btn-open-extend" data-id="${b.id}">ขยายเวลา</button>
          ${b.extended_minutes > 0 ? `<button class="btn btn-soft btn-sm btn-cancel-ext" data-id="${b.id}">ยกเลิกขยายเวลา</button>` : ''}
          <button class="btn btn-success btn-sm btn-open-complete" data-id="${b.id}">สิ้นสุดบริการ</button>
        `;
      } else if (b.status === 'completed') {
        actions = `<span class="text-muted">${formatMoney(b.total_price)} (${escapeHtml(PAYMENT_LABELS[b.payment_method] || '-')})</span>`;
      } else {
        actions = '<span class="text-muted">-</span>';
      }

      return `
        <tr>
          <td><strong>${escapeHtml(b.booking_code)}</strong></td>
          <td>${formatTimeShort(b.start_time)} – ${formatTimeShort(b.end_time)} น.<br><span class="text-muted" style="font-size:0.8rem;">${escapeHtml(b.booking_date)}</span></td>
          <td>${escapeHtml(b.customer_name)}<br><span class="text-muted" style="font-size:0.8rem;">${escapeHtml(b.customer_phone)}</span></td>
          <td>${escapeHtml(b.service_name)}<br><span class="text-muted" style="font-size:0.8rem;">${b.base_duration_minutes} น.${b.extended_minutes > 0 ? ` (+ขยาย ${b.extended_minutes} น.)` : ''}</span></td>
          <td>${escapeHtml(b.therapist_nickname)}<br><span class="text-muted" style="font-size:0.8rem;">${escapeHtml(b.bed_name)}</span></td>
          <td>${statusBadge(b.status)}</td>
          <td><div class="flex-row" style="gap:0.35rem;">${actions}</div></td>
        </tr>
      `;
    }).join('');

    tbody.querySelectorAll('.act-confirm').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await apiFetch(`/api/staff/bookings/${btn.dataset.id}/confirm`, { method: 'POST' });
          showToast('ยืนยันคิวเรียบร้อยแล้ว');
          await loadDashboard();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });

    tbody.querySelectorAll('.act-start').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await apiFetch(`/api/staff/bookings/${btn.dataset.id}/start`, { method: 'POST' });
          showToast('เริ่มจับเวลาให้บริการแล้ว (อัปเดตไฟ LED เรียบร้อย)');
          await loadDashboard();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });

    tbody.querySelectorAll('.act-cancel').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!confirm('ยืนยันการยกเลิกคิวนี้?')) return;
        try {
          await apiFetch(`/api/staff/bookings/${btn.dataset.id}/cancel`, { method: 'POST', body: { no_show: false } });
          showToast('ยกเลิกคิวเรียบร้อย');
          await loadDashboard();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });

    tbody.querySelectorAll('.act-edit').forEach((btn) => {
      btn.addEventListener('click', () => {
        const b = dashboardData.bookings.find((x) => String(x.id) === String(btn.dataset.id));
        if (b) openEditBookingModal(b);
      });
    });

    bindBedButtons();
  }

  async function loadIoTDevices() {
    try {
      const res = await apiFetch('/api/iot/devices');
      const grid = document.getElementById('esp32-grid');
      const devices = res.devices || [];
      if (devices.length === 0) {
        grid.innerHTML = '<div class="text-muted">ยังไม่มีเตียงที่ผูกกับรหัสอุปกรณ์ ESP32</div>';
        return;
      }

      grid.innerHTML = devices.map((d) => `
        <div class="led-row" style="justify-content:space-between; padding:0.9rem 1rem;">
          <div class="flex-row">
            <span class="led-bulb ${d.led_color !== 'off' ? `led-${d.led_color}` : ''}" style="width:22px; height:22px;"></span>
            <div>
              <div style="font-weight:700; color:#FFF;">${escapeHtml(d.device_id)} (${escapeHtml(d.bed_name)})</div>
              <div style="font-size:0.8rem; color:#CBD5E1;">${escapeHtml(LED_LABELS[d.alert_state] || d.alert_state)}</div>
              ${d.active_booking ? `<div style="font-size:0.78rem; color:#FDE68A;">คิว ${escapeHtml(d.active_booking.booking_code)} • เหลือ ${formatCountdown(d.remaining_seconds)}</div>` : ''}
            </div>
          </div>
          <code style="font-size:0.75rem; background:rgba(255,255,255,0.1); padding:0.25rem 0.5rem; border-radius:6px;">
            LED: ${escapeHtml(d.led_color.toUpperCase())} (${escapeHtml(d.led_mode)})
          </code>
        </div>
      `).join('');
    } catch (err) {
      // Ignore silent IoT poll error
    }
  }

  function renderNotifications() {
    const list = document.getElementById('notifications-list');
    const items = dashboardData.notifications || [];
    if (items.length === 0) {
      list.innerHTML = '<div class="text-muted">ยังไม่มีการแจ้งเตือน</div>';
      return;
    }
    list.innerHTML = items.slice(0, 10).map((n) => `
      <div style="padding:0.55rem 0; border-bottom:1px solid #EFEADF; display:flex; justify-content:space-between; gap:0.75rem; ${n.is_read ? 'opacity:0.72;' : 'font-weight:600;'}">
        <span>${!n.is_read ? '● ' : ''}${escapeHtml(n.message)}</span>
        <span class="text-muted" style="font-size:0.8rem; white-space:nowrap;">${escapeHtml(String(n.created_at).slice(11, 16))}</span>
      </div>
    `).join('');
  }

  // ============== EXTEND MODAL ==============
  function openExtendModal(booking) {
    activeModalBooking = booking;
    extCanProceed = false;
    document.getElementById('ext-minutes').value = 30;
    document.getElementById('ext-consent').checked = false;
    document.getElementById('ext-check-result').style.display = 'none';
    document.getElementById('btn-submit-ext').disabled = true;
    document.getElementById('ext-booking-info').innerHTML = `
      <div><strong>คิว:</strong> ${escapeHtml(booking.booking_code)} — ${escapeHtml(booking.customer_name)}</div>
      <div><strong>บริการ:</strong> ${escapeHtml(booking.service_name)} | <strong>หมอนวด:</strong> ${escapeHtml(booking.therapist_nickname)} | <strong>เตียง:</strong> ${escapeHtml(booking.bed_name)}</div>
      <div><strong>เวลาสิ้นสุดปัจจุบัน:</strong> ${formatTimeShort(booking.end_time)} น.</div>
    `;
    openModal('modal-extend');
  }

  function syncExtendSubmitState() {
    const consent = document.getElementById('ext-consent').checked;
    document.getElementById('btn-submit-ext').disabled = !(extCanProceed && consent);
  }

  document.querySelectorAll('.ext-preset').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.getElementById('ext-minutes').value = btn.dataset.min;
      extCanProceed = false;
      document.getElementById('ext-check-result').style.display = 'none';
      syncExtendSubmitState();
    });
  });

  document.getElementById('ext-minutes').addEventListener('input', () => {
    extCanProceed = false;
    syncExtendSubmitState();
  });
  document.getElementById('ext-consent').addEventListener('change', syncExtendSubmitState);

  document.getElementById('btn-check-ext').addEventListener('click', async () => {
    if (!activeModalBooking) return;
    const mins = Number(document.getElementById('ext-minutes').value);
    const box = document.getElementById('ext-check-result');
    box.style.display = 'block';
    try {
      const res = await apiFetch(`/api/staff/bookings/${activeModalBooking.id}/check-extension`, {
        method: 'POST',
        body: { added_minutes: mins }
      });
      if (res.can_extend) {
        extCanProceed = true;
        box.className = 'alert alert-success';
        box.innerHTML = `✓ <strong>สามารถขยายเวลาได้ (+${mins} นาที)</strong><br>หมอนวดและเตียงนวดไม่มีคิวชน • สิ้นสุดใหม่เวลา <strong>${escapeHtml(String(res.new_expected_end_at).slice(11, 16))} น.</strong> • ค่าบริการเพิ่ม <strong>0 บาท</strong>`;
      } else {
        extCanProceed = false;
        box.className = 'alert alert-danger';
        box.innerHTML = `✗ <strong>ไม่สามารถขยายเวลาได้</strong><br>${escapeHtml(res.reason)}`;
      }
      syncExtendSubmitState();
    } catch (err) {
      extCanProceed = false;
      box.className = 'alert alert-danger';
      box.textContent = err.message;
      syncExtendSubmitState();
    }
  });

  document.getElementById('btn-submit-ext').addEventListener('click', async () => {
    if (!activeModalBooking) return;
    const mins = Number(document.getElementById('ext-minutes').value);
    const consent = document.getElementById('ext-consent').checked;
    try {
      const res = await apiFetch(`/api/staff/bookings/${activeModalBooking.id}/extend`, {
        method: 'POST',
        body: { added_minutes: mins, customer_consent: consent }
      });
      showToast(res.message);
      closeModal('modal-extend');
      await loadDashboard();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // ============== COMPLETE & PAYMENT MODAL ==============
  const completePriceEl = document.getElementById('complete-price');

  function renderPaymentDetailBox() {
    if (!activeModalBooking || !dashboardData) return;
    const p = dashboardData.payment_info;
    const rawVal = completePriceEl.value.trim();
    const amount = rawVal !== '' && Number.isFinite(Number(rawVal)) && Number(rawVal) >= 0 ? Number(rawVal) : 0;
    const amountText = rawVal === '' ? '<span class="text-muted">กรุณาระบุยอดเงินด้านบน</span>' : formatMoney(amount);
    const box = document.getElementById('complete-payment-box');

    if (selectedPaymentMethod === 'promptpay_qr') {
      const qrBlock = p.qr_image_url
        ? `
          <div class="payment-qr-wrap">
            <img src="${escapeHtml(p.qr_image_url)}" alt="QR Code พร้อมเพย์" class="payment-qr-img">
            <span class="text-muted" style="font-size:0.8rem;">สแกน QR Code เพื่อชำระเงิน</span>
          </div>
        `
        : `<div class="text-muted mt-1" style="font-size:0.82rem;">(ยังไม่ได้อัปโหลดรูป QR Code — ผู้ดูแลระบบสามารถเพิ่มรูปได้ที่หน้าตั้งค่าร้าน)</div>`;

      box.innerHTML = `
        <div><strong>สแกน QR พร้อมเพย์ (PromptPay)</strong></div>
        <div class="mt-1">พร้อมเพย์: <strong>${escapeHtml(p.promptpay_id)}</strong> (${escapeHtml(p.promptpay_name)})</div>
        <div>ยอดชำระ: <strong style="color:var(--primary); font-size:1.15rem;">${amountText}</strong></div>
        ${qrBlock}
      `;
    } else if (selectedPaymentMethod === 'bank_transfer') {
      box.innerHTML = `
        <div><strong>โอนเข้าบัญชีธนาคาร</strong></div>
        <div class="mt-1">ธนาคาร: <strong>${escapeHtml(p.bank_name)}</strong></div>
        <div>เลขที่บัญชี: <strong style="font-size:1.1rem; color:var(--primary);">${escapeHtml(p.bank_account_number)}</strong></div>
        <div>ชื่อบัญชี: ${escapeHtml(p.bank_account_name)}</div>
        <div class="mt-1">ยอดชำระ: <strong>${amountText}</strong></div>
      `;
    } else {
      box.innerHTML = `
        <div><strong>ชำระด้วยเงินสดหน้าร้าน</strong></div>
        <div class="mt-1">ยอดที่ต้องรับชำระ: <strong style="font-size:1.15rem; color:var(--primary);">${amountText}</strong></div>
      `;
    }
  }

  completePriceEl.addEventListener('input', renderPaymentDetailBox);

  function openCompleteModal(booking) {
    activeModalBooking = booking;
    selectedPaymentMethod = 'promptpay_qr';
    completePriceEl.value = Number(booking.total_price) > 0 ? Number(booking.total_price) : '';
    document.querySelectorAll('.payment-option').forEach((opt) => {
      opt.classList.toggle('selected', opt.dataset.pay === selectedPaymentMethod);
    });
    document.getElementById('complete-booking-info').innerHTML = `
      <div><strong>รหัสคิว:</strong> ${escapeHtml(booking.booking_code)} — ${escapeHtml(booking.customer_name)}</div>
      <div><strong>บริการ:</strong> ${escapeHtml(booking.service_name)} (ระยะเวลาจอง ${booking.base_duration_minutes} นาที${booking.extended_minutes > 0 ? ` + ขยาย ${booking.extended_minutes} นาที ฟรี` : ''})</div>
    `;
    renderPaymentDetailBox();
    openModal('modal-complete');
    setTimeout(() => completePriceEl.focus(), 80);
  }

  document.querySelectorAll('.payment-option').forEach((opt) => {
    opt.addEventListener('click', () => {
      selectedPaymentMethod = opt.dataset.pay;
      document.querySelectorAll('.payment-option').forEach((o) => o.classList.remove('selected'));
      opt.classList.add('selected');
      renderPaymentDetailBox();
    });
  });

  document.getElementById('btn-submit-complete').addEventListener('click', async () => {
    if (!activeModalBooking) return;
    const rawPrice = completePriceEl.value.trim();
    if (rawPrice === '' || !Number.isFinite(Number(rawPrice)) || Number(rawPrice) < 0) {
      showToast('กรุณาระบุยอดค่าบริการที่ต้องชำระ (บาท) ก่อนบันทึกจบงาน', 'warning');
      completePriceEl.focus();
      return;
    }
    try {
      const res = await apiFetch(`/api/staff/bookings/${activeModalBooking.id}/complete`, {
        method: 'POST',
        body: {
          payment_method: selectedPaymentMethod,
          total_price: Number(rawPrice)
        }
      });
      showToast(res.message);
      closeModal('modal-complete');
      await loadDashboard();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // ============== EDIT BOOKING MODAL ==============
  const editTimePicker = initThaiTimePicker('edit-time-picker', 'edit-start-time', {
    minHour: 9,
    maxHour: 20,
    minuteStep: 5,
    defaultValue: '09:00'
  });

  function openEditBookingModal(booking) {
    activeModalBooking = booking;
    const errBox = document.getElementById('edit-booking-error');
    errBox.style.display = 'none';

    document.getElementById('edit-booking-info').innerHTML = `
      <div><strong>รหัสคิว:</strong> ${escapeHtml(booking.booking_code)} — ${escapeHtml(booking.customer_name)} (${escapeHtml(booking.customer_phone)})</div>
    `;

    const thSel = document.getElementById('edit-therapist');
    thSel.innerHTML = (dashboardData.therapists || []).map((t) =>
      `<option value="${t.id}">${escapeHtml(t.nickname)} — ${escapeHtml(t.name)}</option>`
    ).join('');
    thSel.value = String(booking.therapist_id);

    const bedSel = document.getElementById('edit-bed');
    bedSel.innerHTML = (dashboardData.beds || []).map((bed) =>
      `<option value="${bed.id}">${escapeHtml(bed.name)} (${escapeHtml(bed.bed_code)})</option>`
    ).join('');
    bedSel.value = String(booking.bed_id);

    const svcSel = document.getElementById('edit-service');
    svcSel.innerHTML = (dashboardData.services || []).map((s) =>
      `<option value="${s.id}">${escapeHtml(s.name)}</option>`
    ).join('');
    svcSel.value = String(booking.service_id);

    document.getElementById('edit-date').value = booking.booking_date;
    document.getElementById('edit-duration').value = booking.base_duration_minutes;
    document.getElementById('edit-notes').value = booking.notes || '';
    if (editTimePicker) editTimePicker.setValue(formatTimeShort(booking.start_time));

    openModal('modal-edit-booking');
  }

  document.getElementById('btn-submit-edit').addEventListener('click', async () => {
    if (!activeModalBooking) return;
    const errBox = document.getElementById('edit-booking-error');
    errBox.style.display = 'none';

    try {
      const res = await apiFetch(`/api/staff/bookings/${activeModalBooking.id}`, {
        method: 'PUT',
        body: {
          therapist_id: Number(document.getElementById('edit-therapist').value),
          bed_id: Number(document.getElementById('edit-bed').value),
          service_id: Number(document.getElementById('edit-service').value),
          booking_date: document.getElementById('edit-date').value,
          start_time: document.getElementById('edit-start-time').value,
          duration_minutes: Number(document.getElementById('edit-duration').value),
          notes: document.getElementById('edit-notes').value.trim()
        }
      });
      showToast(res.message);
      closeModal('modal-edit-booking');
      await loadDashboard();
    } catch (err) {
      errBox.textContent = err.message;
      errBox.style.display = 'block';
    }
  });

  // ============== 1-SECOND LIVE COUNTDOWN & VISUAL ALERTS ==============
  function tickLiveTimers() {
    const warnings = [];
    document.querySelectorAll('[data-bed-card]').forEach((card) => {
      const endStr = card.dataset.expectedEnd;
      if (!endStr) return;
      const end = new Date(String(endStr).replace(' ', 'T'));
      const remSec = Math.floor((end.getTime() - Date.now()) / 1000);
      const timerEl = card.querySelector('[data-countdown-end]');
      if (timerEl) timerEl.textContent = formatCountdown(remSec);

      const ledBulb = card.querySelector('[data-led-bulb]');
      const ledText = card.querySelector('[data-led-text]');

      let state = 'in_service';
      let ledClass = 'led-green';
      if (remSec <= 0) {
        state = 'time_up';
        ledClass = 'led-red';
        warnings.push(`${card.querySelector('strong').textContent} ครบกำหนดเวลาแล้ว`);
      } else if (remSec <= nearEndMinutes * 60) {
        state = 'near_end';
        ledClass = 'led-yellow';
        warnings.push(`${card.querySelector('strong').textContent} ใกล้หมดเวลา (เหลือ ${Math.ceil(remSec / 60)} นาที)`);
      }

      card.classList.remove('state-in_service', 'state-near_end', 'state-time_up');
      card.classList.add(`state-${state}`);
      if (ledBulb) ledBulb.className = `led-bulb ${ledClass}`;
      if (ledText) ledText.textContent = LED_LABELS[state];
    });

    const banner = document.getElementById('visual-alert-banner');
    if (warnings.length > 0) {
      banner.style.display = 'block';
      banner.innerHTML = `<strong>แจ้งเตือนเวลาให้บริการ (Visual Alert):</strong> ${warnings.map(escapeHtml).join(' • ')}`;
    } else {
      banner.style.display = 'none';
    }
  }

  // ============== REAL-TIME SSE CONNECTION ==============
  function connectSSE() {
    const es = new EventSource('/api/staff/stream');
    es.addEventListener('alert', (e) => {
      const data = JSON.parse(e.data);
      showToast(data.message, data.type === 'time_up' ? 'error' : 'warning');
      loadDashboard();
    });
    es.addEventListener('booking_updated', () => {
      loadDashboard();
    });
    es.onerror = () => {
      document.getElementById('sse-status').textContent = 'กำลังเชื่อมต่อใหม่...';
    };
    es.addEventListener('connected', () => {
      document.getElementById('sse-status').textContent = 'เชื่อมต่อเรียลไทม์แล้ว';
    });
  }

  dateInput.addEventListener('change', loadDashboard);
  document.getElementById('btn-refresh').addEventListener('click', loadDashboard);
  document.getElementById('btn-refresh-iot').addEventListener('click', loadIoTDevices);
  document.getElementById('btn-read-all').addEventListener('click', async () => {
    await apiFetch('/api/staff/notifications/read-all', { method: 'POST' });
    await loadDashboard();
  });

  await loadDashboard();
  connectSSE();
  setInterval(tickLiveTimers, 1000);
  setInterval(loadIoTDevices, 15000);
})();
