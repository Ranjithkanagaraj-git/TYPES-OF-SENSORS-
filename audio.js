/**
 * audio.js - Web Audio API Synthesizer for SIH26040 Virtual Hardware
 * Provides realistic audio effects for:
 * 1. Piezo Buzzer (2.8 kHz pulsed alarm on unsafe water)
 * 2. 12V DC Diaphragm Water Pump (Low frequency mechanical vibration & hum)
 * 3. Solenoid Valve Click (Mechanical actuation pulse)
 */

class HardwareAudioEngine {
  constructor() {
    this.ctx = null;
    this.isMuted = true; // Default muted to respect browser autoplay policies and user preference
    this.isBuzzerActive = false;
    this.buzzerOsc = null;
    this.buzzerGain = null;
    this.buzzerTimer = null;
    
    this.isPumpRunning = false;
    this.pumpOsc1 = null;
    this.pumpOsc2 = null;
    this.pumpGain = null;
    this.pumpFilter = null;
  }

  init() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
  }

  toggleMute() {
    this.init();
    this.isMuted = !this.isMuted;
    if (this.isMuted) {
      this.stopBuzzer();
      this.stopPump();
    } else {
      // If unmuted and pump was on, restart pump sound
      if (window.prototypeState && window.prototypeState.pumpOn) {
        this.startPump();
      }
      if (window.prototypeState && window.prototypeState.isUnsafe) {
        this.startBuzzer('pulse');
      }
    }
    return !this.isMuted;
  }

  startPump() {
    if (this.isMuted || !this.ctx || this.isPumpRunning) return;
    try {
      this.init();
      // Multi-oscillator mechanical pump motor simulation
      this.pumpOsc1 = this.ctx.createOscillator();
      this.pumpOsc2 = this.ctx.createOscillator();
      this.pumpGain = this.ctx.createGain();
      this.pumpFilter = this.ctx.createBiquadFilter();

      // Low rumble motor frequency (58Hz + 116Hz second harmonic)
      this.pumpOsc1.type = 'triangle';
      this.pumpOsc1.frequency.setValueAtTime(58, this.ctx.currentTime);

      this.pumpOsc2.type = 'sawtooth';
      this.pumpOsc2.frequency.setValueAtTime(116, this.ctx.currentTime);

      // Low pass filter for muffled pump casing sound
      this.pumpFilter.type = 'lowpass';
      this.pumpFilter.frequency.setValueAtTime(220, this.ctx.currentTime);

      // Low gain for background hum
      this.pumpGain.gain.setValueAtTime(0.04, this.ctx.currentTime);

      this.pumpOsc1.connect(this.pumpFilter);
      this.pumpOsc2.connect(this.pumpFilter);
      this.pumpFilter.connect(this.pumpGain);
      this.pumpGain.connect(this.ctx.destination);

      this.pumpOsc1.start();
      this.pumpOsc2.start();
      this.isPumpRunning = true;
    } catch (e) {
      console.warn('Audio startPump error:', e);
    }
  }

  stopPump() {
    if (!this.isPumpRunning) return;
    try {
      if (this.pumpGain && this.ctx) {
        this.pumpGain.gain.exponentialRampToValueAtTime(0.0001, this.ctx.currentTime + 0.1);
        setTimeout(() => {
          if (this.pumpOsc1) { this.pumpOsc1.stop(); this.pumpOsc1.disconnect(); this.pumpOsc1 = null; }
          if (this.pumpOsc2) { this.pumpOsc2.stop(); this.pumpOsc2.disconnect(); this.pumpOsc2 = null; }
          if (this.pumpGain) { this.pumpGain.disconnect(); this.pumpGain = null; }
        }, 120);
      }
    } catch (e) {}
    this.isPumpRunning = false;
  }

  startBuzzer(pattern = 'pulse') {
    if (this.isMuted || !this.ctx || this.isBuzzerActive) return;
    try {
      this.init();
      this.isBuzzerActive = true;
      this._playBuzzerCycle(pattern);
    } catch (e) {
      console.warn('Audio startBuzzer error:', e);
    }
  }

  _playBuzzerCycle(pattern) {
    if (!this.isBuzzerActive || this.isMuted || !this.ctx) return;

    try {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      // Realistic 2800 Hz resonant piezo alarm tone
      osc.type = 'square';
      osc.frequency.setValueAtTime(2800, this.ctx.currentTime);

      // Pulse envelope
      const now = this.ctx.currentTime;
      const beepDuration = pattern === 'warning' ? 0.12 : 0.22;
      const cycleInterval = pattern === 'warning' ? 700 : 350;

      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + beepDuration);

      osc.connect(gain);
      gain.connect(this.ctx.destination);

      osc.start(now);
      osc.stop(now + beepDuration);

      this.buzzerTimer = setTimeout(() => {
        if (this.isBuzzerActive && !this.isMuted) {
          this._playBuzzerCycle(pattern);
        }
      }, cycleInterval);
    } catch (e) {}
  }

  stopBuzzer() {
    this.isBuzzerActive = false;
    if (this.buzzerTimer) {
      clearTimeout(this.buzzerTimer);
      this.buzzerTimer = null;
    }
  }

  playSolenoidClick(isOpen) {
    if (this.isMuted || !this.ctx) return;
    try {
      this.init();
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      const now = this.ctx.currentTime;

      osc.type = 'sine';
      osc.frequency.setValueAtTime(isOpen ? 600 : 250, now);
      osc.frequency.exponentialRampToValueAtTime(80, now + 0.05);

      gain.gain.setValueAtTime(0.15, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);

      osc.connect(gain);
      gain.connect(this.ctx.destination);

      osc.start(now);
      osc.stop(now + 0.06);
    } catch (e) {}
  }
}

window.hardwareAudio = new HardwareAudioEngine();
