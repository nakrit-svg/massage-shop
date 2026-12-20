(async function initMyBookings() {
  const user = await renderNavbar('my-bookings');
  if (!user) {
    window.location.href = '/login.html?next=/my-bookings.html';
    return;
  }

  let bookings = [];

  async function loadBookings() {
    try {
      const res = await apiFetch('/api/bookings/my');
      bookings = res.bookings || [];
      render();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function render() {
    const activeContainer = document.getElementById('active-bookings-section');
    const inProgress = bookings.filter((b) => b.status === 'in_progress');
    if (inProgress.length > 0) {
      activeContainer.innerHTML = inProgress.map((b) => `
        <div class="card" style="border: 2px solid var(--success); background: #F4FBF7; margin-bottom:1rem;">
          <div class="flex-row justify-between">
            <div>
              <span class="badge badge-in_progress">กำลังรับบริการอยู่ขณะนี้</span>
              <h3 class="card-title mt-1">${escapeHtml(b.service_name)} (${escapeHtml(b.booking_code)})</h3>
              <div class="text-muted">หมอนวด: ${escapeHtml(b.therapist_nickname)} • เตียง: ${escapeHtml(b.bed_name)} (${escapeHtml(b.bed_zone)})</div>
              ${b.extended_minutes > 0 ? `<div style="color:var(--primary); font-weight:600;">ขยายเวลาเพิ่มแล้ว +${b.extended_minutes} นาที (ไม่คิดค่าบริการเพิ่ม)</div>` : ''}
            </div>
            <div class="text-right">
              <div class="text-muted" style="font-size:0.85rem;">เวลาคงเหลือ</div>
              <div class="countdown-display" data-expected-end="${escapeHtml(b.expected_end_at)}">--:--</div>
            </div>
          </div>
        </div>
      `).join('');
    } else {
      activeContainer.innerHTML = '';
    }

    const tbody = document.getElementById('bookings-tbody');
    if (bookings.length === 0) {
      tbody.innerHTML = '<tr><td colspan="8" class="text-muted">คุณยังไม่มีรายการจองคิว <a href="/booking.html">จองคิวเลย</a></td></tr>';
      return;
    }

    tbody.innerHTML = bookings.map((b) => {
      const canCancel = ['pending', 'confirmed'].includes(b.status);
      const extText = b.extended_minutes > 0 ? ` (+${b.extended_minutes} น.)` : '';
      return `
        <tr>
          <td><strong>${escapeHtml(b.booking_code)}</strong></td>
          <td>${escapeHtml(b.booking_date)}<br><span class="text-muted">${formatTimeShort(b.start_time)} – ${formatTimeShort(b.end_time)} น.</span></td>
          <td>${escapeHtml(b.service_name)}</td>
          <td>${escapeHtml(b.therapist_nickname)}<br><span class="text-muted">${escapeHtml(b.bed_name)}</span></td>
          <td>${b.total_duration_minutes} นาที${extText}</td>
          <td>${formatMoney(b.total_price)}${b.payment_method ? `<br><span class="text-muted" style="font-size:0.8rem;">${escapeHtml(PAYMENT_LABELS[b.payment_method] || '')}</span>` : ''}</td>
          <td>${statusBadge(b.status)}</td>
          <td>
            ${canCancel ? `<button class="btn btn-danger btn-sm btn-cancel-booking" data-id="${b.id}">ยกเลิกคิว</button>` : '<span class="text-muted">-</span>'}
          </td>
        </tr>
      `;
    }).join('');

    tbody.querySelectorAll('.btn-cancel-booking').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!confirm('ยืนยันการยกเลิกคิวนี้หรือไม่?')) return;
        try {
          await apiFetch(`/api/bookings/${btn.dataset.id}/cancel`, { method: 'POST' });
          showToast('ยกเลิกการจองเรียบร้อยแล้ว');
          await loadBookings();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });

    tickCountdowns();
  }

  function tickCountdowns() {
    document.querySelectorAll('[data-expected-end]').forEach((el) => {
      const end = new Date(String(el.dataset.expectedEnd).replace(' ', 'T'));
      const diffSec = Math.floor((end.getTime() - Date.now()) / 1000);
      el.textContent = formatCountdown(diffSec);
    });
  }

  document.getElementById('btn-refresh').addEventListener('click', loadBookings);
  await loadBookings();
  setInterval(tickCountdowns, 1000);
  setInterval(loadBookings, 20000);
})();
