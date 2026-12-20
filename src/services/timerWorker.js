const { pool, getShopSettings } = require('../config/db');
const { computeAlertState } = require('./bookingEngine');
const { broadcast } = require('./sseHub');

let intervalHandle = null;

/**
 * Periodically scans in-progress bookings and emits VISUAL alerts (Web UI + ESP32 LED).
 * No audio/buzzer triggers are used.
 */
async function checkActiveBookings() {
  try {
    const settings = await getShopSettings(pool);
    const nearEndMins = Number(settings.near_end_alert_minutes || 20);

    const [activeRows] = await pool.query(
      `SELECT b.id, b.booking_code, b.bed_id, b.expected_end_at,
              b.alert_near_end_sent, b.alert_time_up_sent,
              bed.name AS bed_name, bed.esp32_device_id,
              t.nickname AS therapist_nickname
       FROM bookings b
       JOIN beds bed ON bed.id = b.bed_id
       JOIN therapists t ON t.id = b.therapist_id
       WHERE b.status = 'in_progress' AND b.expected_end_at IS NOT NULL`
    );

    for (const row of activeRows) {
      const state = computeAlertState(row.expected_end_at, nearEndMins);

      if (state.alert_state === 'near_end' && !row.alert_near_end_sent) {
        const minsLeft = Math.max(1, Math.ceil(state.remaining_seconds / 60));
        const msg = `ใกล้หมดเวลา: ${row.bed_name} (${row.booking_code} / ${row.therapist_nickname}) เหลือเวลาประมาณ ${minsLeft} นาที`;
        await pool.query('UPDATE bookings SET alert_near_end_sent = 1 WHERE id = ?', [row.id]);
        await pool.query(
          `INSERT INTO notifications (booking_id, bed_id, type, message) VALUES (?, ?, 'near_end', ?)`,
          [row.id, row.bed_id, msg]
        );
        broadcast('alert', {
          type: 'near_end',
          booking_id: row.id,
          booking_code: row.booking_code,
          bed_id: row.bed_id,
          bed_name: row.bed_name,
          esp32_device_id: row.esp32_device_id,
          led_color: state.led_color,
          led_mode: state.led_mode,
          remaining_seconds: state.remaining_seconds,
          message: msg
        });
      }

      if (state.alert_state === 'time_up' && !row.alert_time_up_sent) {
        const msg = `ครบกำหนดเวลาแล้ว: ${row.bed_name} (${row.booking_code} / ${row.therapist_nickname}) กรุณาตรวจสอบเพื่อสิ้นสุดหรือขยายเวลา`;
        await pool.query('UPDATE bookings SET alert_time_up_sent = 1, alert_near_end_sent = 1 WHERE id = ?', [row.id]);
        await pool.query(
          `INSERT INTO notifications (booking_id, bed_id, type, message) VALUES (?, ?, 'time_up', ?)`,
          [row.id, row.bed_id, msg]
        );
        broadcast('alert', {
          type: 'time_up',
          booking_id: row.id,
          booking_code: row.booking_code,
          bed_id: row.bed_id,
          bed_name: row.bed_name,
          esp32_device_id: row.esp32_device_id,
          led_color: state.led_color,
          led_mode: state.led_mode,
          remaining_seconds: state.remaining_seconds,
          message: msg
        });
      }
    }
  } catch (err) {
    // Keep server resilient if DB is temporarily unavailable
    if (process.env.NODE_ENV !== 'test') {
      console.error('[TimerWorker] check failed:', err.message);
    }
  }
}

function startTimerWorker(intervalMs = 10000) {
  if (intervalHandle) return;
  checkActiveBookings();
  intervalHandle = setInterval(checkActiveBookings, intervalMs);
}

function stopTimerWorker() {
  if (intervalHandle) {
    clearInterval(intervalHandle);
    intervalHandle = null;
  }
}

module.exports = {
  checkActiveBookings,
  startTimerWorker,
  stopTimerWorker
};
