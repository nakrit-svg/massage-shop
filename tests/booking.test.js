const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

process.env.NODE_ENV = 'test';

const {
  timeToMinutes,
  minutesToTime,
  rangesOverlap,
  isValidDateStr,
  isValidTimeStr
} = require('../src/utils/time');
const { computeAlertState } = require('../src/services/bookingEngine');
const { createApp } = require('../src/server');

test('Time utilities calculate minutes and overlap accurately', () => {
  assert.equal(timeToMinutes('09:00'), 540);
  assert.equal(timeToMinutes('21:00'), 1260);
  assert.equal(minutesToTime(570), '09:30:00');

  // Overlapping intervals [10:00, 11:00) and [10:30, 11:30)
  assert.equal(rangesOverlap(600, 660, 630, 690), true);
  // Back-to-back intervals [10:00, 11:00) and [11:00, 12:00) should NOT overlap
  assert.equal(rangesOverlap(600, 660, 660, 720), false);

  assert.equal(isValidDateStr('2026-12-20'), true);
  assert.equal(isValidDateStr('20-12-2026'), false);
  assert.equal(isValidTimeStr('09:15'), true);
  assert.equal(isValidTimeStr('25:99'), false);
});

test('Visual LED Alert State follows 20-minute near-end threshold with NO buzzer', () => {
  const now = new Date('2026-12-20T12:00:00');

  // Idle bed
  const idle = computeAlertState(null, 20, now);
  assert.equal(idle.alert_state, 'idle');
  assert.equal(idle.led_color, 'off');
  assert.equal(idle.led_mode, 'off');
  assert.equal('buzzer' in idle, false);

  // Normal in-service (35 minutes left > 20 min threshold)
  const inService = computeAlertState('2026-12-20 12:35:00', 20, now);
  assert.equal(inService.alert_state, 'in_service');
  assert.equal(inService.led_color, 'green');
  assert.equal(inService.led_mode, 'solid');
  assert.equal(inService.remaining_seconds, 35 * 60);

  // Near-end at exactly 20 minutes remaining
  const nearEndBoundary = computeAlertState('2026-12-20 12:20:00', 20, now);
  assert.equal(nearEndBoundary.alert_state, 'near_end');
  assert.equal(nearEndBoundary.led_color, 'yellow');
  assert.equal(nearEndBoundary.led_mode, 'blink');

  // Near-end at 5 minutes remaining
  const nearEnd5 = computeAlertState('2026-12-20 12:05:00', 20, now);
  assert.equal(nearEnd5.alert_state, 'near_end');
  assert.equal(nearEnd5.led_color, 'yellow');

  // Time up (0 seconds left)
  const timeUp = computeAlertState('2026-12-20 12:00:00', 20, now);
  assert.equal(timeUp.alert_state, 'time_up');
  assert.equal(timeUp.led_color, 'red');
  assert.equal(timeUp.led_mode, 'blink');

  // Overdue (-2 minutes)
  const overdue = computeAlertState('2026-12-20 11:58:00', 20, now);
  assert.equal(overdue.alert_state, 'time_up');
  assert.equal(overdue.remaining_seconds, -120);
});

test('ESP32 Arduino sketch uses LED only and contains no buzzer output code', () => {
  const sketchPath = path.join(__dirname, '..', 'iot', 'esp32_bed_alert', 'esp32_bed_alert.ino');
  const content = fs.readFileSync(sketchPath, 'utf8');
  assert.match(content, /PIN_LED_GREEN/);
  assert.match(content, /PIN_LED_YELLOW/);
  assert.match(content, /PIN_LED_RED/);
  assert.equal(/PIN_BUZZER|tone\s*\(/i.test(content), false);
});

test('Express app serves static pages, health check, and enforces auth on protected routes', async () => {
  const app = createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;

    // Health check
    const healthRes = await fetch(`${base}/api/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = await healthRes.json();
    assert.equal(healthJson.ok, true);
    assert.equal(healthJson.shop, 'อิสกร การนวดแผนไทย');

    // Static pages
    for (const page of ['/index.html', '/booking.html', '/my-bookings.html', '/login.html', '/register.html', '/staff/dashboard.html', '/admin/dashboard.html']) {
      const r = await fetch(`${base}${page}`);
      assert.equal(r.status, 200, `Expected 200 for ${page}`);
      const html = await r.text();
      assert.match(html, /อิสกร การนวดแผนไทย/);
    }

    // Protected routes reject unauthenticated requests with 401
    for (const protectedUrl of ['/api/bookings/my', '/api/staff/dashboard', '/api/admin/reports']) {
      const r = await fetch(`${base}${protectedUrl}`);
      assert.equal(r.status, 401, `Expected 401 for ${protectedUrl}`);
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
