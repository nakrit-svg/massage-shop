require('dotenv').config();
const path = require('path');
const express = require('express');
const cookieParser = require('cookie-parser');
const cors = require('cors');

const authRoutes = require('./routes/auth.routes');
const publicRoutes = require('./routes/public.routes');
const bookingRoutes = require('./routes/booking.routes');
const staffRoutes = require('./routes/staff.routes');
const adminRoutes = require('./routes/admin.routes');
const iotRoutes = require('./routes/iot.routes');
const { BookingError } = require('./services/bookingEngine');
const { startTimerWorker } = require('./services/timerWorker');

function createApp() {
  const app = express();

  app.use(cors({ origin: true, credentials: true }));
  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: true, limit: '5mb' }));
  app.use(cookieParser());

  // Static Frontend files (HTML / CSS / JS)
  app.use(express.static(path.join(__dirname, '..', 'public')));

  // Health Check
  app.get('/api/health', (req, res) => {
    res.json({
      ok: true,
      shop: 'อิสกร การนวดแผนไทย',
      timestamp: new Date().toISOString()
    });
  });

  // API Routes
  app.use('/api/auth', authRoutes);
  app.use('/api', publicRoutes);
  app.use('/api/bookings', bookingRoutes);
  app.use('/api/staff', staffRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/iot', iotRoutes);

  // 404 for unknown API paths
  app.use('/api', (req, res) => {
    res.status(404).json({ error: 'ไม่พบ API ที่ร้องขอ' });
  });

  // Central Error Handler
  app.use((err, req, res, next) => {
    if (err instanceof BookingError) {
      return res.status(err.statusCode).json({ error: err.message, details: err.details });
    }
    if (err && err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ error: 'ข้อมูลซ้ำกับที่มีอยู่แล้วในระบบ' });
    }
    if (process.env.NODE_ENV !== 'test') {
      console.error('[Server Error]', err);
    }
    res.status(500).json({
      error: 'เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์',
      detail: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  });

  return app;
}

const app = createApp();

if (require.main === module) {
  const PORT = Number(process.env.PORT || 3000);
  const server = app.listen(PORT, () => {
    console.log(`========================================================`);
    console.log(`  อิสกร การนวดแผนไทย - Queue & Service Time System`);
    console.log(`  Server running at: http://localhost:${PORT}`);
    console.log(`  Open Hours: ${process.env.SHOP_OPEN_TIME || '09:00'} - ${process.env.SHOP_CLOSE_TIME || '21:00'}`);
    console.log(`  Near-End Visual Alert: ${process.env.NEAR_END_ALERT_MINUTES || 20} mins (LED only, no buzzer)`);
    console.log(`========================================================`);
    startTimerWorker(10000);
  });

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`\n[แจ้งเตือน] พอร์ต ${PORT} กำลังถูกใช้งานอยู่แล้ว (มีเซิร์ฟเวอร์เปิดรันค้างไว้ในหน้าต่างอื่น)`);
      console.error(`วิธีแก้: ปิดหน้าต่าง Terminal เดิม หรือรันคำสั่ง: Stop-Process -Name node -Force แล้วรันใหม่อีกครั้ง\n`);
      process.exit(1);
    }
    throw err;
  });
}

module.exports = { app, createApp };
