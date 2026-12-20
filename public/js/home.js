(async function initHome() {
  await renderNavbar('home');

  try {
    const [shop, svcRes, thRes] = await Promise.all([
      apiFetch('/api/shop-info'),
      apiFetch('/api/services'),
      apiFetch('/api/therapists')
    ]);

    document.getElementById('hero-shop-name').textContent = shop.shop_name;
    if (shop.shop_tagline) {
      document.getElementById('hero-tagline').textContent = shop.shop_tagline;
    }
    document.getElementById('hero-meta').innerHTML = `
      <span>เวลาทำการ: ${escapeHtml(shop.open_time)} – ${escapeHtml(shop.close_time)} น.</span>
      <span>•</span>
      <span>โทรศัพท์: ${escapeHtml(shop.phone || '-')}</span>
      <span>•</span>
      <span>รับชำระ: โอนบัญชีธนาคาร / สแกน QR พร้อมเพย์ / เงินสด</span>
    `;

    document.getElementById('payment-info-box').innerHTML = `
      <div><strong>1. โอนบัญชีธนาคาร:</strong> ${escapeHtml(shop.bank_name)} — เลขบัญชี <strong>${escapeHtml(shop.bank_account_number)}</strong> (${escapeHtml(shop.bank_account_name)})</div>
      <div class="mt-1"><strong>2. สแกน QR พร้อมเพย์:</strong> ${escapeHtml(shop.promptpay_id)} (${escapeHtml(shop.promptpay_name)})</div>
      <div class="mt-1"><strong>3. เงินสด:</strong> ชำระที่เคาน์เตอร์หน้าร้าน</div>
    `;

    const svcGrid = document.getElementById('services-grid');
    if (svcRes.services.length === 0) {
      svcGrid.innerHTML = '<div class="card text-muted">ยังไม่มีรายการบริการในระบบ</div>';
    } else {
      svcGrid.innerHTML = svcRes.services.map((s) => `
        <div class="card service-card">
          <div>
            <div class="flex-row justify-between mb-1">
              <span class="service-duration">${s.duration_minutes} นาที</span>
              <span class="service-price">${formatMoney(s.price)}</span>
            </div>
            <h3 class="card-title">${escapeHtml(s.name)}</h3>
            <p class="text-muted mt-1" style="margin-bottom:0; font-size:0.92rem;">${escapeHtml(s.description || 'บริการนวดเพื่อสุขภาพโดยผู้เชี่ยวชาญ')}</p>
          </div>
          <a href="/booking.html?service_id=${s.id}" class="btn btn-primary btn-sm" style="width:100%;">จองบริการนี้</a>
        </div>
      `).join('');
    }

    const thGrid = document.getElementById('therapists-grid');
    if (thRes.therapists.length === 0) {
      thGrid.innerHTML = '<div class="card text-muted">ยังไม่มีข้อมูลหมอนวด</div>';
    } else {
      thGrid.innerHTML = thRes.therapists.map((t) => `
        <div class="card">
          <div class="flex-row justify-between mb-1">
            <strong>${escapeHtml(t.nickname)}</strong>
            <span class="badge ${t.status === 'available' ? 'badge-in_progress' : 'badge-pending'}">
              ${t.status === 'available' ? 'พร้อมให้บริการ' : 'กำลังติดคิว'}
            </span>
          </div>
          <div style="font-size:0.9rem;">${escapeHtml(t.name)}</div>
          <div class="text-muted mt-1" style="font-size:0.84rem;">ความถนัด: ${escapeHtml(t.specialty || 'นวดแผนไทย')}</div>
        </div>
      `).join('');
    }
  } catch (err) {
    showToast(err.message, 'error');
  }
})();
