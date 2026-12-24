const express = require('express');
const { pool, getShopSettings } = require('../config/db');
const { authenticate } = require('../middleware/auth');
const { createBooking, computeAlertState, BookingError } = require('../services/bookingEngine');
const { broadcast } = require('../services/sseHub');

const router = express.Router();

// POST /api/bookings — ลูกค้าจองคิวออนไลน์ (เลือกระยะเวลาที่ต้องการเองได้ และไม่คิด/ไม่แสดงราคาตอนจอง)
router.post('/', authenticate, async (req, res, next) => {
  try {
    const { service_id, duration_minutes, therapist_id, booking_date, start_time, notes } = req.body;
    if (!service_id || !booking_date || !start_time) {
      return res.status(400).json({ error: 'กรุณาเลือกประเภทบริการ วันที่ และเวลาที่ต้องการจอง' });
    }

    const booking = await createBooking({
      customerId: req.user.id,
      serviceId: Number(service_id),
      durationMinutes: duration_minutes ? Number(duration_minutes) : null,
      therapistId: therapist_id ? Number(therapist_id) : null,
      bookingDate: String(booking_date),
      startTime: String(start_time),
      notes: notes ? String(notes).trim() : ''
    });

    broadcast('booking_updated', { action: 'created', booking_id: booking.id, booking_code: booking.booking_code });
    res.status(201).json({ message: 'จองคิวสำเร็จเรียบร้อยแล้ว', booking });
  } catch (err) {
    next(err);
  }
});

// GET /api/bookings/my — ลูกค้าดูสถานะคิวและประวัติการใช้บริการของตนเอง
router.get('/my', authenticate, async (req, res, next) => {
  try {
    const settings = await getShopSettings(pool);
    const nearEndMins = Number(settings.near_end_alert_minutes || 20);

    const [rows] = await pool.query(
      `SELECT b.*, s.name AS service_name,
              t.name AS therapist_name, t.nickname AS therapist_nickname,
              bed.bed_code, bed.name AS bed_name, bed.zone AS bed_zone
       FROM bookings b
       JOIN services s ON s.id = b.service_id
       JOIN therapists t ON t.id = b.therapist_id
       JOIN beds bed ON bed.id = b.bed_id
       WHERE b.customer_id = ?
       ORDER BY b.booking_date DESC, b.start_time DESC`,
      [req.user.id]
    );

    const enriched = rows.map((row) => {
      const live = row.status === 'in_progress'
        ? computeAlertState(row.expected_end_at, nearEndMins)
        : null;
      return { ...row, live_timer: live };
    });

    res.json({ bookings: enriched });
  } catch (err) {
    next(err);
  }
});

// POST /api/bookings/:id/cancel — ลูกค้ายกเลิกการจองของตนเอง (เฉพาะก่อนเริ่มนวด)
router.post('/:id/cancel', authenticate, async (req, res, next) => {
  try {
    const bookingId = Number(req.params.id);
    const [rows] = await pool.query(
      'SELECT * FROM bookings WHERE id = ? AND customer_id = ? LIMIT 1',
      [bookingId, req.user.id]
    );
    if (rows.length === 0) {
      throw new BookingError('ไม่พบรายการจองนี้', 404);
    }
    const booking = rows[0];
    if (!['pending', 'confirmed'].includes(booking.status)) {
      throw new BookingError('ไม่สามารถยกเลิกคิวที่กำลังให้บริการหรือสิ้นสุดแล้วได้');
    }

    await pool.query(`UPDATE bookings SET status = 'cancelled' WHERE id = ?`, [bookingId]);
    await pool.query(
      `INSERT INTO notifications (booking_id, bed_id, type, message) VALUES (?, ?, 'cancelled', ?)`,
      [bookingId, booking.bed_id, `ลูกค้ายกเลิกคิว ${booking.booking_code} วันที่ ${booking.booking_date}`]
    );

    broadcast('booking_updated', { action: 'cancelled', booking_id: bookingId, booking_code: booking.booking_code });
    res.json({ message: 'ยกเลิกการจองเรียบร้อยแล้ว' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
