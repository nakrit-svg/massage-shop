const express = require('express');
const { pool, getShopSettings } = require('../config/db');
const { computeAlertState } = require('../services/bookingEngine');

const router = express.Router();

/**
 * IoT ESP32 LED Status Endpoints (Visual LED ONLY — NO Buzzer / NO audio)
 *
 * LED mapping:
 *  - idle       -> led_color: "off",    led_mode: "off"
 *  - in_service -> led_color: "green",  led_mode: "solid"
 *  - near_end   -> led_color: "yellow", led_mode: "blink"  (20 นาทีสุดท้าย)
 *  - time_up    -> led_color: "red",    led_mode: "blink"  (ครบกำหนดเวลาแล้ว)
 */

async function buildDevicePayload(bed, nearEndMins) {
  const [activeRows] = await pool.query(
    `SELECT b.id, b.booking_code, b.expected_end_at, b.extended_minutes,
            t.nickname AS therapist_nickname, s.name AS service_name
     FROM bookings b
     JOIN therapists t ON t.id = b.therapist_id
     JOIN services s ON s.id = b.service_id
     WHERE b.bed_id = ? AND b.status = 'in_progress'
     LIMIT 1`,
    [bed.id]
  );

  const active = activeRows[0] || null;
  const state = active
    ? computeAlertState(active.expected_end_at, nearEndMins)
    : computeAlertState(null, nearEndMins);

  return {
    device_id: bed.esp32_device_id,
    bed_id: bed.id,
    bed_code: bed.bed_code,
    bed_name: bed.name,
    zone: bed.zone,
    alert_state: state.alert_state,
    led_color: state.led_color,
    led_mode: state.led_mode,
    remaining_seconds: state.remaining_seconds,
    near_end_threshold_minutes: nearEndMins,
    active_booking: active
      ? {
          booking_code: active.booking_code,
          service_name: active.service_name,
          therapist_nickname: active.therapist_nickname,
          expected_end_at: active.expected_end_at,
          extended_minutes: active.extended_minutes
        }
      : null,
    server_time: new Date().toISOString()
  };
}

// GET /api/iot/devices — ใช้สำหรับหน้า ESP32 LED Simulator บนเว็บ
router.get('/devices', async (req, res, next) => {
  try {
    const settings = await getShopSettings(pool);
    const nearEndMins = Number(settings.near_end_alert_minutes || 20);
    const [beds] = await pool.query(
      'SELECT * FROM beds WHERE is_active = 1 AND esp32_device_id IS NOT NULL ORDER BY id ASC'
    );
    const devices = [];
    for (const bed of beds) {
      devices.push(await buildDevicePayload(bed, nearEndMins));
    }
    res.json({ devices });
  } catch (err) {
    next(err);
  }
});

// GET /api/iot/devices/:deviceId/status — Endpoint สำหรับบอร์ด ESP32 ยิงเข้ามาเช็กสถานะ LED
router.get('/devices/:deviceId/status', async (req, res, next) => {
  try {
    const deviceId = String(req.params.deviceId).trim();
    const [beds] = await pool.query(
      'SELECT * FROM beds WHERE esp32_device_id = ? AND is_active = 1 LIMIT 1',
      [deviceId]
    );
    if (beds.length === 0) {
      return res.status(404).json({ error: `ไม่พบอุปกรณ์ ESP32 รหัส ${deviceId}` });
    }
    const settings = await getShopSettings(pool);
    const nearEndMins = Number(settings.near_end_alert_minutes || 20);
    const payload = await buildDevicePayload(beds[0], nearEndMins);
    res.json(payload);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
