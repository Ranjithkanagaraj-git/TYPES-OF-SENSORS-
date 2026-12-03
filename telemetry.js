/**
 * telemetry.js - Real-Time IoT Analytics, BIS 10500 Compliance & Serial Monitor
 * For SIH26040 Smart Water Purification & Quality Monitoring
 */

class TelemetryDashboard {
  constructor(sim) {
    this.sim = sim;
    this.historyLength = 40;
    this.history = {
      ph: Array(40).fill(7.2),
      tds: Array(40).fill(180),
      turb: Array(40).fill(0.8)
    };
    this.chartCanvas = null;
    this.chartCtx = null;
    this.serialLogs = [];
    this.serialAutoScroll = true;
    this.lastLogTime = 0;
  }

  init() {
    this.chartCanvas = document.getElementById('telemetryChartCanvas');
    if (this.chartCanvas) {
      this.chartCtx = this.chartCanvas.getContext('2d');
      this.resizeChart();
      window.addEventListener('resize', () => this.resizeChart());
    }

    // Telemetry sampling timer (every 1 second)
    setInterval(() => {
      this.recordSample();
      this.renderCharts();
      this.updateBisCompliance();
      this.updateWqiGauge();
    }, 1000);

    // ESP32 Serial Monitor packet generator (every 1.5 seconds)
    setInterval(() => {
      this.emitSerialPacket();
    }, 1500);
  }

  resizeChart() {
    if (!this.chartCanvas) return;
    const rect = this.chartCanvas.parentElement.getBoundingClientRect();
    this.chartCanvas.width = rect.width;
    this.chartCanvas.height = rect.height;
    this.renderCharts();
  }

  recordSample() {
    this.history.ph.shift();
    this.history.ph.push(this.sim.treated.pH);

    this.history.tds.shift();
    this.history.tds.push(this.sim.treated.tds);

    this.history.turb.shift();
    this.history.turb.push(this.sim.treated.turbidity);
  }

  /**
   * Multi-track Canvas Line Chart showing pH, TDS, and Turbidity trends
   */
  renderCharts() {
    if (!this.chartCtx || !this.chartCanvas) return;
    const ctx = this.chartCtx;
    const w = this.chartCanvas.width;
    const h = this.chartCanvas.height;

    ctx.clearRect(0, 0, w, h);

    // Grid lines
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.07)';
    ctx.lineWidth = 1;
    for (let y = 20; y < h; y += 35) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // 1. Draw TDS Track (Cyan line, normalized to 0-2000 ppm)
    this.drawChartLine(ctx, this.history.tds, 0, 1800, '#06b6d4', 'TDS (ppm)', 2);

    // 2. Draw pH Track (Emerald line, normalized to 0-14 pH)
    this.drawChartLine(ctx, this.history.ph, 4, 10, '#10b981', 'pH', 2);

    // 3. Draw Turbidity Track (Amber line, normalized to 0-20 NTU)
    this.drawChartLine(ctx, this.history.turb, 0, 20, '#f59e0b', 'Turbidity (NTU)', 2);
  }

  drawChartLine(ctx, data, minVal, maxVal, color, label, lineWidth = 2) {
    const w = this.chartCanvas.width;
    const h = this.chartCanvas.height;
    const padding = 15;
    const plotH = h - padding * 2;
    const stepX = w / (data.length - 1);

    ctx.beginPath();
    ctx.lineWidth = lineWidth;
    ctx.strokeStyle = color;

    data.forEach((val, i) => {
      const norm = Math.max(0, Math.min(1, (val - minVal) / (maxVal - minVal)));
      const x = i * stepX;
      const y = h - padding - norm * plotH;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    // Pulse dot at latest data point
    const latestVal = data[data.length - 1];
    const latestNorm = Math.max(0, Math.min(1, (latestVal - minVal) / (maxVal - minVal)));
    const lx = w - 1;
    const ly = h - padding - latestNorm * plotH;
    ctx.beginPath();
    ctx.arc(lx, ly, 4, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  }

  /**
   * Water Quality Index (WQI) Dial and Gauge
   */
  updateWqiGauge() {
    const wqiVal = this.sim.treated.wqi;
    const wqiElem = document.getElementById('wqiValue');
    const wqiBar = document.getElementById('wqiBar');
    const wqiLabel = document.getElementById('wqiCategory');

    if (wqiElem) wqiElem.textContent = wqiVal;
    if (wqiBar) {
      wqiBar.style.width = `${wqiVal}%`;
      if (wqiVal >= 85) {
        wqiBar.className = 'h-3 rounded-full transition-all duration-500 bg-emerald-500 shadow-emerald-500/50 shadow-lg';
        if (wqiLabel) wqiLabel.textContent = 'EXCELLENT (Pristine Potable)';
      } else if (wqiVal >= 70) {
        wqiBar.className = 'h-3 rounded-full transition-all duration-500 bg-teal-500 shadow-teal-500/50 shadow-lg';
        if (wqiLabel) wqiLabel.textContent = 'GOOD (Safe for Drinking)';
      } else if (wqiVal >= 50) {
        wqiBar.className = 'h-3 rounded-full transition-all duration-500 bg-amber-500 shadow-amber-500/50 shadow-lg';
        if (wqiLabel) wqiLabel.textContent = 'FAIR / WARNING (Marginal)';
      } else {
        wqiBar.className = 'h-3 rounded-full transition-all duration-500 bg-rose-600 shadow-rose-600/50 shadow-lg';
        if (wqiLabel) wqiLabel.textContent = 'UNFIT FOR CONSUMPTION (Hazardous)';
      }
    }
  }

  /**
   * Evaluates IS 10500:2012 Drinking Water Standard Compliance
   */
  updateBisCompliance() {
    const t = this.sim.treated;

    // pH: 6.5 - 8.5
    const phPass = t.pH >= 6.5 && t.pH <= 8.5;
    const phWarn = (t.pH >= 6.0 && t.pH < 6.5) || (t.pH > 8.5 && t.pH <= 9.0);
    this.setCheckStatus('bisPhStatus', phPass ? 'PASS' : (phWarn ? 'WARN' : 'FAIL'), phPass ? 'text-emerald-400' : (phWarn ? 'text-amber-400' : 'text-rose-500'));

    // TDS: < 500 Desirable, < 2000 Permissible
    const tdsPass = t.tds <= 500;
    const tdsWarn = t.tds > 500 && t.tds <= 1000;
    this.setCheckStatus('bisTdsStatus', tdsPass ? 'PASS' : (tdsWarn ? 'WARN' : 'FAIL'), tdsPass ? 'text-emerald-400' : (tdsWarn ? 'text-amber-400' : 'text-rose-500'));

    // Turbidity: < 1 Desirable, < 5 Permissible
    const turbPass = t.turbidity <= 1.0;
    const turbWarn = t.turbidity > 1.0 && t.turbidity <= 5.0;
    this.setCheckStatus('bisTurbStatus', turbPass ? 'PASS' : (turbWarn ? 'WARN' : 'FAIL'), turbPass ? 'text-emerald-400' : (turbWarn ? 'text-amber-400' : 'text-rose-500'));

    // Pathogens: 0 CFU/100mL
    const microPass = t.pathogens === 0;
    this.setCheckStatus('bisMicroStatus', microPass ? 'PASS' : 'FAIL', microPass ? 'text-emerald-400' : 'text-rose-500');
  }

  setCheckStatus(id, text, colorClass) {
    const el = document.getElementById(id);
    if (el) {
      el.textContent = text;
      el.className = `font-mono font-bold text-xs px-2 py-0.5 rounded border ${colorClass} ${
        text === 'PASS' ? 'border-emerald-500/40 bg-emerald-950/40' :
        text === 'WARN' ? 'border-amber-500/40 bg-amber-950/40' : 'border-rose-500/40 bg-rose-950/40 animate-pulse'
      }`;
    }
  }

  /**
   * Generates realistic ESP32 Arduino Serial Output & MQTT telemetry
   */
  emitSerialPacket() {
    const serialContainer = document.getElementById('serialConsole');
    if (!serialContainer) return;

    const timeStr = new Date().toLocaleTimeString();
    const t = this.sim.treated;
    const raw = this.sim.raw;
    const h = this.sim.hardware;

    const mqttPayload = {
      device_id: "SIH26040_ESP32_WROOM",
      ts: Math.floor(Date.now() / 1000),
      raw_source: { pH: raw.pH, tds_ppm: raw.tds, turb_ntu: raw.turbidity, level_pct: Math.round(raw.level) },
      treated_output: { pH: t.pH, tds_ppm: t.tds, turb_ntu: t.turbidity, temp_c: t.temp, wqi: t.wqi },
      actuators: { pump_relay: h.pumpPower ? 1 : 0, clean_solenoid: h.cleanSolenoidOpen ? 1 : 0, buzzer_pwm: h.buzzerActive ? 1 : 0 },
      safety_interlock: t.status === 'UNSAFE' ? "TRIPPED_CUTOFF" : (t.status === 'WARNING' ? "MARGINAL_ALERT" : "NORMAL_SECURE")
    };

    const entry = document.createElement('div');
    entry.className = 'font-mono text-xs py-0.5 border-b border-white/5 flex gap-2';

    let statusColor = 'text-emerald-400';
    if (t.status === 'WARNING') statusColor = 'text-amber-400';
    if (t.status === 'UNSAFE') statusColor = 'text-rose-400 font-bold';

    entry.innerHTML = `
      <span class="text-slate-500">[${timeStr}]</span>
      <span class="text-sky-400">[FreeRTOS/MQTT]</span>
      <span class="${statusColor}">PUB "sih/node/telemetry": ${JSON.stringify(mqttPayload)}</span>
    `;

    serialContainer.appendChild(entry);

    // Keep max 50 log items
    while (serialContainer.children.length > 50) {
      serialContainer.removeChild(serialContainer.firstChild);
    }

    if (this.serialAutoScroll) {
      serialContainer.scrollTop = serialContainer.scrollHeight;
    }
  }

  clearSerial() {
    const serialContainer = document.getElementById('serialConsole');
    if (serialContainer) {
      serialContainer.innerHTML = '<div class="text-slate-500 font-mono text-xs italic">[Serial console cleared]</div>';
    }
  }
}

window.TelemetryDashboard = TelemetryDashboard;
