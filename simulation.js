/**
 * simulation.js - Virtual Hardware & Water Quality Physics Engine for SIH26040
 * Simulates:
 * - ESP32 microcontroller logic, GPIO pins, and FreeRTOS tasks
 * - Fluid dynamics and flow rates through 4 purification stages
 * - Sensor measurements (pH, TDS, Turbidity, Temp, Level) with ADC noise
 * - Water Quality Index (WQI) & BIS 10500:2012 safety standards
 * - Automatic safety cutoff interlock, buzzer trigger, and status LEDs
 */

class WaterPurifierSimulation {
  constructor() {
    // Current operating mode: 'safe' | 'moderate' | 'critical' | 'custom'
    this.mode = 'safe';

    // Raw Water Quality Inputs (Source Characteristics)
    this.raw = {
      pH: 7.2,
      tds: 190,           // ppm (mg/L)
      turbidity: 1.8,     // NTU
      temp: 24.5,         // °C
      level: 85,          // %
      pathogens: 12       // CFU/100mL (Coliforms)
    };

    // Filter Hardware Integrity / Life (%)
    this.filters = {
      sedimentLife: 92,
      sandLife: 94,
      carbonLife: 88,
      uvLampActive: true,
      uvLampHours: 420
    };

    // Purified Stage Outputs (Simulated Post-Treatment Values)
    this.treated = {
      pH: 7.2,
      tds: 180,
      turbidity: 0.8,
      temp: 24.5,
      pathogens: 0,
      wqi: 94,
      status: 'SAFE' // 'SAFE' | 'WARNING' | 'UNSAFE'
    };

    // Hardware Actuators & Components State
    this.hardware = {
      esp32Power: true,
      esp32CpuMhz: 240,
      wifiRssi: -58,
      wifiIp: '192.168.4.15',
      mqttConnected: true,
      
      pumpPower: true,          // Relay 1
      pumpRpm: 2800,
      pumpFlowRate: 1.8,        // Litres per minute
      pumpCurrentAmps: 0.82,    // 12V DC current
      
      cleanSolenoidOpen: true,  // Relay 2 (Output valve)
      rejectSolenoidOpen: false,// Relay 3 (Divert valve)
      
      ledGreen: true,           // GPIO 21
      ledYellow: false,         // GPIO 22
      ledRed: false,            // GPIO 23
      
      buzzerActive: false,      // GPIO 19 PWM
      buzzerPattern: 'none',    // 'none' | 'warning' | 'alarm'
      
      lcdBacklight: true,
      lcdPage: 0,               // 0: Main, 1: Raw vs Treated, 2: Sensors ADC, 3: Network/Relays
      lcdText: ['', '', '', ''],
      
      // Cumulative statistics
      totalLitersTreated: 142.5,
      totalLitersDiverted: 8.2,
      uptimeSeconds: 1420
    };

    // Sensor ADC Readings (ESP32 12-bit ADC: 0-4095, 0-3.3V)
    this.adc = {
      phVoltage: 2.50,
      phRawAdc: 3102,
      tdsVoltage: 0.72,
      tdsRawAdc: 894,
      turbidityVoltage: 3.85, // Inverted (Clear water ~4.0V, high turbidity ~1.2V)
      turbidityRawAdc: 3820,
      tempRawCelsius: 24.5,
      levelRawDistanceCm: 7.5
    };

    // Pre-defined Hackathon Test Modes
    this.presets = {
      safe: {
        name: 'Safe Rural Water (Borewell / Spring)',
        description: 'Clean rural groundwater with mild natural minerals and low turbidity.',
        raw: { pH: 7.25, tds: 210, turbidity: 2.2, temp: 24.0, level: 85, pathogens: 15 },
        filters: { sedimentLife: 95, sandLife: 95, carbonLife: 92, uvLampActive: true }
      },
      moderate: {
        name: 'Moderately Contaminated Water (Rural Pond / Farm Runoff)',
        description: 'Surface runoff with elevated turbidity, suspended organic matter, and borderline dissolved solids.',
        raw: { pH: 6.35, tds: 580, turbidity: 38.0, temp: 27.2, level: 70, pathogens: 240 },
        filters: { sedimentLife: 75, sandLife: 80, carbonLife: 68, uvLampActive: true }
      },
      critical: {
        name: 'Highly Contaminated Water (Mining Runoff / Acid Mine Drainage)',
        description: 'Severe pyritic coal/iron mine runoff: high acidity (pH 4.1), toxic dissolved heavy minerals (TDS 1680 ppm), and dense slurry (Turbidity 340 NTU).',
        raw: { pH: 4.10, tds: 1680, turbidity: 340.0, temp: 31.0, level: 90, pathogens: 680 },
        filters: { sedimentLife: 35, sandLife: 40, carbonLife: 30, uvLampActive: true }
      }
    };

    // Simulation Clock
    this.lastTickTime = performance.now();
    this.subscribers = [];
  }

  // Subscribe UI components to simulation updates
  subscribe(callback) {
    this.subscribers.push(callback);
  }

  notify() {
    this.subscribers.forEach(fn => fn(this));
  }

  setMode(modeKey) {
    if (!this.presets[modeKey]) return;
    this.mode = modeKey;
    const preset = this.presets[modeKey];
    this.raw = { ...preset.raw };
    this.filters = { ...this.filters, ...preset.filters };
    this.computeCycle();
    this.notify();
  }

  setRawParameter(param, value) {
    this.mode = 'custom';
    if (this.raw[param] !== undefined) {
      this.raw[param] = parseFloat(value);
      this.computeCycle();
      this.notify();
    }
  }

  setFilterHealth(filterKey, value) {
    if (this.filters[filterKey] !== undefined) {
      this.filters[filterKey] = parseFloat(value);
      this.computeCycle();
      this.notify();
    }
  }

  togglePump() {
    this.hardware.pumpPower = !this.hardware.pumpPower;
    if (this.hardware.pumpPower && window.hardwareAudio) {
      window.hardwareAudio.startPump();
    } else if (window.hardwareAudio) {
      window.hardwareAudio.stopPump();
    }
    this.computeCycle();
    this.notify();
  }

  toggleUvLamp() {
    this.filters.uvLampActive = !this.filters.uvLampActive;
    this.computeCycle();
    this.notify();
  }

  nextLcdPage() {
    this.hardware.lcdPage = (this.hardware.lcdPage + 1) % 4;
    this.updateLcdText();
    this.notify();
  }

  /**
   * Main Physics & Purification Transfer Functions:
   * Calculates post-filtration water parameters stage-by-stage
   */
  computeCycle() {
    const raw = this.raw;
    const f = this.filters;
    const pumpRunning = this.hardware.pumpPower && raw.level > 10;

    // Pump Dynamics
    if (pumpRunning) {
      this.hardware.pumpRpm = 2850 + Math.sin(Date.now() / 300) * 40;
      this.hardware.pumpFlowRate = 1.85;
      this.hardware.pumpCurrentAmps = 0.84 + (raw.turbidity / 1000) * 0.15; // Viscosity resistance
    } else {
      this.hardware.pumpRpm = 0;
      this.hardware.pumpFlowRate = 0;
      this.hardware.pumpCurrentAmps = 0.02;
    }

    // Stage 1: 5-Micron PP Sediment Filter (Removes coarse silt & grit)
    const sedEff = 0.65 * (f.sedimentLife / 100);
    const postSedimentTurbidity = raw.turbidity * (1 - sedEff);

    // Stage 2: Multi-media Silica Sand & Gravel Bed (Suspended fine solids)
    const sandEff = 0.70 * (f.sandLife / 100);
    const postSandTurbidity = postSedimentTurbidity * (1 - sandEff);

    // Stage 3: Granular Activated Carbon (Adsorbs organics, chlorine, odors, mild pH buffer)
    const carbonEff = 0.80 * (f.carbonLife / 100);
    // Activated carbon slightly neutralizes extreme pH toward 7.0 if not heavily exhausted
    let postCarbonPh = raw.pH;
    if (raw.pH < 6.5) {
      postCarbonPh += (7.0 - raw.pH) * 0.25 * (f.carbonLife / 100);
    } else if (raw.pH > 7.8) {
      postCarbonPh -= (raw.pH - 7.0) * 0.20 * (f.carbonLife / 100);
    }

    // Carbon reduces organic TDS by 15-30% (minerals like NaCl/Sulfates pass through unless RO, but GAC binds heavy organo-metals)
    const tdsReduction = 0.20 * (f.carbonLife / 100);
    let postCarbonTds = raw.tds * (1 - tdsReduction);
    // Even after GAC, raw mining runoff of 1680 ppm remains very high (~1340 ppm), which is well above safe limits!

    const finalTurbidity = Math.max(0.2, postSandTurbidity * (1 - 0.25 * (f.carbonLife / 100)));

    // Stage 4: UV-C Germicidal Reactor (254nm irradiation kills pathogens)
    let finalPathogens = raw.pathogens;
    if (f.uvLampActive && pumpRunning) {
      // Turbidity attenuates UV transmission (Beer-Lambert law)
      const uvTransmittance = Math.max(0.1, 1 - (finalTurbidity / 40));
      const uvKillRatio = 0.9999 * uvTransmittance;
      finalPathogens = Math.floor(raw.pathogens * (1 - uvKillRatio));
    }

    // Final Treated Values
    this.treated.pH = Number(postCarbonPh.toFixed(2));
    this.treated.tds = Math.round(postCarbonTds);
    this.treated.turbidity = Number(finalTurbidity.toFixed(2));
    this.treated.temp = Number(raw.temp.toFixed(1));
    this.treated.pathogens = finalPathogens;

    // Calculate Water Quality Index (WQI) based on BIS 10500 standards
    this.treated.wqi = this.calculateWQI(this.treated.pH, this.treated.tds, this.treated.turbidity);

    // Determine Safety State according to BIS 10500:2012 Drinking Water Specification
    // Acceptable: pH 6.5 - 8.5, TDS < 500 (Max Permissible 2000), Turbidity < 1 NTU (Max Permissible 5 NTU)
    const isPhCritical = this.treated.pH < 6.0 || this.treated.pH > 9.0;
    const isTdsCritical = this.treated.tds > 1000;
    const isTurbidityCritical = this.treated.turbidity > 5.0;
    const isLevelCritical = raw.level <= 10; // Dry run hazard
    const isLampBurnoutInHighPathogens = !f.uvLampActive && raw.pathogens > 50;

    const isPhWarning = (this.treated.pH >= 6.0 && this.treated.pH < 6.5) || (this.treated.pH > 8.5 && this.treated.pH <= 9.0);
    const isTdsWarning = this.treated.tds >= 500 && this.treated.tds <= 1000;
    const isTurbidityWarning = this.treated.turbidity >= 1.0 && this.treated.turbidity <= 5.0;

    if (isPhCritical || isTdsCritical || isTurbidityCritical || isLevelCritical || isLampBurnoutInHighPathogens) {
      this.treated.status = 'UNSAFE';
    } else if (isPhWarning || isTdsWarning || isTurbidityWarning) {
      this.treated.status = 'WARNING';
    } else {
      this.treated.status = 'SAFE';
    }

    // Safety Interlock Actuation Logic
    if (this.treated.status === 'UNSAFE' || !pumpRunning) {
      // Trip Safety Shutoff: Clamp Clean Solenoid Valve Closed!
      if (this.hardware.cleanSolenoidOpen) {
        this.hardware.cleanSolenoidOpen = false;
        if (window.hardwareAudio) window.hardwareAudio.playSolenoidClick(false);
      }
      this.hardware.rejectSolenoidOpen = pumpRunning; // Divert to reject/drain line if pump is forced
      this.hardware.ledRed = true;
      this.hardware.ledYellow = false;
      this.hardware.ledGreen = false;
      this.hardware.buzzerActive = pumpRunning || isPhCritical || isTdsCritical;
      this.hardware.buzzerPattern = 'alarm';

      if (window.hardwareAudio && this.hardware.buzzerActive) {
        window.hardwareAudio.startBuzzer('alarm');
      }
    } else if (this.treated.status === 'WARNING') {
      this.hardware.cleanSolenoidOpen = true;
      this.hardware.rejectSolenoidOpen = false;
      this.hardware.ledRed = false;
      this.hardware.ledYellow = true;
      this.hardware.ledGreen = false;
      this.hardware.buzzerActive = false;
      this.hardware.buzzerPattern = 'none';
      if (window.hardwareAudio) window.hardwareAudio.stopBuzzer();
    } else {
      // Safe Operating State
      if (!this.hardware.cleanSolenoidOpen) {
        this.hardware.cleanSolenoidOpen = true;
        if (window.hardwareAudio) window.hardwareAudio.playSolenoidClick(true);
      }
      this.hardware.rejectSolenoidOpen = false;
      this.hardware.ledRed = false;
      this.hardware.ledYellow = false;
      this.hardware.ledGreen = true;
      this.hardware.buzzerActive = false;
      this.hardware.buzzerPattern = 'none';
      if (window.hardwareAudio) window.hardwareAudio.stopBuzzer();
    }

    // Simulate ESP32 ADC Readings with slight high-frequency noise
    const noise = () => (Math.random() - 0.5) * 0.015;
    // pH: 0-14 -> ~0.5V to 3.0V (linear probe amp)
    this.adc.phVoltage = Number((1.5 + (this.treated.pH - 7.0) * 0.18 + noise()).toFixed(3));
    this.adc.phRawAdc = Math.min(4095, Math.max(0, Math.round((this.adc.phVoltage / 3.3) * 4095)));

    // TDS: 0-2000 ppm -> ~0.0V to 2.8V
    this.adc.tdsVoltage = Number(((this.treated.tds / 2000) * 2.8 + noise()).toFixed(3));
    this.adc.tdsRawAdc = Math.min(4095, Math.max(0, Math.round((this.adc.tdsVoltage / 3.3) * 4095)));

    // Turbidity: Inverted sensor (Clear 4.1V, Turbid < 1.5V)
    const turbVolt = Math.max(1.1, 4.1 - (this.treated.turbidity / 100) * 2.8 + noise());
    this.adc.turbidityVoltage = Number(turbVolt.toFixed(3));
    this.adc.turbidityRawAdc = Math.min(4095, Math.max(0, Math.round((this.adc.turbidityVoltage / 3.3) * 4095)));

    this.adc.tempRawCelsius = this.treated.temp;
    this.adc.levelRawDistanceCm = Number((30 * (1 - raw.level / 100) + 4).toFixed(1));

    // Update Simulated LCD 2004
    this.updateLcdText();

    // Global state pointer for audio engine
    window.prototypeState = {
      pumpOn: this.hardware.pumpPower,
      isUnsafe: this.treated.status === 'UNSAFE'
    };
  }

  /**
   * Water Quality Index (WQI) calculation using weighted arithmetic method
   * Returns score 0 - 100 (100 = Pristine, < 50 = Unfit for consumption)
   */
  calculateWQI(ph, tds, turb) {
    // Ideal values: pH 7.0, TDS 0, Turbidity 0
    // Standard permissible: pH 8.5, TDS 500, Turbidity 5.0
    const qPh = (1 - Math.abs(ph - 7.0) / 3.5) * 100;
    const qTds = Math.max(0, (1 - tds / 1500) * 100);
    const qTurb = Math.max(0, (1 - turb / 15) * 100);

    // Weights: pH 0.35, TDS 0.35, Turbidity 0.30
    const wqi = Math.max(5, Math.min(100, (qPh * 0.35) + (qTds * 0.35) + (qTurb * 0.30)));
    return Math.round(wqi);
  }

  /**
   * Updates 4-line 20-character LCD Screen Buffer (2004 I2C display)
   */
  updateLcdText() {
    const pad = (str, len = 20) => (str + ' '.repeat(len)).substring(0, len);
    const st = this.treated.status;

    if (this.hardware.lcdPage === 0) {
      // Overview Page
      const line0 = pad(`SIH26040 WATER IOT`);
      const line1 = pad(`pH:${this.treated.pH.toFixed(1)} TDS:${this.treated.tds}ppm`);
      const line2 = pad(`TURB:${this.treated.turbidity.toFixed(1)}NTU T:${this.treated.temp.toFixed(0)}C`);
      const line3 = pad(`STATUS: [${st}]`);
      this.hardware.lcdText = [line0, line1, line2, line3];
    } else if (this.hardware.lcdPage === 1) {
      // Filtration Delta
      const line0 = pad(`-- PURITY METRICS --`);
      const line1 = pad(`Raw Turb: ${this.raw.turbidity.toFixed(1)} NTU`);
      const line2 = pad(`Out Turb: ${this.treated.turbidity.toFixed(1)} NTU`);
      const line3 = pad(`WQI Score: ${this.treated.wqi}/100`);
      this.hardware.lcdText = [line0, line1, line2, line3];
    } else if (this.hardware.lcdPage === 2) {
      // Raw ADC Voltages
      const line0 = pad(`ESP32 ADC CHANNELS`);
      const line1 = pad(`V_pH:${this.adc.phVoltage}V [${this.adc.phRawAdc}]`);
      const line2 = pad(`V_TDS:${this.adc.tdsVoltage}V [${this.adc.tdsRawAdc}]`);
      const line3 = pad(`V_TRB:${this.adc.turbidityVoltage}V [${this.adc.turbidityRawAdc}]`);
      this.hardware.lcdText = [line0, line1, line2, line3];
    } else {
      // Actuator & Network status
      const pmp = this.hardware.pumpPower ? 'RUN' : 'OFF';
      const sol = this.hardware.cleanSolenoidOpen ? 'OPEN' : 'SHUT';
      const line0 = pad(`SYSTEM HARDWARE`);
      const line1 = pad(`PUMP:${pmp} (${this.hardware.pumpFlowRate}L/m)`);
      const line2 = pad(`VALVE:${sol} BZR:${this.hardware.buzzerActive ? 'ALM' : 'OFF'}`);
      const line3 = pad(`IP: ${this.hardware.wifiIp}`);
      this.hardware.lcdText = [line0, line1, line2, line3];
    }
  }

  // Real-time animation step for volume flow & dynamic stats
  step(deltaTimeMs) {
    if (this.hardware.pumpPower && this.hardware.cleanSolenoidOpen && this.raw.level > 10) {
      const litersDelta = (this.hardware.pumpFlowRate / 60) * (deltaTimeMs / 1000);
      this.hardware.totalLitersTreated += litersDelta;
      // Slight draw on raw water tank
      this.raw.level = Math.max(5, this.raw.level - litersDelta * 0.4);
    } else if (this.hardware.pumpPower && this.hardware.rejectSolenoidOpen) {
      const litersDelta = (this.hardware.pumpFlowRate / 60) * (deltaTimeMs / 1000);
      this.hardware.totalLitersDiverted += litersDelta;
      this.raw.level = Math.max(5, this.raw.level - litersDelta * 0.4);
    }

    this.hardware.uptimeSeconds += deltaTimeMs / 1000;
    this.computeCycle();
    this.notify();
  }
}

window.WaterSim = new WaterPurifierSimulation();
