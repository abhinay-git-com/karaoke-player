/**
 * Vocalise Audio Processing Engine
 * Powered by Tone.js & Web Audio API
 */

class AudioProcessor {
  constructor() {
    this.initialized = false;
    this.initializing = false;
    this.initPromise = null;
    this.player = null;
    this.pitchShift = null;
    this.eq = null;
    this.reverb = null;
    this.delay = null;
    this.analyserFft = null;
    this.analyserWave = null;
    this.recorder = null;
    this.isRecording = false;

    // Advanced Vocal Splitter Nodes
    this.splitter = null;
    this.merger = null;
    
    // Frequency band filters
    this.lowPassL = null;
    this.lowPassR = null;
    this.highPassL = null;
    this.highPassR = null;
    
    // Mid band vocal processor
    this.midBandL = null;
    this.midBandR = null;
    this.midInverter = null;
    this.midSubtractor = null;
    
    // Gains to balance original vs processed vocal cuts
    this.dryMidGainL = null;
    this.dryMidGainR = null;
    this.wetMidGain = null; // mono vocal-cut gain
    this.vocalIsolateGain = null; // vocal isolation band gain
    this.vocalIsolateFilter = null; // band-pass for voice isolation

    // Current state values
    this.vocalCutDepth = 0;
    this.currentPreset = 'original';

    // Microphone Nodes and State
    this.micStream = null;
    this.micNode = null;
    this.micGain = null;
    this.micMonitorGain = null;
    this.micEnabled = false;
  }

  /**
   * Initializes the Tone.js context and constructs the Audio Graph
   */
  async init() {
    if (this.initialized) return;
    if (this.initializing) return this.initPromise;

    this.initializing = true;
    this.initPromise = (async () => {
      // Set stable latency hint to prevent buffer underruns and "helicopter" noise in Chrome/Windows
      try {
        const context = new Tone.Context({ latencyHint: "playback" });
        Tone.setContext(context);
        console.log("Tone.js context configured with playback latency hint.");
      } catch (ctxErr) {
        console.warn("Failed to set custom Tone.js context options:", ctxErr);
      }

      // Start Tone.js Audio Context
      await Tone.start();
      console.log("Audio Context started.");

      const ctx = Tone.getContext().rawContext;

      // 1. Create Player Source Node
      this.player = new Tone.Player();
      this.player.loop = false;

      // 2. Initialize Visualizer Analysers
      this.analyserFft = new Tone.Analyser("fft", 256);
      this.analyserWave = new Tone.Analyser("waveform", 256);

      // 3. Setup Pitch Shifter, EQ, Reverb, Delay
      this.pitchShift = new Tone.PitchShift({ pitch: 0 });
      this.eq = new Tone.EQ3({ low: 0, mid: 0, high: 0 });
      
      this.reverb = new Tone.Freeverb({
        roomSize: 0.7,
        dampening: 3000,
        wet: 0
      });
      
      this.delay = new Tone.FeedbackDelay({
        delayTime: "4n",
        feedback: 0.35,
        wet: 0
      });

      // 4. Create the Custom Vocal Cutter (DSP Frequency-Split Subtraction Graph)
      // We split the player output into L & R channels
      this.splitter = ctx.createChannelSplitter(2);
      
      // Low band (Bass, sub-bass, kick drum) - keep intact in stereo
      this.lowPassL = ctx.createBiquadFilter();
      this.lowPassL.type = "lowpass";
      this.lowPassL.frequency.value = 130; // Bass Crossover frequency

      this.lowPassR = ctx.createBiquadFilter();
      this.lowPassR.type = "lowpass";
      this.lowPassR.frequency.value = 130;

      // High band (>130Hz) where vocals reside (we apply out-of-phase subtraction here)
      this.midBandL = ctx.createBiquadFilter();
      this.midBandL.type = "highpass";
      this.midBandL.frequency.value = 130;

      this.midBandR = ctx.createBiquadFilter();
      this.midBandR.type = "highpass";
      this.midBandR.frequency.value = 130;

      // Vocal subtraction node (L - R)
      this.midInverter = ctx.createGain();
      this.midInverter.gain.value = -1; // Invert Right channel

      this.midSubtractor = ctx.createGain(); // Sum L + (-R)

      // Mid band mixer gains
      this.dryMidGainL = ctx.createGain(); // Original Left Mid
      this.dryMidGainR = ctx.createGain(); // Original Right Mid
      this.wetMidGain = ctx.createGain();  // Vocal-Cut Mid (mono)
      
      // Vocal Isolation Bandpass (isolates vocals 250Hz - 4kHz, summed mono)
      this.vocalIsolateFilter = ctx.createBiquadFilter();
      this.vocalIsolateFilter.type = "bandpass";
      this.vocalIsolateFilter.frequency.value = 1500;
      this.vocalIsolateFilter.Q.value = 1.0;
      
      this.vocalIsolateGain = ctx.createGain();
      this.vocalIsolateGain.gain.value = 0.0; // Off by default

      // Final channel merger back to stereo
      this.merger = ctx.createChannelMerger(2);

      /* --- CONNECT THE WEB AUDIO GRAPH --- */
      
      // Connect Player output to our Channel Splitter
      this.player.connect(this.splitter);

      // Route Left to Left filters
      this.splitter.connect(this.lowPassL, 0);
      this.splitter.connect(this.midBandL, 0);

      // Route Right to Right filters
      this.splitter.connect(this.lowPassR, 1);
      this.splitter.connect(this.midBandR, 1);

      // Connect Mid bands to Dry Gains (Original untouched stereo mid)
      this.midBandL.connect(this.dryMidGainL);
      this.midBandR.connect(this.dryMidGainR);

      // Connect Mid bands to Subtraction nodes:
      // Mid L goes to subtractor
      this.midBandL.connect(this.midSubtractor);
      // Mid R goes to inverter, then to subtractor (creating Mid L - Mid R)
      this.midBandR.connect(this.midInverter);
      this.midInverter.connect(this.midSubtractor);

      // Subtracted mid-range feeds the Wet Mid Gain (Instrumental output)
      this.midSubtractor.connect(this.wetMidGain);

      // Vocal Isolation Pipeline (Isolate center channel vocals)
      const vocalSummer = ctx.createGain();
      this.midBandL.connect(vocalSummer);
      this.midBandR.connect(vocalSummer); // Sum L + R mids
      vocalSummer.connect(this.vocalIsolateFilter);
      this.vocalIsolateFilter.connect(this.vocalIsolateGain);

      // Merge everything back into Stereo channels
      // Merge Channel 0 (Left Output): Bass L + Dry Mid L + Wet Mid (subtracted mono) + Isolated Vocal (mono)
      this.lowPassL.connect(this.merger, 0, 0);
      this.dryMidGainL.connect(this.merger, 0, 0);
      this.wetMidGain.connect(this.merger, 0, 0); // mono
      this.vocalIsolateGain.connect(this.merger, 0, 0); // mono

      // Merge Channel 1 (Right Output): Bass R + Dry Mid R + Wet Mid (subtracted mono) + Isolated Vocal (mono)
      this.lowPassR.connect(this.merger, 0, 1);
      this.dryMidGainR.connect(this.merger, 0, 1);
      this.wetMidGain.connect(this.merger, 0, 1); // mono
      this.vocalIsolateGain.connect(this.merger, 0, 1); // mono

      // Setup initial gain controls
      this.setVocalCutGains(0);

      // 5. Connect Merger to Tone.js effect nodes
      // Tone.js nodes can wrap Web Audio nodes using Tone.connect()
      Tone.connect(this.merger, this.pitchShift);
      this.pitchShift.connect(this.eq);
      this.eq.connect(this.delay);
      this.delay.connect(this.reverb);

      // 6. Connect Reverb to Analysers and Master Destination
      this.reverb.connect(this.analyserFft);
      this.reverb.connect(this.analyserWave);
      
      // Setup Recorder (fail-safe for environments/browsers without MediaRecorder support)
      this.recordingSupported = false;
      try {
        this.recorder = new Tone.Recorder();
        this.reverb.connect(this.recorder);
        this.recordingSupported = true;
        console.log("Recording support initialized.");
      } catch (recErr) {
        console.warn("Recording (Tone.Recorder) is not supported in this browser:", recErr.message);
        this.recorder = null;
      }

      // Create Mic Gain Nodes
      this.micGain = ctx.createGain();
      this.micGain.gain.value = 0.8; // Default mic volume 80%

      this.micMonitorGain = ctx.createGain();
      this.micMonitorGain.gain.value = 0.0; // Muted by default to avoid feedback loops

      // Connect Mic Gain to Master Destination (for monitor)
      this.micGain.connect(this.micMonitorGain);
      this.micMonitorGain.connect(ctx.destination);
      
      // Connect Mic Gain directly to Recorder if recording is supported
      if (this.recordingSupported && this.recorder) {
        Tone.connect(this.micGain, this.recorder);
      }

      // Final connection to speakers
      this.reverb.toDestination();

      this.initialized = true;
      this.initializing = false;
      console.log("Audio pipeline initialized.");
    })();

    return this.initPromise;
  }

  /**
   * Helper to set Mid band gains based on Vocal Cut depth (0.0 to 1.0)
   */
  setVocalCutGains(depth) {
    if (!this.initialized) return;
    this.vocalCutDepth = depth;
    
    if (this.currentPreset === 'vocals') {
      // In vocal isolation mode, dry/wet instrumental mid gains are shut off
      this.dryMidGainL.gain.value = 0;
      this.dryMidGainR.gain.value = 0;
      this.wetMidGain.gain.value = 0;
      this.vocalIsolateGain.gain.value = 1.0;
    } else {
      // Normal / Karaoke modes
      this.vocalIsolateGain.gain.value = 0.0;
      
      // As depth goes to 1.0, original stereo mid fades out, vocal-cut mono mid fades in
      const dryGain = 1.0 - depth;
      // We scale wet gain slightly (+1.3) to compensate for stereo energy loss in subtraction
      const wetGain = depth * 1.35; 

      this.dryMidGainL.gain.setValueAtTime(dryGain, Tone.now());
      this.dryMidGainR.gain.setValueAtTime(dryGain, Tone.now());
      this.wetMidGain.gain.setValueAtTime(wetGain, Tone.now());
    }
  }

  /**
   * Loads an audio file into the player from a URL or Blob
   */
  async loadSong(audioUrl, onProgress = null) {
    await this.init();
    
    return new Promise((resolve, reject) => {
      this.player.load(audioUrl).then(() => {
        resolve();
      }).catch(err => {
        reject(err);
      });
    });
  }

  play(offset = 0) {
    if (this.player && this.player.loaded) {
      const startPlay = () => {
        this.player.stop();
        this.player.start(0, offset);
      };
      
      if (Tone.context.state !== 'running') {
        Tone.context.resume().then(startPlay);
      } else {
        startPlay();
      }
    }
  }

  pause() {
    if (this.player) {
      this.player.stop();
    }
  }

  stop() {
    if (this.player) {
      this.player.stop();
    }
  }

  seek(seconds) {
    if (this.player && this.player.loaded) {
      const isPlaying = this.player.state === "started";
      this.player.stop();
      if (isPlaying) {
        this.player.start(0, seconds);
      }
    }
  }

  get duration() {
    return this.player && this.player.loaded ? this.player.buffer.duration : 0;
  }

  get currentTime() {
    if (!this.player || !this.player.loaded) return 0;
    
    // Handle Tone.js offset querying
    // Note: Tone.Player doesn't have a direct 'currentTime' attribute, so we calculate it
    // using the transport or internal timers, or seek values.
    // We will track time inside app.js, but this is a helper.
    return this.player.position;
  }

  get isPlaying() {
    return this.player && this.player.state === "started";
  }

  setLoop(bool) {
    if (this.player) {
      this.player.loop = bool;
    }
  }

  setVolume(db) {
    if (this.player) {
      // db is between -40 and +6
      this.player.volume.value = db;
    }
  }

  /**
   * Changes the Pitch without changing speed (-6 to +6 semitones)
   */
  setPitch(semitones) {
    if (this.pitchShift) {
      this.pitchShift.pitch = parseFloat(semitones);
    }
  }

  /**
   * Changes the Speed (Tempo) without changing pitch (50% to 150%)
   */
  setTempo(percentage) {
    if (this.player) {
      this.player.playbackRate = parseFloat(percentage) / 100;
    }
  }

  setReverb(mixPercentage) {
    if (this.reverb) {
      this.reverb.wet.value = parseFloat(mixPercentage) / 100;
    }
  }

  setDelay(mixPercentage) {
    if (this.delay) {
      this.delay.wet.value = parseFloat(mixPercentage) / 100;
    }
  }

  setEQ(bassDb, midDb, trebleDb) {
    if (this.eq) {
      this.eq.low.value = parseFloat(bassDb);
      this.eq.mid.value = parseFloat(midDb);
      this.eq.high.value = parseFloat(trebleDb);
    }
  }

  /**
   * Quick modes (Original, Karaoke, Vocal Isolate, Bass Boost)
   */
  setPreset(preset) {
    if (!this.initialized) return;
    this.currentPreset = preset;

    // Reset default EQ
    this.eq.low.value = 0;
    this.eq.mid.value = 0;
    this.eq.high.value = 0;

    switch (preset) {
      case 'original':
        this.setVocalCutGains(0.0);
        break;
      case 'karaoke':
        this.setVocalCutGains(1.0); // Full center cancellation
        break;
      case 'vocals':
        this.setVocalCutGains(0.0); // Triggers internal vocal isolate logic
        break;
      case 'bass-boost':
        this.setVocalCutGains(0.8); // Moderate vocal cut
        this.eq.low.value = 8;     // Bass boost +8dB
        this.eq.high.value = 2;    // Treble boost +2dB
        break;
    }
  }

  /**
   * Enable Microphone with user stream
   */
  enableMic(stream) {
    if (!this.initialized) return;
    this.micStream = stream;
    
    const ctx = Tone.getContext().rawContext;
    this.micNode = ctx.createMediaStreamSource(stream);
    
    // Connect Mic Input node to Mic Gain node
    this.micNode.connect(this.micGain);
    this.micEnabled = true;
    console.log("Microphone input successfully connected to audio pipeline.");
  }

  /**
   * Disable Microphone and release track streams
   */
  disableMic() {
    if (!this.initialized) return;
    
    if (this.micNode) {
      this.micNode.disconnect();
      this.micNode = null;
    }
    
    if (this.micStream) {
      this.micStream.getTracks().forEach(track => track.stop());
      this.micStream = null;
    }
    
    this.micEnabled = false;
    console.log("Microphone input disconnected and stream released.");
  }

  /**
   * Set Microphone Gain volume (0 to 1.0)
   */
  setMicVolume(volume) {
    if (this.micGain) {
      this.micGain.gain.setValueAtTime(volume, Tone.now());
    }
  }

  /**
   * Toggle Mic Monitoring (hear yourself through speakers/headphones)
   */
  setMicMonitor(enabled) {
    if (this.micMonitorGain) {
      const targetGain = enabled ? 1.0 : 0.0;
      this.micMonitorGain.gain.setValueAtTime(targetGain, Tone.now());
    }
  }

  /**
   * Export / Record operations
   */
  async startRecording() {
    if (!this.initialized || this.isRecording) return;
    if (!this.recordingSupported || !this.recorder) {
      throw new Error("Recording is not supported in this browser context.");
    }
    this.isRecording = true;
    this.recorder.start();
  }

  async stopRecording() {
    if (!this.initialized || !this.isRecording) return null;
    this.isRecording = false;
    
    if (!this.recordingSupported || !this.recorder) return null;
    
    // Stop recording and get the blob
    const recording = await this.recorder.stop();
    return recording; // returns Blob (audio/webm or audio/wav)
  }

  /**
   * Extract audio frequencies for visualizers
   */
  getFftData() {
    if (!this.initialized) return new Float32Array(128);
    return this.analyserFft.getValue();
  }

  getWaveData() {
    if (!this.initialized) return new Float32Array(128);
    return this.analyserWave.getValue();
  }
}

// Instantiate global audio engine
const audioEngine = new AudioProcessor();
