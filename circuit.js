/**
 * circuit.js - Interactive Circuit Schematic Explorer for SIH26040
 * Features:
 * - Subsystem filtering (Power, Sensors, Relays, Indicators)
 * - Interactive component inspection & pin details
 * - Dynamic wire path highlighting
 * - Printable schematic export
 */

const CIRCUIT_COMPONENTS = {
  esp32: {
    name: "ESP32-WROOM-32 NodeMCU",
    category: "Microcontroller",
    description: "Dual-Core Xtensa LX6 @ 240MHz, 4MB Flash, integrated 2.4GHz WiFi & Bluetooth BLE. Runs FreeRTOS for multi-tasking sensor telemetry, safety interlock, and MQTT streaming.",
    power: "5V VIN (via LM2596 Buck Converter) or 3.3V Internal LDO",
    pins: [
      { pin: "VIN (5V)", connectedTo: "LM2596 5V Output Rail", type: "Power In" },
      { pin: "GND", connectedTo: "System Common Ground Bus", type: "Ground" },
      { pin: "3V3", connectedTo: "Sensor 3.3V Reference Bus", type: "Power Out" },
      { pin: "GPIO 34 (ADC1_CH6)", connectedTo: "Analog pH Sensor Board (Po Pin)", type: "Analog In" },
      { pin: "GPIO 35 (ADC1_CH7)", connectedTo: "Gravity TDS Sensor Board (Signal)", type: "Analog In" },
      { pin: "GPIO 32 (ADC1_CH4)", connectedTo: "TS-300B Turbidity Sensor Board (Aout)", type: "Analog In" },
      { pin: "GPIO 4 (OneWire)", connectedTo: "DS18B20 Digital Temp Probe Data", type: "Digital I/O (4.7kΩ Pull-up)" },
      { pin: "GPIO 5", connectedTo: "HC-SR04 Ultrasonic Trigger Pin", type: "Digital Out" },
      { pin: "GPIO 18", connectedTo: "HC-SR04 Echo Pin via Voltage Divider (1kΩ/2kΩ)", type: "Digital In (3.3V Logic)" },
      { pin: "GPIO 21 (SDA)", connectedTo: "I2C 2004 LCD Backpack (PCF8574 SDA)", type: "I2C Data" },
      { pin: "GPIO 22 (SCL)", connectedTo: "I2C 2004 LCD Backpack (PCF8574 SCL)", type: "I2C Clock" },
      { pin: "GPIO 25", connectedTo: "Relay 1 (12V Booster Diaphragm Pump)", type: "Digital Out (Active LOW)" },
      { pin: "GPIO 26", connectedTo: "Relay 2 (12V Clean Solenoid Valve NC)", type: "Digital Out (Active LOW)" },
      { pin: "GPIO 27", connectedTo: "Relay 3 (12V Reject Solenoid Valve NO)", type: "Digital Out (Active LOW)" },
      { pin: "GPIO 19 (LEDC 0)", connectedTo: "2.8 kHz Piezo Buzzer (+ via 100Ω)", type: "PWM Audio Out" },
      { pin: "GPIO 12", connectedTo: "Green Status LED (Safe Water) via 220Ω", type: "Digital Out" },
      { pin: "GPIO 14", connectedTo: "Yellow Status LED (Warning) via 220Ω", type: "Digital Out" },
      { pin: "GPIO 13", connectedTo: "Red Status LED (Cutoff Hazard) via 220Ω", type: "Digital Out" }
    ]
  },
  lm2596: {
    name: "LM2596 DC-DC Step-Down Buck Converter",
    category: "Power Regulation",
    description: "High-efficiency (up to 92%) switching regulator stepping down 12V DC input (battery or solar panel) to stable 5.0V DC (up to 3A) for the ESP32, 4-channel relay board, and 5V sensor modules.",
    power: "Input: 12V DC (9-35V) | Output: 5.0V DC regulated @ 3A max",
    pins: [
      { pin: "IN+", connectedTo: "+12V DC Battery / Solar MPPT Rail", type: "Power In" },
      { pin: "IN-", connectedTo: "System Common Ground (GND)", type: "Ground" },
      { pin: "OUT+", connectedTo: "+5V DC Bus (ESP32 VIN, Relay VCC, LCD VCC)", type: "Power Out" },
      { pin: "OUT-", connectedTo: "System Common Ground (GND)", type: "Ground" }
    ]
  },
  relayModule: {
    name: "4-Channel 5V Optocoupled Relay Board",
    category: "High-Power Switching",
    description: "Optically isolated relays with flyback snubbers. Allows 3.3V/5V logic from the ESP32 to safely switch high-power 12V DC inductive loads (diaphragm booster pump, brass solenoids, UV ballast) without electrical noise injecting into MCU ADC lines.",
    power: "5V VCC, GND | Contacts rated 10A @ 250VAC / 30VDC",
    pins: [
      { pin: "VCC / JD-VCC", connectedTo: "+5V DC Power Rail", type: "Power" },
      { pin: "GND", connectedTo: "System Common Ground Bus", type: "Ground" },
      { pin: "IN1", connectedTo: "ESP32 GPIO 25 -> Controls 12V Booster Pump", type: "Control In" },
      { pin: "IN2", connectedTo: "ESP32 GPIO 26 -> Controls 12V Clean Solenoid Valve", type: "Control In" },
      { pin: "IN3", connectedTo: "ESP32 GPIO 27 -> Controls 12V Reject Solenoid Valve", type: "Control In" },
      { pin: "IN4", connectedTo: "Spare / 12V UV Ballast Supply", type: "Control In" }
    ]
  },
  phSensor: {
    name: "Analog pH Sensor Kit (E-201-C Probe + Amp)",
    category: "Analytical Sensor",
    description: "Glass combination electrode paired with an operational amplifier conditioning module. Converts the minute electrochemical potential generated across the hydrogen-ion sensitive glass membrane into a 0-3.3V/5V analog voltage proportional to pH 0-14.",
    power: "5V or 3.3V VCC, GND",
    pins: [
      { pin: "VCC", connectedTo: "+5V DC Bus", type: "Power" },
      { pin: "GND", connectedTo: "System Ground", type: "Ground" },
      { pin: "Po (Analog)", connectedTo: "ESP32 GPIO 34 (ADC1_CH6)", type: "Analog Out (0-3.3V)" },
      { pin: "BNC Port", connectedTo: "E-201-C Glass Bulb Probe", type: "Sensor Probe" }
    ]
  },
  tdsSensor: {
    name: "Gravity Analog TDS Sensor Probe",
    category: "Analytical Sensor",
    description: "Measures electrical conductivity of dissolved conductive ions (salts, sulfates, pyritic heavy metals) in aqueous solution. Features an AC excitation signal to minimize electrode polarization and prolong probe lifespan.",
    power: "3.3V - 5.5V VCC, GND",
    pins: [
      { pin: "VCC (+)", connectedTo: "+3.3V or +5V DC Rail", type: "Power" },
      { pin: "GND (-)", connectedTo: "System Ground", type: "Ground" },
      { pin: "Signal (A)", connectedTo: "ESP32 GPIO 35 (ADC1_CH7)", type: "Analog Out (0-2.8V)" }
    ]
  },
  turbiditySensor: {
    name: "TS-300B Optical Turbidity Sensor Module",
    category: "Optical Sensor",
    description: "Nephelometric turbidity detector using an infrared LED (850nm) and phototransistor positioned at 90° to measure light scattered by suspended silt, gravel fines, and coal slurry particles according to ISO 7027.",
    power: "5V VCC, GND",
    pins: [
      { pin: "VCC", connectedTo: "+5V DC Bus", type: "Power" },
      { pin: "GND", connectedTo: "System Ground", type: "Ground" },
      { pin: "Aout", connectedTo: "ESP32 GPIO 32 (ADC1_CH4)", type: "Analog Out (Inverted: 4.1V clear -> 1.2V turbid)" }
    ]
  },
  ds18b20: {
    name: "DS18B20 Digital Waterproof Temperature Probe",
    category: "Temperature Sensor",
    description: "Stainless steel encased digital thermometer communicating over Maxim 1-Wire bus with 12-bit resolution (0.0625°C). Critical for performing temperature compensation on pH and TDS readings.",
    power: "3.0V - 5.5V VDD, GND",
    pins: [
      { pin: "RED (VDD)", connectedTo: "+3.3V DC Bus", type: "Power" },
      { pin: "BLACK (GND)", connectedTo: "System Ground", type: "Ground" },
      { pin: "YELLOW (Data)", connectedTo: "ESP32 GPIO 4 + 4.7kΩ Pull-up to 3.3V", type: "1-Wire Bidirectional" }
    ]
  },
  hcsr04: {
    name: "HC-SR04 Ultrasonic Distance Sensor",
    category: "Liquid Level Sensor",
    description: "Mounted at top of the Raw Water Tank. Emits 40kHz ultrasound bursts and measures echo return time to calculate liquid surface distance. Protects the 12V pump from cavitation and dry-run burnouts.",
    power: "5V VCC, GND",
    pins: [
      { pin: "VCC", connectedTo: "+5V DC Bus", type: "Power" },
      { pin: "GND", connectedTo: "System Ground", type: "Ground" },
      { pin: "Trig", connectedTo: "ESP32 GPIO 5", type: "Digital Out (10µs pulse)" },
      { pin: "Echo (5V)", connectedTo: "Voltage Divider (1kΩ in series, 2kΩ to GND) -> ESP32 GPIO 18", type: "Level-Shifted 3.3V In" }
    ]
  },
  lcd2004: {
    name: "I2C 2004 Character LCD (PCF8574 Backpack)",
    category: "Display",
    description: "20 characters by 4 lines LCD with HD44780 controller and PCF8574 I2C expander chip (Address 0x27). Reduces 16 LCD pins down to only 2 I2C wires (SDA/SCL).",
    power: "5V VCC, GND",
    pins: [
      { pin: "VCC", connectedTo: "+5V DC Bus", type: "Power" },
      { pin: "GND", connectedTo: "System Ground", type: "Ground" },
      { pin: "SDA", connectedTo: "ESP32 GPIO 21 (I2C SDA)", type: "I2C Data" },
      { pin: "SCL", connectedTo: "ESP32 GPIO 22 (I2C SCL)", type: "I2C Clock" }
    ]
  },
  actuators: {
    name: "12V Actuators (Pump, Solenoids & UV)",
    category: "Pneumatic & Hydraulic Actuators",
    description: "High-power inductive elements operated via 4-Channel Relay contacts. Includes 1N4007 flyback diodes across coils to clamp inductive back-EMF spikes.",
    power: "12V DC Battery / Power Supply @ 2.5A total capacity",
    pins: [
      { pin: "Booster Pump (+)", connectedTo: "Relay 1 NO Contact (COM to +12V)", type: "12V Switched" },
      { pin: "Clean Solenoid (+)", connectedTo: "Relay 2 NO Contact (COM to +12V)", type: "12V Switched (NC valve)" },
      { pin: "Reject Solenoid (+)", connectedTo: "Relay 3 NO Contact (COM to +12V)", type: "12V Switched (NO valve)" },
      { pin: "UV Ballast (+)", connectedTo: "Relay 4 NO Contact (COM to +12V)", type: "12V Switched" },
      { pin: "All Return Lines (-)", connectedTo: "System Common Ground (GND)", type: "Ground" }
    ]
  }
};

document.addEventListener('DOMContentLoaded', () => {
  const modal = document.getElementById('componentModal');
  const modalTitle = document.getElementById('modalTitle');
  const modalCategory = document.getElementById('modalCategory');
  const modalDesc = document.getElementById('modalDesc');
  const modalPower = document.getElementById('modalPower');
  const modalPins = document.getElementById('modalPins');
  const closeModalBtn = document.getElementById('closeModalBtn');

  // Interactive component click handler
  const clickableNodes = document.querySelectorAll('[data-component-id]');
  clickableNodes.forEach(node => {
    node.addEventListener('click', () => {
      const compId = node.getAttribute('data-component-id');
      const data = CIRCUIT_COMPONENTS[compId];
      if (data && modal) {
        modalTitle.textContent = data.name;
        modalCategory.textContent = data.category;
        modalDesc.textContent = data.description;
        modalPower.textContent = data.power;

        modalPins.innerHTML = '';
        data.pins.forEach(p => {
          const row = document.createElement('tr');
          row.className = 'border-b border-slate-800 text-xs font-mono';
          row.innerHTML = `
            <td class="py-2 px-3 font-bold text-sky-300">${p.pin}</td>
            <td class="py-2 px-3 text-slate-300">${p.connectedTo}</td>
            <td class="py-2 px-3 text-slate-400">${p.type}</td>
          `;
          modalPins.appendChild(row);
        });

        modal.classList.remove('hidden');
      }
    });
  });

  if (closeModalBtn && modal) {
    closeModalBtn.addEventListener('click', () => {
      modal.classList.add('hidden');
    });
    modal.addEventListener('click', (e) => {
      if (e.target === modal) modal.classList.add('hidden');
    });
  }

  // Filter wire highlighting buttons
  const filterBtns = document.querySelectorAll('[data-circuit-filter]');
  const circuitSvg = document.getElementById('circuitSchematicSvg');

  filterBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      const filter = btn.getAttribute('data-circuit-filter');
      
      filterBtns.forEach(b => {
        b.classList.remove('bg-sky-600', 'text-white', 'border-sky-500');
        b.classList.add('bg-slate-800', 'text-slate-300', 'border-slate-700');
      });
      btn.classList.add('bg-sky-600', 'text-white', 'border-sky-500');
      btn.classList.remove('bg-slate-800', 'text-slate-300', 'border-slate-700');

      if (!circuitSvg) return;

      const wires = circuitSvg.querySelectorAll('[data-wire-group]');
      wires.forEach(w => {
        const grp = w.getAttribute('data-wire-group');
        if (filter === 'all' || grp === filter) {
          w.style.opacity = '1.0';
          w.style.strokeWidth = w.getAttribute('data-orig-width') || '2.5';
        } else {
          w.style.opacity = '0.12';
          w.style.strokeWidth = '1';
        }
      });
    });
  });

  // Store original wire stroke widths
  if (circuitSvg) {
    const wires = circuitSvg.querySelectorAll('[data-wire-group]');
    wires.forEach(w => {
      const sw = w.getAttribute('stroke-width') || '2';
      w.setAttribute('data-orig-width', sw);
    });
  }
});
