/**
 * =========================================================
 *  Frontend — Real-Time Sensor Dashboard (Parametric)
 * =========================================================
 *
 *  Se conecta al servidor WebSocket, detecta dinámicamente
 *  los sensores y crea las tarjetas y gráficos en tiempo real.
 */

(() => {
  'use strict';

  // ─── Configuración ──────────────────────────────────────
  const MAX_DATA_POINTS = 30;      // Puntos visibles en la línea de tiempo
  const RECONNECT_DELAY = 3000;    // ms antes de reintentar conexión

  // ─── Estado dinámico de los sensores ────────────────────
  const sensorsState = new Map();  // key -> { colorBg, colorSolid, history: [] }
  const timeLabels = [];

  // Color palette para asignar a nuevos sensores de forma secuencial
  const PALETTE = [
    { solid: '#6366f1', bg: 'rgba(99, 102, 241, 0.18)' }, // Indigo
    { solid: '#06b6d4', bg: 'rgba(6, 182, 212, 0.18)' },  // Cyan
    { solid: '#f59e0b', bg: 'rgba(245, 158, 11, 0.18)' }, // Amber
    { solid: '#10b981', bg: 'rgba(16, 185, 129, 0.18)' }, // Emerald
    { solid: '#ec4899', bg: 'rgba(236, 72, 153, 0.18)' }, // Pink
    { solid: '#8b5cf6', bg: 'rgba(139, 92, 246, 0.18)' }, // Violet
    { solid: '#eab308', bg: 'rgba(234, 179, 8, 0.18)' },  // Yellow
    { solid: '#f43f5e', bg: 'rgba(244, 63, 94, 0.18)' },  // Rose
  ];

  // ─── DOM References ─────────────────────────────────────
  const $badge      = document.getElementById('connection-badge');
  const $clientNum  = document.getElementById('client-count-number');
  const $log        = document.getElementById('event-log');
  const $btnClear   = document.getElementById('btn-clear-chart');
  const $btnClearLog = document.getElementById('btn-clear-log');
  const $sensorCards = document.getElementById('sensor-cards');

  // ─── Inicializar Gráficos (Vacíos) ──────────────────────
  const lineCtx = document.getElementById('sensorChart').getContext('2d');
  const barCtx = document.getElementById('barChart').getContext('2d');

  const lineChart = new Chart(lineCtx, {
    type: 'line',
    data: { labels: timeLabels, datasets: [] },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          position: 'top',
          labels: {
            color: '#94a3b8',
            font: { family: "'Inter', sans-serif", size: 12, weight: 500 },
            usePointStyle: true, pointStyle: 'circle', padding: 18,
          },
        },
        tooltip: {
          backgroundColor: 'rgba(17, 24, 44, 0.92)', titleColor: '#e2e8f0', bodyColor: '#94a3b8',
          borderColor: 'rgba(99,102,241,0.3)', borderWidth: 1, cornerRadius: 8, padding: 12,
        },
      },
      scales: {
        x: { ticks: { color: '#64748b', font: { size: 10 }, maxRotation: 0 }, grid: { color: 'rgba(99,102,241,0.06)' } },
        y: { ticks: { color: '#64748b', font: { size: 11 } }, grid: { color: 'rgba(99,102,241,0.06)' }, beginAtZero: true },
      },
      animation: { duration: 400, easing: 'easeOutQuart' },
    },
  });

  const barChart = new Chart(barCtx, {
    type: 'bar',
    data: {
      labels: [],
      datasets: [{
        label: 'Valor actual',
        data: [],
        backgroundColor: [],
        borderColor: [],
        borderWidth: 2, borderRadius: 8, borderSkipped: false,
      }],
    },
    options: {
      responsive: true, maintainAspectRatio: false, indexAxis: 'y',
      plugins: { legend: { display: false }, tooltip: { backgroundColor: 'rgba(17, 24, 44, 0.92)', titleColor: '#e2e8f0', bodyColor: '#94a3b8', borderColor: 'rgba(99,102,241,0.3)', borderWidth: 1, padding: 12 } },
      scales: {
        x: { ticks: { color: '#64748b', font: { size: 11 } }, grid: { color: 'rgba(99,102,241,0.06)' }, beginAtZero: true },
        y: { ticks: { color: '#94a3b8', font: { size: 13, weight: 600 } }, grid: { display: false } },
      },
      animation: { duration: 350, easing: 'easeOutQuart' },
    },
  });

  // ─── Helpers ────────────────────────────────────────────
  function timeStr(date = new Date()) { return date.toLocaleTimeString('es', { hour12: false }); }

  function addLog(type, message) {
    const li = document.createElement('li');
    li.innerHTML = `<span class="log-time">${timeStr()}</span><span class="log-type ${type}">${type}</span><span>${message}</span>`;
    $log.prepend(li);
    while ($log.children.length > 50) $log.removeChild($log.lastChild);
  }

  function flashValue(el) { el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 400); }

  function createSensorCard(key, colorObj) {
    const card = document.createElement('div');
    card.className = 'sensor-card';
    card.id = `card-${key}`;
    card.dataset.sensor = key;
    
    // Un ícono genérico para sensores descubiertos automáticamente
    card.innerHTML = `
      <div class="card-icon" style="color: ${colorObj.solid}; background: ${colorObj.bg};">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 12h-4l-3 9L9 3l-3 9H2"/></svg>
      </div>
      <div class="card-body">
        <span class="card-label">${key.toUpperCase()}</span>
        <span class="card-value" id="value-${key}">—</span>
        <span class="card-unit">Auto-detected</span>
      </div>
      <div class="card-sparkline" id="spark-${key}"></div>
    `;
    $sensorCards.appendChild(card);
  }

  // ─── Parametric Logic: Registering new sensors ─────────
  function registerSensorIfNew(key) {
    if (sensorsState.has(key)) return;

    // Asignar color según el orden de llegada
    const colorIndex = sensorsState.size % PALETTE.length;
    const colorObj = PALETTE[colorIndex];

    // Inicializar estado interno y arr de datos alineados con los de tiempo actuales
    const initialHistory = Array(timeLabels.length).fill(null);
    sensorsState.set(key, { color: colorObj, history: initialHistory });

    // 1. Crear Tarjeta
    createSensorCard(key, colorObj);

    // 2. Añadir Dataset al Gráfico de Líneas
    lineChart.data.datasets.push({
      label: key.toUpperCase(),
      data: initialHistory,
      borderColor: colorObj.solid,
      backgroundColor: colorObj.bg,
      pointBackgroundColor: colorObj.solid,
      pointBorderColor: '#0b0f19',
      pointRadius: 3, pointHoverRadius: 6, borderWidth: 2.5, tension: 0.35, fill: true,
      _sensorKey: key // internal ref
    });

    // 3. Añadir barra al Gráfico de Barras
    const barDataset = barChart.data.datasets[0];
    barChart.data.labels.push(key.toUpperCase());
    barDataset.data.push(0);
    barDataset.backgroundColor.push(colorObj.bg);
    barDataset.borderColor.push(colorObj.solid);
    
    // Necesitamos que LineChart y BarChart recalcule la leyenda o la escala
    lineChart.update('none');
    barChart.update('none');
    
    addLog('system', `Sensor descubierto: ${key}`);
  }

  // ─── Process incoming sensor data ───────────────────────
  function handleSensorData(payload) {
    const now = timeStr();

    // ─── Interceptar GPS ───
    let hasGps = false;
    // Soporta varias nomenclaturas comunes
    const lat = payload.latitud ?? payload.lat ?? payload.gps_lat;
    const lng = payload.longitud ?? payload.lng ?? payload.gps_lng;

    if (lat !== undefined && lng !== undefined) {
      document.getElementById('gps-section').style.display = 'block';
      document.getElementById('gps-lat').textContent = Number(lat).toFixed(6);
      document.getElementById('gps-lng').textContent = Number(lng).toFixed(6);
      
      // Eliminarlos del payload para que no se generen como tarjetas / gráficas genéricas
      delete payload.latitud; delete payload.lat; delete payload.gps_lat;
      delete payload.longitud; delete payload.lng; delete payload.gps_lng;
      hasGps = true;
    }

    // Encontrar todas las llaves remanentes que sean numéricas en este frame
    const validKeys = Object.keys(payload).filter(k => typeof payload[k] === 'number');
    
    // Si solo venía el GPS, podemos terminar aquí el flujo
    if (validKeys.length === 0) {
      if (hasGps) addLog('data', `📍 GPS actualizado (Lat: ${lat.toFixed(4)}, Lng: ${lng.toFixed(4)})`);
      return;
    }

    // Registrar sensores nuevos
    validKeys.forEach(registerSensorIfNew);

    // Actualizar historial de tiempo
    timeLabels.push(now);
    if (timeLabels.length > MAX_DATA_POINTS) timeLabels.shift();

    let logVals = [];

    // Actualizar datos de cada sensor conocido
    sensorsState.forEach((state, key) => {
      let val = payload[key];
      // Si el sensor no vino en este payload, mantenemos el valor anterior (o null/0 dependiendo la lógica)
      if (val === undefined) {
        val = state.history.length > 0 ? state.history[state.history.length - 1] : 0;
      } else {
        logVals.push(`${key}: ${val}`);
      }

      // Línea de tiempo
      state.history.push(val);
      if (state.history.length > MAX_DATA_POINTS) state.history.shift();

      // UI Card
      const $val = document.getElementById(`value-${key}`);
      if ($val) {
        $val.textContent = val;
        flashValue($val);
      }
      
      // Gráfico de Barras (actualizar la posición correcta)
      const index = barChart.data.labels.indexOf(key.toUpperCase());
      if (index !== -1) {
        barChart.data.datasets[0].data[index] = val;
      }
    });

    // Sincronizar Datasets del lineChart con el state model
    lineChart.data.datasets.forEach(dataset => {
      const key = dataset._sensorKey;
      if (sensorsState.has(key)) {
        dataset.data = sensorsState.get(key).history;
      }
    });

    // Actualizar gráficos en pantalla
    lineChart.update();
    barChart.update();

    if (logVals.length > 0) {
      if (hasGps) {
        logVals.push(`Lat: ${Number(lat).toFixed(4)}`);
        logVals.push(`Lng: ${Number(lng).toFixed(4)}`);
      }
      addLog('data', logVals.join(' · '));
    } else if (hasGps) {
      addLog('data', `📍 GPS actualizado (Lat: ${Number(lat).toFixed(4)}, Lng: ${Number(lng).toFixed(4)})`);
    }
  }

  // ─── Conexión WebSocket ────────────────────────────────
  function setConnected(connected) {
    $badge.className = `badge ${connected ? 'badge-connected' : 'badge-disconnected'}`;
    $badge.innerHTML = `<span class="badge-dot"></span>${connected ? 'Conectado' : 'Desconectado'}`;
  }

  let ws = null;
  let reconnectTimer = null;

  function connectWebSocket() {
    const protocol = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(`${protocol}://${location.host}`);

    ws.addEventListener('open', () => {
      setConnected(true);
      addLog('connect', 'Conectado al servidor WebSocket.');
      fetchClientCount();
    });

    ws.addEventListener('message', (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'sensor_data' && msg.payload) {
          handleSensorData(msg.payload);
        } else if (msg.type === 'error') {
          addLog('error', msg.message);
        }
      } catch { /* ignore non-parseable */ }
    });

    ws.addEventListener('close', () => {
      setConnected(false);
      addLog('error', 'Conexión perdida. Reintentando…');
      clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(connectWebSocket, RECONNECT_DELAY);
    });
  }

  async function fetchClientCount() {
    try {
      const res = await fetch('/api/health');
      const data = await res.json();
      $clientNum.textContent = data.clients || 0;
    } catch {}
  }
  setInterval(fetchClientCount, 5000);

  // ─── Controles de la Interfaz ───────────────────────────
  $btnClear.addEventListener('click', () => {
    timeLabels.length = 0;
    sensorsState.forEach(state => state.history.fill(null));
    lineChart.update();
    barChart.data.datasets[0].data.fill(0);
    barChart.update();
  });

  $btnClearLog.addEventListener('click', () => $log.innerHTML = '');

  document.getElementById('footer-year').textContent = new Date().getFullYear();

  // ─── Init ──────────────────────────────────────────────
  connectWebSocket();
})();
