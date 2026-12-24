const express = require('express');
const { pool, getShopSettings } = require('../config/db');
const { getAvailabilityOverview } = require('../services/bookingEngine');
const { formatHHMM } = require('../utils/time');

const router = express.Router();

// GET /api/shop-info — ข้อมูลร้านและช่องทางชำระเงิน
router.get('/shop-info', async (req, res, next) => {
  try {
    const settings = await getShopSettings(pool);
    res.json({
      shop_name: settings.shop_name,
      shop_tagline: settings.shop_tagline,
      phone: settings.phone,
      address: settings.address,
      open_time: formatHHMM(settings.open_time),
      close_time: formatHHMM(settings.close_time),
      near_end_alert_minutes: Number(settings.near_end_alert_minutes),
      bank_name: settings.bank_name,
      bank_account_number: settings.bank_account_number,
      bank_account_name: settings.bank_account_name,
      promptpay_id: settings.promptpay_id,
      promptpay_name: settings.promptpay_name,
      qr_image_url: settings.qr_image_url || null
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/services — รายการประเภทบริการที่เปิดให้บริการ (ไม่แสดงราคาฝั่งลูกค้า)
router.get('/services', async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      'SELECT id, name, description, icon_key, duration_minutes FROM services WHERE is_active = 1 ORDER BY id ASC'
    );
    res.json({ services: rows });
  } catch (err) {
    next(err);
  }
});

// GET /api/therapists — รายชื่อหมอนวดที่พร้อมให้บริการ
router.get('/therapists', async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      `SELECT id, name, nickname, specialty, status
       FROM therapists
       WHERE is_active = 1 AND status != 'off_duty'
       ORDER BY id ASC`
    );
    res.json({ therapists: rows });
  } catch (err) {
    next(err);
  }
});

// GET /api/availability?date=YYYY-MM-DD&service_id=1&duration_minutes=60&therapist_id=&step=30&start_time=
router.get('/availability', async (req, res, next) => {
  try {
    const { date, service_id, duration_minutes, therapist_id, step, start_time } = req.query;
    if (!date || !service_id) {
      return res.status(400).json({ error: 'กรุณาระบุวันที่ (date) และรหัสบริการ (service_id)' });
    }
    const result = await getAvailabilityOverview({
      date: String(date),
      serviceId: Number(service_id),
      durationMinutes: duration_minutes ? Number(duration_minutes) : null,
      therapistId: therapist_id ? Number(therapist_id) : null,
      stepMinutes: step ? Number(step) : 30,
      customStartTime: start_time ? String(start_time) : null
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
