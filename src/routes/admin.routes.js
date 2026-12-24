const fs = require('fs');
const path = require('path');
const express = require('express');
const bcrypt = require('bcryptjs');
const { pool, getShopSettings } = require('../config/db');
const { authenticate, authorize } = require('../middleware/auth');
const { toMySQLDate } = require('../utils/time');

const UPLOADS_DIR = path.join(__dirname, '..', '..', 'public', 'uploads');

function removeOldQrFile(qrUrl) {
  if (!qrUrl || !String(qrUrl).startsWith('/uploads/')) return;
  const filename = path.basename(String(qrUrl));
  const fullPath = path.join(UPLOADS_DIR, filename);
  if (fs.existsSync(fullPath)) {
    try { fs.unlinkSync(fullPath); } catch (_) {}
  }
}

const router = express.Router();
router.use(authenticate, authorize('admin'));

// ================= SHOP SETTINGS =================
router.get('/settings', async (req, res, next) => {
  try {
    const settings = await getShopSettings(pool);
    res.json({ settings });
  } catch (err) {
    next(err);
  }
});

router.put('/settings', async (req, res, next) => {
  try {
    const {
      shop_name, shop_tagline, phone, address,
      open_time, close_time, near_end_alert_minutes,
      bank_name, bank_account_number, bank_account_name,
      promptpay_id, promptpay_name
    } = req.body;

    await pool.query(
      `UPDATE shop_settings
       SET shop_name = ?, shop_tagline = ?, phone = ?, address = ?,
           open_time = ?, close_time = ?, near_end_alert_minutes = ?,
           bank_name = ?, bank_account_number = ?, bank_account_name = ?,
           promptpay_id = ?, promptpay_name = ?
       WHERE id = 1`,
      [
        shop_name || 'อิสกร การนวดแผนไทย',
        shop_tagline || '',
        phone || '',
        address || '',
        open_time && open_time.length === 5 ? `${open_time}:00` : (open_time || '09:00:00'),
        close_time && close_time.length === 5 ? `${close_time}:00` : (close_time || '21:00:00'),
        Number(near_end_alert_minutes || 20),
        bank_name || '',
        bank_account_number || '',
        bank_account_name || '',
        promptpay_id || '',
        promptpay_name || ''
      ]
    );
    const settings = await getShopSettings(pool);
    res.json({ message: 'บันทึกการตั้งค่าร้านเรียบร้อยแล้ว', settings });
  } catch (err) {
    next(err);
  }
});

// POST /api/admin/settings/qr-image — อัปโหลดรูปภาพ QR Code ชำระเงิน (PNG / JPG / WEBP <= 3 MB)
router.post('/settings/qr-image', async (req, res, next) => {
  try {
    const { image_data } = req.body || {};
    if (!image_data || typeof image_data !== 'string') {
      return res.status(400).json({ error: 'กรุณาเลือกไฟล์รูปภาพ QR Code ก่อนอัปโหลด' });
    }

    const match = image_data.match(/^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/);
    if (!match) {
      return res.status(400).json({ error: 'รองรับเฉพาะไฟล์รูปภาพ PNG, JPG หรือ WEBP เท่านั้น' });
    }

    const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
    const buffer = Buffer.from(match[2], 'base64');
    if (buffer.length > 3 * 1024 * 1024) {
      return res.status(400).json({ error: 'ขนาดไฟล์รูปภาพต้องไม่เกิน 3 MB' });
    }

    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
    const current = await getShopSettings(pool);
    const filename = `payment-qr-${Date.now()}.${ext}`;
    const targetPath = path.join(UPLOADS_DIR, filename);
    fs.writeFileSync(targetPath, buffer);

    const newUrl = `/uploads/${filename}`;
    await pool.query('UPDATE shop_settings SET qr_image_url = ? WHERE id = 1', [newUrl]);
    removeOldQrFile(current.qr_image_url);

    const settings = await getShopSettings(pool);
    res.json({ message: 'อัปโหลดรูปภาพ QR Code ชำระเงินเรียบร้อยแล้ว', qr_image_url: newUrl, settings });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/admin/settings/qr-image — ลบรูปภาพ QR Code ชำระเงิน
router.delete('/settings/qr-image', async (req, res, next) => {
  try {
    const current = await getShopSettings(pool);
    await pool.query('UPDATE shop_settings SET qr_image_url = NULL WHERE id = 1');
    removeOldQrFile(current.qr_image_url);
    const settings = await getShopSettings(pool);
    res.json({ message: 'ลบรูปภาพ QR Code เรียบร้อยแล้ว', settings });
  } catch (err) {
    next(err);
  }
});

// ================= SERVICES CRUD =================
router.get('/services', async (req, res, next) => {
  try {
    const [rows] = await pool.query('SELECT * FROM services ORDER BY id ASC');
    res.json({ services: rows });
  } catch (err) {
    next(err);
  }
});

router.post('/services', async (req, res, next) => {
  try {
    const { name, description, icon_key = 'thai', duration_minutes = 60, price = 0, is_active = 1 } = req.body;
    if (!name) {
      return res.status(400).json({ error: 'กรุณาระบุชื่อประเภทบริการ' });
    }
    const cleanName = String(name).trim().replace(/\s*\(\s*\d+\s*นาที\s*\)\s*$/u, '').trim();
    const [result] = await pool.query(
      `INSERT INTO services (name, description, icon_key, duration_minutes, price, is_active) VALUES (?, ?, ?, ?, ?, ?)`,
      [cleanName, description || '', String(icon_key || 'thai').trim(), Number(duration_minutes || 60), Number(price || 0), is_active ? 1 : 0]
    );
    res.status(201).json({ message: 'เพิ่มประเภทบริการเรียบร้อยแล้ว', id: result.insertId });
  } catch (err) {
    next(err);
  }
});

router.put('/services/:id', async (req, res, next) => {
  try {
    const { name, description, icon_key = 'thai', duration_minutes = 60, price = 0, is_active } = req.body;
    const cleanName = String(name).trim().replace(/\s*\(\s*\d+\s*นาที\s*\)\s*$/u, '').trim();
    await pool.query(
      `UPDATE services SET name = ?, description = ?, icon_key = ?, duration_minutes = ?, price = ?, is_active = ? WHERE id = ?`,
      [cleanName, description || '', String(icon_key || 'thai').trim(), Number(duration_minutes || 60), Number(price || 0), is_active ? 1 : 0, Number(req.params.id)]
    );
    res.json({ message: 'อัปเดตข้อมูลบริการเรียบร้อยแล้ว' });
  } catch (err) {
    next(err);
  }
});

router.delete('/services/:id', async (req, res, next) => {
  try {
    await pool.query('UPDATE services SET is_active = 0 WHERE id = ?', [Number(req.params.id)]);
    res.json({ message: 'ปิดใช้งานบริการเรียบร้อยแล้ว' });
  } catch (err) {
    next(err);
  }
});

// ================= THERAPISTS CRUD =================
router.get('/therapists', async (req, res, next) => {
  try {
    const [rows] = await pool.query('SELECT * FROM therapists ORDER BY id ASC');
    res.json({ therapists: rows });
  } catch (err) {
    next(err);
  }
});

router.post('/therapists', async (req, res, next) => {
  try {
    const { name, nickname, specialty, phone, status = 'available', is_active = 1 } = req.body;
    if (!name || !nickname) {
      return res.status(400).json({ error: 'กรุณาระบุชื่อ-นามสกุล และชื่อเล่นของหมอนวด' });
    }
    const [result] = await pool.query(
      `INSERT INTO therapists (name, nickname, specialty, phone, status, is_active) VALUES (?, ?, ?, ?, ?, ?)`,
      [String(name).trim(), String(nickname).trim(), specialty || 'นวดแผนไทย', phone || '', status, is_active ? 1 : 0]
    );
    res.status(201).json({ message: 'เพิ่มข้อมูลหมอนวดเรียบร้อยแล้ว', id: result.insertId });
  } catch (err) {
    next(err);
  }
});

router.put('/therapists/:id', async (req, res, next) => {
  try {
    const { name, nickname, specialty, phone, status, is_active } = req.body;
    await pool.query(
      `UPDATE therapists SET name = ?, nickname = ?, specialty = ?, phone = ?, status = ?, is_active = ? WHERE id = ?`,
      [String(name).trim(), String(nickname).trim(), specialty || '', phone || '', status || 'available', is_active ? 1 : 0, Number(req.params.id)]
    );
    res.json({ message: 'อัปเดตข้อมูลหมอนวดเรียบร้อยแล้ว' });
  } catch (err) {
    next(err);
  }
});

router.delete('/therapists/:id', async (req, res, next) => {
  try {
    await pool.query(`UPDATE therapists SET is_active = 0, status = 'off_duty' WHERE id = ?`, [Number(req.params.id)]);
    res.json({ message: 'ปิดใช้งานข้อมูลหมอนวดเรียบร้อยแล้ว' });
  } catch (err) {
    next(err);
  }
});

// ================= BEDS CRUD =================
router.get('/beds', async (req, res, next) => {
  try {
    const [rows] = await pool.query('SELECT * FROM beds ORDER BY id ASC');
    res.json({ beds: rows });
  } catch (err) {
    next(err);
  }
});

router.post('/beds', async (req, res, next) => {
  try {
    const { bed_code, name, zone, status = 'available', esp32_device_id = null, is_active = 1 } = req.body;
    if (!bed_code || !name) {
      return res.status(400).json({ error: 'กรุณาระบุรหัสเตียงและชื่อเตียงนวด' });
    }
    const cleanEsp = esp32_device_id && String(esp32_device_id).trim() ? String(esp32_device_id).trim() : null;
    const [result] = await pool.query(
      `INSERT INTO beds (bed_code, name, zone, status, esp32_device_id, is_active) VALUES (?, ?, ?, ?, ?, ?)`,
      [String(bed_code).trim().toUpperCase(), String(name).trim(), zone || 'โซนทั่วไป', status, cleanEsp, is_active ? 1 : 0]
    );
    res.status(201).json({ message: 'เพิ่มเตียงนวดเรียบร้อยแล้ว', id: result.insertId });
  } catch (err) {
    next(err);
  }
});

router.put('/beds/:id', async (req, res, next) => {
  try {
    const { bed_code, name, zone, status, esp32_device_id, is_active } = req.body;
    const cleanEsp = esp32_device_id && String(esp32_device_id).trim() ? String(esp32_device_id).trim() : null;
    await pool.query(
      `UPDATE beds SET bed_code = ?, name = ?, zone = ?, status = ?, esp32_device_id = ?, is_active = ? WHERE id = ?`,
      [String(bed_code).trim().toUpperCase(), String(name).trim(), zone || '', status || 'available', cleanEsp, is_active ? 1 : 0, Number(req.params.id)]
    );
    res.json({ message: 'อัปเดตข้อมูลเตียงนวดเรียบร้อยแล้ว' });
  } catch (err) {
    next(err);
  }
});

router.delete('/beds/:id', async (req, res, next) => {
  try {
    await pool.query(`UPDATE beds SET is_active = 0, status = 'maintenance' WHERE id = ?`, [Number(req.params.id)]);
    res.json({ message: 'ปิดใช้งานเตียงนวดเรียบร้อยแล้ว' });
  } catch (err) {
    next(err);
  }
});

// ================= USERS / STAFF CRUD =================
router.get('/users', async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      'SELECT id, full_name, email, phone, role, is_active, created_at FROM users ORDER BY FIELD(role, "admin", "staff", "customer"), id ASC'
    );
    res.json({ users: rows });
  } catch (err) {
    next(err);
  }
});

router.post('/users', async (req, res, next) => {
  try {
    const { full_name, email, phone, password, role = 'staff' } = req.body;
    if (!full_name || !email || !phone || !password) {
      return res.status(400).json({ error: 'กรุณากรอกข้อมูลให้ครบทุกช่อง' });
    }
    const cleanEmail = String(email).trim().toLowerCase();
    const hash = await bcrypt.hash(String(password), 10);
    const [result] = await pool.query(
      `INSERT INTO users (full_name, email, phone, password_hash, role) VALUES (?, ?, ?, ?, ?)`,
      [String(full_name).trim(), cleanEmail, String(phone).trim(), hash, role]
    );
    res.status(201).json({ message: 'สร้างบัญชีผู้ใช้เรียบร้อยแล้ว', id: result.insertId });
  } catch (err) {
    next(err);
  }
});

router.put('/users/:id', async (req, res, next) => {
  try {
    const { full_name, phone, role, is_active, password } = req.body;
    const id = Number(req.params.id);
    if (password && String(password).length >= 6) {
      const hash = await bcrypt.hash(String(password), 10);
      await pool.query(
        'UPDATE users SET full_name = ?, phone = ?, role = ?, is_active = ?, password_hash = ? WHERE id = ?',
        [String(full_name).trim(), String(phone).trim(), role, is_active ? 1 : 0, hash, id]
      );
    } else {
      await pool.query(
        'UPDATE users SET full_name = ?, phone = ?, role = ?, is_active = ? WHERE id = ?',
        [String(full_name).trim(), String(phone).trim(), role, is_active ? 1 : 0, id]
      );
    }
    res.json({ message: 'อัปเดตข้อมูลผู้ใช้เรียบร้อยแล้ว' });
  } catch (err) {
    next(err);
  }
});

// ================= REPORTS & REVENUE =================
router.get('/reports', async (req, res, next) => {
  try {
    const today = toMySQLDate();
    const startDate = req.query.start_date ? String(req.query.start_date) : `${today.slice(0, 7)}-01`;
    const endDate = req.query.end_date ? String(req.query.end_date) : today;

    const [summaryRows] = await pool.query(
      `SELECT
         COUNT(*) AS total_bookings,
         SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed_bookings,
         SUM(CASE WHEN status IN ('cancelled', 'no_show') THEN 1 ELSE 0 END) AS cancelled_bookings,
         SUM(CASE WHEN status IN ('pending', 'confirmed', 'in_progress') THEN 1 ELSE 0 END) AS active_bookings,
         COALESCE(SUM(CASE WHEN status = 'completed' THEN total_price ELSE 0 END), 0) AS total_revenue,
         COALESCE(SUM(CASE WHEN status = 'completed' AND payment_method = 'cash' THEN total_price ELSE 0 END), 0) AS cash_revenue,
         COALESCE(SUM(CASE WHEN status = 'completed' AND payment_method = 'bank_transfer' THEN total_price ELSE 0 END), 0) AS bank_transfer_revenue,
         COALESCE(SUM(CASE WHEN status = 'completed' AND payment_method = 'promptpay_qr' THEN total_price ELSE 0 END), 0) AS promptpay_revenue,
         COALESCE(SUM(CASE WHEN status = 'completed' AND extended_minutes > 0 THEN 1 ELSE 0 END), 0) AS extended_completed_count
       FROM bookings
       WHERE booking_date BETWEEN ? AND ?`,
      [startDate, endDate]
    );

    const [byService] = await pool.query(
      `SELECT s.name AS service_name,
              COUNT(b.id) AS total_count,
              SUM(CASE WHEN b.status = 'completed' THEN 1 ELSE 0 END) AS completed_count,
              COALESCE(SUM(CASE WHEN b.status = 'completed' THEN b.total_price ELSE 0 END), 0) AS revenue
       FROM bookings b
       JOIN services s ON s.id = b.service_id
       WHERE b.booking_date BETWEEN ? AND ?
       GROUP BY s.id, s.name
       ORDER BY revenue DESC, total_count DESC`,
      [startDate, endDate]
    );

    const [byTherapist] = await pool.query(
      `SELECT t.name AS therapist_name, t.nickname,
              COUNT(b.id) AS total_count,
              SUM(CASE WHEN b.status = 'completed' THEN 1 ELSE 0 END) AS completed_count,
              COALESCE(SUM(CASE WHEN b.status = 'completed' THEN b.total_duration_minutes ELSE 0 END), 0) AS total_minutes,
              COALESCE(SUM(CASE WHEN b.status = 'completed' THEN b.total_price ELSE 0 END), 0) AS revenue
       FROM bookings b
       JOIN therapists t ON t.id = b.therapist_id
       WHERE b.booking_date BETWEEN ? AND ?
       GROUP BY t.id, t.name, t.nickname
       ORDER BY completed_count DESC`,
      [startDate, endDate]
    );

    const [byDay] = await pool.query(
      `SELECT booking_date,
              COUNT(*) AS total_count,
              SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed_count,
              COALESCE(SUM(CASE WHEN status = 'completed' THEN total_price ELSE 0 END), 0) AS revenue
       FROM bookings
       WHERE booking_date BETWEEN ? AND ?
       GROUP BY booking_date
       ORDER BY booking_date ASC`,
      [startDate, endDate]
    );

    const [history] = await pool.query(
      `SELECT b.booking_code, b.booking_date, b.start_time, b.end_time,
              b.base_duration_minutes, b.extended_minutes, b.total_duration_minutes,
              b.total_price, b.payment_method, b.payment_status, b.status,
              b.actual_start_at, b.actual_end_at,
              s.name AS service_name, u.full_name AS customer_name,
              t.nickname AS therapist_nickname, bed.name AS bed_name
       FROM bookings b
       JOIN services s ON s.id = b.service_id
       JOIN users u ON u.id = b.customer_id
       JOIN therapists t ON t.id = b.therapist_id
       JOIN beds bed ON bed.id = b.bed_id
       WHERE b.booking_date BETWEEN ? AND ?
       ORDER BY b.booking_date DESC, b.start_time DESC
       LIMIT 200`,
      [startDate, endDate]
    );

    res.json({
      range: { start_date: startDate, end_date: endDate },
      summary: summaryRows[0],
      by_service: byService,
      by_therapist: byTherapist,
      by_day: byDay,
      history
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/reports/export?start_date=...&end_date=... (CSV UTF-8 with BOM for Thai Excel)
router.get('/reports/export', async (req, res, next) => {
  try {
    const today = toMySQLDate();
    const startDate = req.query.start_date ? String(req.query.start_date) : `${today.slice(0, 7)}-01`;
    const endDate = req.query.end_date ? String(req.query.end_date) : today;

    const [rows] = await pool.query(
      `SELECT b.booking_code, b.booking_date, b.start_time, b.end_time,
              u.full_name AS customer_name, s.name AS service_name,
              t.nickname AS therapist_nickname, bed.name AS bed_name,
              b.base_duration_minutes, b.extended_minutes, b.total_price,
              b.payment_method, b.status
       FROM bookings b
       JOIN services s ON s.id = b.service_id
       JOIN users u ON u.id = b.customer_id
       JOIN therapists t ON t.id = b.therapist_id
       JOIN beds bed ON bed.id = b.bed_id
       WHERE b.booking_date BETWEEN ? AND ?
       ORDER BY b.booking_date ASC, b.start_time ASC`,
      [startDate, endDate]
    );

    const payLabels = { cash: 'เงินสด', bank_transfer: 'โอนบัญชีธนาคาร', promptpay_qr: 'สแกน QR พร้อมเพย์' };
    const headers = ['รหัสการจอง', 'วันที่', 'เวลาเริ่ม', 'เวลาสิ้นสุด', 'ลูกค้า', 'บริการ', 'หมอนวด', 'เตียง', 'เวลาปกติ(นาที)', 'ขยายเวลา(นาที)', 'ยอดรวม(บาท)', 'ช่องทางชำระเงิน', 'สถานะ'];
    const csvLines = [headers.join(',')];
    for (const r of rows) {
      const vals = [
        r.booking_code,
        r.booking_date,
        r.start_time,
        r.end_time,
        `"${String(r.customer_name || '').replace(/"/g, '""')}"`,
        `"${String(r.service_name || '').replace(/"/g, '""')}"`,
        `"${String(r.therapist_nickname || '').replace(/"/g, '""')}"`,
        `"${String(r.bed_name || '').replace(/"/g, '""')}"`,
        r.base_duration_minutes,
        r.extended_minutes,
        r.total_price,
        payLabels[r.payment_method] || '-',
        r.status
      ];
      csvLines.push(vals.join(','));
    }

    const bom = '\uFEFF';
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="isakorn-report-${startDate}-to-${endDate}.csv"`);
    res.send(bom + csvLines.join('\r\n'));
  } catch (err) {
    next(err);
  }
});

module.exports = router;
