/**
 * karaoke-mvp v10.0 Gold Edition — Web Audio DSP, Pitch Detection, Test Beats & Recording Engine
 */
(function (global) {
  'use strict';

  const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

  function freqToNoteInfo(hz) {
    if (!hz || hz < 60 || hz > 1400) return { note: '--', midi: 0, cents: 0 };
    const midiFloat = 69 + 12 * Math.log2(hz / 440);
    const midi = Math.round(midiFloat);
    const cents = Math.round((midiFloat - midi) * 100);
    const note = NOTE_NAMES[((midi % 12) + 12) % 12] + (Math.floor(midi / 12) - 1);
    return { note, midi, cents };
  }

  /**
   * Autocorrelation pitch detector on a Float32 time-domain buffer.
   */
  function autoCorrelate(buf, sampleRate) {
    const SIZE = buf.length;
    let rms = 0;
    for (let i = 0; i < SIZE; i++) rms += buf[i] * buf[i];
    rms = Math.sqrt(rms / SIZE);
    if (rms < 0.015) return { hz: 0, rms };

    let r1 = 0;
    let r2 = SIZE - 1;
    const thres = 0.2;
    for (let i = 0; i < SIZE / 2; i++) {
      if (Math.abs(buf[i]) < thres) { r1 = i; break; }
    }
    for (let i = 1; i < SIZE / 2; i++) {
      if (Math.abs(buf[SIZE - i]) < thres) { r2 = SIZE - i; break; }
    }

    const trimmed = buf.slice(r1, r2);
    const len = trimmed.length;
    if (len < 32) return { hz: 0, rms };

    const c = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      let sum = 0;
      for (let j = 0; j < len - i; j++) {
        sum += trimmed[j] * trimmed[j + i];
      }
      c[i] = sum;
    }

    let d = 0;
    while (d + 1 < len && c[d] > c[d + 1]) d++;
    let maxval = -1;
    let maxpos = -1;
    for (let i = d; i < len; i++) {
      if (c[i] > maxval) {
        maxval = c[i];
        maxpos = i;
      }
    }

    if (maxpos <= 0) return { hz: 0, rms };
    let T0 = maxpos;
    if (maxpos > 0 && maxpos < len - 1) {
      const x1 = c[maxpos - 1];
      const x2 = c[maxpos];
      const x3 = c[maxpos + 1];
      const a = (x1 + x3 - 2 * x2) / 2;
      const b = (x3 - x1) / 2;
      if (a) T0 = T0 - b / (2 * a);
    }

    const hz = sampleRate / T0;
    if (hz < 65 || hz > 1200) return { hz: 0, rms };
    return { hz, rms };
  }

  class KaraokeAudioEngine {
    constructor() {
      this.ctx = null;
      this.masterGain = null;
      this.musicGain = null;
      this.micGain = null;
      this.sfxGain = null;
      this.recDest = null;

      // Mic & DSP chain
      this.micStream = null;
      this.micSource = null;
      this.mic1PreGain = null;
      this.analyser = null;
      this.mic2Stream = null;
      this.mic2Source = null;
      this.mic2Analyser = null;
      this.mic2Gain = null;
      this.mic2Active = false;
      this.mic2Muted = true;
      this.mic2Volume = 0.7;
      this.notchFilter = null;
      this.fxEqLow = null;
      this.fxEqHigh = null;
      this.fxDelay = null;
      this.fxDelayFeedback = null;
      this.fxDelayWet = null;
      this.fxConvolver = null;
      this.fxReverbWet = null;
      this.fxCompressor = null;
      this.fxRobotOsc = null;
      this.fxRobotGain = null;
      this.fxDry = null;

      this.micActive = false;
      this.micMuted = false;
      this.monitorVolume = 0.7;
      this.voiceFx = 'Clean';
      this.feedbackGuard = true;
      this.highNoteSafety = true;
      this.autoDucking = true;
      this.vocalAssist = 0.75;

      // Tempo & Key
      this.tempo = 1.0;
      this.keySemitones = 0;
      this.sabotageSpeedMul = 1.0;
      this.sabotagePitchShift = 0;

      // Test Beat & Backing Track
      this.beatStyle = 'Pop';
      this.beatEnabled = true;
      this.beatTimer = null;
      this.beatStep = 0;
      this.beatBpm = 115;
      this.acappellaMute = false;

      this.backingAudioEl = null;
      this.backingNode = null;
      this.backingPitchNode = null;
      this.vocalsNode = null;
      this.instrumentalNode = null;
      this.vocalsPitchNode = null;
      this.instrumentalPitchNode = null;
      this.pitchShiftUnavailable = false;
      this.pitchShiftGrainSize = 1024;
      this.pitchWorkletLoaded = false;
      this.pitchWorkletLoading = null;
      this.pitchShiftEngine = 'none';
      this.stemSyncTimer = null;
      this.stemSyncToleranceSec = 0.06;

      // Ghost Duet
      this.ghostRecorder = null;
      this.ghostChunks = [];
      this.ghostAudioUrl = null;
      this.ghostAudioEl = null;

      // Highlight Recorder
      this.highlightRecorder = null;
      this.highlightChunks = [];
      this.highlightStopTimer = null;
      this.highlightClipBlob = null;
      this.highlightClipUrl = null;
      this.highlightClipMimeType = '';

      // Warm-up
      this.warmupActive = false;

      this._pitchBuf = new Float32Array(2048);
      this._mic2PitchBuf = new Float32Array(2048);
    }

    ensureContext() {
      if (this.ctx) {
        if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
        return this.ctx;
      }
      const AudioCtx = global.AudioContext || global.webkitAudioContext;
      this.ctx = new AudioCtx();

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.9;

      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = 0.65;

      this.micGain = this.ctx.createGain();
      this.micGain.gain.value = this.monitorVolume;

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = 0.7;

      this.fxCompressor = this.ctx.createDynamicsCompressor();
      this.fxCompressor.threshold.value = -16;
      this.fxCompressor.ratio.value = 4;

      this.recDest = this.ctx.createMediaStreamDestination();

      this.musicGain.connect(this.masterGain);
      this.sfxGain.connect(this.masterGain);
      this.micGain.connect(this.fxCompressor);
      this.fxCompressor.connect(this.masterGain);

      this.masterGain.connect(this.ctx.destination);
      this.masterGain.connect(this.recDest);

      this.masterAnalyser = this.ctx.createAnalyser();
      this.masterAnalyser.fftSize = 128;
      this.masterAnalyser.smoothingTimeConstant = 0.78;
      this.masterGain.connect(this.masterAnalyser);
      this._freqBuf = new Uint8Array(this.masterAnalyser.frequencyBinCount);

      this._setupFxNodes();
      this._preloadPitchWorklet();
      return this.ctx;
    }

    _preloadPitchWorklet() {
      if (this.pitchWorkletLoaded || this.pitchWorkletLoading) return this.pitchWorkletLoading;
      if (!this.ctx?.audioWorklet || typeof this.ctx.audioWorklet.addModule !== 'function' || typeof global.AudioWorkletNode !== 'function') {
        return null;
      }
      this.pitchWorkletLoading = this.ctx.audioWorklet.addModule('/js/pitch-shift-worklet.js')
        .then(() => {
          this.pitchWorkletLoaded = true;
          if (this._pitchShiftRequired() && this.pitchShiftEngine !== 'worklet') {
            this._rebuildPitchShiftRouting();
          }
        })
        .catch(() => {
          this.pitchWorkletLoaded = false;
        });
      return this.pitchWorkletLoading;
    }

    getFrequencyData() {
      if (!this.masterAnalyser || !this._freqBuf) return null;
      this.masterAnalyser.getByteFrequencyData(this._freqBuf);
      return this._freqBuf;
    }

    _createImpulseResponse(seconds = 1.8, decay = 2.6) {
      const rate = this.ctx.sampleRate;
      const length = Math.floor(rate * seconds);
      const impulse = this.ctx.createBuffer(2, length, rate);
      for (let ch = 0; ch < 2; ch++) {
        const data = impulse.getChannelData(ch);
        for (let i = 0; i < length; i++) {
          data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, decay);
        }
      }
      return impulse;
    }

    _setupFxNodes() {
      // 3.1kHz Acoustic Feedback Guard notch
      this.notchFilter = this.ctx.createBiquadFilter();
      this.notchFilter.type = 'notch';
      this.notchFilter.frequency.value = 3100;
      this.notchFilter.Q.value = 8;

      this.fxEqLow = this.ctx.createBiquadFilter();
      this.fxEqLow.type = 'highpass';
      this.fxEqLow.frequency.value = 80;

      this.fxEqHigh = this.ctx.createBiquadFilter();
      this.fxEqHigh.type = 'lowpass';
      this.fxEqHigh.frequency.value = 18000;

      this.fxDry = this.ctx.createGain();
      this.fxDry.gain.value = 1.0;

      this.fxDelay = this.ctx.createDelay(1.0);
      this.fxDelay.delayTime.value = 0.24;
      this.fxDelayFeedback = this.ctx.createGain();
      this.fxDelayFeedback.gain.value = 0.25;
      this.fxDelayWet = this.ctx.createGain();
      this.fxDelayWet.gain.value = 0.0;

      this.fxDelay.connect(this.fxDelayFeedback);
      this.fxDelayFeedback.connect(this.fxDelay);
      this.fxDelay.connect(this.fxDelayWet);
      this.fxDelayWet.connect(this.micGain);

      this.fxConvolver = this.ctx.createConvolver();
      this.fxConvolver.buffer = this._createImpulseResponse(1.8, 2.5);
      this.fxReverbWet = this.ctx.createGain();
      this.fxReverbWet.gain.value = 0.0;
      this.fxConvolver.connect(this.fxReverbWet);
      this.fxReverbWet.connect(this.micGain);

      this.fxRobotOsc = this.ctx.createOscillator();
      this.fxRobotOsc.frequency.value = 55;
      this.fxRobotGain = this.ctx.createGain();
      this.fxRobotGain.gain.value = 0;
      this.fxRobotOsc.connect(this.fxRobotGain);
      this.fxRobotGain.connect(this.fxDry.gain);
      this.fxRobotOsc.start();

      // Wire filter chain
      this.notchFilter.connect(this.fxEqLow);
      this.fxEqLow.connect(this.fxEqHigh);
      this.fxEqHigh.connect(this.fxDry);
      this.fxEqHigh.connect(this.fxDelay);
      this.fxEqHigh.connect(this.fxConvolver);
      this.fxDry.connect(this.micGain);

      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 2048;
      this.mic2Analyser = this.ctx.createAnalyser();
      this.mic2Analyser.fftSize = 2048;
    }

    async listAudioDevices() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) {
        return { inputs: [], outputs: [] };
      }
      const devices = await navigator.mediaDevices.enumerateDevices();
      return {
        inputs: devices.filter((d) => d.kind === 'audioinput'),
        outputs: devices.filter((d) => d.kind === 'audiooutput')
      };
    }

    async setOutputDevice(sinkId) {
      this.ensureContext();
      this.outputSinkId = sinkId || '';
      if (!sinkId) return true;
      let applied = false;
      if (this.ctx && typeof this.ctx.setSinkId === 'function') {
        await this.ctx.setSinkId(sinkId);
        applied = true;
      }
      for (const el of [this.backingAudioEl, this.vocalsStemEl, this.instrumentalStemEl]) {
        if (el && typeof el.setSinkId === 'function' && sinkId) {
          await el.setSinkId(sinkId);
          applied = true;
        }
      }
      if (!applied) throw new Error('This browser does not support output-device routing.');
      return true;
    }

    async enableMicrophone(deviceId = null) {
      this.ensureContext();
      if (this.micActive && !deviceId) return true;
      if (this.micActive && deviceId) this.disableMicrophone();
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        if (!global.isSecureContext) {
          throw new Error('Browsers require HTTPS or localhost for Mic. Use http://localhost:3000/host.html on this PC or https://<LAN-IP>:3443/host.html over Wi-Fi.');
        }
        throw new Error('Microphone API unavailable in this browser');
      }
      const constraints = {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: false
      };
      if (deviceId) constraints.deviceId = { exact: deviceId };

      this.micStream = await navigator.mediaDevices.getUserMedia({ audio: constraints });
      this.micSource = this.ctx.createMediaStreamSource(this.micStream);
      this.mic1PreGain = this.ctx.createGain();
      this.mic1PreGain.gain.value = 1.0;
      this.micSource.connect(this.analyser);
      this.micSource.connect(this.mic1PreGain);
      this.mic1PreGain.connect(this.notchFilter);
      this.micActive = true;
      this.setVoiceFx(this.voiceFx);
      this.setFeedbackGuard(this.feedbackGuard);
      this.setMicMuted(this.micMuted);
      return true;
    }

    disableMicrophone() {
      if (this.micStream) {
        this.micStream.getTracks().forEach((t) => t.stop());
        this.micStream = null;
      }
      if (this.micSource) {
        try { this.micSource.disconnect(); } catch {}
        this.micSource = null;
      }
      if (this.mic1PreGain) {
        try { this.mic1PreGain.disconnect(); } catch {}
        this.mic1PreGain = null;
      }
      this.micActive = false;
    }

    async enableMic2(deviceId = null) {
      this.ensureContext();
      if (this.mic2Active) this.disableMic2();
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('Microphone API unavailable (requires localhost or HTTPS)');
      }
      const constraints = {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: false
      };
      if (deviceId) constraints.deviceId = { exact: deviceId };
      this.mic2Stream = await navigator.mediaDevices.getUserMedia({ audio: constraints });
      this.mic2Source = this.ctx.createMediaStreamSource(this.mic2Stream);
      this.mic2Gain = this.ctx.createGain();
      this.mic2Volume = this.mic2Volume ?? 0.7;
      this.mic2Muted = false;
      this.mic2Gain.gain.value = this.mic2Volume;
      this.mic2Source.connect(this.mic2Gain);
      this.mic2Source.connect(this.mic2Analyser);
      this.mic2Gain.connect(this.notchFilter);
      this.mic2Active = true;
      return true;
    }

    disableMic2() {
      if (this.mic2Stream) {
        this.mic2Stream.getTracks().forEach((t) => t.stop());
        this.mic2Stream = null;
      }
      if (this.mic2Source) {
        try { this.mic2Source.disconnect(); } catch {}
        this.mic2Source = null;
      }
      if (this.mic2Gain) {
        try { this.mic2Gain.disconnect(); } catch {}
        this.mic2Gain = null;
      }
      this.mic2Active = false;
    }

    setMic2Volume(val) {
      this.mic2Volume = Math.max(0, Math.min(1.2, Number(val)));
      if (this.mic2Gain && !this.mic2Muted && this.ctx) {
        this.mic2Gain.gain.setTargetAtTime(this.mic2Volume, this.ctx.currentTime, 0.03);
      }
    }

    setMic2Muted(muted) {
      this.mic2Muted = !!muted;
      if (this.mic2Gain && this.ctx) {
        this.mic2Gain.gain.setTargetAtTime(this.mic2Muted ? 0 : (this.mic2Volume ?? 0.7), this.ctx.currentTime, 0.03);
      }
    }

    setMicMuted(muted) {
      this.micMuted = !!muted;
      if (this.micGain && this.ctx) {
        this.micGain.gain.setTargetAtTime(this.micMuted ? 0 : this.monitorVolume, this.ctx.currentTime, 0.03);
      }
    }

    setMonitorVolume(val) {
      this.monitorVolume = Math.max(0, Math.min(1.2, Number(val)));
      if (!this.micMuted && this.micGain && this.ctx) {
        this.micGain.gain.setTargetAtTime(this.monitorVolume, this.ctx.currentTime, 0.03);
      }
    }

    /**
     * Auto-DJ Intermission ambient lounge music between songs
     */
    startIntermission() {
      this.ensureContext();
      if (this.intermissionTimer) return;
      const chords = [
        [261.63, 329.63, 392.0, 493.88], // Cmaj7
        [220.0, 261.63, 329.63, 392.0],  // Am7
        [174.61, 220.0, 261.63, 329.63], // Fmaj7
        [196.0, 246.94, 293.66, 392.0]   // G6
      ];
      let step = 0;
      const playChord = () => {
        if (!this.ctx || !this.musicGain) return;
        const notes = chords[step % chords.length];
        step++;
        const t = this.ctx.currentTime;
        notes.forEach((freq) => {
          const osc = this.ctx.createOscillator();
          const g = this.ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, t);
          g.gain.setValueAtTime(0.001, t);
          g.gain.linearRampToValueAtTime(0.035, t + 0.4);
          g.gain.exponentialRampToValueAtTime(0.001, t + 2.8);
          osc.connect(g);
          g.connect(this.musicGain);
          osc.start(t);
          osc.stop(t + 2.9);
        });
      };
      playChord();
      this.intermissionTimer = setInterval(playChord, 3000);
    }

    stopIntermission() {
      if (this.intermissionTimer) {
        clearInterval(this.intermissionTimer);
        this.intermissionTimer = null;
      }
    }

    /**
     * 4-beat Audio/Visual Sync Calibration Test for dialing in HDMI TV lag
     */
    playSyncTestBeeps(onBeat) {
      this.ensureContext();
      for (let i = 0; i < 4; i++) {
        setTimeout(() => {
          const t = this.ctx.currentTime;
          const osc = this.ctx.createOscillator();
          const g = this.ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(i === 3 ? 1046.5 : 660, t);
          g.gain.setValueAtTime(0.22, t);
          g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
          osc.connect(g);
          g.connect(this.sfxGain);
          osc.start(t);
          osc.stop(t + 0.14);
          if (onBeat) onBeat(i + 1, 4);
        }, i * 500);
      }
    }

    setFeedbackGuard(enabled) {
      this.feedbackGuard = !!enabled;
      if (!this.notchFilter || !this.ctx) return;
      this.notchFilter.type = this.feedbackGuard ? 'notch' : 'allpass';
      this.notchFilter.frequency.value = 3100;
      this.notchFilter.Q.value = 8;
    }

    setVoiceFx(preset) {
      this.voiceFx = preset;
      if (!this.ctx) return;
      const t = this.ctx.currentTime;

      // Reset baseline
      this.fxEqLow.frequency.setTargetAtTime(80, t, 0.05);
      this.fxEqHigh.frequency.setTargetAtTime(18000, t, 0.05);
      this.fxDelayWet.gain.setTargetAtTime(0, t, 0.05);
      this.fxDelayFeedback.gain.setTargetAtTime(0.2, t, 0.05);
      this.fxReverbWet.gain.setTargetAtTime(0, t, 0.05);
      this.fxRobotGain.gain.setTargetAtTime(0, t, 0.05);

      switch (preset) {
        case 'Stadium':
          this.fxReverbWet.gain.setTargetAtTime(0.55, t, 0.05);
          this.fxDelay.delayTime.setTargetAtTime(0.28, t, 0.05);
          this.fxDelayWet.gain.setTargetAtTime(0.22, t, 0.05);
          break;
        case 'Megaphone':
          this.fxEqLow.frequency.setTargetAtTime(650, t, 0.05);
          this.fxEqHigh.frequency.setTargetAtTime(3200, t, 0.05);
          this.fxDelayWet.gain.setTargetAtTime(0.08, t, 0.05);
          break;
        case 'Robot':
          this.fxRobotOsc.frequency.setTargetAtTime(60, t, 0.05);
          this.fxRobotGain.gain.setTargetAtTime(0.65, t, 0.05);
          this.fxDelay.delayTime.setTargetAtTime(0.04, t, 0.05);
          this.fxDelayWet.gain.setTargetAtTime(0.3, t, 0.05);
          break;
        case '50s Vinyl':
          this.fxEqLow.frequency.setTargetAtTime(320, t, 0.05);
          this.fxEqHigh.frequency.setTargetAtTime(4200, t, 0.05);
          this.fxReverbWet.gain.setTargetAtTime(0.24, t, 0.05);
          break;
        case '80s Arena':
          this.fxReverbWet.gain.setTargetAtTime(0.62, t, 0.05);
          this.fxDelay.delayTime.setTargetAtTime(0.34, t, 0.05);
          this.fxDelayFeedback.gain.setTargetAtTime(0.38, t, 0.05);
          this.fxDelayWet.gain.setTargetAtTime(0.32, t, 0.05);
          break;
        case '2000s Radio':
          this.fxEqLow.frequency.setTargetAtTime(220, t, 0.05);
          this.fxEqHigh.frequency.setTargetAtTime(7500, t, 0.05);
          this.fxReverbWet.gain.setTargetAtTime(0.15, t, 0.05);
          this.fxCompressor.threshold.setTargetAtTime(-26, t, 0.05);
          this.fxCompressor.ratio.setTargetAtTime(8, t, 0.05);
          break;
        default: // Clean
          this.fxCompressor.threshold.setTargetAtTime(-16, t, 0.05);
          this.fxCompressor.ratio.setTargetAtTime(4, t, 0.05);
          break;
      }
    }

    setTempo(rate) {
      this.tempo = Math.max(0.75, Math.min(1.35, Number(rate)));
      this._applyPlaybackRate();
    }

    setKey(semitones) {
      this.keySemitones = Math.max(-6, Math.min(6, Math.round(Number(semitones))));
      this._rebuildPitchShiftRouting();
      this._applyPlaybackRate();
      return !this.pitchShiftUnavailable;
    }

    _pitchShiftRequired() {
      return this.keySemitones + this.sabotagePitchShift !== 0;
    }

    _canPitchShift() {
      return Boolean(
        this.ctx && (
          (this.pitchWorkletLoaded && typeof global.AudioWorkletNode === 'function')
          || typeof this.ctx.createScriptProcessor === 'function'
        )
      );
    }

    _currentPitchRatio() {
      return Math.pow(2, (this.keySemitones + this.sabotagePitchShift) / 12);
    }

    _updateWorkletPitchParams() {
      const ratio = this._currentPitchRatio();
      const now = this.ctx ? this.ctx.currentTime : 0;
      [this.backingPitchNode, this.vocalsPitchNode, this.instrumentalPitchNode].forEach((node) => {
        const param = node?.parameters?.get?.('pitchRatio');
        if (param) param.setTargetAtTime(ratio, now, 0.02);
      });
    }

    _createPitchShiftNode(sourceNode, destination) {
      if (!this._canPitchShift()) return null;
      if (this.pitchWorkletLoaded && typeof global.AudioWorkletNode === 'function') {
        try {
          const workletNode = new global.AudioWorkletNode(this.ctx, 'sundayroom-pitch-shifter', {
            numberOfInputs: 1,
            numberOfOutputs: 1,
            outputChannelCount: [2],
            processorOptions: { grainSize: this.pitchShiftGrainSize }
          });
          const param = workletNode.parameters?.get?.('pitchRatio');
          if (param) param.setValueAtTime(this._currentPitchRatio(), this.ctx.currentTime);
          sourceNode.connect(workletNode);
          workletNode.connect(destination);
          this.pitchShiftEngine = 'worklet';
          return workletNode;
        } catch {
          // Fall through to ScriptProcessor fallback when worklet instantiation fails
        }
      }
      if (typeof this.ctx.createScriptProcessor !== 'function') return null;
      const grainSize = this.pitchShiftGrainSize;
      const hopSize = Math.floor(grainSize / 2);
      const ringSize = grainSize * 4;
      const channelStates = [0, 1].map(() => ({
        buffer: new Float32Array(ringSize),
        writeIndex: 0,
        framesSinceGrain: 0,
        nextGrain: 0,
        grains: [
          { active: false, age: 0, readPos: 0 },
          { active: false, age: 0, readPos: 0 }
        ]
      }));
      const processor = this.ctx.createScriptProcessor(1024, 2, 2);
      processor.onaudioprocess = (event) => {
        const input = event.inputBuffer;
        const output = event.outputBuffer;
        const ratio = this._currentPitchRatio();
        for (let channel = 0; channel < output.numberOfChannels; channel++) {
          const outputData = output.getChannelData(channel);
          const inputData = input.numberOfChannels
            ? input.getChannelData(Math.min(channel, input.numberOfChannels - 1))
            : null;
          const state = channelStates[channel] || channelStates[0];
          for (let index = 0; index < outputData.length; index++) {
            const sample = inputData ? inputData[index] || 0 : 0;
            state.buffer[state.writeIndex] = sample;
            if (state.framesSinceGrain === 0) {
              const grain = state.grains[state.nextGrain];
              grain.active = true;
              grain.age = 0;
              grain.readPos = (state.writeIndex - grainSize * 2 + ringSize) % ringSize;
              state.nextGrain = (state.nextGrain + 1) % state.grains.length;
            }

            let mixed = 0;
            for (const grain of state.grains) {
              if (!grain.active) continue;
              const base = Math.floor(grain.readPos) % ringSize;
              const next = (base + 1) % ringSize;
              const fraction = grain.readPos - Math.floor(grain.readPos);
              const sourceSample = state.buffer[base] * (1 - fraction) + state.buffer[next] * fraction;
              const phase = grain.age / Math.max(1, grainSize - 1);
              const window = 0.5 - 0.5 * Math.cos(2 * Math.PI * phase);
              mixed += sourceSample * window;
              grain.age += 1;
              grain.readPos = (grain.readPos + ratio) % ringSize;
              if (grain.age >= grainSize) grain.active = false;
            }
            outputData[index] = Math.max(-1, Math.min(1, mixed));
            state.writeIndex = (state.writeIndex + 1) % ringSize;
            state.framesSinceGrain = (state.framesSinceGrain + 1) % hopSize;
          }
        }
      };
      sourceNode.connect(processor);
      processor.connect(destination);
      this.pitchShiftEngine = 'script-processor';
      return processor;
    }

    _rebuildPitchShiftRouting() {
      const routes = [
        { source: this.backingNode, destination: this.musicGain, node: 'backingPitchNode' },
        { source: this.vocalsNode, destination: this.vocalsStemGain, node: 'vocalsPitchNode' },
        { source: this.instrumentalNode, destination: this.instrumentalStemGain, node: 'instrumentalPitchNode' }
      ];
      if (this._pitchShiftRequired() && this.pitchShiftEngine === 'worklet' && routes.every((r) => !r.source || this[r.node]?.parameters?.get?.('pitchRatio'))) {
        this._updateWorkletPitchParams();
        return;
      }
      this.pitchShiftUnavailable = false;
      if (!this._pitchShiftRequired()) this.pitchShiftEngine = 'none';
      for (const route of routes) {
        if (!route.source || !route.destination) continue;
        try { route.source.disconnect(); } catch {}
        if (this[route.node]) {
          try { this[route.node].disconnect(); } catch {}
          this[route.node] = null;
        }
        if (this._pitchShiftRequired()) {
          this[route.node] = this._createPitchShiftNode(route.source, route.destination);
          if (!this[route.node]) {
            route.source.connect(route.destination);
            this.pitchShiftUnavailable = true;
          }
        } else {
          route.source.connect(route.destination);
        }
      }
    }

    _applyPlaybackRate() {
      const effectiveRate = Math.max(0.5, Math.min(2.0, this.tempo * this.sabotageSpeedMul));
      [this.backingAudioEl, this.vocalsStemEl, this.instrumentalStemEl].forEach((element) => {
        if (!element) return;
        element.preservesPitch = true;
        element.mozPreservesPitch = true;
        element.webkitPreservesPitch = true;
        element.playbackRate = effectiveRate;
      });
    }

    setVocalAssist(val) {
      this.vocalAssist = Math.max(0, Math.min(1, Number(val)));
      if (this.vocalsStemGain && this.ctx) {
        this.vocalsStemGain.gain.setTargetAtTime(this.vocalAssist, this.ctx.currentTime, 0.04);
      }
    }

    triggerSabotageAudio(eventName) {
      if (eventName === 'SPEED_UP') {
        this.sabotageSpeedMul = 1.25;
        this._applyPlaybackRate();
        setTimeout(() => { this.sabotageSpeedMul = 1.0; this._applyPlaybackRate(); }, 10000);
      } else if (eventName === 'CHIPMUNK') {
        this.sabotagePitchShift = 6;
        this._rebuildPitchShiftRouting();
        this._applyPlaybackRate();
        setTimeout(() => {
          this.sabotagePitchShift = 0;
          this._rebuildPitchShiftRouting();
          this._applyPlaybackRate();
        }, 10000);
      }
    }

    crossfadeMusic() {
      if (!this.musicGain || !this.ctx) return;
      const t = this.ctx.currentTime;
      this.musicGain.gain.cancelScheduledValues(t);
      this.musicGain.gain.setValueAtTime(this.musicGain.gain.value, t);
      this.musicGain.gain.linearRampToValueAtTime(0.05, t + 0.35);
      this.musicGain.gain.linearRampToValueAtTime(0.65, t + 1.1);
    }

    _clearBacking() {
      this._stopStemSync();
      [this.backingAudioEl, this.vocalsStemEl, this.instrumentalStemEl].forEach((el) => {
        if (el) {
          try { el.pause(); } catch {}
        }
      });
      this.backingAudioEl = null;
      [this.backingNode, this.vocalsNode, this.instrumentalNode].forEach((node) => {
        if (node) {
          try { node.disconnect(); } catch {}
        }
      });
      [this.backingPitchNode, this.vocalsPitchNode, this.instrumentalPitchNode].forEach((node) => {
        if (node) {
          try { node.disconnect(); } catch {}
        }
      });
      this.backingNode = null;
      this.backingPitchNode = null;
      this.vocalsNode = null;
      this.instrumentalNode = null;
      this.vocalsPitchNode = null;
      this.instrumentalPitchNode = null;
      this.vocalsStemEl = null;
      this.instrumentalStemEl = null;
      this.stemsLoaded = false;
    }

    _syncStemClocks(force = false) {
      if (!this.stemsLoaded || !this.vocalsStemEl || !this.instrumentalStemEl) return;
      const anchor = Number(this.instrumentalStemEl.currentTime || 0);
      const vocalTime = Number(this.vocalsStemEl.currentTime || 0);
      if (force || Math.abs(anchor - vocalTime) > this.stemSyncToleranceSec) this.vocalsStemEl.currentTime = anchor;
    }

    _startStemSync() {
      this._stopStemSync();
      this.stemSyncTimer = setInterval(() => this._syncStemClocks(), 250);
    }

    _stopStemSync() {
      if (this.stemSyncTimer) clearInterval(this.stemSyncTimer);
      this.stemSyncTimer = null;
    }

    loadBackingTrack(file) {
      const url = URL.createObjectURL(file);
      return this.loadMediaElement(new Audio(), url);
    }

    loadMediaUrl(url) {
      return this.loadMediaElement(new Audio(), url);
    }

    loadMediaElement(element, url) {
      if (!element) throw new Error('A compatible audio element is required.');
      this.ensureContext();
      this._clearBacking();
      this.backingAudioEl = element;
      this.backingAudioEl.crossOrigin = 'anonymous';
      if (url && this.backingAudioEl.getAttribute('src') !== url) this.backingAudioEl.src = url;
      this.backingNode = this.ctx.createMediaElementSource(this.backingAudioEl);
      this._rebuildPitchShiftRouting();
      this._applyPlaybackRate();
      return this.backingAudioEl;
    }

    clearBackingTrack() {
      this._clearBacking();
    }

    loadSeparatedStems(vocalsUrl, instrumentalUrl) {
      this.ensureContext();
      this._clearBacking();

      this.vocalsStemEl = new Audio(vocalsUrl);
      this.vocalsStemEl.crossOrigin = 'anonymous';
      this.instrumentalStemEl = new Audio(instrumentalUrl);
      this.instrumentalStemEl.crossOrigin = 'anonymous';

      this.vocalsNode = this.ctx.createMediaElementSource(this.vocalsStemEl);
      this.instrumentalNode = this.ctx.createMediaElementSource(this.instrumentalStemEl);

      this.vocalsStemGain = this.ctx.createGain();
      this.vocalsStemGain.gain.value = this.vocalAssist;
      this.instrumentalStemGain = this.ctx.createGain();
      this.instrumentalStemGain.gain.value = 1.0;

      this.vocalsStemGain.connect(this.musicGain);
      this.instrumentalStemGain.connect(this.musicGain);

      this.stemsLoaded = true;
      this._rebuildPitchShiftRouting();
      this._applyPlaybackRate();
    }

    playBacking() {
      if (this.stemsLoaded && this.vocalsStemEl && this.instrumentalStemEl) {
        const t = this.instrumentalStemEl.currentTime || 0;
        this.vocalsStemEl.currentTime = t;
        this._startStemSync();
        Promise.all([this.instrumentalStemEl.play(), this.vocalsStemEl.play()]).catch(() => {
          this.pauseBacking();
        });
      } else if (this.backingAudioEl) {
        this.backingAudioEl.play().catch(() => {});
      }
    }

    pauseBacking() {
      this._stopStemSync();
      if (this.vocalsStemEl) this.vocalsStemEl.pause();
      if (this.instrumentalStemEl) this.instrumentalStemEl.pause();
      if (this.backingAudioEl) this.backingAudioEl.pause();
    }

    seekBackingDelta(deltaSec) {
      const els = this.stemsLoaded
        ? [this.instrumentalStemEl, this.vocalsStemEl]
        : [this.backingAudioEl];
      els.forEach((el) => {
        if (el) el.currentTime = Math.max(0, (el.currentTime || 0) + deltaSec);
      });
      this._syncStemClocks(true);
    }

    startBeat(bpm = 115, style = null) {
      this.ensureContext();
      if (style) this.beatStyle = style;
      this.beatBpm = bpm || 115;
      this.stopBeat();
      if (!this.beatEnabled) return;

      const scheduleTick = () => {
        if (!this.beatEnabled) return;
        const rate = this.tempo * this.sabotageSpeedMul;
        const stepMs = (60_000 / Math.max(60, this.beatBpm * rate)) / 2; // eighth notes
        if (!this.acappellaMute) {
          this._playBeatStep(this.beatStep);
        }
        this.beatStep = (this.beatStep + 1) % 16;
        this.beatTimer = setTimeout(scheduleTick, stepMs);
      };
      scheduleTick();
    }

    stopBeat() {
      if (this.beatTimer) {
        clearTimeout(this.beatTimer);
        this.beatTimer = null;
      }
    }

    _playBeatStep(step) {
      if (!this.ctx || !this.musicGain) return;
      const t = this.ctx.currentTime;
      const pitchMul = Math.pow(2, (this.keySemitones + this.sabotagePitchShift) / 12);

      // Kick on 0, 4, 8, 12 (or syncopated for Lo-Fi)
      const isKick = this.beatStyle === 'Lo-Fi'
        ? (step === 0 || step === 6 || step === 10)
        : (step % 4 === 0);
      if (isKick) {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(140, t);
        osc.frequency.exponentialRampToValueAtTime(42, t + 0.14);
        g.gain.setValueAtTime(0.38, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
        osc.connect(g);
        g.connect(this.musicGain);
        osc.start(t);
        osc.stop(t + 0.2);
      }

      // Snare on 4, 12
      if (step === 4 || step === 12) {
        this._playNoiseBurst(0.11, 1400, this.beatStyle === 'Lo-Fi' ? 0.12 : 0.22);
      }

      // Hi-hat on offbeats
      if (step % 2 === 1) {
        this._playNoiseBurst(0.04, 6500, 0.08);
      }

      // Bass + Pad chords on measures
      const prog = this.beatStyle === '80s Synth'
        ? [130.81, 164.81, 196.0, 146.83] // C E G D
        : this.beatStyle === 'Lo-Fi'
          ? [110.0, 146.83, 130.81, 123.47]
          : [130.81, 196.0, 220.0, 174.61]; // C G Am F
      const chordIdx = Math.floor(step / 4) % prog.length;
      const root = prog[chordIdx] * pitchMul;

      if (step % 4 === 0) {
        const bass = this.ctx.createOscillator();
        const bg = this.ctx.createGain();
        bass.type = this.beatStyle === '80s Synth' ? 'sawtooth' : 'triangle';
        const filt = this.ctx.createBiquadFilter();
        filt.type = 'lowpass';
        filt.frequency.value = this.beatStyle === 'Lo-Fi' ? 500 : 1200;
        bass.frequency.setValueAtTime(root, t);
        bg.gain.setValueAtTime(0.18, t);
        bg.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
        bass.connect(filt);
        filt.connect(bg);
        bg.connect(this.musicGain);
        bass.start(t);
        bass.stop(t + 0.44);

        // Warm chord stab
        [1, 1.25, 1.5].forEach((mult) => {
          const osc = this.ctx.createOscillator();
          const cg = this.ctx.createGain();
          osc.type = this.beatStyle === '80s Synth' ? 'sawtooth' : 'sine';
          osc.frequency.setValueAtTime(root * 2 * mult, t);
          cg.gain.setValueAtTime(0.045, t);
          cg.gain.exponentialRampToValueAtTime(0.001, t + 0.48);
          osc.connect(cg);
          cg.connect(this.musicGain);
          osc.start(t);
          osc.stop(t + 0.5);
        });
      }
    }

    _playNoiseBurst(duration, hpFreq, vol) {
      const len = Math.floor(this.ctx.sampleRate * duration);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.value = hpFreq;
      const g = this.ctx.createGain();
      const t = this.ctx.currentTime;
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + duration);
      src.connect(filter);
      filter.connect(g);
      g.connect(this.musicGain);
      src.start(t);
    }

    /**
     * 10-second Vocal Warm-Up Scale (C4 -> C5 -> C4)
     */
    playWarmupScale(onNote) {
      this.ensureContext();
      if (this.warmupActive) return;
      this.warmupActive = true;
      const scale = [
        { note: 'C4', hz: 261.63 }, { note: 'D4', hz: 293.66 },
        { note: 'E4', hz: 329.63 }, { note: 'F4', hz: 349.23 },
        { note: 'G4', hz: 392.00 }, { note: 'A4', hz: 440.00 },
        { note: 'B4', hz: 493.88 }, { note: 'C5', hz: 523.25 },
        { note: 'G4', hz: 392.00 }, { note: 'E4', hz: 329.63 },
        { note: 'C4', hz: 261.63 }
      ];
      scale.forEach((step, idx) => {
        setTimeout(() => {
          const t = this.ctx.currentTime;
          const osc = this.ctx.createOscillator();
          const g = this.ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(step.hz, t);
          g.gain.setValueAtTime(0.24, t);
          g.gain.exponentialRampToValueAtTime(0.001, t + 0.8);
          osc.connect(g);
          g.connect(this.sfxGain);
          osc.start(t);
          osc.stop(t + 0.85);
          if (onNote) onNote(step, idx === scale.length - 1);
          if (idx === scale.length - 1) {
            setTimeout(() => { this.warmupActive = false; }, 900);
          }
        }, idx * 900);
      });
    }

    /**
     * Synthesized SFX for Crowd Events & Phone Rhythm Pads
     */
    playSfx(type) {
      this.ensureContext();
      const t = this.ctx.currentTime;

      if (type === 'AIRHORN') {
        [392, 494, 587].forEach((freq) => {
          const osc = this.ctx.createOscillator();
          const g = this.ctx.createGain();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(freq, t);
          osc.frequency.linearRampToValueAtTime(freq * 1.03, t + 0.15);
          g.gain.setValueAtTime(0.18, t);
          g.gain.exponentialRampToValueAtTime(0.001, t + 0.65);
          osc.connect(g);
          g.connect(this.sfxGain);
          osc.start(t);
          osc.stop(t + 0.68);
        });
      } else if (type === 'tambourine') {
        this._playNoiseBurst(0.14, 5500, 0.35);
      } else if (type === 'clap') {
        this._playNoiseBurst(0.09, 1200, 0.4);
      } else if (type === 'cowbell') {
        [540, 800].forEach((freq) => {
          const osc = this.ctx.createOscillator();
          const g = this.ctx.createGain();
          osc.type = 'square';
          osc.frequency.setValueAtTime(freq, t);
          g.gain.setValueAtTime(0.15, t);
          g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
          osc.connect(g);
          g.connect(this.sfxGain);
          osc.start(t);
          osc.stop(t + 0.2);
        });
      } else if (type === 'CHAIR_TURN' || type === 'encore') {
        [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
          const osc = this.ctx.createOscillator();
          const g = this.ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(freq, t + i * 0.08);
          g.gain.setValueAtTime(0.18, t + i * 0.08);
          g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.08 + 0.38);
          osc.connect(g);
          g.connect(this.sfxGain);
          osc.start(t + i * 0.08);
          osc.stop(t + i * 0.08 + 0.4);
        });
      } else {
        // Subtle chime for FIRE / general event
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(587, t);
        osc.frequency.exponentialRampToValueAtTime(880, t + 0.18);
        g.gain.setValueAtTime(0.14, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
        osc.connect(g);
        g.connect(this.sfxGain);
        osc.start(t);
        osc.stop(t + 0.25);
      }
    }

    /**
     * Live pitch analysis + Ambient Auto-Ducking + High-Note Safety Net (>440Hz)
     */
    samplePitch() {
      if (!this.analyser || !this.micActive || !this.ctx) {
        return { hz: 0, note: '--', cents: 0, rms: 0, highNoteGuardTriggered: false };
      }
      this.analyser.getFloatTimeDomainData(this._pitchBuf);
      const { hz, rms } = autoCorrelate(this._pitchBuf, this.ctx.sampleRate);
      const info = freqToNoteInfo(hz);

      // Ambient Auto-Ducking: duck backing track smoothly when vocalist sings
      if (this.autoDucking && this.musicGain) {
        const targetDuck = rms > 0.04 ? 0.38 : 0.65;
        this.musicGain.gain.setTargetAtTime(targetDuck, this.ctx.currentTime, 0.12);
      }

      // High-Note Safety Net (>440Hz): gently smooth sharp sibilance
      let highNoteGuardTriggered = false;
      if (this.highNoteSafety && hz > 440) {
        highNoteGuardTriggered = true;
        if (this.fxCompressor) {
          this.fxCompressor.threshold.setTargetAtTime(-24, this.ctx.currentTime, 0.04);
        }
      }

      return { hz, rms, note: info.note, midi: info.midi, cents: info.cents, highNoteGuardTriggered };
    }

    sampleMic2() {
      if (!this.mic2Analyser || !this.mic2Active || !this.ctx) {
        return { hz: 0, note: '--', cents: 0, rms: 0 };
      }
      this.mic2Analyser.getFloatTimeDomainData(this._mic2PitchBuf);
      const { hz, rms } = autoCorrelate(this._mic2PitchBuf, this.ctx.sampleRate);
      const info = freqToNoteInfo(hz);
      return { hz, rms, note: info.note, midi: info.midi, cents: info.cents };
    }

    /**
     * Ghost Duet vocal layer recorder
     */
    startGhostRecording() {
      if (!this.micStream || typeof MediaRecorder === 'undefined') {
        throw new Error('Enable microphone first to record a Ghost Duet layer');
      }
      if (this.ghostRecorder && this.ghostRecorder.state !== 'inactive') {
        throw new Error('A Ghost Duet recording is already in progress.');
      }
      this.ghostChunks = [];
      const recorder = new MediaRecorder(this.micStream);
      this.ghostRecorder = recorder;
      recorder.ondataavailable = (e) => { if (e.data.size > 0) this.ghostChunks.push(e.data); };
      recorder.onstop = () => {
        const blob = new Blob(this.ghostChunks, { type: recorder.mimeType || 'audio/webm' });
        if (this.ghostAudioUrl) URL.revokeObjectURL(this.ghostAudioUrl);
        this.ghostAudioUrl = URL.createObjectURL(blob);
        this.ghostChunks = [];
        if (this.ghostRecorder === recorder) this.ghostRecorder = null;
      };
      recorder.start();
    }

    stopGhostRecording() {
      if (this.ghostRecorder && this.ghostRecorder.state !== 'inactive') {
        this.ghostRecorder.stop();
      }
    }

    hasGhostLayer() {
      return Boolean(this.ghostAudioUrl);
    }

    downloadGhostLayer() {
      if (!this.ghostAudioUrl) return false;
      const link = document.createElement('a');
      link.href = this.ghostAudioUrl;
      link.download = `ghost-duet-${Date.now()}.webm`;
      link.click();
      return true;
    }

    clearGhostLayer() {
      if (this.ghostAudioEl) {
        this.ghostAudioEl.pause();
        this.ghostAudioEl.src = '';
        this.ghostAudioEl = null;
      }
      if (this.ghostAudioUrl) URL.revokeObjectURL(this.ghostAudioUrl);
      this.ghostAudioUrl = null;
      this.ghostChunks = [];
      return true;
    }

    playGhostLayer() {
      if (!this.ghostAudioUrl) return false;
      if (this.ghostAudioEl) this.ghostAudioEl.pause();
      this.ghostAudioEl = new Audio(this.ghostAudioUrl);
      this.ghostAudioEl.volume = 0.7;
      this.ghostAudioEl.play().catch(() => {});
      return true;
    }

    getHighlightRecordingCapabilities(canvasEl = null) {
      const mimeCandidates = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
      const mediaRecorder = typeof global.MediaRecorder === 'function';
      const mediaStream = typeof global.MediaStream === 'function';
      const canvasCapture = Boolean(canvasEl && typeof canvasEl.captureStream === 'function');
      const audioTracks = this.recDest?.stream?.getAudioTracks?.() || [];
      const mimeType = mediaRecorder && typeof global.MediaRecorder.isTypeSupported === 'function'
        ? mimeCandidates.find((candidate) => global.MediaRecorder.isTypeSupported(candidate)) || ''
        : mediaRecorder ? 'browser default' : '';
      const staticSupported = mediaRecorder && mediaStream && canvasCapture && Boolean(mimeType);
      const audioMixReady = audioTracks.length > 0;
      let reason = '';
      if (!mediaRecorder) reason = 'MediaRecorder is not supported in this browser.';
      else if (!mediaStream) reason = 'MediaStream capture is not supported in this browser.';
      else if (!canvasCapture) reason = 'Composed canvas capture is not supported in this browser.';
      else if (!mimeType) reason = 'This browser has no compatible WebM recorder.';
      else if (!audioMixReady) reason = 'Start local audio once before recording a highlight.';
      return {
        supported: staticSupported && audioMixReady,
        staticSupported,
        audioMixReady,
        mimeType,
        reason
      };
    }

    hasHighlightClip() {
      return Boolean(this.highlightClipUrl);
    }

    downloadHighlightClip() {
      if (!this.highlightClipUrl) return false;
      const link = document.createElement('a');
      link.href = this.highlightClipUrl;
      link.download = `karaoke-highlight-${Date.now()}.webm`;
      link.click();
      return true;
    }

    clearHighlightClip() {
      if (this.highlightClipUrl) URL.revokeObjectURL(this.highlightClipUrl);
      this.highlightClipBlob = null;
      this.highlightClipUrl = null;
      this.highlightClipMimeType = '';
      this.highlightChunks = [];
      return true;
    }

    /**
     * 15-second Highlight Clip .webm recorder (stage canvas + mixed Web Audio)
     */
    recordHighlightClip(canvasEl, durationMs = 15000, onComplete, onError) {
      this.ensureContext();
      if (this.highlightRecorder && this.highlightRecorder.state !== 'inactive') {
        throw new Error('A highlight recording is already in progress.');
      }
      if (!Number.isFinite(durationMs) || durationMs < 1000 || durationMs > 60000) {
        throw new Error('Highlight duration must be between 1 and 60 seconds.');
      }
      const capabilities = this.getHighlightRecordingCapabilities(canvasEl);
      if (!capabilities.staticSupported) throw new Error(capabilities.reason);
      const tracks = [];
      let videoTracks;
      try {
        videoTracks = canvasEl.captureStream(24).getVideoTracks();
      } catch {
        throw new Error('This browser cannot capture the composed stage canvas.');
      }
      if (!videoTracks.length) throw new Error('The composed stage canvas did not provide a video track.');
      tracks.push(...videoTracks);
      if (this.recDest && this.recDest.stream) {
        tracks.push(...this.recDest.stream.getAudioTracks());
      }
      if (tracks.length < 2) throw new Error('The highlight audio mix is unavailable. Start local audio once, then retry.');
      const combined = new MediaStream(tracks);
      this.highlightChunks = [];
      const mimeCandidates = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
      const supportedMime = typeof MediaRecorder.isTypeSupported === 'function'
        ? mimeCandidates.find((mimeType) => MediaRecorder.isTypeSupported(mimeType))
        : 'video/webm';
      try {
        this.highlightRecorder = supportedMime
          ? new MediaRecorder(combined, { mimeType: supportedMime })
          : new MediaRecorder(combined);
      } catch {
        throw new Error('This browser cannot record a compatible WebM highlight.');
      }
      let recordingFailed = false;
      this.highlightRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) this.highlightChunks.push(e.data);
      };
      const recorder = this.highlightRecorder;
      recorder.onstop = () => {
        if (this.highlightStopTimer) {
          clearTimeout(this.highlightStopTimer);
          this.highlightStopTimer = null;
        }
        const blob = new Blob(this.highlightChunks, { type: recorder.mimeType || 'video/webm' });
        if (recordingFailed) return;
        if (!blob.size) {
          videoTracks.forEach((track) => track.stop());
          if (this.highlightRecorder === recorder) this.highlightRecorder = null;
          if (onError) onError(new Error('The highlight recorder produced an empty clip.'));
          return;
        }
        this.clearHighlightClip();
        this.highlightClipBlob = blob;
        this.highlightClipMimeType = blob.type || 'video/webm';
        this.highlightClipUrl = URL.createObjectURL(blob);
        videoTracks.forEach((track) => track.stop());
        if (this.highlightRecorder === recorder) this.highlightRecorder = null;
        if (onComplete) onComplete({
          mimeType: this.highlightClipMimeType,
          size: blob.size
        });
      };
      recorder.onerror = () => {
        recordingFailed = true;
        if (this.highlightStopTimer) {
          clearTimeout(this.highlightStopTimer);
          this.highlightStopTimer = null;
        }
        videoTracks.forEach((track) => track.stop());
        if (this.highlightRecorder === recorder) this.highlightRecorder = null;
        if (onError) onError(new Error('The browser stopped the highlight recorder unexpectedly.'));
      };
      try {
        recorder.start();
      } catch {
        if (this.highlightRecorder === recorder) this.highlightRecorder = null;
        videoTracks.forEach((track) => track.stop());
        throw new Error('This browser could not start the WebM highlight recorder.');
      }
      this.highlightStopTimer = setTimeout(() => {
        if (recorder.state !== 'inactive') {
          recorder.stop();
        }
      }, durationMs);
    }
  }

  global.KaraokeAudioEngine = KaraokeAudioEngine;
  global.freqToNoteInfo = freqToNoteInfo;
})(typeof window !== 'undefined' ? window : globalThis);
