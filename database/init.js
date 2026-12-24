require('dotenv').config();
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');

async function initDatabase() {
  const host = process.env.DB_HOST || '127.0.0.1';
  const port = Number(process.env.DB_PORT || 3306);
  const user = process.env.DB_USER || 'root';
  const password = process.env.DB_PASSWORD || '';
  const database = process.env.DB_NAME || 'massage_shop_db';

  console.log(`Connecting to MySQL at ${host}:${port} as ${user}...`);
  const connection = await mysql.createConnection({
    host,
    port,
    user,
    password,
    multipleStatements: true
  });

  try {
    const schemaPath = path.join(__dirname, 'schema.sql');
    let schemaSql = fs.readFileSync(schemaPath, 'utf8');
    if (database !== 'massage_shop_db') {
      schemaSql = schemaSql.replaceAll('massage_shop_db', database);
    }
    await connection.query(schemaSql);
    console.log(`Schema applied to database "${database}".`);

    // Ensure qr_image_url column exists on existing shop_settings table (safe migration)
    const [qrCols] = await connection.query(`SHOW COLUMNS FROM shop_settings LIKE 'qr_image_url'`);
    if (qrCols.length === 0) {
      await connection.query(`ALTER TABLE shop_settings ADD COLUMN qr_image_url VARCHAR(255) NULL AFTER promptpay_name`);
      console.log('Added qr_image_url column to shop_settings table.');
    }

    // 1. Default Shop Settings
    await connection.query(
      `INSERT IGNORE INTO shop_settings
        (id, shop_name, shop_tagline, phone, address, open_time, close_time, near_end_alert_minutes, bank_name, bank_account_number, bank_account_name, promptpay_id, promptpay_name)
       VALUES
        (1, 'อิสกร การนวดแผนไทย', 'ศาสตร์แห่งการผ่อนคลายแบบไทยแท้ จองคิวออนไลน์ได้ตลอดเวลาทำการ', '081-234-5678', 'อิสกร การนวดแผนไทย (เปิดให้บริการทุกวัน 09:00 - 21:00 น.)', '09:00:00', '21:00:00', 20, 'ธนาคารกสิกรไทย', '123-4-56789-0', 'ร้านอิสกร การนวดแผนไทย', '0812345678', 'อิสกร การนวดแผนไทย')`
    );

    // 2. Seed Users (Admin, Staff, Customer)
    const adminHash = await bcrypt.hash('admin1234', 10);
    const staffHash = await bcrypt.hash('staff1234', 10);
    const customerHash = await bcrypt.hash('user1234', 10);

    const seedUsers = [
      ['ผู้ดูแลระบบ อิสกร', 'admin@isakorn.local', '080-000-0001', adminHash, 'admin'],
      ['สุภาพร ใจดี (พนักงานหน้าร้าน)', 'staff@isakorn.local', '080-000-0002', staffHash, 'staff'],
      ['สมชาย รักสุขภาพ', 'customer@isakorn.local', '089-111-2222', customerHash, 'customer']
    ];

    for (const u of seedUsers) {
      await connection.query(
        `INSERT IGNORE INTO users (full_name, email, phone, password_hash, role) VALUES (?, ?, ?, ?, ?)`,
        u
      );
    }

    // Ensure icon_key column exists on existing databases (safe migration)
    const [iconCols] = await connection.query(`SHOW COLUMNS FROM services LIKE 'icon_key'`);
    if (iconCols.length === 0) {
      await connection.query(`ALTER TABLE services ADD COLUMN icon_key VARCHAR(40) NOT NULL DEFAULT 'thai' AFTER description`);
      console.log('Added icon_key column to services table.');
    }

    // 3. Seed Services (only if empty) — ไม่มีวงเล็บเวลาในชื่อบริการ และไม่กำหนดราคาตายตัว (ให้ร้านกำหนดตอนชำระเงิน)
    const [svcCount] = await connection.query('SELECT COUNT(*) AS cnt FROM services');
    if (svcCount[0].cnt === 0) {
      const seedServices = [
        ['นวดแผนไทย', 'นวดกดจุดผ่อนคลายกล้ามเนื้อตามศาสตร์แผนไทยแท้ ช่วยคลายความเมื่อยล้าและกระตุ้นการไหลเวียนโลหิต', 'thai', 60, 0.00],
        ['นวดฝ่าเท้า', 'นวดกดจุดสะท้อนฝ่าเท้าพร้อมแช่เท้าสมุนไพร ช่วยผ่อนคลายและปรับสมดุลร่างกาย', 'foot', 60, 0.00],
        ['นวดน้ำมันอโรมา', 'นวดผ่อนคลายด้วยน้ำมันหอมระเหยสูตรธรรมชาติ ช่วยบำรุงผิวและคลายความเครียด', 'aroma', 60, 0.00],
        ['นวดคอ บ่า ไหล่ ออฟฟิศซินโดรม', 'เน้นคลายพังผืดและอาการตึงบริเวณคอ บ่า ไหล่ และหลังส่วนบนโดยเฉพาะ', 'shoulder', 60, 0.00],
        ['นวดไทยประคบสมุนไพร', 'นวดแผนไทยควบคู่ลูกประคบสมุนไพรสดอุ่นๆ ช่วยลดอาการปวดอักเสบของกล้ามเนื้อ', 'herbal', 90, 0.00]
      ];
      for (const s of seedServices) {
        await connection.query(
          `INSERT INTO services (name, description, icon_key, duration_minutes, price) VALUES (?, ?, ?, ?, ?)`,
          s
        );
      }
    } else {
      // Backfill appropriate icons on existing services
      await connection.query(`UPDATE services SET icon_key = 'foot' WHERE icon_key = 'thai' AND name LIKE '%เท้า%'`);
      await connection.query(`UPDATE services SET icon_key = 'aroma' WHERE icon_key = 'thai' AND (name LIKE '%น้ำมัน%' OR name LIKE '%อโรมา%')`);
      await connection.query(`UPDATE services SET icon_key = 'shoulder' WHERE icon_key = 'thai' AND (name LIKE '%คอ%' OR name LIKE '%บ่า%' OR name LIKE '%ไหล่%')`);
      await connection.query(`UPDATE services SET icon_key = 'herbal' WHERE icon_key = 'thai' AND (name LIKE '%ประคบ%' OR name LIKE '%สมุนไพร%')`);

      // ปิดรายการซ้ำ "นวดแผนไทย (120 นาที)" และตัดวงเล็บเวลา "(xx นาที)" ออกจากชื่อบริการทั้งหมด + รีเซ็ตราคาเป็น 0
      await connection.query(`UPDATE services SET is_active = 0 WHERE name = 'นวดแผนไทย (120 นาที)'`);
      const [existingServices] = await connection.query(`SELECT id, name FROM services`);
      const seenActiveNames = new Set();
      for (const svc of existingServices) {
        const cleanedName = String(svc.name || '').replace(/\s*\(\s*\d+\s*นาที\s*\)\s*$/u, '').trim();
        if (cleanedName !== svc.name) {
          const shouldDeactivate = seenActiveNames.has(cleanedName);
          await connection.query(
            `UPDATE services SET name = ?, price = 0.00${shouldDeactivate ? ', is_active = 0' : ''} WHERE id = ?`,
            [cleanedName, svc.id]
          );
        }
        seenActiveNames.add(cleanedName);
      }
      await connection.query(`UPDATE services SET price = 0.00`);
    }

    // 4. Seed Therapists (only if empty)
    const [thCount] = await connection.query('SELECT COUNT(*) AS cnt FROM therapists');
    if (thCount[0].cnt === 0) {
      const seedTherapists = [
        ['นางสาวมะลิวัลย์ สุขใจ', 'พี่มะลิ', 'นวดแผนไทย, นวดประคบสมุนไพร', '081-101-1111', 'available'],
        ['นางสาวดาวเรือง แสงทอง', 'พี่ดาว', 'นวดน้ำมันอโรมา, นวดคอ บ่า ไหล่', '081-101-2222', 'available'],
        ['นายสมศักดิ์ มั่นคง', 'พี่ศักดิ์', 'นวดแผนไทยแก้อาการ, นวดฝ่าเท้า', '081-101-3333', 'available'],
        ['นางสาวกานดา พิมพ์ทอง', 'พี่กานดา', 'นวดแผนไทย, นวดฝ่าเท้า, นวดน้ำมัน', '081-101-4444', 'available']
      ];
      for (const t of seedTherapists) {
        await connection.query(
          `INSERT INTO therapists (name, nickname, specialty, phone, status) VALUES (?, ?, ?, ?, ?)`,
          t
        );
      }
    }

    // 5. Seed Beds (only if empty) — เตียง 1-2 เชื่อมต่อ ESP32 LED ตามงบประมาณ (2 ชุด)
    const [bedCount] = await connection.query('SELECT COUNT(*) AS cnt FROM beds');
    if (bedCount[0].cnt === 0) {
      const seedBeds = [
        ['BED-01', 'เตียงนวด 1', 'โซนนวดไทย (ชั้น 1)', 'available', 'ESP32-BED-01'],
        ['BED-02', 'เตียงนวด 2', 'โซนนวดไทย (ชั้น 1)', 'available', 'ESP32-BED-02'],
        ['BED-03', 'เตียงนวด 3', 'โซนอโรมาส่วนตัว', 'available', null],
        ['BED-04', 'เตียงนวด 4', 'โซนนวดฝ่าเท้า', 'available', null]
      ];
      for (const b of seedBeds) {
        await connection.query(
          `INSERT INTO beds (bed_code, name, zone, status, esp32_device_id) VALUES (?, ?, ?, ?, ?)`,
          b
        );
      }
    }

    console.log('Database initialized and seeded successfully!');
    console.log('Demo Accounts:');
    console.log('  Admin:    admin@isakorn.local    / admin1234');
    console.log('  Staff:    staff@isakorn.local    / staff1234');
    console.log('  Customer: customer@isakorn.local / user1234');
  } finally {
    await connection.end();
  }
}

if (require.main === module) {
  initDatabase().catch((err) => {
    console.error('Database initialization failed:', err.message);
    process.exit(1);
  });
}

module.exports = { initDatabase };
