(async function initBookingPage() {
  const user = await renderNavbar('booking');
  if (!user) {
    document.getElementById('auth-warning').style.display = 'block';
  }

  let services = [];
  let therapists = [];
  let selectedTime = '';
  let selectedEndTime = '';

  const serviceEl = document.getElementById('service_id');
  const dateEl = document.getElementById('booking_date');
  const therapistEl = document.getElementById('therapist_id');
  const customTimeEl = document.getElementById('custom_time');
  const customResEl = document.getElementById('custom-time-result');
  const slotGridEl = document.getElementById('slot-grid');
  const summaryEl = document.getElementById('booking-summary');
  const confirmBtn = document.getElementById('btn-confirm-booking');

  dateEl.value = todayISO();
  dateEl.min = todayISO();

  try {
    const [svcRes, thRes] = await Promise.all([
      apiFetch('/api/services'),
      apiFetch('/api/therapists')
    ]);
    services = svcRes.services;
    therapists = thRes.therapists;

    serviceEl.innerHTML = services.map((s) =>
      `<option value="${s.id}">${escapeHtml(s.name)} — ${s.duration_minutes} นาที (${formatMoney(s.price)})</option>`
    ).join('');

    const params = new URLSearchParams(window.location.search);
    if (params.get('service_id')) {
      serviceEl.value = params.get('service_id');
    }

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
      <div><strong>บริการ:</strong> ${escapeHtml(svc.name)}</div>
      <div><strong>ระยะเวลา:</strong> ${svc.duration_minutes} นาที</div>
      <div><strong>วันที่:</strong> ${escapeHtml(dateEl.value)}</div>
      <div><strong>เวลา:</strong> ${selectedTime ? `${selectedTime} – ${selectedEndTime} น.` : '<span class="text-muted">ยังไม่ได้เลือกเวลา</span>'}</div>
      <div><strong>หมอนวด:</strong> ${th ? `${escapeHtml(th.nickname)} (${escapeHtml(th.name)})` : 'ระบบจัดหมอนวดที่ว่างให้อัตโนมัติ'}</div>
      <hr style="border:none; border-top:1px solid var(--border); margin:0.75rem 0;">
      <div class="flex-row justify-between">
        <strong>ค่าบริการรวม</strong>
        <strong style="font-size:1.25rem; color:var(--accent-dark);">${formatMoney(svc.price)}</strong>
      </div>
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
        step: '30'
      });
      if (therapistEl.value) q.set('therapist_id', therapistEl.value);

      const data = await apiFetch(`/api/availability?${q.toString()}`);
      document.getElementById('hours-label').textContent = `เปิดทำการ ${data.open_time} – ${data.close_time} น.`;

      if (!data.slots || data.slots.length === 0) {
        slotGridEl.innerHTML = '<div class="text-muted">ไม่มีช่วงเวลาว่างในวันนี้</div>';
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
          customTimeEl.value = selectedTime;
          customResEl.innerHTML = `<span style="color:var(--success);">✓ เลือกเวลา ${selectedTime} – ${selectedEndTime} น. (พร้อมให้บริการ)</span>`;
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
