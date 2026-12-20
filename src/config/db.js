const mysql = require('mysql2/promise');

const pool = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'massage_shop_db',
  waitForConnections: true,
  connectionLimit: 15,
  queueLimit: 0,
  dateStrings: true
});

/**
 * Helper to execute a callback inside a database transaction
 */
async function withTransaction(fn) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

async function getShopSettings(conn = pool) {
  const [rows] = await conn.query('SELECT * FROM shop_settings WHERE id = 1 LIMIT 1');
  if (rows.length > 0) return rows[0];
  return {
    id: 1,
    shop_name: 'อิสกร การนวดแผนไทย',
    shop_tagline: 'ศาสตร์แห่งการผ่อนคลายแบบไทยแท้ จองคิวออนไลน์ได้ตลอดเวลาทำการ',
    phone: '081-234-5678',
    address: 'อิสกร การนวดแผนไทย',
    open_time: `${process.env.SHOP_OPEN_TIME || '09:00'}:00`,
    close_time: `${process.env.SHOP_CLOSE_TIME || '21:00'}:00`,
    near_end_alert_minutes: Number(process.env.NEAR_END_ALERT_MINUTES || 20),
    bank_name: 'ธนาคารกสิกรไทย',
    bank_account_number: '123-4-56789-0',
    bank_account_name: 'ร้านอิสกร การนวดแผนไทย',
    promptpay_id: '0812345678',
    promptpay_name: 'อิสกร การนวดแผนไทย'
  };
}

module.exports = {
  pool,
  withTransaction,
  getShopSettings
};
