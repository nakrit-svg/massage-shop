/*
 * =====================================================================
 * อิสกร การนวดแผนไทย — ESP32 LED Bed Time Alert (LED ONLY — NO BUZZER)
 * =====================================================================
 * เชื่อมต่อ WiFi และดึงสถานะเวลาให้บริการของเตียงนวดจาก API ของระบบหลังบ้าน:
 *   GET http://<SERVER_IP>:3000/api/iot/devices/ESP32-BED-01/status
 *
 * การแสดงผลไฟ LED (ไม่มี Buzzer และไม่มีเสียงแจ้งเตือน):
 *   - idle       (ว่าง)                : ไฟ LED ปิดทั้งหมด
 *   - in_service (กำลังนวดปกติ)        : ไฟ LED สีเขียว ติดค้าง
 *   - near_end   (เหลือ <= 20 นาที)    : ไฟ LED สีเหลือง กะพริบ
 *   - time_up    (ครบกำหนดเวลาแล้ว)    : ไฟ LED สีแดง กะพริบเร็ว
 *
 * ไลบรารีที่ต้องติดตั้งใน Arduino IDE:
 *   - ArduinoJson (by Benoit Blanchon)
 * =====================================================================
 */

#include <WiFi.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>

// -------- ตั้งค่า WiFi และเซิร์ฟเวอร์ --------
const char* WIFI_SSID     = "YOUR_WIFI_SSID";
const char* WIFI_PASSWORD = "YOUR_WIFI_PASSWORD";

// เปลี่ยน IP เป็นเครื่องที่รัน Node.js Server (เช่น http://192.168.1.50:3000)
const char* SERVER_BASE_URL = "http://192.168.1.50:3000";

// เปลี่ยนเป็น "ESP32-BED-01" สำหรับชุดที่ 1 และ "ESP32-BED-02" สำหรับชุดที่ 2
const char* DEVICE_ID = "ESP32-BED-01";

// -------- ตั้งค่าขา GPIO สำหรับ LED (ไม่ใช้ Buzzer) --------
const int PIN_LED_GREEN  = 25; // สถานะกำลังนวดปกติ
const int PIN_LED_YELLOW = 26; // สถานะใกล้หมดเวลา (20 นาทีสุดท้าย)
const int PIN_LED_RED    = 27; // สถานะครบกำหนดเวลาแล้ว

// ตัวแปรควบคุมเวลา Polling และการกะพริบ LED
unsigned long lastPollMs = 0;
const unsigned long POLL_INTERVAL_MS = 5000; // ดึงข้อมูลทุก 5 วินาที

unsigned long lastBlinkMs = 0;
bool blinkOn = false;

String currentAlertState = "idle"; // idle | in_service | near_end | time_up

void allLedsOff() {
  digitalWrite(PIN_LED_GREEN, LOW);
  digitalWrite(PIN_LED_YELLOW, LOW);
  digitalWrite(PIN_LED_RED, LOW);
}

void connectWiFi() {
  if (WiFi.status() == WL_CONNECTED) return;
  Serial.print("Connecting to WiFi: ");
  Serial.println(WIFI_SSID);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  int tries = 0;
  while (WiFi.status() != WL_CONNECTED && tries < 20) {
    delay(500);
    Serial.print(".");
    tries++;
  }
  Serial.println();
  if (WiFi.status() == WL_CONNECTED) {
    Serial.print("WiFi connected! IP: ");
    Serial.println(WiFi.localIP());
  } else {
    Serial.println("WiFi connection failed, will retry...");
  }
}

void fetchBedStatus() {
  if (WiFi.status() != WL_CONNECTED) {
    connectWiFi();
    return;
  }

  HTTPClient http;
  String url = String(SERVER_BASE_URL) + "/api/iot/devices/" + String(DEVICE_ID) + "/status";
  http.begin(url);
  http.setTimeout(3000);

  int httpCode = http.GET();
  if (httpCode == 200) {
    String payload = http.getString();
    StaticJsonDocument<512> doc;
    DeserializationError err = deserializeJson(doc, payload);
    if (!err) {
      currentAlertState = doc["alert_state"] | "idle";
      long remainingSec = doc["remaining_seconds"] | 0;
      Serial.printf("[%s] state=%s remaining=%lds\n", DEVICE_ID, currentAlertState.c_str(), remainingSec);
    } else {
      Serial.println("JSON parse error");
    }
  } else {
    Serial.printf("HTTP error: %d\n", httpCode);
  }
  http.end();
}

void updateLeds() {
  unsigned long now = millis();

  if (currentAlertState == "idle") {
    allLedsOff();
    return;
  }

  if (currentAlertState == "in_service") {
    digitalWrite(PIN_LED_GREEN, HIGH);
    digitalWrite(PIN_LED_YELLOW, LOW);
    digitalWrite(PIN_LED_RED, LOW);
    return;
  }

  if (currentAlertState == "near_end") {
    // เหลือ <= 20 นาที: ไฟเหลืองกะพริบทุก 600 ms
    if (now - lastBlinkMs >= 600) {
      lastBlinkMs = now;
      blinkOn = !blinkOn;
      digitalWrite(PIN_LED_GREEN, LOW);
      digitalWrite(PIN_LED_RED, LOW);
      digitalWrite(PIN_LED_YELLOW, blinkOn ? HIGH : LOW);
    }
    return;
  }

  if (currentAlertState == "time_up") {
    // หมดเวลาให้บริการ: ไฟแดงกะพริบเร็วทุก 300 ms (ไม่มีเสียง/Buzzer)
    if (now - lastBlinkMs >= 300) {
      lastBlinkMs = now;
      blinkOn = !blinkOn;
      digitalWrite(PIN_LED_GREEN, LOW);
      digitalWrite(PIN_LED_YELLOW, LOW);
      digitalWrite(PIN_LED_RED, blinkOn ? HIGH : LOW);
    }
    return;
  }
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_LED_GREEN, OUTPUT);
  pinMode(PIN_LED_YELLOW, OUTPUT);
  pinMode(PIN_LED_RED, OUTPUT);
  allLedsOff();

  connectWiFi();
  fetchBedStatus();
}

void loop() {
  unsigned long now = millis();
  if (now - lastPollMs >= POLL_INTERVAL_MS) {
    lastPollMs = now;
    fetchBedStatus();
  }
  updateLeds();
}
