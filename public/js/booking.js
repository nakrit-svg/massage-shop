(async function initBookingPage() {
  const user = await renderNavbar('booking');
  if (!user) {
    document.getElementById('auth-warning').style.display = 'block';
  }

  let services = [];
  let therapists = [];
  let selectedDuration = 60;
  let selectedTime = '';
  let selectedEndTime = '';

  const serviceEl = document.getElementById('service_id');
  const servicePickerEl = document.getElementById('service-picker');
  const durationPillsEl = document.getElementById('duration-pills');
  const customDurationBox = document.getElementById('custom-duration-box');
  const customDurationInput = document.getElementById('custom-duration-input');
  const dateEl = document.getElementById('booking_date');
  const therapistEl = document.getElementById('therapist_id');
  const customTimeEl = document.getElementById('custom_time');
  const customTimePicker = initThaiTimePicker('custom-time-picker', 'custom_time', {
    minHour: 9,
    maxHour: 20,
    minuteStep: 5,
    defaultValue: '09:00'
  });
  const customResEl = document.getElementById('custom-time-result');
  const slotGridEl = document.getElementById('slot-grid');
  const summaryEl = document.getElementById('booking-summary');
  const confirmBtn = document.getElementById('btn-confirm-booking');

  dateEl.value = todayISO();
  dateEl.min = todayISO();

  function renderServiceCards() {
    if (!services || services.length === 0) {
      servicePickerEl.innerHTML = '<div class="text-muted">ยังไม่มีประเภทบริการที่เปิดให้จอง</div>';
      return;
    }

    servicePickerEl.innerHTML = services.map((s) => {
      const isSelected = String(s.id) === String(serviceEl.value);
      return `
        <button type="button"
                class="service-picker-card ${isSelected ? 'selected' : ''}"
                data-service-id="${s.id}">
          <div class="service-picker-top">
            <div class="service-icon-box">${getServiceIconSvg(s.icon_key, s.name)}</div>
            <span class="service-picker-check" aria-hidden="true">✓</span>
          </div>
          <h4 class="service-picker-name">${escapeHtml(s.name)}</h4>
          <p class="service-picker-desc">${escapeHtml(s.description || 'บริการนวดเพื่อสุขภาพโดยผู้เชี่ยวชาญ')}</p>
        </button>
      `;
    }).join('');

    servicePickerEl.querySelectorAll('.service-picker-card').forEach((card) => {
      card.addEventListener('click', () => {
        if (String(serviceEl.value) === String(card.dataset.serviceId)) return;
        serviceEl.value = card.dataset.serviceId;
        servicePickerEl.querySelectorAll('.service-picker-card').forEach((c) => {
          c.classList.toggle('selected', c.dataset.serviceId === serviceEl.value);
        });
        loadAvailability();
      });
    });
  }

  // Duration Pill Selection (60 / 90 / 120 / Custom)
  durationPillsEl.querySelectorAll('.duration-pill[data-duration]').forEach((pill) => {
    pill.addEventListener('click', () => {
      durationPillsEl.querySelectorAll('.duration-pill').forEach((p) => p.classList.remove('selected'));
      pill.classList.add('selected');
      customDurationBox.style.display = 'none';
      const nextDur = Number(pill.dataset.duration);
      if (selectedDuration !== nextDur) {
        selectedDuration = nextDur;
        loadAvailability();
      }
    });
  });

  document.getElementById('btn-custom-duration').addEventListener('click', (e) => {
    durationPillsEl.querySelectorAll('.duration-pill').forEach((p) => p.classList.remove('selected'));
    e.currentTarget.classList.add('selected');
    customDurationBox.style.display = 'flex';
    customDurationInput.value = selectedDuration;
    customDurationInput.focus();
  });

  document.getElementById('btn-apply-duration').addEventListener('click', () => {
    const val = Math.round(Number(customDurationInput.value));
    if (!Number.isInteger(val) || val < 15 || val > 480) {
      showToast('กรุณาระบุระยะเวลาระหว่าง 15 ถึง 480 นาที', 'warning');
      return;
    }
    selectedDuration = val;
    document.getElementById('btn-custom-duration').textContent = `กำหนดเอง (${val} นาที)`;
    showToast(`ตั้งระยะเวลานวดเป็น ${val} นาทีแล้ว`);
    loadAvailability();
  });

  try {
    const [svcRes, thRes] = await Promise.all([
      apiFetch('/api/services'),
      apiFetch('/api/therapists')
    ]);
    services = svcRes.services;
    therapists = thRes.therapists;

    const params = new URLSearchParams(window.location.search);
    const paramSvcId = params.get('service_id');
    const matchedSvc = services.find((s) => String(s.id) === String(paramSvcId));
    if (matchedSvc) {
      serviceEl.value = String(matchedSvc.id);
    } else if (services.length > 0) {
      serviceEl.value = String(services[0].id);
    }

    renderServiceCards();

    therapistEl.innerHTML = `<option value="">ไม่ระบุ (ให้ร้านจัดหมอนวดที่ว่างให้)</option>` +
      therapists.map((t) => `<option value="${t.id}">${escapeHtml(t.nickname)} — ${escapeHtml(t.name)} (${escapeHtml(t.specialty || 'นวดแผนไทย')})</option>`).join('');
  } catch (err) {
    showToast(err.message, 'error');
    return;
  }

  function updateSummary() {
    const svc = services.find((s) => String(s.id) === String(serviceEl.value));
    const th = therapists.find((t) => String(t.id) === String(therapistEl.value));
    if (!svc) return;

    summaryEl.innerHTML = `
      <div class="flex-row mb-1" style="gap:0.7rem;">
        <div class="service-icon-box" style="width:42px; height:42px; border-radius:11px;">${getServiceIconSvg(svc.icon_key, svc.name)}</div>
        <div>
          <div style="font-weight:700; color:var(--primary); line-height:1.3;">${escapeHtml(svc.name)}</div>
          <div class="text-muted" style="font-size:0.84rem;">ระยะเวลาที่เลือก: <strong>${selectedDuration} นาที</strong></div>
        </div>
      </div>
      <div class="text-muted mb-1" style="font-size:0.84rem; line-height:1.45;">${escapeHtml(svc.description || '')}</div>
      <div><strong>วันที่:</strong> ${escapeHtml(dateEl.value)}</div>
      <div><strong>เวลา:</strong> ${selectedTime ? `${selectedTime} – ${selectedEndTime} น.` : '<span class="text-muted">ยังไม่ได้เลือกเวลา</span>'}</div>
      <div><strong>หมอนวด:</strong> ${th ? `${escapeHtml(th.nickname)} (${escapeHtml(th.name)})` : 'ระบบจัดหมอนวดที่ว่างให้อัตโนมัติ'}</div>
    `;
    confirmBtn.disabled = !selectedTime;
  }

  async function loadAvailability() {
    selectedTime = '';
    selectedEndTime = '';
    customResEl.innerHTML = '';
    updateSummary();
    slotGridEl.innerHTML = '<div class="text-muted">กำลังตรวจสอบหมอนวดและเตียงว่าง...</div>';

    try {
      const q = new URLSearchParams({
        date: dateEl.value,
        service_id: serviceEl.value,
        duration_minutes: String(selectedDuration),
        step: '30'
      });
      if (therapistEl.value) q.set('therapist_id', therapistEl.value);

      const data = await apiFetch(`/api/availability?${q.toString()}`);
      document.getElementById('hours-label').textContent = `เปิดทำการ ${data.open_time} – ${data.close_time} น.`;
      if (customTimePicker && data.open_time && data.close_time) {
        const openH = Number(String(data.open_time).split(':')[0]);
        const closeH = Number(String(data.close_time).split(':')[0]);
        const maxStartH = Math.max(openH, closeH - 1);
        customTimePicker.setHourRange(openH, maxStartH);
      }

      if (!data.slots || data.slots.length === 0) {
        slotGridEl.innerHTML = '<div class="text-muted">ไม่มีช่วงเวลาว่างที่รองรับระยะเวลานี้</div>';
        return;
      }

      slotGridEl.innerHTML = data.slots.map((slot) => `
        <button type="button"
                class="slot-btn"
                data-start="${slot.start_time}"
                data-end="${slot.end_time}"
                ${slot.available ? '' : 'disabled'}
                title="${escapeHtml(slot.reason || `เตียงว่าง ${slot.available_beds_count} เตียง`)}">
          <div><strong>${slot.start_time}</strong></div>
          <span class="slot-meta">${slot.available ? `ว่าง (${slot.available_beds_count} เตียง)` : 'เต็ม/ไม่ว่าง'}</span>
        </button>
      `).join('');

      slotGridEl.querySelectorAll('.slot-btn:not(:disabled)').forEach((btn) => {
        btn.addEventListener('click', () => {
          slotGridEl.querySelectorAll('.slot-btn').forEach((b) => b.classList.remove('selected'));
          btn.classList.add('selected');
          selectedTime = btn.dataset.start;
          selectedEndTime = btn.dataset.end;
          if (customTimePicker) customTimePicker.setValue(selectedTime);
          else customTimeEl.value = selectedTime;
          customResEl.innerHTML = `<span style="color:var(--success);">✓ เลือกเวลา ${selectedTime} – ${selectedEndTime} น. (${selectedDuration} นาที พร้อมให้บริการ)</span>`;
          updateSummary();
        });
      });
    } catch (err) {
      slotGridEl.innerHTML = `<div class="alert alert-danger">${escapeHtml(err.message)}</div>`;
    }
  }

  document.getElementById('btn-check-custom').addEventListener('click', async () => {
    const t = customTimeEl.value;
    if (!t) {
      showToast('กรุณาระบุเวลาที่ต้องการก่อนตรวจสอบ', 'warning');
      return;
    }
    try {
      const q = new URLSearchParams({
        date: dateEl.value,
        service_id: serviceEl.value,
        duration_minutes: String(selectedDuration),
        start_time: t
      });
      if (therapistEl.value) q.set('therapist_id', therapistEl.value);
      const data = await apiFetch(`/api/availability?${q.toString()}`);
      const cc = data.custom_check;
      if (cc && cc.available) {
        slotGridEl.querySelectorAll('.slot-btn').forEach((b) => b.classList.remove('selected'));
        selectedTime = cc.start_time;
        selectedEndTime = cc.end_time;
        customResEl.innerHTML = `<span style="color:var(--success); font-weight:600;">✓ เวลา ${cc.start_time} – ${cc.end_time} น. ว่างพร้อมให้บริการ (เตียงว่าง ${cc.available_beds_count} เตียง)</span>`;
      } else {
        selectedTime = '';
        selectedEndTime = '';
        customResEl.innerHTML = `<span style="color:var(--danger); font-weight:600;">✗ ${escapeHtml((cc && cc.reason) || 'เวลานี้ไม่ว่าง')}</span>`;
      }
      updateSummary();
    } catch (err) {
      customResEl.innerHTML = `<span style="color:var(--danger);">${escapeHtml(err.message)}</span>`;
    }
  });

  serviceEl.addEventListener('change', loadAvailability);
  dateEl.addEventListener('change', loadAvailability);
  therapistEl.addEventListener('change', loadAvailability);

  confirmBtn.addEventListener('click', async () => {
    if (!user) {
      window.location.href = '/login.html?next=/booking.html';
      return;
    }
    if (!selectedTime) return;
    confirmBtn.disabled = true;
    confirmBtn.textContent = 'กำลังบันทึกการจอง...';
    try {
      const res = await apiFetch('/api/bookings', {
        method: 'POST',
        body: {
          service_id: Number(serviceEl.value),
          duration_minutes: Number(selectedDuration),
          therapist_id: therapistEl.value ? Number(therapistEl.value) : null,
          booking_date: dateEl.value,
          start_time: selectedTime,
          notes: document.getElementById('notes').value.trim()
        }
      });
      showToast(`จองคิวสำเร็จ! รหัสการจอง ${res.booking.booking_code}`);
      setTimeout(() => {
        window.location.href = '/my-bookings.html';
      }, 900);
    } catch (err) {
      showToast(err.message, 'error');
      confirmBtn.disabled = false;
      confirmBtn.textContent = 'ยืนยันการจองคิว';
    }
  });

  await loadAvailability();
})();
