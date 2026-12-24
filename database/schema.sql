-- =====================================================================
-- ฐานข้อมูลระบบจองคิวและจัดการเวลาให้บริการสำหรับร้านนวด
-- ร้าน: อิสกร การนวดแผนไทย (Isakorn Thai Massage)
-- =====================================================================

CREATE DATABASE IF NOT EXISTS massage_shop_db
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE massage_shop_db;

-- 1. ตารางตั้งค่าร้านและช่องทางชำระเงิน
CREATE TABLE IF NOT EXISTS shop_settings (
  id INT PRIMARY KEY DEFAULT 1,
  shop_name VARCHAR(150) NOT NULL DEFAULT 'อิสกร การนวดแผนไทย',
  shop_tagline VARCHAR(255) NOT NULL DEFAULT 'นวดแผนไทยเพื่อสุขภาพ ผ่อนคลายอย่างมีระดับ พร้อมระบบจองคิวออนไลน์',
  phone VARCHAR(30) DEFAULT '02-000-0000',
  address TEXT,
  open_time TIME NOT NULL DEFAULT '09:00:00',
  close_time TIME NOT NULL DEFAULT '21:00:00',
  near_end_alert_minutes INT NOT NULL DEFAULT 20,
  bank_name VARCHAR(100) DEFAULT 'ธนาคารกสิกรไทย',
  bank_account_number VARCHAR(50) DEFAULT '123-4-56789-0',
  bank_account_name VARCHAR(150) DEFAULT 'ร้านอิสกร การนวดแผนไทย',
  promptpay_id VARCHAR(30) DEFAULT '0812345678',
  promptpay_name VARCHAR(150) DEFAULT 'อิสกร การนวดแผนไทย',
  qr_image_url VARCHAR(255) NULL,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. ตารางผู้ใช้งาน (ลูกค้า / พนักงาน / ผู้ดูแลระบบ)
CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  full_name VARCHAR(120) NOT NULL,
  email VARCHAR(150) NOT NULL UNIQUE,
  phone VARCHAR(25) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('customer', 'staff', 'admin') NOT NULL DEFAULT 'customer',
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_users_role (role)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. ตารางประเภทบริการ
CREATE TABLE IF NOT EXISTS services (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  description TEXT,
  icon_key VARCHAR(40) NOT NULL DEFAULT 'thai',
  duration_minutes INT NOT NULL DEFAULT 60,
  price DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. ตารางข้อมูลหมอนวด
CREATE TABLE IF NOT EXISTS therapists (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  nickname VARCHAR(60) NOT NULL,
  specialty VARCHAR(200) DEFAULT 'นวดแผนไทย',
  phone VARCHAR(25),
  status ENUM('available', 'busy', 'off_duty') NOT NULL DEFAULT 'available',
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_therapists_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. ตารางข้อมูลเตียงนวด (เชื่อมโยงกับ ESP32 LED Device)
CREATE TABLE IF NOT EXISTS beds (
  id INT AUTO_INCREMENT PRIMARY KEY,
  bed_code VARCHAR(30) NOT NULL UNIQUE,
  name VARCHAR(80) NOT NULL,
  zone VARCHAR(80) DEFAULT 'โซนทั่วไป',
  status ENUM('available', 'occupied', 'maintenance') NOT NULL DEFAULT 'available',
  esp32_device_id VARCHAR(60) UNIQUE NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_beds_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. ตารางรายการจองคิวและบันทึกเวลาให้บริการ
CREATE TABLE IF NOT EXISTS bookings (
  id INT AUTO_INCREMENT PRIMARY KEY,
  booking_code VARCHAR(32) NOT NULL UNIQUE,
  customer_id INT NOT NULL,
  service_id INT NOT NULL,
  therapist_id INT NOT NULL,
  bed_id INT NOT NULL,
  staff_id INT NULL,
  booking_date DATE NOT NULL,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  original_end_time TIME NOT NULL,
  base_duration_minutes INT NOT NULL,
  extended_minutes INT NOT NULL DEFAULT 0,
  total_duration_minutes INT NOT NULL,
  base_price DECIMAL(10, 2) NOT NULL,
  extension_price DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  total_price DECIMAL(10, 2) NOT NULL,
  payment_status ENUM('unpaid', 'paid') NOT NULL DEFAULT 'unpaid',
  payment_method ENUM('cash', 'bank_transfer', 'promptpay_qr') NULL,
  paid_at DATETIME NULL,
  status ENUM('pending', 'confirmed', 'in_progress', 'completed', 'cancelled', 'no_show') NOT NULL DEFAULT 'pending',
  actual_start_at DATETIME NULL,
  original_expected_end_at DATETIME NULL,
  expected_end_at DATETIME NULL,
  actual_end_at DATETIME NULL,
  alert_near_end_sent TINYINT(1) NOT NULL DEFAULT 0,
  alert_time_up_sent TINYINT(1) NOT NULL DEFAULT 0,
  notes TEXT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_bookings_customer FOREIGN KEY (customer_id) REFERENCES users(id),
  CONSTRAINT fk_bookings_service FOREIGN KEY (service_id) REFERENCES services(id),
  CONSTRAINT fk_bookings_therapist FOREIGN KEY (therapist_id) REFERENCES therapists(id),
  CONSTRAINT fk_bookings_bed FOREIGN KEY (bed_id) REFERENCES beds(id),
  CONSTRAINT fk_bookings_staff FOREIGN KEY (staff_id) REFERENCES users(id),
  INDEX idx_bookings_date_status (booking_date, status),
  INDEX idx_bookings_therapist_date (therapist_id, booking_date),
  INDEX idx_bookings_bed_date (bed_id, booking_date),
  INDEX idx_bookings_customer (customer_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 7. ตารางบันทึกการขยายเวลาให้บริการ (ไม่คิดค่าบริการเพิ่ม และสามารถยกเลิกได้หากเสร็จก่อนกำหนด)
CREATE TABLE IF NOT EXISTS booking_extensions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  booking_id INT NOT NULL,
  added_minutes INT NOT NULL,
  added_price DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  customer_consent TINYINT(1) NOT NULL DEFAULT 1,
  approved_by_staff_id INT NOT NULL,
  previous_expected_end_at DATETIME NOT NULL,
  new_expected_end_at DATETIME NOT NULL,
  status ENUM('active', 'cancelled') NOT NULL DEFAULT 'active',
  cancelled_at DATETIME NULL,
  cancelled_by_staff_id INT NULL,
  cancel_reason VARCHAR(255) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_ext_booking FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE,
  CONSTRAINT fk_ext_staff FOREIGN KEY (approved_by_staff_id) REFERENCES users(id),
  CONSTRAINT fk_ext_cancel_staff FOREIGN KEY (cancelled_by_staff_id) REFERENCES users(id),
  INDEX idx_ext_booking (booking_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 8. ตารางแจ้งเตือนระบบ (แจ้งเตือนบนเว็บ ไม่มีระบบเสียง)
CREATE TABLE IF NOT EXISTS notifications (
  id INT AUTO_INCREMENT PRIMARY KEY,
  booking_id INT NULL,
  bed_id INT NULL,
  type ENUM('new_booking', 'near_end', 'time_up', 'extended', 'extension_cancelled', 'cancelled') NOT NULL,
  message VARCHAR(255) NOT NULL,
  is_read TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_notif_booking FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE SET NULL,
  CONSTRAINT fk_notif_bed FOREIGN KEY (bed_id) REFERENCES beds(id) ON DELETE SET NULL,
  INDEX idx_notif_read (is_read, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
