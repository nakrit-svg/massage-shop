/**
 * Time & Date Utilities for Isakorn Thai Massage (UTC+7 / Local Time)
 */

function pad2(n) {
  return String(n).padStart(2, '0');
}

/**
 * Convert "HH:MM" or "HH:MM:SS" to total minutes from midnight
 */
function timeToMinutes(timeStr) {
  if (!timeStr) return 0;
  const parts = String(timeStr).trim().split(':');
  const h = Number(parts[0] || 0);
  const m = Number(parts[1] || 0);
  return h * 60 + m;
}

/**
 * Convert total minutes from midnight to "HH:MM:SS"
 */
function minutesToTime(totalMinutes) {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${pad2(h)}:${pad2(m)}:00`;
}

/**
 * Format "HH:MM:SS" -> "HH:MM"
 */
function formatHHMM(timeStr) {
  if (!timeStr) return '';
  return String(timeStr).slice(0, 5);
}

/**
 * Format JS Date to MySQL DATETIME "YYYY-MM-DD HH:MM:SS" (local time)
 */
function toMySQLDateTime(date) {
  const d = date instanceof Date ? date : new Date(date);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

/**
 * Format JS Date to MySQL DATE "YYYY-MM-DD" (local time)
 */
function toMySQLDate(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/**
 * Check if two time ranges [startA, endA) and [startB, endB) overlap
 */
function rangesOverlap(startA, endA, startB, endB) {
  return startA < endB && endA > startB;
}

/**
 * Generate booking code e.g. ISG-20261220-4821
 */
function generateBookingCode(dateStr) {
  const cleanDate = String(dateStr || toMySQLDate()).replace(/-/g, '');
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `ISG-${cleanDate}-${rand}`;
}

/**
 * Validate YYYY-MM-DD date string
 */
function isValidDateStr(str) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(str || ''));
}

/**
 * Validate HH:MM or HH:MM:SS time string
 */
function isValidTimeStr(str) {
  if (!/^\d{2}:\d{2}(:\d{2})?$/.test(String(str || ''))) return false;
  const [h, m] = String(str).split(':').map(Number);
  return h >= 0 && h <= 23 && m >= 0 && m <= 59;
}

module.exports = {
  pad2,
  timeToMinutes,
  minutesToTime,
  formatHHMM,
  toMySQLDateTime,
  toMySQLDate,
  rangesOverlap,
  generateBookingCode,
  isValidDateStr,
  isValidTimeStr
};
