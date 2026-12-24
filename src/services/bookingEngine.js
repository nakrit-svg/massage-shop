const { pool, withTransaction, getShopSettings } = require('../config/db');
const {
  timeToMinutes,
  minutesToTime,
  formatHHMM,
  toMySQLDateTime,
  toMySQLDate,
  rangesOverlap,
  generateBookingCode,
  isValidDateStr,
  isValidTimeStr
} = require('../utils/time');

const ACTIVE_BOOKING_STATUSES = ['pending', 'confirmed', 'in_progress'];

class BookingError extends Error {
  constructor(message, statusCode = 400, details = null) {
    super(message);
    this.statusCode = statusCode;
    this.details = details;
  }
}

/**
 * Pure helper to determine alert state and LED status (Visual LED only, NO buzzer/sound)
 */
function computeAlertState(expectedEndAt, nearEndMinutes = 20, now = new Date()) {
  if (!expectedEndAt) {
    return {
      remaining_seconds: 0,
      alert_state: 'idle',
      led_color: 'off',
      led_mode: 'off'
    };
  }
  const endDate = expectedEndAt instanceof Date ? expectedEndAt : new Date(String(expectedEndAt).replace(' ', 'T'));
  const remainingSeconds = Math.floor((endDate.getTime() - now.getTime()) / 1000);
  const thresholdSeconds = Number(nearEndMinutes) * 60;

  if (remainingSeconds <= 0) {
    return {
      remaining_seconds: remainingSeconds,
      alert_state: 'time_up',
      led_color: 'red',
      led_mode: 'blink'
    };
  }
  if (remainingSeconds <= thresholdSeconds) {
    return {
      remaining_seconds: remainingSeconds,
      alert_state: 'near_end',
      led_color: 'yellow',
      led_mode: 'blink'
    };
  }
  return {
    remaining_seconds: remainingSeconds,
    alert_state: 'in_service',
    led_color: 'green',
    led_mode: 'solid'
  };
}

/**
 * Evaluate availability for a specific (date, startTime, durationMinutes, optional therapistId)
 */
async function evaluateSlotAvailability(conn, { date, startTime, durationMinutes, therapistId = null, excludeBookingId = null }) {
  const settings = await getShopSettings(conn);
  const openMin = timeToMinutes(settings.open_time);
  const closeMin = timeToMinutes(settings.close_time);
  const startMin = timeToMinutes(startTime);
  const endMin = startMin + Number(durationMinutes);

  if (startMin < openMin || endMin > closeMin) {
    return {
      available: false,
      reason: `เวลาที่เลือกอยู่นอกเวลาทำการ (${formatHHMM(settings.open_time)} - ${formatHHMM(settings.close_time)} น.)`,
      available_beds: [],
      available_therapists: []
    };
  }

  // Load active therapists (not off_duty)
  const [therapists] = await conn.query(
    `SELECT id, name, nickname, specialty, status
     FROM therapists
     WHERE is_active = 1 AND status != 'off_duty'
     ORDER BY id ASC`
  );

  // Load active beds (not maintenance)
  const [beds] = await conn.query(
    `SELECT id, bed_code, name, zone, status, esp32_device_id
     FROM beds
     WHERE is_active = 1 AND status != 'maintenance'
     ORDER BY id ASC`
  );

  // Load existing active bookings on that date
  const params = [date, ...ACTIVE_BOOKING_STATUSES];
  let excludeSql = '';
  if (excludeBookingId) {
    excludeSql = ' AND id != ?';
    params.push(excludeBookingId);
  }

  const [bookings] = await conn.query(
    `SELECT id, booking_code, therapist_id, bed_id, start_time, end_time, status
     FROM bookings
     WHERE booking_date = ? AND status IN (?, ?, ?)${excludeSql}`,
    params
  );

  const busyTherapistIds = new Set();
  const busyBedIds = new Set();

  for (const b of bookings) {
    const bStart = timeToMinutes(b.start_time);
    const bEnd = timeToMinutes(b.end_time);
    if (rangesOverlap(startMin, endMin, bStart, bEnd)) {
      busyTherapistIds.add(b.therapist_id);
      busyBedIds.add(b.bed_id);
    }
  }

  const availableBeds = beds.filter((bed) => !busyBedIds.has(bed.id));
  const availableTherapists = therapists.filter((t) => !busyTherapistIds.has(t.id));

  if (availableBeds.length === 0) {
    return {
      available: false,
      reason: 'ไม่มีเตียงนวดว่างในช่วงเวลานี้',
      available_beds: [],
      available_therapists: availableTherapists
    };
  }

  if (therapistId) {
    const target = therapists.find((t) => Number(t.id) === Number(therapistId));
    if (!target) {
      return {
        available: false,
        reason: 'หมอนวดที่เลือกไม่พร้อมให้บริการในขณะนี้',
        available_beds: availableBeds,
        available_therapists: availableTherapists
      };
    }
    if (busyTherapistIds.has(target.id)) {
      return {
        available: false,
        reason: `หมอนวด (${target.nickname}) มีคิวซ้อนในช่วงเวลานี้`,
        available_beds: availableBeds,
        available_therapists: availableTherapists
      };
    }
    return {
      available: true,
      reason: null,
      chosen_therapist: target,
      chosen_bed: availableBeds[0],
      available_beds: availableBeds,
      available_therapists: availableTherapists
    };
  }

  if (availableTherapists.length === 0) {
    return {
      available: false,
      reason: 'ไม่มีหมอนวดว่างในช่วงเวลานี้',
      available_beds: availableBeds,
      available_therapists: []
    };
  }

  return {
    available: true,
    reason: null,
    chosen_therapist: availableTherapists[0],
    chosen_bed: availableBeds[0],
    available_beds: availableBeds,
    available_therapists: availableTherapists
  };
}

/**
 * Get slot grid across full opening hours (09:00 - 21:00) in configurable step (default 30 min, also supports custom start_time)
 */
async function getAvailabilityOverview({ date, serviceId, durationMinutes = null, therapistId = null, stepMinutes = 30, customStartTime = null }) {
  if (!isValidDateStr(date)) {
    throw new BookingError('รูปแบบวันที่ไม่ถูกต้อง (ต้องเป็น YYYY-MM-DD)');
  }
  const [services] = await pool.query('SELECT * FROM services WHERE id = ? AND is_active = 1 LIMIT 1', [serviceId]);
  if (services.length === 0) {
    throw new BookingError('ไม่พบประเภทบริการที่เลือก', 404);
  }
  const service = services[0];
  const settings = await getShopSettings(pool);
  const openMin = timeToMinutes(settings.open_time);
  const closeMin = timeToMinutes(settings.close_time);
  const duration = durationMinutes !== null && durationMinutes !== undefined && durationMinutes !== ''
    ? Number(durationMinutes)
    : Number(service.duration_minutes || 60);
  if (!Number.isInteger(duration) || duration < 15 || duration > 480) {
    throw new BookingError('ระยะเวลาที่ต้องการนวดต้องอยู่ระหว่าง 15 ถึง 480 นาที');
  }
  const step = Math.max(15, Math.min(60, Number(stepMinutes) || 30));

  // If today, hide slots already passed (allow 5-minute grace)
  const now = new Date();
  const todayStr = toMySQLDate(now);
  const nowMin = now.getHours() * 60 + now.getMinutes();

  const slots = [];
  for (let m = openMin; m + duration <= closeMin; m += step) {
    const slotTime = minutesToTime(m);
    const isPast = date === todayStr && m < nowMin - 5;
    if (isPast) {
      slots.push({
        start_time: formatHHMM(slotTime),
        end_time: formatHHMM(minutesToTime(m + duration)),
        available: false,
        reason: 'เลยเวลาที่เปิดจองแล้ว',
        available_beds_count: 0,
        available_therapists_count: 0
      });
      continue;
    }
    const evalRes = await evaluateSlotAvailability(pool, {
      date,
      startTime: slotTime,
      durationMinutes: duration,
      therapistId: therapistId || null
    });
    slots.push({
      start_time: formatHHMM(slotTime),
      end_time: formatHHMM(minutesToTime(m + duration)),
      available: evalRes.available,
      reason: evalRes.reason,
      available_beds_count: evalRes.available_beds.length,
      available_therapists_count: evalRes.available_therapists.length
    });
  }

  let customCheck = null;
  if (customStartTime) {
    if (!isValidTimeStr(customStartTime)) {
      throw new BookingError('รูปแบบเวลาไม่ถูกต้อง (ต้องเป็น HH:MM)');
    }
    const customMin = timeToMinutes(customStartTime);
    const isPast = date === todayStr && customMin < nowMin - 5;
    if (isPast) {
      customCheck = {
        start_time: formatHHMM(customStartTime),
        end_time: formatHHMM(minutesToTime(customMin + duration)),
        available: false,
        reason: 'ไม่สามารถจองเวลาย้อนหลังได้'
      };
    } else {
      const evalRes = await evaluateSlotAvailability(pool, {
        date,
        startTime: customStartTime,
        durationMinutes: duration,
        therapistId: therapistId || null
      });
      customCheck = {
        start_time: formatHHMM(customStartTime),
        end_time: formatHHMM(minutesToTime(customMin + duration)),
        available: evalRes.available,
        reason: evalRes.reason,
        available_beds_count: evalRes.available_beds.length,
        available_therapists: evalRes.available_therapists
      };
    }
  }

  return {
    date,
    service,
    duration_minutes: duration,
    open_time: formatHHMM(settings.open_time),
    close_time: formatHHMM(settings.close_time),
    slots,
    custom_check: customCheck
  };
}

/**
 * Create a booking safely inside a MySQL transaction (prevents double-booking)
 */
async function createBooking({ customerId, serviceId, durationMinutes = null, therapistId = null, bookingDate, startTime, notes = '' }) {
  if (!isValidDateStr(bookingDate)) {
    throw new BookingError('รูปแบบวันที่ไม่ถูกต้อง');
  }
  if (!isValidTimeStr(startTime)) {
    throw new BookingError('รูปแบบเวลาไม่ถูกต้อง (เช่น 09:30)');
  }

  return withTransaction(async (conn) => {
    const [services] = await conn.query('SELECT * FROM services WHERE id = ? AND is_active = 1 LIMIT 1', [serviceId]);
    if (services.length === 0) {
      throw new BookingError('ไม่พบประเภทบริการที่เลือก', 404);
    }
    const service = services[0];
    const duration = durationMinutes !== null && durationMinutes !== undefined && durationMinutes !== ''
      ? Number(durationMinutes)
      : Number(service.duration_minutes || 60);
    if (!Number.isInteger(duration) || duration < 15 || duration > 480) {
      throw new BookingError('ระยะเวลาที่ต้องการนวดต้องอยู่ระหว่าง 15 ถึง 480 นาที');
    }
    const startMin = timeToMinutes(startTime);
    const endMin = startMin + duration;
    const startTimeSql = minutesToTime(startMin);
    const endTimeSql = minutesToTime(endMin);

    // Prevent booking in the past (compare date & time)
    const now = new Date();
    const todayStr = toMySQLDate(now);
    if (bookingDate < todayStr) {
      throw new BookingError('ไม่สามารถจองวันที่ย้อนหลังได้');
    }
    const nowMin = now.getHours() * 60 + now.getMinutes();
    if (bookingDate === todayStr && startMin < nowMin - 5) {
      throw new BookingError('ไม่สามารถจองเวลาที่ผ่านมาแล้วได้');
    }

    // Lock active bookings for this date to prevent race condition double-bookings
    await conn.query(
      'SELECT id FROM bookings WHERE booking_date = ? AND status IN (?, ?, ?) FOR UPDATE',
      [bookingDate, ...ACTIVE_BOOKING_STATUSES]
    );

    const check = await evaluateSlotAvailability(conn, {
      date: bookingDate,
      startTime: startTimeSql,
      durationMinutes: duration,
      therapistId: therapistId || null
    });

    if (!check.available) {
      throw new BookingError(check.reason || 'ไม่สามารถจองคิวในช่วงเวลานี้ได้', 409);
    }

    const chosenTherapist = check.chosen_therapist;
    const chosenBed = check.chosen_bed;
    const bookingCode = generateBookingCode(bookingDate);
    // ราคาถูกกำหนดโดยพนักงาน/ร้านตอนรับชำระเงิน
    const basePrice = 0.00;

    const [insertRes] = await conn.query(
      `INSERT INTO bookings
        (booking_code, customer_id, service_id, therapist_id, bed_id, booking_date, start_time, end_time, original_end_time,
         base_duration_minutes, extended_minutes, total_duration_minutes, base_price, extension_price, total_price, status, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 0.00, ?, 'pending', ?)`,
      [
        bookingCode,
        customerId,
        service.id,
        chosenTherapist.id,
        chosenBed.id,
        bookingDate,
        startTimeSql,
        endTimeSql,
        endTimeSql,
        duration,
        duration,
        basePrice,
        basePrice,
        notes || null
      ]
    );

    const bookingId = insertRes.insertId;

    await conn.query(
      `INSERT INTO notifications (booking_id, bed_id, type, message)
       VALUES (?, ?, 'new_booking', ?)`,
      [
        bookingId,
        chosenBed.id,
        `มีรายการจองใหม่ ${bookingCode}: ${service.name} (${duration} นาที) วันที่ ${bookingDate} เวลา ${formatHHMM(startTimeSql)} น. (${chosenBed.name} / ${chosenTherapist.nickname})`
      ]
    );

    const [createdRows] = await conn.query(
      `SELECT b.*, s.name AS service_name, t.name AS therapist_name, t.nickname AS therapist_nickname,
              bed.bed_code, bed.name AS bed_name, u.full_name AS customer_name, u.phone AS customer_phone
       FROM bookings b
       JOIN services s ON s.id = b.service_id
       JOIN therapists t ON t.id = b.therapist_id
       JOIN beds bed ON bed.id = b.bed_id
       JOIN users u ON u.id = b.customer_id
       WHERE b.id = ? LIMIT 1`,
      [bookingId]
    );

    return createdRows[0];
  });
}

/**
 * Check if an active (in_progress) booking can be extended by addedMinutes (30-60 mins)
 * without colliding with the next queue of either the SAME therapist OR the SAME bed.
 */
async function checkExtensionAvailability(conn, bookingId, addedMinutes) {
  const mins = Number(addedMinutes);
  if (!Number.isInteger(mins) || mins < 30 || mins > 60) {
    throw new BookingError('ระยะเวลาที่ขยายต้องอยู่ระหว่าง 30 ถึง 60 นาที');
  }

  const [rows] = await conn.query(
    `SELECT b.*, t.nickname AS therapist_nickname, bed.name AS bed_name
     FROM bookings b
     JOIN therapists t ON t.id = b.therapist_id
     JOIN beds bed ON bed.id = b.bed_id
     WHERE b.id = ? LIMIT 1`,
    [bookingId]
  );
  if (rows.length === 0) {
    throw new BookingError('ไม่พบรายการจองนี้', 404);
  }
  const booking = rows[0];
  if (booking.status !== 'in_progress') {
    throw new BookingError('สามารถขยายเวลาได้เฉพาะคิวที่กำลังให้บริการอยู่เท่านั้น');
  }

  const settings = await getShopSettings(conn);
  const closeMin = timeToMinutes(settings.close_time);

  const currentExpectedEnd = new Date(String(booking.expected_end_at).replace(' ', 'T'));
  const newExpectedEnd = new Date(currentExpectedEnd.getTime() + mins * 60 * 1000);

  const currentEndMin = currentExpectedEnd.getHours() * 60 + currentExpectedEnd.getMinutes();
  const newEndMin = newExpectedEnd.getHours() * 60 + newExpectedEnd.getMinutes();

  // Check if crosses midnight or exceeds closing time
  const sameDay = toMySQLDate(currentExpectedEnd) === toMySQLDate(newExpectedEnd);
  if (!sameDay || newEndMin > closeMin) {
    return {
      can_extend: false,
      booking,
      added_minutes: mins,
      added_price: 0,
      new_expected_end_at: toMySQLDateTime(newExpectedEnd),
      reason: `ไม่สามารถขยายเวลาเกินเวลาปิดร้าน (${formatHHMM(settings.close_time)} น.) ได้`,
      conflicts: []
    };
  }

  // Check next bookings on the same date for the same therapist OR same bed
  const [otherBookings] = await conn.query(
    `SELECT b.id, b.booking_code, b.therapist_id, b.bed_id, b.start_time, b.end_time, b.status,
            u.full_name AS customer_name
     FROM bookings b
     JOIN users u ON u.id = b.customer_id
     WHERE b.booking_date = ?
       AND b.id != ?
       AND b.status IN (?, ?, ?)
       AND (b.therapist_id = ? OR b.bed_id = ?)
     ORDER BY b.start_time ASC`,
    [booking.booking_date, booking.id, ...ACTIVE_BOOKING_STATUSES, booking.therapist_id, booking.bed_id]
  );

  const conflicts = [];
  for (const ob of otherBookings) {
    const obStart = timeToMinutes(ob.start_time);
    const obEnd = timeToMinutes(ob.end_time);
    if (rangesOverlap(currentEndMin, newEndMin, obStart, obEnd)) {
      const conflictTypes = [];
      if (ob.therapist_id === booking.therapist_id) conflictTypes.push(`หมอนวด (${booking.therapist_nickname})`);
      if (ob.bed_id === booking.bed_id) conflictTypes.push(`เตียงนวด (${booking.bed_name})`);
      conflicts.push({
        booking_id: ob.id,
        booking_code: ob.booking_code,
        start_time: formatHHMM(ob.start_time),
        end_time: formatHHMM(ob.end_time),
        customer_name: ob.customer_name,
        conflict_on: conflictTypes.join(' และ ')
      });
    }
  }

  if (conflicts.length > 0) {
    const first = conflicts[0];
    return {
      can_extend: false,
      booking,
      added_minutes: mins,
      added_price: 0,
      new_expected_end_at: toMySQLDateTime(newExpectedEnd),
      reason: `ไม่สามารถขยายเวลาได้ เนื่องจากชนคิวถัดไป (${first.booking_code} เวลา ${first.start_time}-${first.end_time} น.) ที่ ${first.conflict_on}`,
      conflicts
    };
  }

  return {
    can_extend: true,
    booking,
    added_minutes: mins,
    added_price: 0, // ไม่คิดค่าบริการหลังขยายเวลาให้บริการ ตามข้อกำหนด
    previous_expected_end_at: booking.expected_end_at,
    new_expected_end_at: toMySQLDateTime(newExpectedEnd),
    new_end_time: minutesToTime(newEndMin),
    reason: null,
    conflicts: []
  };
}

/**
 * Approve & apply a service time extension (0 THB extra charge, requires customer_consent)
 */
async function extendBooking({ bookingId, addedMinutes, customerConsent, staffId }) {
  if (customerConsent !== true) {
    throw new BookingError('ต้องได้รับความยินยอมจากลูกค้าก่อนขยายเวลาให้บริการ');
  }

  return withTransaction(async (conn) => {
    const check = await checkExtensionAvailability(conn, bookingId, addedMinutes);
    if (!check.can_extend) {
      throw new BookingError(check.reason, 409, { conflicts: check.conflicts });
    }

    const b = check.booking;
    const settings = await getShopSettings(conn);
    const newExtendedMinutes = Number(b.extended_minutes) + Number(addedMinutes);
    const newTotalDuration = Number(b.base_duration_minutes) + newExtendedMinutes;

    // Insert extension record (added_price = 0 per requirement)
    const [extRes] = await conn.query(
      `INSERT INTO booking_extensions
        (booking_id, added_minutes, added_price, customer_consent, approved_by_staff_id, previous_expected_end_at, new_expected_end_at, status)
       VALUES (?, ?, 0.00, 1, ?, ?, ?, 'active')`,
      [bookingId, addedMinutes, staffId, b.expected_end_at, check.new_expected_end_at]
    );

    // Re-evaluate alert flags based on new expected_end_at
    const alertState = computeAlertState(check.new_expected_end_at, settings.near_end_alert_minutes);
    const resetNearEnd = alertState.alert_state === 'in_service' ? 0 : b.alert_near_end_sent;
    const resetTimeUp = alertState.alert_state !== 'time_up' ? 0 : b.alert_time_up_sent;

    await conn.query(
      `UPDATE bookings
       SET extended_minutes = ?,
           total_duration_minutes = ?,
           extension_price = 0.00,
           total_price = base_price,
           expected_end_at = ?,
           end_time = ?,
           alert_near_end_sent = ?,
           alert_time_up_sent = ?
       WHERE id = ?`,
      [
        newExtendedMinutes,
        newTotalDuration,
        check.new_expected_end_at,
        check.new_end_time,
        resetNearEnd,
        resetTimeUp,
        bookingId
      ]
    );

    await conn.query(
      `INSERT INTO notifications (booking_id, bed_id, type, message)
       VALUES (?, ?, 'extended', ?)`,
      [
        bookingId,
        b.bed_id,
        `ขยายเวลาคิว ${b.booking_code} (${b.bed_name}) เพิ่ม ${addedMinutes} นาที (ไม่คิดค่าบริการเพิ่ม) สิ้นสุดใหม่เวลา ${formatHHMM(check.new_end_time)} น.`
      ]
    );

    const [updated] = await conn.query('SELECT * FROM bookings WHERE id = ? LIMIT 1', [bookingId]);
    return {
      extension_id: extRes.insertId,
      booking: updated[0]
    };
  });
}

/**
 * Cancel active extension(s) on an in_progress booking (e.g., if service finishes before extended period)
 */
async function cancelExtension({ bookingId, staffId, reason = 'ลูกค้า/พนักงานยกเลิกการขยายเวลาเนื่องจากบริการเสร็จก่อนกำหนด' }) {
  return withTransaction(async (conn) => {
    const [bookings] = await conn.query(
      `SELECT b.*, bed.name AS bed_name
       FROM bookings b
       JOIN beds bed ON bed.id = b.bed_id
       WHERE b.id = ? FOR UPDATE`,
      [bookingId]
    );
    if (bookings.length === 0) {
      throw new BookingError('ไม่พบรายการจองนี้', 404);
    }
    const b = bookings[0];
    if (b.status !== 'in_progress') {
      throw new BookingError('สามารถยกเลิกการขยายเวลาได้เฉพาะคิวที่กำลังให้บริการอยู่เท่านั้น');
    }

    const [activeExts] = await conn.query(
      `SELECT * FROM booking_extensions WHERE booking_id = ? AND status = 'active' ORDER BY id DESC`,
      [bookingId]
    );
    if (activeExts.length === 0) {
      throw new BookingError('ไม่มีรายการขยายเวลาที่ใช้งานอยู่สำหรับคิวนี้');
    }

    const latestExt = activeExts[0];
    const nowStr = toMySQLDateTime(new Date());

    // Cancel the latest active extension
    await conn.query(
      `UPDATE booking_extensions
       SET status = 'cancelled', cancelled_at = ?, cancelled_by_staff_id = ?, cancel_reason = ?
       WHERE id = ?`,
      [nowStr, staffId, reason, latestExt.id]
    );

    const revertedExpectedEnd = latestExt.previous_expected_end_at || b.original_expected_end_at;
    const revertedDate = new Date(String(revertedExpectedEnd).replace(' ', 'T'));
    const revertedEndTime = minutesToTime(revertedDate.getHours() * 60 + revertedDate.getMinutes());
    const newExtendedMinutes = Math.max(0, Number(b.extended_minutes) - Number(latestExt.added_minutes));
    const newTotalDuration = Number(b.base_duration_minutes) + newExtendedMinutes;

    const settings = await getShopSettings(conn);
    const alertState = computeAlertState(revertedExpectedEnd, settings.near_end_alert_minutes);

    await conn.query(
      `UPDATE bookings
       SET extended_minutes = ?,
           total_duration_minutes = ?,
           extension_price = 0.00,
           total_price = base_price,
           expected_end_at = ?,
           end_time = ?,
           alert_near_end_sent = ?,
           alert_time_up_sent = ?
       WHERE id = ?`,
      [
        newExtendedMinutes,
        newTotalDuration,
        revertedExpectedEnd,
        revertedEndTime,
        alertState.alert_state === 'near_end' || alertState.alert_state === 'time_up' ? 1 : 0,
        alertState.alert_state === 'time_up' ? 1 : 0,
        bookingId
      ]
    );

    await conn.query(
      `INSERT INTO notifications (booking_id, bed_id, type, message)
       VALUES (?, ?, 'extension_cancelled', ?)`,
      [
        bookingId,
        b.bed_id,
        `ยกเลิกการขยายเวลา ${latestExt.added_minutes} นาที ของคิว ${b.booking_code} (${b.bed_name}) กลับสู่เวลาสิ้นสุด ${formatHHMM(revertedEndTime)} น.`
      ]
    );

    const [updated] = await conn.query('SELECT * FROM bookings WHERE id = ? LIMIT 1', [bookingId]);
    return {
      cancelled_extension_id: latestExt.id,
      booking: updated[0]
    };
  });
}

module.exports = {
  ACTIVE_BOOKING_STATUSES,
  BookingError,
  computeAlertState,
  evaluateSlotAvailability,
  getAvailabilityOverview,
  createBooking,
  checkExtensionAvailability,
  extendBooking,
  cancelExtension
};
