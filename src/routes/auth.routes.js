const express = require('express');
const bcrypt = require('bcryptjs');
const { pool } = require('../config/db');
const { signToken, authenticate } = require('../middleware/auth');

const router = express.Router();

const COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: 'lax',
  maxAge: 12 * 60 * 60 * 1000
};

// POST /api/auth/register — ลูกค้าสมัครสมาชิก
router.post('/register', async (req, res, next) => {
  try {
    const { full_name, email, phone, password } = req.body;
    if (!full_name || !email || !phone || !password) {
      return res.status(400).json({ error: 'กรุณากรอกข้อมูลให้ครบทุกช่อง' });
    }
    if (String(password).length < 6) {
      return res.status(400).json({ error: 'รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร' });
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const [existing] = await pool.query('SELECT id FROM users WHERE email = ? LIMIT 1', [cleanEmail]);
    if (existing.length > 0) {
      return res.status(409).json({ error: 'อีเมลนี้ถูกใช้งานในระบบแล้ว' });
    }

    const passwordHash = await bcrypt.hash(String(password), 10);
    const [result] = await pool.query(
      `INSERT INTO users (full_name, email, phone, password_hash, role) VALUES (?, ?, ?, ?, 'customer')`,
      [String(full_name).trim(), cleanEmail, String(phone).trim(), passwordHash]
    );

    const user = {
      id: result.insertId,
      full_name: String(full_name).trim(),
      email: cleanEmail,
      phone: String(phone).trim(),
      role: 'customer'
    };

    const token = signToken(user);
    res.cookie('auth_token', token, COOKIE_OPTIONS);
    return res.status(201).json({ message: 'สมัครสมาชิกสำเร็จ', user, token });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/login — เข้าสู่ระบบ (ทุกบทบาท)
router.post('/login', async (req, res, next) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: 'กรุณากรอกอีเมลและรหัสผ่าน' });
    }
    const cleanEmail = String(email).trim().toLowerCase();
    const [rows] = await pool.query(
      'SELECT id, full_name, email, phone, password_hash, role, is_active FROM users WHERE email = ? LIMIT 1',
      [cleanEmail]
    );
    if (rows.length === 0) {
      return res.status(401).json({ error: 'อีเมลหรือรหัสผ่านไม่ถูกต้อง' });
    }
    const userRow = rows[0];
    if (!userRow.is_active) {
      return res.status(403).json({ error: 'บัญชีนี้ถูกระงับการใช้งาน กรุณาติดต่อผู้ดูแลระบบ' });
    }

    const valid = await bcrypt.compare(String(password), userRow.password_hash);
    if (!valid) {
      return res.status(401).json({ error: 'อีเมลหรือรหัสผ่านไม่ถูกต้อง' });
    }

    const user = {
      id: userRow.id,
      full_name: userRow.full_name,
      email: userRow.email,
      phone: userRow.phone,
      role: userRow.role
    };

    const token = signToken(user);
    res.cookie('auth_token', token, COOKIE_OPTIONS);
    return res.json({ message: 'เข้าสู่ระบบสำเร็จ', user, token });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/logout
router.post('/logout', (req, res) => {
  res.clearCookie('auth_token');
  res.json({ message: 'ออกจากระบบเรียบร้อยแล้ว' });
});

// GET /api/auth/me
router.get('/me', authenticate, (req, res) => {
  res.json({ user: req.user });
});

module.exports = router;
