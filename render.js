/**
 * render.js - High-Fidelity Visual Renderer for SIH26040 Virtual Hardware Prototype
 * Renders:
 * - Fluid pipeline dynamics (flow velocity, particle motion, color shifts)
 * - Dynamic SVG/Canvas animations for pump, UV chamber, buzzer, valves
 * - Realistic LCD 2004 dot-matrix character rendering
 * - Real-time LED bloom and component feedback
 */

class HardwareRenderer {
  constructor(sim) {
    this.sim = sim;
    this.pipeCanvas = null;
    this.pipeCtx = null;
    this.particles = [];
    this.lastTime = performance.now();

    // Pipeline node coordinates (percentage of canvas width & height for responsiveness)
    this.pipelineSegments = [];
  }

  init() {
    this.pipeCanvas = document.getElementById('pipelineCanvas');
    if (this.pipeCanvas) {
      this.pipeCtx = this.pipeCanvas.getContext('2d');
      this.resizeCanvas();
      window.addEventListener('resize', () => this.resizeCanvas());
      this.initParticles();
    }
    this.startAnimationLoop();
  }

  resizeCanvas() {
    if (!this.pipeCanvas) return;
    const rect = this.pipeCanvas.parentElement.getBoundingClientRect();
    this.pipeCanvas.width = rect.width;
    this.pipeCanvas.height = rect.height;
    this.buildPipelineGeometry();
  }

  /**
   * Defines the pipe routing through the physical hardware layout
   */
  buildPipelineGeometry() {
    if (!this.pipeCanvas) return;
    const w = this.pipeCanvas.width;
    const h = this.pipeCanvas.height;

    // Segment definitions connecting stages in the bench layout
    // Coordinates match the visual DOM component anchors
    this.pipelineSegments = [
      // Segment 0: Raw Tank Outlet -> Pump Intake
      { id: 'tank-to-pump', start: { x: 0.12 * w, y: 0.70 * h }, end: { x: 0.22 * w, y: 0.70 * h }, stage: 'raw' },
      
      // Segment 1: Pump -> Sediment Filter
      { id: 'pump-to-sed', start: { x: 0.26 * w, y: 0.70 * h }, end: { x: 0.35 * w, y: 0.45 * h }, stage: 'pumped' },
      
      // Segment 2: Sediment Filter -> Sand/Gravel Filter
      { id: 'sed-to-sand', start: { x: 0.38 * w, y: 0.45 * h }, end: { x: 0.48 * w, y: 0.45 * h }, stage: 'sediment' },
      
      // Segment 3: Sand Filter -> Carbon Filter
      { id: 'sand-to-carbon', start: { x: 0.51 * w, y: 0.45 * h }, end: { x: 0.61 * w, y: 0.45 * h }, stage: 'sand' },
      
      // Segment 4: Carbon Filter -> UV Chamber
      { id: 'carbon-to-uv', start: { x: 0.64 * w, y: 0.45 * h }, end: { x: 0.74 * w, y: 0.45 * h }, stage: 'carbon' },
      
      // Segment 5: UV Chamber -> Sensor Manifold
      { id: 'uv-to-sensors', start: { x: 0.78 * w, y: 0.45 * h }, end: { x: 0.86 * w, y: 0.45 * h }, stage: 'uv' },
      
      // Segment 6: Sensors -> Clean Output Solenoid Valve -> Clean Reservoir
      { id: 'sensors-to-clean', start: { x: 0.89 * w, y: 0.45 * h }, end: { x: 0.94 * w, y: 0.72 * h }, stage: 'treated' },
      
      // Segment 7: Reject / Drain Bypass
      { id: 'sensors-to-reject', start: { x: 0.89 * w, y: 0.45 * h }, end: { x: 0.89 * w, y: 0.88 * h }, stage: 'reject' }
    ];
  }

  initParticles() {
    this.particles = [];
    // Spawn 120 fluid particle beads
    for (let i = 0; i < 120; i++) {
      this.particles.push({
        segmentIndex: Math.floor(Math.random() * 7),
        progress: Math.random(),
        speed: 0.15 + Math.random() * 0.1,
        radius: 2 + Math.random() * 2.5,
        wobble: Math.random() * Math.PI * 2
      });
    }
  }

  /**
   * Determines color of water based on purification stage & contamination level
   */
  getStageWaterColor(stage, isCritical) {
    if (isCritical) {
      // Acid mine drainage / toxic red-orange sludge
      switch (stage) {
        case 'raw':
        case 'pumped': return { r: 185, g: 65, b: 25, a: 0.85 };  // Pyritic rust/red mud
        case 'sediment': return { r: 175, g: 85, b: 35, a: 0.75 };
        case 'sand': return { r: 165, g: 105, b: 50, a: 0.65 };
        case 'carbon': return { r: 140, g: 110, b: 65, a: 0.55 }; // Still contaminated!
        case 'uv': return { r: 120, g: 115, b: 85, a: 0.50 };     // High mineral TDS causes yellow haze
        case 'treated': return { r: 120, g: 115, b: 85, a: 0.20 };
        case 'reject': return { r: 190, g: 50, b: 20, a: 0.90 };  // Diverted waste stream
        default: return { r: 180, g: 70, b: 30, a: 0.8 };
      }
    } else if (this.sim.mode === 'moderate') {
      // Silt/algae pond water
      switch (stage) {
        case 'raw':
        case 'pumped': return { r: 140, g: 130, b: 60, a: 0.75 }; // Murky olive/silt
        case 'sediment': return { r: 110, g: 130, b: 80, a: 0.60 };
        case 'sand': return { r: 80, g: 140, b: 110, a: 0.50 };
        case 'carbon': return { r: 60, g: 155, b: 150, a: 0.40 };
        case 'uv':
        case 'treated': return { r: 40, g: 180, b: 220, a: 0.35 }; // Clean pale cyan
        case 'reject': return { r: 140, g: 120, b: 50, a: 0.70 };
        default: return { r: 80, g: 150, b: 170, a: 0.5 };
      }
    } else {
      // Safe water
      switch (stage) {
        case 'raw':
        case 'pumped': return { r: 70, g: 150, b: 190, a: 0.55 };
        case 'sediment': return { r: 50, g: 165, b: 215, a: 0.45 };
        case 'sand': return { r: 35, g: 180, b: 235, a: 0.40 };
        case 'carbon': return { r: 25, g: 195, b: 245, a: 0.35 };
        case 'uv':
        case 'treated': return { r: 15, g: 215, b: 255, a: 0.40 }; // Pure sparkling azure
        case 'reject': return { r: 70, g: 150, b: 190, a: 0.40 };
        default: return { r: 20, g: 200, b: 250, a: 0.4 };
      }
    }
  }

  /**
   * Main Render Loop
   */
  startAnimationLoop() {
    const loop = (timestamp) => {
      const delta = (timestamp - this.lastTime) / 1000;
      this.lastTime = timestamp;

      this.renderPipes(delta);
      this.renderPhysicalComponents();
      this.renderLcdScreen();

      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  /**
   * Draws realistic glass tubing and flowing fluid particles
   */
  renderPipes(delta) {
    if (!this.pipeCtx || !this.pipeCanvas) return;
    const ctx = this.pipeCtx;
    ctx.clearRect(0, 0, this.pipeCanvas.width, this.pipeCanvas.height);

    if (this.pipelineSegments.length === 0) return;

    const pumpRunning = this.sim.hardware.pumpPower && this.sim.raw.level > 10;
    const isCritical = this.sim.treated.status === 'UNSAFE';
    const cleanValveOpen = this.sim.hardware.cleanSolenoidOpen;
    const rejectValveOpen = this.sim.hardware.rejectSolenoidOpen;

    // Draw pipe paths with physical glass-cylinder 3D styling
    this.pipelineSegments.forEach(seg => {
      const isCleanSeg = seg.id === 'sensors-to-clean';
      const isRejectSeg = seg.id === 'sensors-to-reject';

      // Skip drawing fluid if valve is shut
      const hasFlow = (!isCleanSeg || cleanValveOpen) && (!isRejectSeg || rejectValveOpen) && pumpRunning;

      ctx.beginPath();
      ctx.moveTo(seg.start.x, seg.start.y);
      ctx.lineTo(seg.end.x, seg.end.y);

      // Outer glass tubing wall
      ctx.lineWidth = 14;
      ctx.strokeStyle = 'rgba(160, 200, 230, 0.18)';
      ctx.lineCap = 'round';
      ctx.stroke();

      // Fluid core
      const c = this.getStageWaterColor(seg.stage, isCritical);
      ctx.lineWidth = 8;
      ctx.strokeStyle = hasFlow 
        ? `rgba(${c.r}, ${c.g}, ${c.b}, ${c.a})`
        : `rgba(${c.r}, ${c.g}, ${c.b}, ${c.a * 0.35})`;
      ctx.stroke();

      // Glass specular highlight reflection
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.stroke();
    });

    // Animate fluid bubbles & particles along paths
    if (pumpRunning) {
      this.particles.forEach(p => {
        const seg = this.pipelineSegments[p.segmentIndex];
        if (!seg) return;

        // Skip particles entering closed valves
        if (seg.id === 'sensors-to-clean' && !cleanValveOpen) {
          p.segmentIndex = 7; // Divert to reject
          p.progress = 0;
          return;
        }
        if (seg.id === 'sensors-to-reject' && !rejectValveOpen) {
          p.segmentIndex = 6;
          p.progress = 0;
          return;
        }

        // Advance particle
        p.progress += p.speed * (this.sim.hardware.pumpFlowRate / 1.5) * delta;
        if (p.progress >= 1.0) {
          p.progress = 0;
          // Route to next segment
          if (p.segmentIndex < 5) {
            p.segmentIndex += 1;
          } else if (p.segmentIndex === 5) {
            p.segmentIndex = cleanValveOpen ? 6 : 7;
          } else {
            p.segmentIndex = 0;
          }
        }

        const currSeg = this.pipelineSegments[p.segmentIndex];
        if (!currSeg) return;

        const px = currSeg.start.x + (currSeg.end.x - currSeg.start.x) * p.progress;
        const py = currSeg.start.y + (currSeg.end.y - currSeg.start.y) * p.progress;

        // Slight wobble inside 8px pipe
        const wobbleX = Math.sin(p.wobble + p.progress * 10) * 1.5;
        const wobbleY = Math.cos(p.wobble + p.progress * 10) * 1.5;

        const c = this.getStageWaterColor(currSeg.stage, isCritical);
        ctx.beginPath();
        ctx.arc(px + wobbleX, py + wobbleY, p.radius, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 255, 255, 0.75)`;
        ctx.fill();

        // Particle halo
        ctx.beginPath();
        ctx.arc(px + wobbleX, py + wobbleY, p.radius * 1.8, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${c.r}, ${c.g}, ${c.b}, 0.5)`;
        ctx.fill();
      });
    }
  }

  /**
   * Renders dynamic SVG & HTML elements for physical hardware
   */
  renderPhysicalComponents() {
    const sim = this.sim;
    const isUnsafe = sim.treated.status === 'UNSAFE';
    const isWarning = sim.treated.status === 'WARNING';
    const isSafe = sim.treated.status === 'SAFE';

    // 1. Water Tanks Visual Levels
    const rawWaterElem = document.getElementById('rawWaterLevel');
    if (rawWaterElem) {
      rawWaterElem.style.height = `${sim.raw.level}%`;
      // Tint based on contamination
      if (sim.mode === 'critical') {
        rawWaterElem.style.background = 'linear-gradient(180deg, rgba(210, 80, 25, 0.85) 0%, rgba(160, 50, 15, 0.95) 100%)';
      } else if (sim.mode === 'moderate') {
        rawWaterElem.style.background = 'linear-gradient(180deg, rgba(160, 150, 70, 0.8) 0%, rgba(120, 110, 50, 0.9) 100%)';
      } else {
        rawWaterElem.style.background = 'linear-gradient(180deg, rgba(56, 189, 248, 0.75) 0%, rgba(14, 116, 144, 0.85) 100%)';
      }
    }

    const cleanWaterElem = document.getElementById('cleanWaterLevel');
    if (cleanWaterElem) {
      const cleanLevel = Math.min(95, Math.max(15, (sim.hardware.totalLitersTreated * 1.5) % 95));
      cleanWaterElem.style.height = `${cleanLevel}%`;
      cleanWaterElem.style.background = 'linear-gradient(180deg, rgba(56, 235, 248, 0.85) 0%, rgba(2, 132, 199, 0.95) 100%)';
    }

    // 2. Pump Impeller & Vibration
    const pumpImpeller = document.getElementById('pumpImpeller');
    const pumpBody = document.getElementById('pumpBody');
    if (pumpImpeller && sim.hardware.pumpPower && sim.raw.level > 10) {
      pumpImpeller.classList.add('animate-spin');
      if (pumpBody) pumpBody.classList.add('pump-vibrating');
    } else {
      if (pumpImpeller) pumpImpeller.classList.remove('animate-spin');
      if (pumpBody) pumpBody.classList.remove('pump-vibrating');
    }

    // 3. UV Chamber Reactor Glow
    const uvGlow = document.getElementById('uvGlow');
    if (uvGlow) {
      if (sim.filters.uvLampActive && sim.hardware.pumpPower) {
        uvGlow.classList.remove('opacity-0');
        uvGlow.classList.add('opacity-100');
      } else {
        uvGlow.classList.remove('opacity-100');
        uvGlow.classList.add('opacity-0');
      }
    }

    // 4. Status LEDs (Red, Yellow, Green)
    const ledGreen = document.getElementById('ledGreen');
    const ledYellow = document.getElementById('ledYellow');
    const ledRed = document.getElementById('ledRed');

    if (ledGreen) {
      if (isSafe && sim.hardware.esp32Power) {
        ledGreen.classList.add('led-green-on');
      } else {
        ledGreen.classList.remove('led-green-on');
      }
    }
    if (ledYellow) {
      if (isWarning && sim.hardware.esp32Power) {
        ledYellow.classList.add('led-yellow-on');
      } else {
        ledYellow.classList.remove('led-yellow-on');
      }
    }
    if (ledRed) {
      if (isUnsafe && sim.hardware.esp32Power) {
        ledRed.classList.add('led-red-on');
      } else {
        ledRed.classList.remove('led-red-on');
      }
    }

    // 5. Piezo Buzzer Visual Sound Waves
    const buzzerWaves = document.getElementById('buzzerWaves');
    if (buzzerWaves) {
      if (sim.hardware.buzzerActive) {
        buzzerWaves.classList.remove('hidden');
      } else {
        buzzerWaves.classList.add('hidden');
      }
    }

    // 6. Solenoid Valve States
    const cleanValveIndicator = document.getElementById('cleanValveStatus');
    if (cleanValveIndicator) {
      if (sim.hardware.cleanSolenoidOpen) {
        cleanValveIndicator.textContent = 'OPEN';
        cleanValveIndicator.className = 'px-2 py-0.5 text-xs font-bold rounded bg-emerald-950 text-emerald-400 border border-emerald-500';
      } else {
        cleanValveIndicator.textContent = 'SHUT (CUTOFF)';
        cleanValveIndicator.className = 'px-2 py-0.5 text-xs font-bold rounded bg-rose-950 text-rose-400 border border-rose-500 animate-pulse';
      }
    }

    // 7. ESP32 On-board LEDs
    const esp32TxRx = document.getElementById('esp32TxRx');
    if (esp32TxRx) {
      // Toggle every ~400ms for simulated WiFi MQTT packet burst
      if (Math.random() > 0.4) {
        esp32TxRx.classList.add('opacity-100');
        esp32TxRx.classList.remove('opacity-20');
      } else {
        esp32TxRx.classList.remove('opacity-100');
        esp32TxRx.classList.add('opacity-20');
      }
    }
  }

  /**
   * Renders realistic LCD 2004 character display
   */
  renderLcdScreen() {
    const sim = this.sim;
    for (let i = 0; i < 4; i++) {
      const lineElem = document.getElementById(`lcdLine${i}`);
      if (lineElem && sim.hardware.lcdText[i] !== undefined) {
        lineElem.textContent = sim.hardware.lcdText[i];
      }
    }
  }
}

window.HardwareRenderer = HardwareRenderer;
