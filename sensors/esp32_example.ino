/**
 * ===============================================================
 *  Ejemplo de código Arduino para ESP32
 *  Envía datos de sensores al servidor WebSocket en formato JSON
 * ===============================================================
 *
 *  Dependencias (instalar desde el Library Manager de Arduino IDE):
 *    - ArduinoJson        (by Benoît Blanchon)
 *    - WebSockets         (by Markus Sattler)
 *
 *  Configurar SSID, PASSWORD y SERVER_IP antes de compilar.
 */

#include <WiFi.h>
#include <WebSocketsClient.h>
#include <ArduinoJson.h>

// ─── Configuración WiFi ─────────────────────────────────────
const char* SSID     = "TU_RED_WIFI";
const char* PASSWORD = "TU_CONTRASEÑA";

// ─── Configuración del servidor WebSocket ───────────────────
const char* SERVER_IP   = "192.168.1.100";  // IP de tu PC/servidor
const uint16_t SERVER_PORT = 3000;

// ─── Intervalo de envío (ms) ────────────────────────────────
const unsigned long SEND_INTERVAL = 2000;

// ─── Pines de sensores analógicos ───────────────────────────
const int SENSOR1_PIN = 34;  // ej. Temperatura (LM35 o NTC)
const int SENSOR2_PIN = 35;  // ej. Humedad
const int SENSOR3_PIN = 32;  // ej. Luz (LDR)

WebSocketsClient webSocket;
unsigned long lastSendTime = 0;

// ─── Callback de eventos WebSocket ──────────────────────────
void webSocketEvent(WStype_t type, uint8_t* payload, size_t length) {
  switch (type) {
    case WStype_DISCONNECTED:
      Serial.println("[WS] Desconectado");
      break;

    case WStype_CONNECTED:
      Serial.printf("[WS] Conectado a ws://%s:%d\n", SERVER_IP, SERVER_PORT);
      break;

    case WStype_TEXT:
      Serial.printf("[WS] Mensaje recibido: %s\n", payload);
      break;

    case WStype_ERROR:
      Serial.println("[WS] Error de conexión");
      break;

    default:
      break;
  }
}

// ─── Leer sensores y construir JSON ─────────────────────────
String buildSensorJSON() {
  // Leer valores analógicos (0-4095 en ESP32)
  int raw1 = analogRead(SENSOR1_PIN);
  int raw2 = analogRead(SENSOR2_PIN);
  int raw3 = analogRead(SENSOR3_PIN);

  // Convertir a unidades reales (ajustar según tu sensor)
  float sensor1 = (raw1 / 4095.0) * 50.0;   // Ej: 0-50 °C
  float sensor2 = (raw2 / 4095.0) * 100.0;  // Ej: 0-100 % humedad
  float sensor3 = (raw3 / 4095.0) * 40.0;   // Ej: 0-40 (intensidad luz)

  // Construir JSON con ArduinoJson
  StaticJsonDocument<128> doc;
  doc["sensor1"] = round(sensor1 * 10.0) / 10.0;
  doc["sensor2"] = round(sensor2 * 10.0) / 10.0;
  doc["sensor3"] = round(sensor3 * 10.0) / 10.0;

  String output;
  serializeJson(doc, output);
  return output;
}

// ─── Setup ──────────────────────────────────────────────────
void setup() {
  Serial.begin(115200);
  Serial.println("\n=== ESP32 Sensor WebSocket Client ===\n");

  // Conectar a WiFi
  WiFi.begin(SSID, PASSWORD);
  Serial.print("Conectando a WiFi");
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }
  Serial.printf("\nConectado! IP: %s\n", WiFi.localIP().toString().c_str());

  // Iniciar WebSocket
  webSocket.begin(SERVER_IP, SERVER_PORT, "/");
  webSocket.onEvent(webSocketEvent);
  webSocket.setReconnectInterval(3000);  // Reintentar cada 3 s
}

// ─── Loop ───────────────────────────────────────────────────
void loop() {
  webSocket.loop();

  unsigned long now = millis();
  if (now - lastSendTime >= SEND_INTERVAL) {
    lastSendTime = now;

    if (webSocket.isConnected()) {
      String json = buildSensorJSON();
      webSocket.sendTXT(json);
      Serial.printf("📤 Enviado: %s\n", json.c_str());
    }
  }
}
