/**
 * ==========================================================
 *  Servidor WebSocket + Express — Real-Time Sensor Dashboard
 * ==========================================================
 *
 *  • Sirve el frontend estático desde /public.
 *  • Escucha conexiones WebSocket en el mismo puerto.
 *  • Recibe datos JSON del ESP32 (o del simulador) y los
 *    retransmite a todos los clientes conectados.
 *  • Valida que cada campo de sensor sea numérico.
 */

const express = require('express');
const http = require('http');
const path = require('path');
const { WebSocketServer, WebSocket } = require('ws');

// ─── Configuración ──────────────────────────────────────────
const PORT = process.env.PORT || 3000;

const app = express();
const server = http.createServer(app);

// Servir archivos estáticos del frontend
app.use(express.static(path.join(__dirname, '..', 'public')));

// ─── WebSocket Server ───────────────────────────────────────
const wss = new WebSocketServer({ server });

/**
 * Almacena el último paquete de datos recibido para enviarlo
 * inmediatamente a los clientes que se conecten después.
 */
let latestData = null;

/**
 * Valida que el payload contenga solo valores numéricos
 * en los campos que empiecen con "sensor".
 *
 * @param {object} data — Objeto parseado del JSON recibido.
 * @returns {{ valid: boolean, errors: string[] }}
 */
function validateSensorData(data) {
  const errors = [];

  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    return { valid: false, errors: ['El payload debe ser un objeto JSON.'] };
  }

  // Filtramos cualquier clave cuyo valor sea un número válido
  const sensorKeys = Object.keys(data).filter((k) => typeof data[k] === 'number' && !Number.isNaN(data[k]));

  if (sensorKeys.length === 0) {
    errors.push('El payload no contiene ningún valor numérico válido.');
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Envía un mensaje a todos los clientes conectados.
 *
 * @param {string} message — Texto (JSON stringificado) a difundir.
 */
function broadcast(message) {
  wss.clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(message);
    }
  });
}

// ─── Manejo de conexiones ───────────────────────────────────
wss.on('connection', (ws, req) => {
  const ip = req.socket.remoteAddress;
  console.log(`[WS] Nueva conexión desde ${ip}  (total: ${wss.clients.size})`);

  // Enviar último dato conocido al cliente que se acaba de conectar
  if (latestData) {
    ws.send(JSON.stringify({ type: 'sensor_data', payload: latestData }));
  }

  ws.on('message', (raw) => {
    let data;

    try {
      data = JSON.parse(raw);
    } catch {
      ws.send(JSON.stringify({ type: 'error', message: 'JSON inválido.' }));
      return;
    }

    // Validar datos de sensor
    const { valid, errors } = validateSensorData(data);

    if (!valid) {
      ws.send(JSON.stringify({ type: 'error', message: errors.join(' ') }));
      console.warn(`[WS] Datos inválidos desde ${ip}:`, errors);
      return;
    }

    // Almacenar y retransmitir
    latestData = data;
    const envelope = JSON.stringify({
      type: 'sensor_data',
      payload: data,
      timestamp: Date.now(),
    });

    console.log(`[WS] Datos recibidos de ${ip}:`, data);
    broadcast(envelope);
  });

  ws.on('close', () => {
    console.log(`[WS] Desconexión de ${ip}  (total: ${wss.clients.size})`);
  });

  ws.on('error', (err) => {
    console.error(`[WS] Error en conexión ${ip}:`, err.message);
  });
});

// ─── REST: Health check ─────────────────────────────────────
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    clients: wss.clients.size,
    latestData,
  });
});

// ─── Iniciar servidor ───────────────────────────────────────
server.listen(PORT, () => {
  console.log(`\n🚀  Servidor corriendo en http://localhost:${PORT}`);
  console.log(`📡  WebSocket escuchando en ws://localhost:${PORT}\n`);
});
