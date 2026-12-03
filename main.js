/**
 * main.js - Application Coordinator & Event Bindings
 * Connects Simulation, Render Engine, Telemetry, Audio, and User Controls
 */

document.addEventListener('DOMContentLoaded', () => {
  const sim = window.WaterSim;
  const audio = window.hardwareAudio;
  const renderer = new window.HardwareRenderer(sim);
  const telemetry = new window.TelemetryDashboard(sim);

  // Initialize renderer and telemetry
  renderer.init();
  telemetry.init();

  // Populate Firmware code viewer
  const codeBlock = document.getElementById('firmwareCodeDisplay');
  if (codeBlock) {
    codeBlock.textContent = window.FirmwareViewer.getCode();
  }

  // --- TAB SWITCHING ---
  const tabButtons = document.querySelectorAll('[data-tab-target]');
  const tabPanes = document.querySelectorAll('.tab-pane');

  tabButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      const targetId = btn.getAttribute('data-tab-target');
      
      tabButtons.forEach(b => {
        b.classList.remove('active-tab', 'border-sky-500', 'text-sky-400');
        b.classList.add('border-transparent', 'text-slate-400');
      });
      btn.classList.add('active-tab', 'border-sky-500', 'text-sky-400');
      btn.classList.remove('border-transparent', 'text-slate-400');

      tabPanes.forEach(pane => {
        if (pane.id === targetId) {
          pane.classList.remove('hidden');
        } else {
          pane.classList.add('hidden');
        }
      });

      // Trigger resize for canvas if switched to bench or telemetry
      setTimeout(() => {
        renderer.resizeCanvas();
        telemetry.resizeChart();
      }, 50);
    });
  });

  // --- PRESET SCENARIO BUTTONS ---
  const presetSafeBtn = document.getElementById('presetSafeBtn');
  const presetModerateBtn = document.getElementById('presetModerateBtn');
  const presetCriticalBtn = document.getElementById('presetCriticalBtn');

  function updatePresetButtons(activeKey) {
    [
      { key: 'safe', btn: presetSafeBtn },
      { key: 'moderate', btn: presetModerateBtn },
      { key: 'critical', btn: presetCriticalBtn }
    ].forEach(({ key, btn }) => {
      if (!btn) return;
      if (key === activeKey) {
        btn.classList.add('ring-2', 'ring-sky-400', 'shadow-lg');
      } else {
        btn.classList.remove('ring-2', 'ring-sky-400', 'shadow-lg');
      }
    });
  }

  if (presetSafeBtn) {
    presetSafeBtn.addEventListener('click', () => {
      sim.setMode('safe');
      syncSlidersFromSim();
      updatePresetButtons('safe');
    });
  }

  if (presetModerateBtn) {
    presetModerateBtn.addEventListener('click', () => {
      sim.setMode('moderate');
      syncSlidersFromSim();
      updatePresetButtons('moderate');
    });
  }

  if (presetCriticalBtn) {
    presetCriticalBtn.addEventListener('click', () => {
      sim.setMode('critical');
      syncSlidersFromSim();
      updatePresetButtons('critical');
    });
  }

  // --- MANUAL SLIDERS & CONTROLS ---
  const sliderPh = document.getElementById('sliderPh');
  const valPh = document.getElementById('valPh');
  if (sliderPh) {
    sliderPh.addEventListener('input', (e) => {
      sim.setRawParameter('pH', e.target.value);
      if (valPh) valPh.textContent = parseFloat(e.target.value).toFixed(1);
      updatePresetButtons('custom');
    });
  }

  const sliderTds = document.getElementById('sliderTds');
  const valTds = document.getElementById('valTds');
  if (sliderTds) {
    sliderTds.addEventListener('input', (e) => {
      sim.setRawParameter('tds', e.target.value);
      if (valTds) valTds.textContent = `${e.target.value} ppm`;
      updatePresetButtons('custom');
    });
  }

  const sliderTurb = document.getElementById('sliderTurb');
  const valTurb = document.getElementById('valTurb');
  if (sliderTurb) {
    sliderTurb.addEventListener('input', (e) => {
      sim.setRawParameter('turbidity', e.target.value);
      if (valTurb) valTurb.textContent = `${e.target.value} NTU`;
      updatePresetButtons('custom');
    });
  }

  const sliderLevel = document.getElementById('sliderLevel');
  const valLevel = document.getElementById('valLevel');
  if (sliderLevel) {
    sliderLevel.addEventListener('input', (e) => {
      sim.setRawParameter('level', e.target.value);
      if (valLevel) valLevel.textContent = `${e.target.value}%`;
      updatePresetButtons('custom');
    });
  }

  const sliderTemp = document.getElementById('sliderTemp');
  const valTemp = document.getElementById('valTemp');
  if (sliderTemp) {
    sliderTemp.addEventListener('input', (e) => {
      sim.setRawParameter('temp', e.target.value);
      if (valTemp) valTemp.textContent = `${e.target.value}°C`;
      updatePresetButtons('custom');
    });
  }

  // Filter Degradation Sliders
  const sliderSedLife = document.getElementById('sliderSedLife');
  const valSedLife = document.getElementById('valSedLife');
  if (sliderSedLife) {
    sliderSedLife.addEventListener('input', (e) => {
      sim.setFilterHealth('sedimentLife', e.target.value);
      if (valSedLife) valSedLife.textContent = `${e.target.value}%`;
    });
  }

  const sliderSandLife = document.getElementById('sliderSandLife');
  const valSandLife = document.getElementById('valSandLife');
  if (sliderSandLife) {
    sliderSandLife.addEventListener('input', (e) => {
      sim.setFilterHealth('sandLife', e.target.value);
      if (valSandLife) valSandLife.textContent = `${e.target.value}%`;
    });
  }

  const sliderCarbonLife = document.getElementById('sliderCarbonLife');
  const valCarbonLife = document.getElementById('valCarbonLife');
  if (sliderCarbonLife) {
    sliderCarbonLife.addEventListener('input', (e) => {
      sim.setFilterHealth('carbonLife', e.target.value);
      if (valCarbonLife) valCarbonLife.textContent = `${e.target.value}%`;
    });
  }

  // UV Lamp Operational Switch
  const toggleUvBtn = document.getElementById('toggleUvBtn');
  if (toggleUvBtn) {
    toggleUvBtn.addEventListener('click', () => {
      sim.toggleUvLamp();
      toggleUvBtn.textContent = sim.filters.uvLampActive ? 'UV: ACTIVE' : 'UV: BURNED OUT';
      toggleUvBtn.className = sim.filters.uvLampActive
        ? 'px-3 py-1.5 rounded text-xs font-semibold bg-purple-900/60 border border-purple-500 text-purple-300'
        : 'px-3 py-1.5 rounded text-xs font-semibold bg-rose-950 border border-rose-500 text-rose-400';
    });
  }

  // 12V Diaphragm Pump Power Toggle
  const togglePumpBtn = document.getElementById('togglePumpBtn');
  if (togglePumpBtn) {
    togglePumpBtn.addEventListener('click', () => {
      sim.togglePump();
      updatePumpUi();
    });
  }

  function updatePumpUi() {
    if (!togglePumpBtn) return;
    const isRunning = sim.hardware.pumpPower && sim.raw.level > 10;
    togglePumpBtn.textContent = isRunning ? 'PUMP: RUNNING' : 'PUMP: STOPPED';
    togglePumpBtn.className = isRunning
      ? 'px-3 py-1.5 rounded text-xs font-semibold bg-emerald-900/60 border border-emerald-500 text-emerald-300'
      : 'px-3 py-1.5 rounded text-xs font-semibold bg-slate-800 border border-slate-600 text-slate-400';
  }

  // Audio Mute/Unmute Toggle
  const audioToggleBtn = document.getElementById('audioToggleBtn');
  if (audioToggleBtn) {
    audioToggleBtn.addEventListener('click', () => {
      const isUnmuted = audio.toggleMute();
      audioToggleBtn.innerHTML = isUnmuted
        ? '<span class="inline-block animate-pulse">🔊</span> Audio ON'
        : '<span>🔇</span> Audio MUTED';
      audioToggleBtn.className = isUnmuted
        ? 'px-3 py-1.5 rounded-lg text-xs font-semibold bg-sky-600 text-white shadow-lg shadow-sky-600/30'
        : 'px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 text-slate-400 border border-slate-700';
    });
  }

  // LCD Cycle Page Button
  const lcdCycleBtn = document.getElementById('lcdCycleBtn');
  if (lcdCycleBtn) {
    lcdCycleBtn.addEventListener('click', () => {
      sim.nextLcdPage();
    });
  }

  // Serial Console Clear
  const clearSerialBtn = document.getElementById('clearSerialBtn');
  if (clearSerialBtn) {
    clearSerialBtn.addEventListener('click', () => {
      telemetry.clearSerial();
    });
  }

  // Copy Firmware Source
  const copyFirmwareBtn = document.getElementById('copyFirmwareBtn');
  if (copyFirmwareBtn) {
    copyFirmwareBtn.addEventListener('click', () => {
      window.FirmwareViewer.copyToClipboard(copyFirmwareBtn);
    });
  }

  // Synchronize UI slider handles when presets or simulation changes
  function syncSlidersFromSim() {
    if (sliderPh) { sliderPh.value = sim.raw.pH; if (valPh) valPh.textContent = sim.raw.pH.toFixed(1); }
    if (sliderTds) { sliderTds.value = sim.raw.tds; if (valTds) valTds.textContent = `${sim.raw.tds} ppm`; }
    if (sliderTurb) { sliderTurb.value = sim.raw.turbidity; if (valTurb) valTurb.textContent = `${sim.raw.turbidity} NTU`; }
    if (sliderLevel) { sliderLevel.value = sim.raw.level; if (valLevel) valLevel.textContent = `${Math.round(sim.raw.level)}%`; }
    if (sliderTemp) { sliderTemp.value = sim.raw.temp; if (valTemp) valTemp.textContent = `${sim.raw.temp}°C`; }

    if (sliderSedLife) { sliderSedLife.value = sim.filters.sedimentLife; if (valSedLife) valSedLife.textContent = `${sim.filters.sedimentLife}%`; }
    if (sliderSandLife) { sliderSandLife.value = sim.filters.sandLife; if (valSandLife) valSandLife.textContent = `${sim.filters.sandLife}%`; }
    if (sliderCarbonLife) { sliderCarbonLife.value = sim.filters.carbonLife; if (valCarbonLife) valCarbonLife.textContent = `${sim.filters.carbonLife}%`; }

    updatePumpUi();
  }

  // Simulation State Subscriber to update UI Badges and Metric Cards
  sim.subscribe((s) => {
    // Metric Cards
    const phMetric = document.getElementById('metricPh');
    const tdsMetric = document.getElementById('metricTds');
    const turbMetric = document.getElementById('metricTurb');
    const tempMetric = document.getElementById('metricTemp');
    const statusBanner = document.getElementById('systemStatusBanner');
    const alertMsg = document.getElementById('systemAlertMsg');

    if (phMetric) phMetric.textContent = s.treated.pH.toFixed(2);
    if (tdsMetric) tdsMetric.textContent = `${s.treated.tds} ppm`;
    if (turbMetric) turbMetric.textContent = `${s.treated.turbidity.toFixed(2)} NTU`;
    if (tempMetric) tempMetric.textContent = `${s.treated.temp.toFixed(1)} °C`;

    // System Status Banner
    if (statusBanner && alertMsg) {
      if (s.treated.status === 'UNSAFE') {
        statusBanner.className = 'p-3 rounded-xl border border-rose-500/60 bg-rose-950/70 text-rose-200 flex items-center justify-between shadow-xl shadow-rose-950/50 animate-pulse';
        alertMsg.innerHTML = `
          <div class="flex items-center gap-2">
            <span class="text-xl">⚠️</span>
            <div>
              <div class="font-bold text-rose-300">EMERGENCY SAFETY INTERLOCK TRIPPED!</div>
              <div class="text-xs text-rose-400">Water quality fails BIS 10500 standards. Clean Solenoid SHUT (0 L/min). Buzzer engaged.</div>
            </div>
          </div>
        `;
      } else if (s.treated.status === 'WARNING') {
        statusBanner.className = 'p-3 rounded-xl border border-amber-500/60 bg-amber-950/70 text-amber-200 flex items-center justify-between shadow-xl shadow-amber-950/50';
        alertMsg.innerHTML = `
          <div class="flex items-center gap-2">
            <span class="text-xl">⚡</span>
            <div>
              <div class="font-bold text-amber-300">MARGINAL WATER QUALITY DETECTED</div>
              <div class="text-xs text-amber-400">Parameters near permissible threshold. Inspect filter media and flush system.</div>
            </div>
          </div>
        `;
      } else {
        statusBanner.className = 'p-3 rounded-xl border border-emerald-500/40 bg-emerald-950/40 text-emerald-200 flex items-center justify-between shadow-lg shadow-emerald-950/30';
        alertMsg.innerHTML = `
          <div class="flex items-center gap-2">
            <span class="text-xl">✅</span>
            <div>
              <div class="font-bold text-emerald-300">SYSTEM SECURE - POTABLE WATER OUTPUT ACTIVE</div>
              <div class="text-xs text-emerald-400">Purification train operational. All parameters comply with BIS 10500:2012 & WHO standards.</div>
            </div>
          </div>
        `;
      }
    }

    // Cumulative stats
    const litersClean = document.getElementById('statLitersClean');
    if (litersClean) litersClean.textContent = `${s.hardware.totalLitersTreated.toFixed(1)} L`;
    const litersDiverted = document.getElementById('statLitersDiverted');
    if (litersDiverted) litersDiverted.textContent = `${s.hardware.totalLitersDiverted.toFixed(1)} L`;
  });

  // Main simulation tick loop (100ms)
  let lastTime = performance.now();
  setInterval(() => {
    const now = performance.now();
    const dt = now - lastTime;
    lastTime = now;
    sim.step(dt);
  }, 100);

  // Initial synchronization
  sim.setMode('safe');
  syncSlidersFromSim();
  updatePresetButtons('safe');
});
