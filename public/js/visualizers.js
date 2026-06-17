/**
 * Vocalise Visualizer Suite
 * Handles particle backgrounds, circular track visualizers, and static waveform generation.
 */

class VisualizerSuite {
  constructor() {
    this.particleCanvas = null;
    this.particleCtx = null;
    this.visualizerCanvas = null;
    this.visualizerCtx = null;
    this.waveformCanvas = null;
    this.waveformCtx = null;

    this.particles = [];
    this.animationFrameId = null;
    this.isPlaying = false;
    
    // Waveform rendering cache
    this.waveformPeaks = [];
    this.waveformDuration = 0;
  }

  /**
   * Initialize canvas references and resize handlers
   */
  init() {
    this.particleCanvas = document.getElementById('particle-canvas');
    this.particleCtx = this.particleCanvas.getContext('2d');

    this.visualizerCanvas = document.getElementById('visualizer-canvas');
    this.visualizerCtx = this.visualizerCanvas.getContext('2d');

    this.waveformCanvas = document.getElementById('waveform-canvas');
    this.waveformCtx = this.waveformCanvas.getContext('2d');

    this.resizeCanvases();
    window.addEventListener('resize', () => this.resizeCanvases());

    this.createParticles(100);
    this.startAnimationLoop();
  }

  resizeCanvases() {
    // Background particle canvas full screen
    this.particleCanvas.width = window.innerWidth;
    this.particleCanvas.height = window.innerHeight;

    // Center circular visualizer dimensions (fixed square based on wrapper size)
    const wrapper = this.visualizerCanvas.parentElement;
    const size = Math.min(wrapper.clientWidth, wrapper.clientHeight);
    this.visualizerCanvas.width = size;
    this.visualizerCanvas.height = size;

    // Static waveform dimensions
    const waveWrapper = this.waveformCanvas.parentElement;
    this.waveformCanvas.width = waveWrapper.clientWidth;
    this.waveformCanvas.height = waveWrapper.clientHeight;
    
    // Redraw static elements if cached
    if (this.waveformPeaks.length > 0) {
      this.drawStaticWaveform(0);
    }
  }

  /* ==========================================================================
     REACTIVE PARTICLE SYSTEM
     ========================================================================== */

  createParticles(count) {
    this.particles = [];
    for (let i = 0; i < count; i++) {
      this.particles.push({
        x: Math.random() * this.particleCanvas.width,
        y: Math.random() * this.particleCanvas.height,
        radius: Math.random() * 1.8 + 0.6,
        baseSpeedX: Math.random() * 0.4 - 0.2,
        baseSpeedY: Math.random() * -0.6 - 0.1, // Float upwards
        opacity: Math.random() * 0.5 + 0.1,
        colorHue: Math.random() > 0.5 ? 190 : 320 // Cyan or Pink
      });
    }
  }

  drawParticles(bassEnergy) {
    const ctx = this.particleCtx;
    const canvas = this.particleCanvas;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Apply soft background glow based on bass energy
    if (bassEnergy > 0.1) {
      const gradient = ctx.createRadialGradient(
        canvas.width / 2, canvas.height / 2, 50,
        canvas.width / 2, canvas.height / 2, Math.max(canvas.width, canvas.height) * 0.8
      );
      gradient.addColorStop(0, `rgba(123, 44, 191, ${bassEnergy * 0.08})`);
      gradient.addColorStop(1, 'rgba(6, 6, 12, 0)');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    // Draw and move individual particles
    this.particles.forEach(p => {
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius * (1 + bassEnergy * 2.5), 0, Math.PI * 2);
      ctx.fillStyle = `hsla(${p.colorHue}, 90%, 75%, ${p.opacity * (1 + bassEnergy)})`;
      ctx.shadowBlur = bassEnergy * 10;
      ctx.shadowColor = p.colorHue === 190 ? '#00f0ff' : '#ff007f';
      ctx.fill();

      // Speed up particles with bass hits
      const speedMultiplier = 1 + bassEnergy * 8;
      p.x += p.baseSpeedX * speedMultiplier;
      p.y += p.baseSpeedY * speedMultiplier;

      // Wrap around edges
      if (p.y < -10) {
        p.y = canvas.height + 10;
        p.x = Math.random() * canvas.width;
      }
      if (p.x < -10 || p.x > canvas.width + 10) {
        p.x = Math.random() * canvas.width;
      }
    });
    ctx.shadowBlur = 0; // Reset shadow
  }

  /* ==========================================================================
     CIRCULAR WAVE / SPECTRUM VISUALIZER
     ========================================================================== */

  drawCircularVisualizer(fftData, waveData) {
    const ctx = this.visualizerCtx;
    const canvas = this.visualizerCanvas;
    const cx = canvas.width / 2;
    const cy = canvas.height / 2;
    const baseRadius = Math.min(cx, cy) * 0.52; // matches circle-player-info sizing

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Calculate energy weights from frequency bands
    let bass = 0; // indices 0-15
    let mids = 0; // indices 16-64
    let treble = 0; // indices 65-128

    for (let i = 0; i < 16; i++) bass += Math.abs(fftData[i]);
    for (let i = 16; i < 64; i++) mids += Math.abs(fftData[i]);
    for (let i = 64; i < 128; i++) treble += Math.abs(fftData[i]);

    bass = bass / 16;
    mids = mids / 48;
    treble = treble / 64;

    // Normalizing dB values (usually -100 to 0) into 0.0 - 1.0 range
    const normalize = (val) => Math.max(0, (val + 90) / 90);
    const bassNorm = normalize(bass);
    const midsNorm = normalize(mids);
    const trebleNorm = normalize(treble);

    // Dynamic radius response
    const dynamicRadius = baseRadius + (bassNorm * 22);

    // 1. Draw Outer Glowing Frequency Ring (Reactive neon rays outwards)
    const barCount = 76;
    const barLengthMax = 45;
    
    ctx.save();
    ctx.translate(cx, cy);
    
    for (let i = 0; i < barCount; i++) {
      const angle = (i / barCount) * Math.PI * 2;
      
      // Mirror frequency data across circular halves
      const dataIndex = Math.floor((i < barCount/2 ? i : barCount - i) * (fftData.length / (barCount/2)));
      const rawValue = fftData[dataIndex];
      const normValue = normalize(rawValue);
      const barHeight = Math.max(2, normValue * barLengthMax * (1 + trebleNorm * 0.5));

      const startX = Math.cos(angle) * dynamicRadius;
      const startY = Math.sin(angle) * dynamicRadius;
      const endX = Math.cos(angle) * (dynamicRadius + barHeight);
      const endY = Math.sin(angle) * (dynamicRadius + barHeight);

      // Create a gradient that transitions from cyan to pink
      const grad = ctx.createLinearGradient(startX, startY, endX, endY);
      grad.addColorStop(0, 'rgba(0, 240, 255, 0.4)');
      grad.addColorStop(0.5, 'rgba(123, 44, 191, 0.7)');
      grad.addColorStop(1, `rgba(255, 0, 127, ${0.4 + normValue * 0.6})`);

      ctx.beginPath();
      ctx.moveTo(startX, startY);
      ctx.lineTo(endX, endY);
      ctx.lineWidth = 3 + (bassNorm * 2.5);
      ctx.lineCap = 'round';
      ctx.strokeStyle = grad;
      ctx.shadowBlur = 10 * normValue;
      ctx.shadowColor = 'rgba(255, 0, 127, 0.5)';
      ctx.stroke();
    }
    ctx.restore();

    // 2. Draw Inner Radial Waveform Circle (Vibrating neon waveform ring)
    ctx.save();
    ctx.translate(cx, cy);
    ctx.beginPath();

    const wavePoints = waveData.length;
    for (let i = 0; i < wavePoints; i++) {
      const angle = (i / wavePoints) * Math.PI * 2;
      const waveValue = waveData[i]; // value in range -1.0 to 1.0
      
      // Radial offset from base circle
      const r = dynamicRadius - 10 + (waveValue * 30);
      const x = Math.cos(angle) * r;
      const y = Math.sin(angle) * r;

      if (i === 0) {
        ctx.moveTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }
    }
    
    ctx.closePath();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#00f0ff';
    ctx.shadowBlur = 12;
    ctx.shadowColor = 'rgba(0, 240, 255, 0.8)';
    ctx.stroke();
    ctx.restore();

    // 3. Draw Sub-bass pulse circles (expanding rings)
    if (bassNorm > 0.75) {
      ctx.beginPath();
      ctx.arc(cx, cy, dynamicRadius + 45 + (bassNorm * 25), 0, Math.PI * 2);
      ctx.lineWidth = 1;
      ctx.strokeStyle = `rgba(123, 44, 191, ${(1 - bassNorm) * 0.6})`;
      ctx.stroke();
    }

    return bassNorm; // Returns bass intensity to animate background particles
  }

  /* ==========================================================================
     SOUNDCLOUD-STYLE WAVEFORM GENERATOR (STATIC Peak Renderer)
     ========================================================================== */

  /**
   * Analyzes an AudioBuffer and generates sound peak data for static display
   */
  generateWaveformPeaks(audioBuffer) {
    this.waveformPeaks = [];
    this.waveformDuration = audioBuffer.duration;
    
    const channelData = audioBuffer.getChannelData(0); // Analyze Left Channel
    const sampleRate = audioBuffer.sampleRate;
    const numBars = 160; // Render exactly 160 vertical bars in progress area
    const blockSize = Math.floor(channelData.length / numBars);

    for (let i = 0; i < numBars; i++) {
      let max = 0;
      let start = i * blockSize;
      
      // Find maximum amplitude peak inside block
      for (let j = 0; j < blockSize; j++) {
        const val = Math.abs(channelData[start + j]);
        if (val > max) max = val;
      }
      
      // Push normalized amplitude
      this.waveformPeaks.push(max);
    }
  }

  /**
   * Draws the SoundCloud-style waveform with progress coloring
   * @param {number} progressFraction - current song progress (0.0 to 1.0)
   */
  drawStaticWaveform(progressFraction = 0) {
    if (this.waveformPeaks.length === 0) return;

    const ctx = this.waveformCtx;
    const canvas = this.waveformCanvas;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const w = canvas.width;
    const h = canvas.height;
    const barCount = this.waveformPeaks.length;
    const gap = 3;
    const barWidth = (w - (barCount - 1) * gap) / barCount;
    
    // Find absolute maximum peak to normalize height correctly
    const peakMax = Math.max(...this.waveformPeaks) || 1;

    for (let i = 0; i < barCount; i++) {
      const x = i * (barWidth + gap);
      const rawPeak = this.waveformPeaks[i];
      // Normalize bar height, minimum height 4px, max 90% of canvas
      const barHeight = Math.max(4, (rawPeak / peakMax) * h * 0.9);
      const y = (h - barHeight) / 2; // Center the bars vertically

      // Determine colors based on progress fraction
      const barFraction = i / barCount;
      if (barFraction <= progressFraction) {
        // Played section (Neon Gradient pink/purple)
        const grad = ctx.createLinearGradient(x, y, x, y + barHeight);
        grad.addColorStop(0, '#ff007f');
        grad.addColorStop(1, '#7b2cbf');
        ctx.fillStyle = grad;
      } else {
        // Unplayed section (Transparent grey/indigo)
        ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
      }

      // Rounded rectangle drawing
      ctx.beginPath();
      ctx.roundRect(x, y, barWidth, barHeight, 2);
      ctx.fill();
    }
  }

  /* ==========================================================================
     ANIMATION LOOP
     ========================================================================== */

  startAnimationLoop() {
    const loop = () => {
      let bassEnergy = 0;

      // Extract real-time data from global audioEngine if initialized and running
      if (audioEngine.initialized && audioEngine.isPlaying) {
        const fftData = audioEngine.getFftData();
        const waveData = audioEngine.getWaveData();
        bassEnergy = this.drawCircularVisualizer(fftData, waveData);
      } else {
        // Keep idle circle drawn
        this.drawIdleCircle();
      }

      // Draw background particles, reactive to bass energy
      this.drawParticles(bassEnergy);

      this.animationFrameId = requestAnimationFrame(loop);
    };
    
    loop();
  }

  drawIdleCircle() {
    const ctx = this.visualizerCtx;
    const canvas = this.visualizerCanvas;
    const cx = canvas.width / 2;
    const cy = canvas.height / 2;
    const r = Math.min(cx, cy) * 0.52;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(0, 240, 255, 0.2)';
    ctx.stroke();
  }

  stopAnimationLoop() {
    if (this.animationFrameId) {
      cancelAnimationFrame(this.animationFrameId);
    }
  }
}

// Instantiate global visualizer engine
const visualizers = new VisualizerSuite();
