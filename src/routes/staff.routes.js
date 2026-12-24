const express = require('express');
const { pool, withTransaction, getShopSettings } = require('../config/db');
const { authenticate, authorize } = require('../middleware/auth');
const {
  BookingError,
  computeAlertState,
  checkExtensionAvailability,
  extendBooking,
  cancelExtension
} = require('../services/bookingEngine');
const { addClient, broadcast } = require('../services/sseHub');
const { toMySQLDate, toMySQLDateTime, minutesToTime, formatHHMM } = require('../utils/time');

const router = express.Router();

// SSE Stream for real-time visual alerts & queue changes (no audio/buzzer)
router.get('/stream', authenticate, authorize('staff', 'admin'), (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();
  res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, time: new Date().toISOString() })}\n\n`);
  addClient(res);
});

// GET /api/staff/dashboard?date=YYYY-MM-DD
router.get('/dashboard', authenticate, authorize('staff', 'admin'), async (req, res, next) => {
  try {
    const date = req.query.date ? String(req.query.date) : toMySQLDate();
    const settings = await getShopSettings(pool);
    const nearEndMins = Number(settings.near_end_alert_minutes || 20);

    // 1. Bookings for selected date (plus any currently in_progress bookings regardless of date)
    const [bookings] = await pool.query(
      `SELECT b.*, s.name AS service_name,
              u.full_name AS customer_name, u.phone AS customer_phone,
              t.name AS therapist_name, t.nickname AS therapist_nickname,
              bed.bed_code, bed.name AS bed_name, bed.zone AS bed_zone, bed.esp32_device_id
       FROM bookings b
       JOIN services s ON s.id = b.service_id
       JOIN users u ON u.id = b.customer_id
       JOIN therapists t ON t.id = b.therapist_id
       JOIN beds bed ON bed.id = b.bed_id
       WHERE b.booking_date = ? OR b.status = 'in_progress'
       ORDER BY FIELD(b.status, 'in_progress', 'confirmed', 'pending', 'completed', 'cancelled', 'no_show'), b.start_time ASC`,
      [date]
    );

    // Load active extensions for in_progress bookings
    const [extensions] = await pool.query(
      `SELECT * FROM booking_extensions WHERE status = 'active' ORDER BY id DESC`
    );
    const extMap = new Map();
    for (const ex of extensions) {
      if (!extMap.has(ex.booking_id)) extMap.set(ex.booking_id, []);
      extMap.get(ex.booking_id).push(ex);
    }

    const enrichedBookings = bookings.map((b) => ({
      ...b,
      active_extensions: extMap.get(b.id) || [],
      live_timer: b.status === 'in_progress' ? computeAlertState(b.expected_end_at, nearEndMins) : null
    }));

    // 2. All active beds with live status + LED state
    const [beds] = await pool.query(
      'SELECT * FROM beds WHERE is_active = 1 ORDER BY id ASC'
    );

    const activeByBed = new Map();
    for (const b of enrichedBookings) {
      if (b.status === 'in_progress') {
        activeByBed.set(b.bed_id, b);
      }
    }

    const liveBeds = beds.map((bed) => {
      const current = activeByBed.get(bed.id) || null;
      const timer = current
        ? computeAlertState(current.expected_end_at, nearEndMins)
        : computeAlertState(null, nearEndMins);
      return {
        ...bed,
        active_booking: current,
        live_timer: timer
      };
    });

    // 3. Recent notifications
    const [notifications] = await pool.query(
      'SELECT * FROM notifications ORDER BY created_at DESC LIMIT 25'
    );

    // 4. Therapists & beds list for reassignment
    const [therapists] = await pool.query('SELECT id, name, nickname, status FROM therapists WHERE is_active = 1 ORDER BY id ASC');

    res.json({
      date,
      near_end_alert_minutes: nearEndMins,
      payment_info: {
        bank_name: settings.bank_name,
        bank_account_number: settings.bank_account_number,
        bank_account_name: settings.bank_account_name,
        promptpay_id: settings.promptpay_id,
        promptpay_name: settings.promptpay_name
      },
      bookings: enrichedBookings,
      beds: liveBeds,
      therapists,
      notifications
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/staff/bookings/:id/confirm — พนักงานยืนยันคิว (และปรับเตียง/หมอนวดได้หากจำเป็น)
router.post('/bookings/:id/confirm', authenticate, authorize('staff', 'admin'), async (req, res, next) => {
  try {
    const bookingId = Number(req.params.id);
    const { bed_id, therapist_id } = req.body || {};

    const [rows] = await pool.query('SELECT * FROM bookings WHERE id = ? LIMIT 1', [bookingId]);
    if (rows.length === 0) throw new BookingError('ไม่พบรายการจองนี้', 404);
    const booking = rows[0];
    if (!['pending', 'confirmed'].includes(booking.status)) {
      throw new BookingError('ไม่สามารถยืนยันคิวในสถานะนี้ได้');
    }

    const nextBedId = bed_id ? Number(bed_id) : booking.bed_id;
    const nextTherapistId = therapist_id ? Number(therapist_id) : booking.therapist_id;

    await pool.query(
      `UPDATE bookings SET status = 'confirmed', bed_id = ?, therapist_id = ?, staff_id = ? WHERE id = ?`,
      [nextBedId, nextTherapistId, req.user.id, bookingId]
    );

    broadcast('booking_updated', { action: 'confirmed', booking_id: bookingId });
    res.json({ message: 'ยืนยันคิวลูกค้าเรียบร้อยแล้ว' });
  } catch (err) {
    next(err);
  }
});

// POST /api/staff/bookings/:id/start — เริ่มต้นให้บริการและเริ่มนับเวลาถอยหลัง
router.post('/bookings/:id/start', authenticate, authorize('staff', 'admin'), async (req, res, next) => {
  try {
    const bookingId = Number(req.params.id);
    const { bed_id } = req.body || {};

    const result = await withTransaction(async (conn) => {
      const [rows] = await conn.query('SELECT * FROM bookings WHERE id = ? FOR UPDATE', [bookingId]);
      if (rows.length === 0) throw new BookingError('ไม่พบรายการจองนี้', 404);
      const booking = rows[0];
      if (!['pending', 'confirmed'].includes(booking.status)) {
        throw new BookingError('คิวนี้ไม่อยู่ในสถานะที่สามารถเริ่มให้บริการได้');
      }

      const chosenBedId = bed_id ? Number(bed_id) : booking.bed_id;

      // Check bed is not currently occupied by another in_progress booking
      const [busyBed] = await conn.query(
        `SELECT booking_code FROM bookings WHERE bed_id = ? AND status = 'in_progress' AND id != ? LIMIT 1`,
        [chosenBedId, bookingId]
      );
      if (busyBed.length > 0) {
        throw new BookingError(`เตียงนี้กำลังให้บริการคิว ${busyBed[0].booking_code} อยู่ กรุณาเลือกเตียงอื่นหรือจบคิวก่อนหน้า`, 409);
      }

      // Check therapist is not currently busy with another in_progress booking
      const [busyTh] = await conn.query(
        `SELECT booking_code FROM bookings WHERE therapist_id = ? AND status = 'in_progress' AND id != ? LIMIT 1`,
        [booking.therapist_id, bookingId]
      );
      if (busyTh.length > 0) {
        throw new BookingError(`หมอนวดกำลังให้บริการคิว ${busyTh[0].booking_code} อยู่`, 409);
      }

      const now = new Date();
      const durationMs = Number(booking.base_duration_minutes) * 60 * 1000;
      const expectedEnd = new Date(now.getTime() + durationMs);
      const actualStartStr = toMySQLDateTime(now);
      const expectedEndStr = toMySQLDateTime(expectedEnd);
      const endTimeSql = minutesToTime(expectedEnd.getHours() * 60 + expectedEnd.getMinutes());

      await conn.query(
        `UPDATE bookings
         SET status = 'in_progress',
             bed_id = ?,
             staff_id = ?,
             actual_start_at = ?,
             original_expected_end_at = ?,
             expected_end_at = ?,
             end_time = ?,
             alert_near_end_sent = 0,
             alert_time_up_sent = 0
         WHERE id = ?`,
        [chosenBedId, req.user.id, actualStartStr, expectedEndStr, expectedEndStr, endTimeSql, bookingId]
      );

      await conn.query(`UPDATE beds SET status = 'occupied' WHERE id = ?`, [chosenBedId]);
      await conn.query(`UPDATE therapists SET status = 'busy' WHERE id = ?`, [booking.therapist_id]);

      const [updated] = await conn.query('SELECT * FROM bookings WHERE id = ? LIMIT 1', [bookingId]);
      return updated[0];
    });

    broadcast('booking_updated', { action: 'started', booking_id: bookingId, bed_id: result.bed_id });
    res.json({ message: 'เริ่มนับเวลาให้บริการเรียบร้อยแล้ว', booking: result });
  } catch (err) {
    next(err);
  }
});

// POST /api/staff/bookings/:id/check-extension — ตรวจสอบคิวถัดไปก่อนขยายเวลา (30-60 นาที, 0 บาท)
router.post('/bookings/:id/check-extension', authenticate, authorize('staff', 'admin'), async (req, res, next) => {
  try {
    const bookingId = Number(req.params.id);
    const addedMinutes = Number(req.body.added_minutes || 30);
    const result = await checkExtensionAvailability(pool, bookingId, addedMinutes);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// POST /api/staff/bookings/:id/extend — ดำเนินการขยายเวลาให้บริการ (30-60 นาที, ต้องได้รับความยินยอม, ไม่คิดค่าบริการเพิ่ม)
router.post('/bookings/:id/extend', authenticate, authorize('staff', 'admin'), async (req, res, next) => {
  try {
    const bookingId = Number(req.params.id);
    const addedMinutes = Number(req.body.added_minutes || 30);
    const customerConsent = req.body.customer_consent === true || req.body.customer_consent === 'true';

    const result = await extendBooking({
      bookingId,
      addedMinutes,
      customerConsent,
      staffId: req.user.id
    });

    broadcast('booking_updated', { action: 'extended', booking_id: bookingId });
    res.json({
      message: `ขยายเวลาเพิ่ม ${addedMinutes} นาทีเรียบร้อยแล้ว (ไม่คิดค่าบริการเพิ่ม)`,
      ...result
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/staff/bookings/:id/cancel-extension — ยกเลิกการขยายเวลา (กรณีบริการเสร็จก่อนกำหนดขยายเวลา)
router.post('/bookings/:id/cancel-extension', authenticate, authorize('staff', 'admin'), async (req, res, next) => {
  try {
    const bookingId = Number(req.params.id);
    const reason = req.body && req.body.reason
      ? String(req.body.reason).trim()
      : 'บริการเสร็จก่อนกำหนดขยายเวลาให้บริการ';

    const result = await cancelExtension({
      bookingId,
      staffId: req.user.id,
      reason
    });

    broadcast('booking_updated', { action: 'extension_cancelled', booking_id: bookingId });
    res.json({
      message: 'ยกเลิกการขยายเวลาเรียบร้อยแล้ว',
      ...result
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/staff/bookings/:id/complete — สิ้นสุดการให้บริการ กำหนดยอดค่าบริการเอง และบันทึกช่องทางชำระเงิน
router.post('/bookings/:id/complete', authenticate, authorize('staff', 'admin'), async (req, res, next) => {
  try {
    const bookingId = Number(req.params.id);
    const paymentMethod = req.body && req.body.payment_method ? String(req.body.payment_method) : 'cash';
    if (!['cash', 'bank_transfer', 'promptpay_qr'].includes(paymentMethod)) {
      throw new BookingError('ช่องทางชำระเงินไม่ถูกต้อง (ต้องเป็น cash, bank_transfer หรือ promptpay_qr)');
    }

    const hasCustomPrice = req.body && req.body.total_price !== undefined && req.body.total_price !== '';
    const customPrice = hasCustomPrice ? Number(req.body.total_price) : null;
    if (customPrice === null || !Number.isFinite(customPrice) || customPrice < 0) {
      throw new BookingError('กรุณาระบุยอดค่าบริการที่ต้องการเรียกเก็บให้ถูกต้อง (0 บาทขึ้นไป)');
    }

    const result = await withTransaction(async (conn) => {
      const [rows] = await conn.query('SELECT * FROM bookings WHERE id = ? FOR UPDATE', [bookingId]);
      if (rows.length === 0) throw new BookingError('ไม่พบรายการจองนี้', 404);
      const booking = rows[0];
      if (booking.status !== 'in_progress') {
        throw new BookingError('คิวนี้ไม่ได้อยู่ในสถานะกำลังให้บริการ');
      }

      const now = new Date();
      const nowStr = toMySQLDateTime(now);
      let autoCancelledExtension = false;

      // หากมีการขยายเวลาไว้ แต่บริการเสร็จก่อนถึงเวลาสิ้นสุดเดิม (ยังไม่เข้าช่วงขยายเวลา) ให้ยกเลิกรายการขยายเวลาอัตโนมัติ
      if (Number(booking.extended_minutes) > 0 && booking.original_expected_end_at) {
        const origEnd = new Date(String(booking.original_expected_end_at).replace(' ', 'T'));
        if (now.getTime() <= origEnd.getTime()) {
          await conn.query(
            `UPDATE booking_extensions
             SET status = 'cancelled', cancelled_at = ?, cancelled_by_staff_id = ?, cancel_reason = 'บริการเสร็จก่อนกำหนดขยายเวลา (ยกเลิกอัตโนมัติ)'
             WHERE booking_id = ? AND status = 'active'`,
            [nowStr, req.user.id, bookingId]
          );
          autoCancelledExtension = true;
        }
      }

      const finalExtendedMins = autoCancelledExtension ? 0 : Number(booking.extended_minutes);
      const finalTotalDuration = Number(booking.base_duration_minutes) + finalExtendedMins;

      await conn.query(
        `UPDATE bookings
         SET status = 'completed',
             actual_end_at = ?,
             extended_minutes = ?,
             total_duration_minutes = ?,
             base_price = ?,
             extension_price = 0.00,
             total_price = ?,
             payment_status = 'paid',
             payment_method = ?,
             paid_at = ?,
             staff_id = ?
         WHERE id = ?`,
        [nowStr, finalExtendedMins, finalTotalDuration, customPrice, customPrice, paymentMethod, nowStr, req.user.id, bookingId]
      );

      await conn.query(`UPDATE beds SET status = 'available' WHERE id = ? AND status = 'occupied'`, [booking.bed_id]);
      await conn.query(`UPDATE therapists SET status = 'available' WHERE id = ? AND status = 'busy'`, [booking.therapist_id]);

      const [updated] = await conn.query('SELECT * FROM bookings WHERE id = ? LIMIT 1', [bookingId]);
      return { booking: updated[0], auto_cancelled_extension: autoCancelledExtension };
    });

    broadcast('booking_updated', { action: 'completed', booking_id: bookingId, bed_id: result.booking.bed_id });
    res.json({
      message: result.auto_cancelled_extension
        ? 'สิ้นสุดการให้บริการและบันทึกการชำระเงินเรียบร้อยแล้ว (ยกเลิกการขยายเวลาที่ยังไม่ได้ใช้งานอัตโนมัติ)'
        : 'สิ้นสุดการให้บริการและบันทึกการชำระเงินเรียบร้อยแล้ว',
      ...result
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/staff/bookings/:id/cancel — พนักงานยกเลิกคิวหรือบันทึกไม่มาตามนัด
router.post('/bookings/:id/cancel', authenticate, authorize('staff', 'admin'), async (req, res, next) => {
  try {
    const bookingId = Number(req.params.id);
    const status = req.body && req.body.no_show ? 'no_show' : 'cancelled';

    await withTransaction(async (conn) => {
      const [rows] = await conn.query('SELECT * FROM bookings WHERE id = ? FOR UPDATE', [bookingId]);
      if (rows.length === 0) throw new BookingError('ไม่พบรายการจองนี้', 404);
      const b = rows[0];
      if (['completed', 'cancelled', 'no_show'].includes(b.status)) {
        throw new BookingError('คิวนี้สิ้นสุดหรือถูกยกเลิกไปแล้ว');
      }
      await conn.query('UPDATE bookings SET status = ?, staff_id = ? WHERE id = ?', [status, req.user.id, bookingId]);
      if (b.status === 'in_progress') {
        await conn.query(`UPDATE beds SET status = 'available' WHERE id = ? AND status = 'occupied'`, [b.bed_id]);
        await conn.query(`UPDATE therapists SET status = 'available' WHERE id = ? AND status = 'busy'`, [b.therapist_id]);
      }
    });

    broadcast('booking_updated', { action: status, booking_id: bookingId });
    res.json({ message: status === 'no_show' ? 'บันทึกสถานะไม่มาตามนัดเรียบร้อย' : 'ยกเลิกคิวเรียบร้อยแล้ว' });
  } catch (err) {
    next(err);
  }
});

// POST /api/staff/notifications/read-all
router.post('/notifications/read-all', authenticate, authorize('staff', 'admin'), async (req, res, next) => {
  try {
    await pool.query('UPDATE notifications SET is_read = 1 WHERE is_read = 0');
    res.json({ message: 'อ่านการแจ้งเตือนทั้งหมดแล้ว' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
