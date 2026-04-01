/**
 * =========================================================
 *  Simulador de ESP32 paramétrico
 * =========================================================
 *
 *  Genera valores aleatorios para N sensores y los envía
 *  al servidor WebSocket cada 2 segundos.
 *
 *  Puedes cambiar la configuración debajo para probar
 *  la creación dinámica en el dashboard.
 */

const WebSocket = require('ws');

const SERVER_URL = process.env.WS_URL || 'ws://localhost:3000';
const INTERVAL_MS = 2000;

// ─── Configuración de sensores dinámicos ────────────────────
// Puedes agregar o quitar campos aquí y el frontend se adaptará automáticamente.
const SENSORS_CONFIG = {
  temperatura: { min: 15, max: 40 },
  humedad: { min: 30, max: 90 },
  presion: { min: 30, max: 80 },
  luz: { min: 10, max: 100 },
  // bateria:     { min: 3.2, max: 4.2 },
};

function randomInRange(min, max) {
  return Math.round((Math.random() * (max - min) + min) * 10) / 10;
}

function generateSensorData() {
  const data = {};
  for (const [key, range] of Object.entries(SENSORS_CONFIG)) {
    data[key] = randomInRange(range.min, range.max);
  }
  
  // Agregar GPS simulado fluctuando levemente alrededor de Bogotá
  data.latitud = 4.6097 + (Math.random() * 0.001 - 0.0005);
  data.longitud = -74.0817 + (Math.random() * 0.001 - 0.0005);

  return data;
}

// ─── Conexión al servidor ────────────────────────────────────
let reconnectTimeout = null;

function connect() {
  console.log(`⏳  Conectando a ${SERVER_URL} …`);
  const ws = new WebSocket(SERVER_URL);

  ws.on('open', () => {
    console.log('✅  Conectado al servidor WebSocket.\n');

    const interval = setInterval(() => {
      if (ws.readyState !== WebSocket.OPEN) {
        clearInterval(interval);
        return;
      }

      const data = generateSensorData();
      ws.send(JSON.stringify(data));
      console.log('📤  Enviado:', data);
    }, INTERVAL_MS);
  });

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw);
      if (msg.type === 'error') {
        console.warn('⚠️   Error del servidor:', msg.message);
      }
    } catch { }
  });

  ws.on('close', () => {
    console.log('\n🔌  Desconectado. Reintentando en 3 s …');
    reconnectTimeout = setTimeout(connect, 3000);
  });

  ws.on('error', (err) => {
    console.error('❌  Error:', err.message);
  });
}

process.on('SIGINT', () => {
  clearTimeout(reconnectTimeout);
  console.log('\n👋  Simulador detenido.');
  process.exit(0);
});

connect();
