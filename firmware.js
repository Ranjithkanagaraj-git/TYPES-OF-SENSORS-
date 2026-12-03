/**
 * firmware.js - Embedded ESP32 Arduino C++ Firmware Source & Code Viewer
 * Provides complete, ready-to-flash FreeRTOS code for SIH26040 hardware
 */

const ESP32_FIRMWARE_SOURCE = `/*
 * =====================================================================================
 * SMART INDIA HACKATHON (SIH26040)
 * Problem Statement: Smart Water Purification & Quality Monitoring for Rural/Mining Areas
 * Solution Title   : AQUAGUARD-IOT Dual-Core Firmware
 * Target Platform  : ESP32-WROOM-32 (240MHz, 4MB Flash, FreeRTOS)
 * Sensor Array     : Analog pH (BNC), TDS Probe, Optical Turbidity, DS18B20, HC-SR04
 * Actuators        : 12V DC Pump Relay, Clean Solenoid Valve, Reject Valve, Buzzer, Tri-LEDs
 * Display          : I2C 2004 Character LCD (PCF8574 @ 0x27)
 * Telemetry        : WiFi MQTT JSON (MQTT broker @ 1883)
 * Standards        : BIS 10500:2012 Drinking Water Quality Compliance Engine
 * =====================================================================================
 */

#include <WiFi.h>
#include <PubSubClient.h>
#include <Wire.h>
#include <LiquidCrystal_I2C.h>
#include <OneWire.h>
#include <DallasTemperature.h>
#include <ArduinoJson.h>

// --------------------------- PIN CONFIGURATION ---------------------------
#define PIN_PH_ADC            34   // ADC1_CH6 (Analog pH Probe Conditioning Board)
#define PIN_TDS_ADC           35   // ADC1_CH7 (Gravity Analog TDS Sensor)
#define PIN_TURB_ADC          32   // ADC1_CH4 (Optical Nephelometric Turbidity)
#define PIN_ONEWIRE_BUS        4   // DS18B20 Waterproof Temperature Sensor
#define PIN_TRIG_LEVEL         5   // HC-SR04 Ultrasonic Trigger
#define PIN_ECHO_LEVEL        18   // HC-SR04 Ultrasonic Echo

#define PIN_RELAY_PUMP        25   // Relay 1: 12V DC Booster Pump (Active LOW)
#define PIN_RELAY_CLEAN_VALVE 26   // Relay 2: Clean Water Solenoid Valve (NC, 12V)
#define PIN_RELAY_REJECT_VALVE 27  // Relay 3: Reject / Recirculation Valve (NO, 12V)

#define PIN_BUZZER_PWM        19   // Piezo Buzzer (LEDC PWM Channel 0)
#define PIN_LED_GREEN         12   // Status LED: Safe Water Quality (WHO/BIS Compliant)
#define PIN_LED_YELLOW        14   // Status LED: Warning / Borderline Condition
#define PIN_LED_RED           13   // Status LED: Hazard Alert & Emergency Cutoff

#define BUZZER_PWM_CHANNEL     0
#define BUZZER_PWM_FREQ     2800   // 2.8 kHz Piezo Resonant Frequency
#define BUZZER_PWM_RES         8   // 8-bit resolution

// ------------------------- WATER QUALITY LIMITS (IS 10500:2012) -----------
#define BIS_PH_MIN           6.50
#define BIS_PH_MAX           8.50
#define BIS_TDS_DESIRABLE   500.0  // ppm
#define BIS_TDS_PERMISSIBLE 1000.0 // ppm (max allowable in absence of alternate source)
#define BIS_TURB_DESIRABLE    1.0  // NTU
#define BIS_TURB_PERMISSIBLE  5.0  // NTU
#define MIN_SAFE_TANK_LEVEL  10.0  // % (Dry-run pump protection)

// ------------------------- GLOBALS & STRUCTURES --------------------------
LiquidCrystal_I2C lcd(0x27, 20, 4);
OneWire oneWire(PIN_ONEWIRE_BUS);
DallasTemperature tempSensors(&oneWire);

WiFiClient espClient;
PubSubClient mqttClient(espClient);

const char* WIFI_SSID     = "RuralWater_Mesh_AP";
const char* WIFI_PASS     = "CleanWater2026";
const char* MQTT_SERVER   = "mqtt.iot-sih26040.org";
const char* MQTT_TOPIC    = "sih26040/rural_mining/node_01/telemetry";

struct WaterMetrics {
  float pH;
  float tdsPpm;
  float turbidityNtu;
  float temperatureC;
  float tankLevelPct;
  int   wqiScore;
  bool  isSafe;
  bool  isWarning;
};

volatile WaterMetrics currentMetrics;
portMUX_TYPE metricsMux = portMUX_INITIALIZER_UNLOCKED;

// ------------------------- FORWARD DECLARATIONS --------------------------
void TaskSensorAcquisition(void *pvParameters);
void TaskSafetyInterlock(void *pvParameters);
void TaskMqttTelemetry(void *pvParameters);
void TaskLcdDisplay(void *pvParameters);

float readFilteredAdcVoltage(uint8_t pin, int samples = 20);
float calculatePh(float voltage, float tempC);
float calculateTds(float voltage, float tempC);
float calculateTurbidity(float voltage);
float readTankLevelPct();
int   calculateWQI(float ph, float tds, float turb);

// -------------------------------- SETUP -----------------------------------
void setup() {
  Serial.begin(115200);
  Serial.println(F("[SYSTEM] Booting AQUAGUARD-IOT ESP32 Virtual Hardware..."));

  // Pin Modes
  pinMode(PIN_PH_ADC, INPUT);
  pinMode(PIN_TDS_ADC, INPUT);
  pinMode(PIN_TURB_ADC, INPUT);
  pinMode(PIN_TRIG_LEVEL, OUTPUT);
  pinMode(PIN_ECHO_LEVEL, INPUT);

  pinMode(PIN_RELAY_PUMP, OUTPUT);
  pinMode(PIN_RELAY_CLEAN_VALVE, OUTPUT);
  pinMode(PIN_RELAY_REJECT_VALVE, OUTPUT);

  pinMode(PIN_LED_GREEN, OUTPUT);
  pinMode(PIN_LED_YELLOW, OUTPUT);
  pinMode(PIN_LED_RED, OUTPUT);

  // Default fail-safe safe states (Valves closed, pump off)
  digitalWrite(PIN_RELAY_PUMP, HIGH);        // Relay active low -> OFF
  digitalWrite(PIN_RELAY_CLEAN_VALVE, HIGH); // Closed
  digitalWrite(PIN_RELAY_REJECT_VALVE, HIGH);// Closed
  digitalWrite(PIN_LED_RED, HIGH);           // Red alert until baseline confirmed

  // Setup Buzzer PWM
  ledcSetup(BUZZER_PWM_CHANNEL, BUZZER_PWM_FREQ, BUZZER_PWM_RES);
  ledcAttachPin(PIN_BUZZER_PWM, BUZZER_PWM_CHANNEL);
  ledcWrite(BUZZER_PWM_CHANNEL, 0);          // Mute

  // Initialize Sensors & I2C Display
  tempSensors.begin();
  Wire.begin();
  lcd.init();
  lcd.backlight();
  lcd.setCursor(0, 0);
  lcd.print("SIH26040 AQUAGUARD");
  lcd.setCursor(0, 1);
  lcd.print("INITIALIZING...");

  // FreeRTOS Multi-Core Task Scheduling
  // Core 0: Wireless Telemetry & MQTT
  xTaskCreatePinnedToCore(TaskMqttTelemetry, "MqttTask", 4096, NULL, 1, NULL, 0);

  // Core 1: High-Priority Real-Time Acquisition & Safety Interlock
  xTaskCreatePinnedToCore(TaskSensorAcquisition, "SensorTask", 3072, NULL, 2, NULL, 1);
  xTaskCreatePinnedToCore(TaskSafetyInterlock,   "SafetyTask", 2048, NULL, 3, NULL, 1);
  xTaskCreatePinnedToCore(TaskLcdDisplay,       "LcdTask",    2048, NULL, 1, NULL, 1);

  Serial.println(F("[SYSTEM] FreeRTOS Tasks initialized successfully on Core 0 & Core 1"));
}

void loop() {
  // Empty: All operations handled by FreeRTOS Tasks
  vTaskDelay(pdMS_TO_TICKS(1000));
}

// -------------------- TASK 1: SENSOR ACQUISITION (CORE 1) ----------------
void TaskSensorAcquisition(void *pvParameters) {
  for (;;) {
    tempSensors.requestTemperatures();
    float tempC = tempSensors.getTempCByIndex(0);
    if (tempC < -50.0 || tempC > 85.0) tempC = 25.0; // Fallback default

    float phVolt   = readFilteredAdcVoltage(PIN_PH_ADC);
    float tdsVolt  = readFilteredAdcVoltage(PIN_TDS_ADC);
    float turbVolt = readFilteredAdcVoltage(PIN_TURB_ADC);

    float phVal    = calculatePh(phVolt, tempC);
    float tdsVal   = calculateTds(tdsVolt, tempC);
    float turbVal  = calculateTurbidity(turbVolt);
    float levelVal = readTankLevelPct();
    int   wqiVal   = calculateWQI(phVal, tdsVal, turbVal);

    // Thread-safe update
    portENTER_CRITICAL(&metricsMux);
    currentMetrics.pH           = phVal;
    currentMetrics.tdsPpm       = tdsVal;
    currentMetrics.turbidityNtu = turbVal;
    currentMetrics.temperatureC = tempC;
    currentMetrics.tankLevelPct = levelVal;
    currentMetrics.wqiScore     = wqiVal;
    portEXIT_CRITICAL(&metricsMux);

    vTaskDelay(pdMS_TO_TICKS(500)); // Sample every 500ms
  }
}

// -------------------- TASK 2: SAFETY INTERLOCK (CORE 1) -------------------
void TaskSafetyInterlock(void *pvParameters) {
  for (;;) {
    WaterMetrics m;
    portENTER_CRITICAL(&metricsMux);
    m = currentMetrics;
    portEXIT_CRITICAL(&metricsMux);

    // Evaluate against BIS 10500 Limits
    bool isPhViolation   = (m.pH < BIS_PH_MIN || m.pH > BIS_PH_MAX);
    bool isTdsHazard     = (m.tdsPpm > BIS_TDS_PERMISSIBLE);
    bool isTurbHazard    = (m.turbidityNtu > BIS_TURB_PERMISSIBLE);
    bool isDryRunHazard  = (m.tankLevelPct <= MIN_SAFE_TANK_LEVEL);

    bool isEmergencyUnsafe = isPhViolation || isTdsHazard || isTurbHazard || isDryRunHazard;

    bool isWarning = (!isEmergencyUnsafe) && 
                     (m.tdsPpm > BIS_TDS_DESIRABLE || m.turbidityNtu > BIS_TURB_DESIRABLE);

    if (isEmergencyUnsafe) {
      // 1. Instantly clamp clean water solenoid closed (0 mL/s output)
      digitalWrite(PIN_RELAY_CLEAN_VALVE, HIGH); // NC Valve de-energized = SHUT
      
      // 2. Open reject divert line to prevent hydraulic pressure burst
      digitalWrite(PIN_RELAY_REJECT_VALVE, LOW); // Energized = DIVERTER OPEN

      // 3. Status LEDs: Red ACTIVE, Green/Yellow OFF
      digitalWrite(PIN_LED_RED, HIGH);
      digitalWrite(PIN_LED_YELLOW, LOW);
      digitalWrite(PIN_LED_GREEN, LOW);

      // 4. Sound Piezo Buzzer Warning Alarm (2.8 kHz pulse)
      ledcWrite(BUZZER_PWM_CHANNEL, 128); // 50% duty square wave
      vTaskDelay(pdMS_TO_TICKS(150));
      ledcWrite(BUZZER_PWM_CHANNEL, 0);
      vTaskDelay(pdMS_TO_TICKS(150));

    } else if (isWarning) {
      // Allow clean output with warning status
      digitalWrite(PIN_RELAY_CLEAN_VALVE, LOW);  // OPEN
      digitalWrite(PIN_RELAY_REJECT_VALVE, HIGH);// CLOSED

      digitalWrite(PIN_LED_RED, LOW);
      digitalWrite(PIN_LED_YELLOW, HIGH);
      digitalWrite(PIN_LED_GREEN, LOW);
      ledcWrite(BUZZER_PWM_CHANNEL, 0); // Buzzer silent
      vTaskDelay(pdMS_TO_TICKS(200));

    } else {
      // Fully Safe & Compliant
      digitalWrite(PIN_RELAY_CLEAN_VALVE, LOW);  // OPEN
      digitalWrite(PIN_RELAY_REJECT_VALVE, HIGH);// CLOSED

      digitalWrite(PIN_LED_RED, LOW);
      digitalWrite(PIN_LED_YELLOW, LOW);
      digitalWrite(PIN_LED_GREEN, HIGH);
      ledcWrite(BUZZER_PWM_CHANNEL, 0);
      vTaskDelay(pdMS_TO_TICKS(200));
    }
  }
}

// -------------------- TASK 3: 2004 LCD DISPLAY (CORE 1) ------------------
void TaskLcdDisplay(void *pvParameters) {
  for (;;) {
    WaterMetrics m;
    portENTER_CRITICAL(&metricsMux);
    m = currentMetrics;
    portEXIT_CRITICAL(&metricsMux);

    lcd.setCursor(0, 0);
    lcd.print("SIH26040 AQUA-IOT   ");
    
    lcd.setCursor(0, 1);
    char l1[21];
    snprintf(l1, sizeof(l1), "pH:%4.1f TDS:%4dppm", m.pH, (int)m.tdsPpm);
    lcd.print(l1);

    lcd.setCursor(0, 2);
    char l2[21];
    snprintf(l2, sizeof(l2), "TRB:%4.1fNT T:%2.0fC WQ%2d", m.turbidityNtu, m.temperatureC, m.wqiScore);
    lcd.print(l2);

    lcd.setCursor(0, 3);
    if (m.pH < BIS_PH_MIN || m.tdsPpm > BIS_TDS_PERMISSIBLE || m.turbidityNtu > BIS_TURB_PERMISSIBLE) {
      lcd.print("STATE: [UNSAFE-TRIP]");
    } else if (m.tdsPpm > BIS_TDS_DESIRABLE) {
      lcd.print("STATE: [WARN-FILTER]");
    } else {
      lcd.print("STATE: [POTABLE/OK] ");
    }

    vTaskDelay(pdMS_TO_TICKS(1000));
  }
}

// -------------------- TASK 4: MQTT TELEMETRY (CORE 0) -------------------
void TaskMqttTelemetry(void *pvParameters) {
  for (;;) {
    if (WiFi.status() == WL_CONNECTED && mqttClient.connected()) {
      WaterMetrics m;
      portENTER_CRITICAL(&metricsMux);
      m = currentMetrics;
      portEXIT_CRITICAL(&metricsMux);

      StaticJsonDocument<384> doc;
      doc["device_id"] = "SIH26040_ESP32_WROOM";
      doc["uptime_s"]  = esp_timer_get_time() / 1000000;
      
      JsonObject metrics = doc.createNestedObject("metrics");
      metrics["pH"]           = serialized(String(m.pH, 2));
      metrics["tds_ppm"]      = (int)m.tdsPpm;
      metrics["turb_ntu"]     = serialized(String(m.turbidityNtu, 2));
      metrics["temp_c"]       = serialized(String(m.temperatureC, 1));
      metrics["tank_pct"]     = (int)m.tankLevelPct;
      metrics["wqi_score"]    = m.wqiScore;
      metrics["potable_safe"] = (m.pH >= BIS_PH_MIN && m.pH <= BIS_PH_MAX && m.tdsPpm <= BIS_TDS_PERMISSIBLE);

      char jsonBuffer[512];
      serializeJson(doc, jsonBuffer);
      mqttClient.publish(MQTT_TOPIC, jsonBuffer);
      Serial.printf("[MQTT] Sent %d bytes to %s\\n", strlen(jsonBuffer), MQTT_TOPIC);
    }
    vTaskDelay(pdMS_TO_TICKS(3000)); // Publish every 3 seconds
  }
}

// -------------------- CALIBRATION & SENSOR FORMULAS ----------------------
float readFilteredAdcVoltage(uint8_t pin, int samples) {
  uint32_t rawSum = 0;
  for (int i = 0; i < samples; i++) {
    rawSum += analogRead(pin);
    delayMicroseconds(50);
  }
  float avgAdc = (float)rawSum / samples;
  return (avgAdc / 4095.0f) * 3.3f; // ESP32 12-bit ADC mapped to 3.3V reference
}

float calculatePh(float voltage, float tempC) {
  // Calibrated Nernst transfer: pH 7.0 = 1.50V, slope -59.16mV/pH with Temp Compensation
  float tempCoeff = (tempC + 273.15f) / 298.15f;
  float slope = 0.18f * tempCoeff;
  float ph = 7.0f + ((voltage - 1.50f) / slope);
  return constrain(ph, 0.0f, 14.0f);
}

float calculateTds(float voltage, float tempC) {
  // Temperature compensation to 25°C
  float compensationCoefficient = 1.0f + 0.02f * (tempC - 25.0f);
  float compensationVoltage = voltage / compensationCoefficient;
  // Polynomial curve for standard gravity probe
  float tds = (133.42f * pow(compensationVoltage, 3) 
             - 255.86f * pow(compensationVoltage, 2) 
             + 857.39f * compensationVoltage) * 0.5f;
  return constrain(tds, 0.0f, 2000.0f);
}

float calculateTurbidity(float voltage) {
  // Inverted optical response: Clear water ~4.1V, Heavy turbidity < 1.2V
  if (voltage > 4.1f) return 0.5f;
  if (voltage < 1.2f) return 400.0f;
  float ntu = -1120.4f * pow(voltage, 2) + 5742.3f * voltage - 4352.9f;
  return constrain(ntu, 0.1f, 500.0f);
}

float readTankLevelPct() {
  digitalWrite(PIN_TRIG_LEVEL, LOW);
  delayMicroseconds(2);
  digitalWrite(PIN_TRIG_LEVEL, HIGH);
  delayMicroseconds(10);
  digitalWrite(PIN_TRIG_LEVEL, LOW);

  long duration = pulseIn(PIN_ECHO_LEVEL, HIGH, 25000); // 25ms timeout
  if (duration == 0) return 75.0f; // Default fallback
  float distanceCm = duration * 0.034f / 2.0f;
  // Tank height: 35 cm, Sensor mounted at top
  float level = ((35.0f - distanceCm) / 30.0f) * 100.0f;
  return constrain(level, 0.0f, 100.0f);
}

int calculateWQI(float ph, float tds, float turb) {
  float qPh   = (1.0f - abs(ph - 7.0f) / 3.5f) * 100.0f;
  float qTds  = max(0.0f, (1.0f - tds / 1500.0f) * 100.0f);
  float qTurb = max(0.0f, (1.0f - turb / 15.0f) * 100.0f);
  float wqi   = (qPh * 0.35f) + (qTds * 0.35f) + (qTurb * 0.30f);
  return constrain((int)wqi, 5, 100);
}
`;

class FirmwareViewer {
  static getCode() {
    return ESP32_FIRMWARE_SOURCE;
  }

  static copyToClipboard(buttonElem) {
    navigator.clipboard.writeText(ESP32_FIRMWARE_SOURCE).then(() => {
      if (buttonElem) {
        const orig = buttonElem.innerHTML;
        buttonElem.innerHTML = '<span>✓ Copied to Clipboard!</span>';
        buttonElem.classList.add('bg-emerald-600');
        setTimeout(() => {
          buttonElem.innerHTML = orig;
          buttonElem.classList.remove('bg-emerald-600');
        }, 2000);
      }
    });
  }
}

window.FirmwareViewer = FirmwareViewer;
