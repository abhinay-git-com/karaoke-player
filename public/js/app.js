/**
 * Vocalise Core Application Orchestrator
 * Connects the UI controls, Audio Engine, Visualizers, and Lyrics Engine.
 */

// Global state variables
let playlist = [];
let currentTrackIndex = -1;
let playbackTimer = null;
let elapsedSeconds = 0;
let lastSeekPosition = 0;
let isSeeking = false;
let isPlaying = false;
let lastTickTime = 0;

// Recording state
let recordTimerInterval = null;
let recordDuration = 0;

// UI Elements cache
let playPauseBtn, prevBtn, nextBtn, shuffleBtn, loopBtn;
let btnVolumeUp, btnVolumeDown;
let currentVolumeDb = 0; // Default volume (comfortable listening level)
let progressBarContainer, progressBarFill, progressHandle;
let timeCurrent, timeTotal;
let vocalCutSlider, pitchSlider, tempoSlider, reverbSlider, delaySlider;
let eqBassSlider, eqMidSlider, eqTrebleSlider;
let dropZone, fileInput, trackListEl;
let engineStatus, nowPlayingTitle, nowPlayingArtist;
let notificationEl, notificationText;
let sliderMicVolume, toggleMicMonitor, valMicVolume, toggleMicActive;

// Search elements
let searchInput, btnSearch, searchResultsWrapper, searchResultsList, btnCloseSearch;

document.addEventListener('DOMContentLoaded', () => {
  // Initialize Visualizer canvas structures immediately
  visualizers.init();

  // Cache UI elements
  initElementCache();
  
  // Set up Event listeners
  setupPlayerControlListeners();
  setupStudioControlListeners();
  setupMicrophoneListeners();
  setupPlaylistUploadListeners();
  setupLyricsTabsListeners();
  setupSearchListeners();
  
  // Load initial playlist tracks from API or fallback mocks
  fetchPlaylist();
  
  // Initialize audio engine on first user interaction (safeguard for browser autoplay policies)
  const initOnFirstClick = () => {
    ensureAudioEngineInitialized();
    document.removeEventListener('click', initOnFirstClick);
    document.removeEventListener('keydown', initOnFirstClick);
  };
  document.addEventListener('click', initOnFirstClick);
  document.addEventListener('keydown', initOnFirstClick);
  
  // Set up Spacebar listener for lyrics tagger (prevent default scroll)
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space' && document.activeElement.id !== 'raw-lyrics-input') {
      const taggerArea = document.getElementById('lyrics-tagger-area');
      if (taggerArea.style.display !== 'none') {
        e.preventDefault();
        tagCurrentLine();
      }
    }
  });
});

/**
 * Caches HTML elements for performance
 */
function initElementCache() {
  playPauseBtn = document.getElementById('btn-play-pause');
  prevBtn = document.getElementById('btn-prev');
  nextBtn = document.getElementById('btn-next');
  shuffleBtn = document.getElementById('btn-shuffle');
  loopBtn = document.getElementById('btn-loop');
  
  progressBarContainer = document.getElementById('progress-bar-container');
  progressBarFill = document.getElementById('progress-bar-fill');
  progressHandle = document.getElementById('progress-handle');
  timeCurrent = document.getElementById('time-current');
  timeTotal = document.getElementById('time-total');
  
  vocalCutSlider = document.getElementById('slider-vocal-cut');
  pitchSlider = document.getElementById('slider-pitch');
  tempoSlider = document.getElementById('slider-tempo');
  reverbSlider = document.getElementById('slider-reverb');
  delaySlider = document.getElementById('slider-delay');
  
  eqBassSlider = document.getElementById('slider-eq-bass');
  eqMidSlider = document.getElementById('slider-eq-mid');
  eqTrebleSlider = document.getElementById('slider-eq-treble');
  
  dropZone = document.getElementById('drop-zone');
  fileInput = document.getElementById('file-input');
  trackListEl = document.getElementById('track-list');
  
  engineStatus = document.getElementById('audio-engine-status');
  nowPlayingTitle = document.getElementById('now-playing-title');
  nowPlayingArtist = document.getElementById('now-playing-artist');
  
  notificationEl = document.getElementById('notification');
  notificationText = document.getElementById('notification-text');

  // Search UI caching
  searchInput = document.getElementById('search-input');
  btnSearch = document.getElementById('btn-search');
  searchResultsWrapper = document.getElementById('search-results-wrapper');
  searchResultsList = document.getElementById('search-results-list');
  btnCloseSearch = document.getElementById('btn-close-search');

  // Microphone elements caching
  sliderMicVolume = document.getElementById('slider-mic-volume');
  toggleMicMonitor = document.getElementById('toggle-mic-monitor');
  valMicVolume = document.getElementById('val-mic-volume');
  toggleMicActive = document.getElementById('toggle-mic-active');

  // Volume controls caching
  btnVolumeUp = document.getElementById('btn-volume-up');
  btnVolumeDown = document.getElementById('btn-volume-down');
}

/* ==========================================================================
   NOTIFICATION SYSTEM
   ========================================================================== */

function showNotification(message, isSuccess = true) {
  notificationText.innerHTML = `${isSuccess ? '<i class="fa-solid fa-circle-check" style="color:var(--color-green)"></i>' : '<i class="fa-solid fa-triangle-exclamation" style="color:var(--color-primary)"></i>'} ${message}`;
  notificationEl.classList.add('show');
  setTimeout(() => {
    notificationEl.classList.remove('show');
  }, 4000);
}

/* ==========================================================================
   AUDIO ENGINE INITIALIZATION TRIGGER
   ========================================================================== */

async function ensureAudioEngineInitialized() {
  if (audioEngine.initialized) return;
  
  if (audioEngine.initializing) {
    await audioEngine.initPromise;
    return;
  }
  
  try {
    engineStatus.innerHTML = '<i class="fa-solid fa-circle"></i> Audio Engine: Connecting...';
    await audioEngine.init();
    engineStatus.className = 'status-indicator online';
    engineStatus.innerHTML = '<i class="fa-solid fa-circle"></i> Audio Engine: Online';
  } catch (err) {
    console.error("Audio Engine Init Failure:", err);
    engineStatus.className = 'status-indicator offline';
    engineStatus.innerHTML = '<i class="fa-solid fa-circle"></i> Audio Engine: Error';
    showNotification(`Failed to start audio engine: ${err.message || err}`, false);
  }
}

/* ==========================================================================
   TRACK MANAGEMENT & LOADER
   ========================================================================== */

/**
 * Fetches default and uploaded songs from server API
 */
async function fetchPlaylist() {
  try {
    const response = await fetch('/api/songs');
    if (!response.ok) throw new Error("Server error");
    const data = await response.json();
    
    playlist = [];
    
    // Process server songs
    data.default.forEach(s => {
      playlist.push({ ...s, type: 'default' });
    });
    data.uploaded.forEach(s => {
      playlist.push({ ...s, type: 'uploaded' });
    });

    // Fallback Mock items if server playlist is empty
    if (playlist.length === 0) {
      playlist.push({
        name: 'ambient-tone.wav',
        url: '/songs/ambient-tone.wav',
        displayName: 'Ambient Tone (Local Demo)',
        type: 'default'
      });
    }

    renderPlaylist();
  } catch (err) {
    console.warn("Could not retrieve playlist from API. Using local fallbacks.", err);
    // Add default fallbacks
    playlist = [
      {
        name: 'ambient-tone.wav',
        url: '/songs/ambient-tone.wav',
        displayName: 'Ambient Tone (Local Demo)',
        type: 'default'
      },
      {
        name: 'synth-melody.wav',
        url: '/songs/synth-melody.wav',
        displayName: 'Synth Melody (Local Demo)',
        type: 'default'
      }
    ];
    renderPlaylist();
  }
}

function renderPlaylist() {
  trackListEl.innerHTML = '';
  document.getElementById('playlist-count').innerText = `${playlist.length} tracks`;

  const defaultTrackImg = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#888" stroke-width="2"><rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="12" cy="12" r="3"/></svg>');

  playlist.forEach((track, index) => {
    const li = document.createElement('li');
    const isRecordingTrack = track.type === 'recording';
    li.className = `track-item ${index === currentTrackIndex ? 'active' : ''} ${isRecordingTrack ? 'track-item-recording' : ''}`;
    
    const imgUrl = track.image || defaultTrackImg;
    
    li.innerHTML = `
      <div style="display: flex; align-items: center; gap: 10px; width: calc(100% - 30px); overflow: hidden;">
        <img src="${imgUrl}" class="track-item-img" onerror="this.src='${defaultTrackImg}'">
        <div class="track-info">
          <span class="track-item-title" title="${track.displayName}">${track.displayName}</span>
          <span class="track-item-meta">${track.type === 'recording' ? 'My Recording' : (track.type === 'local' ? 'Local File' : (track.type === 'stream' ? 'CDN Stream' : 'Library'))}</span>
        </div>
      </div>
      ${index === currentTrackIndex ? `
        <div class="track-active-waves" style="flex-shrink: 0;">
          <span></span><span></span><span></span>
        </div>
      ` : ''}
    `;

    li.addEventListener('click', () => loadTrack(index));
    trackListEl.appendChild(li);
  });
}

/**
 * Loads a track from the playlist based on index
 */
async function loadTrack(index) {
  if (index < 0 || index >= playlist.length) return;
  
  await ensureAudioEngineInitialized();
  
  // Stop current timers & playback
  stopPlaybackTimer();
  audioEngine.stop();
  isPlaying = false;
  
  // Safeguard: Stop recording if active when loading a new track
  if (audioEngine.isRecording) {
    try {
      await audioEngine.stopRecording();
    } catch (recStopErr) {
      console.warn("Could not stop recording cleanly on track change:", recStopErr);
    }
    const btnExport = document.getElementById('btn-export');
    if (btnExport) {
      btnExport.classList.remove('recording');
      const btnText = document.getElementById('export-btn-text');
      if (btnText) btnText.innerText = "Record & Export Karaoke Track";
    }
    const exportStatus = document.getElementById('export-status');
    if (exportStatus) exportStatus.style.display = 'none';
    if (recordTimerInterval) {
      clearInterval(recordTimerInterval);
      recordTimerInterval = null;
    }
  }

  // Auto-disable microphone to free device resources and restore stereo output
  disableMicrophone();
  
  currentTrackIndex = index;
  renderPlaylist(); // Update active highlights
  
  const track = playlist[index];
  nowPlayingTitle.innerText = track.displayName;
  nowPlayingArtist.innerText = track.type === 'recording' ? 'My Recording' : 
                               (track.type === 'local' ? 'Local File' : 
                               (track.type === 'stream' ? 'CDN Stream' : 'Library'));

  // Blended album cover art background
  const circlePlayerInfo = document.querySelector('.circle-player-info');
  if (track.image) {
    circlePlayerInfo.style.backgroundImage = `linear-gradient(rgba(8, 8, 16, 0.85), rgba(8, 8, 16, 0.85)), url(${track.image})`;
  } else {
    circlePlayerInfo.style.backgroundImage = 'none';
  }

  showNotification(`Loading track: ${track.displayName}...`);

  try {
    let trackUrl = track.url;
    if (trackUrl.startsWith('http') && !trackUrl.includes('/api/proxy-stream') && !trackUrl.startsWith(window.location.origin)) {
      trackUrl = `/api/proxy-stream?url=${encodeURIComponent(trackUrl)}`;
    }
    await audioEngine.loadSong(trackUrl);
    
    // Reset preset and effects to play recordings in original and clear quality
    if (track.type === 'recording') {
      loadPreset('original', false);
      
      // Reset Reverb
      if (reverbSlider) {
        reverbSlider.value = 0;
        document.getElementById('val-reverb').innerText = "0%";
        audioEngine.setReverb(0);
      }
      
      // Reset Delay / Echo
      if (delaySlider) {
        delaySlider.value = 0;
        document.getElementById('val-delay').innerText = "0%";
        audioEngine.setDelay(0);
      }
      
      // Reset Pitch
      if (pitchSlider) {
        pitchSlider.value = 0;
        document.getElementById('val-pitch').innerText = "0";
        audioEngine.setPitch(0);
      }
      
      // Reset Tempo
      if (tempoSlider) {
        tempoSlider.value = 100;
        document.getElementById('val-tempo').innerText = "1.00x";
        audioEngine.setTempo(100);
      }
      
      showNotification("Playing recording in original & clear quality.");
    }
    
    // Display total duration
    const duration = audioEngine.duration;
    timeTotal.innerText = formatTime(duration);
    timeCurrent.innerText = "0:00";
    
    // Reset position variables
    elapsedSeconds = 0;
    lastSeekPosition = 0;
    progressBarFill.style.width = '0%';
    progressHandle.style.left = '0%';

    // Generate static waveform from buffer peaks
    if (audioEngine.player.buffer) {
      visualizers.generateWaveformPeaks(audioEngine.player.buffer);
      visualizers.drawStaticWaveform(0);
    }

    // Try to auto-load lyrics if available
    loadAssociatedLyrics(track);

    // Play automatically
    playTrack();
    showNotification("Track loaded successfully.");
  } catch (err) {
    console.error("Error loading track:", err);
    showNotification("Failed to load audio file.", false);
  }
}

/**
 * Auto-checks if there is a matching lyrics LRC file loaded or if we should clear it
 */
async function loadAssociatedLyrics(track) {
  // Clear existing lyrics
  lyricsEngine.lyrics = [];
  lyricsEngine.renderLyrics('lyrics-container');
  
  // Check if track has inline LRC or URL
  if (track.lrcText) {
    lyricsEngine.parseLRC(track.lrcText);
    lyricsEngine.renderLyrics('lyrics-container');
    showNotification("Lyrics synchronized successfully!");
    return;
  }

  // If track has a JioSaavn ID, load bilingual lyrics from server
  if (track.id) {
    showNotification("Fetching bilingual lyrics...");
    try {
      const res = await fetch(`/api/lyrics-external?id=${track.id}`);
      if (!res.ok) throw new Error("Lyrics fetch failed");
      const data = await res.json();
      
      if (data.success && Array.isArray(data.lyrics)) {
        lyricsEngine.lyrics = data.lyrics.map(line => ({
          time: null, // No timestamp initially
          text: line.original,
          romanized: line.romanized,
          translated: line.translated,
          isBilingual: true
        }));
        
        lyricsEngine.renderLyrics('lyrics-container');
        showNotification("Bilingual lyrics loaded successfully!");

        // Auto-fill the Lyrics Creator textarea with Hinglish/Original text
        const creatorLines = data.lyrics.map(line => line.romanized || line.original).join('\n');
        const rawInput = document.getElementById('raw-lyrics-input');
        if (rawInput) {
          rawInput.value = creatorLines;
        }
      } else {
        console.log("Lyrics not available for this track.");
      }
    } catch (err) {
      console.warn("Failed to retrieve bilingual lyrics:", err);
    }
  }
}

/* ==========================================================================
   PLAYBACK LOGIC & TIMER
   ========================================================================== */

function playTrack() {
  if (!audioEngine.player || !audioEngine.player.loaded) return;
  
  isPlaying = true;
  audioEngine.play(elapsedSeconds);
  playPauseBtn.innerHTML = '<i class="fa-solid fa-pause"></i>';
  startPlaybackTimer();
}

function pauseTrack() {
  isPlaying = false;
  audioEngine.pause();
  playPauseBtn.innerHTML = '<i class="fa-solid fa-play play-icon"></i>';
  stopPlaybackTimer();
}

function togglePlayPause() {
  if (isPlaying) {
    pauseTrack();
    // Auto-disable microphone on manual pause to restore audio output
    disableMicrophone();
  } else {
    // If no song is loaded, load the first one
    if (currentTrackIndex === -1 && playlist.length > 0) {
      loadTrack(0);
    } else {
      playTrack();
    }
  }
}

/**
 * Updates progress slider and scrolling lyrics in real-time
 */
function startPlaybackTimer() {
  stopPlaybackTimer();
  
  lastTickTime = Date.now();
  
  playbackTimer = setInterval(() => {
    if (isPlaying && !isSeeking) {
      const now = Date.now();
      const realTimeDelta = (now - lastTickTime) / 1000;
      lastTickTime = now;

      // Adjust elapsedSeconds by playbackRate (tempo)
      const playbackRate = (audioEngine.player && audioEngine.player.playbackRate) ? audioEngine.player.playbackRate : 1;
      elapsedSeconds += realTimeDelta * playbackRate;

      const duration = audioEngine.duration;

      // Handle loop resetting
      if (elapsedSeconds >= duration) {
        if (audioEngine.player.loop) {
          elapsedSeconds = 0;
        } else {
          // Track finished naturally, play next or finalize recording
          isPlaying = false;
          stopPlaybackTimer();
          
          if (audioEngine.isRecording) {
            const btnExport = document.getElementById('btn-export');
            if (btnExport) {
              btnExport.click(); // Stop/save the recording automatically
            }
          } else {
            playNextTrack();
          }
          return;
        }
      }

      timeCurrent.innerText = formatTime(elapsedSeconds);
      
      // Update progress bar
      const progressFraction = elapsedSeconds / duration;
      progressBarFill.style.width = `${progressFraction * 100}%`;
      progressHandle.style.left = `${progressFraction * 100}%`;

      // Update scrolling static waveform
      visualizers.drawStaticWaveform(progressFraction);

      // Sync active lyric highlighting
      lyricsEngine.updatePlayback(elapsedSeconds, 'lyrics-container');

      // Update lyrics sync editor line helper
      updateTaggerHelperLine();
    } else if (isSeeking) {
      // Keep tick time updated during seek so delta isn't huge on release
      lastTickTime = Date.now();
    }
  }, 100);
}

function stopPlaybackTimer() {
  if (playbackTimer) {
    clearInterval(playbackTimer);
    playbackTimer = null;
  }
}

function playNextTrack() {
  if (playlist.length === 0) return;
  let nextIdx = currentTrackIndex + 1;
  if (nextIdx >= playlist.length) nextIdx = 0; // Wrap to start
  loadTrack(nextIdx);
}

function playPrevTrack() {
  if (playlist.length === 0) return;
  let prevIdx = currentTrackIndex - 1;
  if (prevIdx < 0) prevIdx = playlist.length - 1; // Wrap to end
  loadTrack(prevIdx);
}

/* ==========================================================================
   PROGRESS BAR NAVIGATION / SEEKING
   ========================================================================== */

function handleProgressBarClick(e) {
  if (!audioEngine.player || !audioEngine.player.loaded) return;
  
  const rect = progressBarContainer.getBoundingClientRect();
  const clickX = e.clientX - rect.left;
  const fraction = Math.max(0, Math.min(1, clickX / rect.width));
  const seekTime = fraction * audioEngine.duration;
  
  performSeek(seekTime);
}

function performSeek(time) {
  elapsedSeconds = time;
  audioEngine.seek(time);
  
  // Update UI immediately
  timeCurrent.innerText = formatTime(elapsedSeconds);
  const progressFraction = elapsedSeconds / audioEngine.duration;
  progressBarFill.style.width = `${progressFraction * 100}%`;
  progressHandle.style.left = `${progressFraction * 100}%`;
  visualizers.drawStaticWaveform(progressFraction);

  // Instantly sync lyric highlights
  lyricsEngine.updatePlayback(elapsedSeconds, 'lyrics-container');

  // If playing, restart the start-time timestamp calculation
  if (audioEngine.isPlaying) {
    startPlaybackTimer();
  }
}

/* ==========================================================================
   STUDIO CONTROLS EVENT HANDLERS
   ========================================================================== */

function loadPreset(preset, showNotify = true) {
  const presetBtns = document.querySelectorAll('.preset-btn');
  let presetName = preset;
  presetBtns.forEach(btn => {
    if (btn.dataset.preset === preset) {
      btn.classList.add('active');
      presetName = btn.innerText;
    } else {
      btn.classList.remove('active');
    }
  });
  
  audioEngine.setPreset(preset);
  syncSlidersToPreset(preset);
  if (showNotify) {
    showNotification(`Preset loaded: ${presetName}`);
  }
}

function setupStudioControlListeners() {
  // Preset Buttons
  const presetBtns = document.querySelectorAll('.preset-btn');
  presetBtns.forEach(btn => {
    btn.addEventListener('click', (e) => {
      const preset = btn.dataset.preset;
      loadPreset(preset, true);
    });
  });

  // Vocal Cut slider
  vocalCutSlider.addEventListener('input', (e) => {
    const depth = parseFloat(e.target.value) / 100;
    document.getElementById('val-vocal-cut').innerText = `${e.target.value}%`;
    audioEngine.setVocalCutGains(depth);
    
    // De-activate presets if custom sliders are tweaked
    deactivatePresets();
  });

  // Pitch Shift Slider
  pitchSlider.addEventListener('input', (e) => {
    const val = parseInt(e.target.value);
    document.getElementById('val-pitch').innerText = val > 0 ? `+${val}` : val;
    audioEngine.setPitch(val);
  });

  // Tempo (Speed) Slider
  tempoSlider.addEventListener('input', (e) => {
    const val = parseInt(e.target.value);
    document.getElementById('val-tempo').innerText = `${(val / 100).toFixed(2)}x`;
    audioEngine.setTempo(val);
    
    // Adjust visual speed of background particles based on tempo
    if (visualizers) {
      visualizers.particles.forEach(p => {
        p.baseSpeedY = (Math.random() * -0.6 - 0.1) * (val / 100);
      });
    }
  });

  // Reverb Slider
  reverbSlider.addEventListener('input', (e) => {
    const val = parseInt(e.target.value);
    document.getElementById('val-reverb').innerText = `${val}%`;
    audioEngine.setReverb(val);
  });

  // Delay Slider
  delaySlider.addEventListener('input', (e) => {
    const val = parseInt(e.target.value);
    document.getElementById('val-delay').innerText = `${val}%`;
    audioEngine.setDelay(val);
  });

  // Equalizer Sliders
  eqBassSlider.addEventListener('input', (e) => {
    document.getElementById('val-eq-bass').innerText = `${e.target.value}dB`;
    audioEngine.setEQ(eqBassSlider.value, eqMidSlider.value, eqTrebleSlider.value);
  });

  eqMidSlider.addEventListener('input', (e) => {
    document.getElementById('val-eq-mid').innerText = `${e.target.value}dB`;
    audioEngine.setEQ(eqBassSlider.value, eqMidSlider.value, eqTrebleSlider.value);
  });

  eqTrebleSlider.addEventListener('input', (e) => {
    document.getElementById('val-eq-treble').innerText = `${e.target.value}dB`;
    audioEngine.setEQ(eqBassSlider.value, eqMidSlider.value, eqTrebleSlider.value);
  });

  // Export & Recording Button
  const btnExport = document.getElementById('btn-export');
  const exportStatus = document.getElementById('export-status');
  
  btnExport.addEventListener('click', async () => {
    await ensureAudioEngineInitialized();
    
    if (!audioEngine.player || !audioEngine.player.loaded) {
      showNotification("Please load a song before recording.", false);
      return;
    }

    if (!audioEngine.recordingSupported) {
      showNotification("Recording is not supported in this browser context.", false);
      return;
    }

    if (!audioEngine.isRecording) {
      // Automatically enable microphone if not already active
      try {
        await activateMicrophone();
      } catch (err) {
        console.error("Microphone activation failed for recording:", err);
        showNotification("Could not gain microphone access to record.", false);
        return;
      }

      // START RECORDING
      audioEngine.startRecording();
      btnExport.classList.add('recording');
      document.getElementById('export-btn-text').innerText = "Stop and Save Output";
      exportStatus.style.display = 'flex';
      
      // Auto-restart song from beginning for clean recording
      performSeek(0);
      playTrack();
      
      // Timer setup
      recordDuration = 0;
      document.getElementById('recording-timer').innerText = "00:00";
      recordTimerInterval = setInterval(() => {
        recordDuration++;
        const m = Math.floor(recordDuration / 60).toString().padStart(2, '0');
        const s = (recordDuration % 60).toString().padStart(2, '0');
        document.getElementById('recording-timer').innerText = `${m}:${s}`;
      }, 1000);

      showNotification("Recording started. Play song to capture.");
    } else {
      // STOP RECORDING
      clearInterval(recordTimerInterval);
      btnExport.classList.remove('recording');
      document.getElementById('export-btn-text').innerText = "Record & Export Karaoke Track";
      exportStatus.style.display = 'none';

      showNotification("Finalizing recording audio file...");
      
      // Stop playback but do NOT trigger full pauseTrack() which might try to disable mic early
      isPlaying = false;
      audioEngine.pause();
      playPauseBtn.innerHTML = '<i class="fa-solid fa-play play-icon"></i>';
      stopPlaybackTimer();

      try {
        const audioBlob = await audioEngine.stopRecording();
        disableMicrophone(); // Turn off mic immediately after recording stops to restore audio output
        if (audioBlob) {
          const url = URL.createObjectURL(audioBlob);
          
          // Download WAV File (fallback)
          const a = document.createElement('a');
          a.style.display = 'none';
          a.href = url;
          a.download = `Vocalise-Recording-${nowPlayingTitle.innerText}.wav`;
          document.body.appendChild(a);
          a.click();
          setTimeout(() => {
            document.body.removeChild(a);
          }, 100);

          // Add to playlist for in-app playback
          const recordingTrack = {
            name: `rec-${Date.now()}.wav`,
            url: url,
            displayName: `🎤 My Recording - ${nowPlayingTitle.innerText} (${formatTime(recordDuration)})`,
            type: 'recording',
            image: 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="#00f5d4" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 8v8M8 12h8"/></svg>')
          };
          
          playlist.push(recordingTrack);
          renderPlaylist();
          
          showNotification("Performance recorded and added to playlist!");
          
          // Upload to server library backend in the background so it is saved permanently
          const file = new File([audioBlob], recordingTrack.name, { type: 'audio/wav' });
          uploadTrackToServer(file, recordingTrack);

          // Auto-load and prepare playback
          setTimeout(() => {
            loadTrack(playlist.length - 1);
          }, 450);
        }
      } catch (err) {
        disableMicrophone(); // Turn off mic even if recording failed
        console.error(err);
        showNotification("Failed to export recording.", false);
      }
    }
  });
}

async function activateMicrophone() {
  await ensureAudioEngineInitialized();
  if (audioEngine.micEnabled) return;

  showNotification("Requesting microphone permission...");
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false
    }
  });
  
  // Explicitly resume Tone context after getUserMedia resolves to handle output redirection/suspension
  if (Tone.context) {
    await Tone.context.resume();
  }
  
  audioEngine.enableMic(stream);
  
  // Update UI states
  sliderMicVolume.disabled = false;
  toggleMicMonitor.disabled = false;
  if (toggleMicActive) {
    toggleMicActive.checked = true;
  }
  
  showNotification("Microphone activated successfully!");
}

function disableMicrophone(force = false) {
  // If not forced and manually enabled, keep it enabled
  if (!force && toggleMicActive && toggleMicActive.checked) {
    return;
  }

  // Only proceed if mic is enabled in the engine or UI checkbox is checked
  if (!audioEngine.micEnabled && (!toggleMicActive || !toggleMicActive.checked)) {
    return;
  }

  audioEngine.disableMic();
  
  // Update UI states
  sliderMicVolume.disabled = true;
  toggleMicMonitor.disabled = true;
  toggleMicMonitor.checked = false;
  audioEngine.setMicMonitor(false);
  if (toggleMicActive) {
    toggleMicActive.checked = false;
  }
  
  showNotification("Microphone disabled.");
}

function setupMicrophoneListeners() {
  if (toggleMicActive) {
    toggleMicActive.addEventListener('change', async (e) => {
      const isChecked = e.target.checked;
      if (isChecked) {
        try {
          await activateMicrophone();
        } catch (err) {
          console.error("Microphone activation failed:", err);
          showNotification("Could not gain microphone access.", false);
          toggleMicActive.checked = false;
        }
      } else {
        disableMicrophone(true);
      }
    });
  }

  sliderMicVolume.addEventListener('input', (e) => {
    const vol = parseFloat(e.target.value) / 100;
    valMicVolume.innerText = `${e.target.value}%`;
    audioEngine.setMicVolume(vol);
  });

  toggleMicMonitor.addEventListener('change', (e) => {
    const isChecked = e.target.checked;
    audioEngine.setMicMonitor(isChecked);
    showNotification(`Monitor Feedback: ${isChecked ? 'Enabled' : 'Disabled'}`);
  });
}

function syncSlidersToPreset(preset) {
  // Preset default mappings
  if (preset === 'original') {
    vocalCutSlider.value = 0;
    document.getElementById('val-vocal-cut').innerText = "0%";
    eqBassSlider.value = 0;
    eqMidSlider.value = 0;
    eqTrebleSlider.value = 0;
  } else if (preset === 'karaoke') {
    vocalCutSlider.value = 100;
    document.getElementById('val-vocal-cut').innerText = "100%";
    eqBassSlider.value = 0;
    eqMidSlider.value = 0;
    eqTrebleSlider.value = 0;
  } else if (preset === 'vocals') {
    vocalCutSlider.value = 0;
    document.getElementById('val-vocal-cut').innerText = "Isolating...";
    eqBassSlider.value = -4;
    eqMidSlider.value = 5;
    eqTrebleSlider.value = 2;
  } else if (preset === 'bass-boost') {
    vocalCutSlider.value = 80;
    document.getElementById('val-vocal-cut').innerText = "80%";
    eqBassSlider.value = 8;
    eqMidSlider.value = 0;
    eqTrebleSlider.value = 2;
  }

  // Update EQ visual text fields
  document.getElementById('val-eq-bass').innerText = `${eqBassSlider.value}dB`;
  document.getElementById('val-eq-mid').innerText = `${eqMidSlider.value}dB`;
  document.getElementById('val-eq-treble').innerText = `${eqTrebleSlider.value}dB`;
}

function deactivatePresets() {
  const presetBtns = document.querySelectorAll('.preset-btn');
  presetBtns.forEach(btn => btn.classList.remove('active'));
}

/* ==========================================================================
   PLAYBACK EVENTS CONNECTORS
   ========================================================================== */

function setupPlayerControlListeners() {
  playPauseBtn.addEventListener('click', togglePlayPause);
  prevBtn.addEventListener('click', playPrevTrack);
  nextBtn.addEventListener('click', playNextTrack);

  // Volume up & down buttons listeners
  if (btnVolumeUp) {
    btnVolumeUp.addEventListener('click', () => {
      currentVolumeDb = Math.min(6, currentVolumeDb + 3);
      audioEngine.setVolume(currentVolumeDb);
      const volPercent = Math.round(((currentVolumeDb - (-40)) / (6 - (-40))) * 100);
      showNotification(`Volume: ${volPercent}%`);
    });
  }

  if (btnVolumeDown) {
    btnVolumeDown.addEventListener('click', () => {
      currentVolumeDb = Math.max(-40, currentVolumeDb - 3);
      audioEngine.setVolume(currentVolumeDb);
      const volPercent = Math.round(((currentVolumeDb - (-40)) / (6 - (-40))) * 100);
      if (currentVolumeDb === -40) {
        showNotification(`Volume: Muted (0%)`);
      } else {
        showNotification(`Volume: ${volPercent}%`);
      }
    });
  }
  
  loopBtn.addEventListener('click', () => {
    const isLooping = loopBtn.classList.toggle('active');
    audioEngine.setLoop(isLooping);
    showNotification(`Loop Mode: ${isLooping ? 'On' : 'Off'}`);
  });

  shuffleBtn.addEventListener('click', () => {
    const isShuffle = shuffleBtn.classList.toggle('active');
    showNotification(`Shuffle Mode: ${isShuffle ? 'On' : 'Off'}`);
  });

  // Progress bar interactions
  progressBarContainer.addEventListener('mousedown', (e) => {
    isSeeking = true;
    handleProgressBarClick(e);
    
    const onMouseMove = (moveEvent) => {
      handleProgressBarClick(moveEvent);
    };
    
    const onMouseUp = () => {
      isSeeking = false;
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
    };
    
    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
  });
}

/* ==========================================================================
   DRAG AND DROP & UPLOADER
   ========================================================================== */

function setupPlaylistUploadListeners() {
  // Drag Over zones
  ['dragenter', 'dragover'].forEach(eventName => {
    dropZone.addEventListener(eventName, (e) => {
      e.preventDefault();
      dropZone.classList.add('dragover');
    }, false);
  });

  ['dragleave', 'drop'].forEach(eventName => {
    dropZone.addEventListener(eventName, (e) => {
      e.preventDefault();
      dropZone.classList.remove('dragover');
    }, false);
  });

  dropZone.addEventListener('drop', (e) => {
    const dt = e.dataTransfer;
    const files = dt.files;
    handleFileSelect(files);
  });

  dropZone.addEventListener('click', () => {
    fileInput.click();
  });

  fileInput.addEventListener('change', (e) => {
    handleFileSelect(e.target.files);
  });
}

/**
 * Handles newly selected or dropped files
 */
function handleFileSelect(files) {
  if (files.length === 0) return;
  
  let lrcFile = null;
  let audioFiles = [];

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    if (file.name.endsWith('.lrc')) {
      lrcFile = file;
    } else if (file.type.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|flac)$/i.test(file.name)) {
      audioFiles.push(file);
    }
  }

  // Handle Lyrics Drop independently or associate with track
  if (lrcFile) {
    const reader = new FileReader();
    reader.onload = (e) => {
      const lrcText = e.target.result;
      lyricsEngine.parseLRC(lrcText);
      lyricsEngine.renderLyrics('lyrics-container');
      
      // If a track is currently active, store lrc inside it
      if (currentTrackIndex !== -1) {
        playlist[currentTrackIndex].lrcText = lrcText;
      }
      showNotification(`Lyrics loaded: ${lrcFile.name}`);
    };
    reader.readAsText(lrcFile);
  }

  // Load and play dropped Audio track
  if (audioFiles.length > 0) {
    audioFiles.forEach(file => {
      // Create local URL for instant low-latency loading
      const fileUrl = URL.createObjectURL(file);
      const newTrack = {
        name: file.name,
        url: fileUrl,
        displayName: file.name.replace(/\.[^/.]+$/, "").replace(/[-_]/g, ' '),
        type: 'local'
      };

      playlist.push(newTrack);
      showNotification(`Added local track: ${newTrack.displayName}`);
      
      // Attempt to upload file to local server backend asynchronously in the background
      uploadTrackToServer(file, newTrack);
    });

    renderPlaylist();
    
    // Automatically play the newly dropped song (index is the last item)
    loadTrack(playlist.length - 1);
  }
}

/**
 * Asynchronously posts uploaded audio to express server to save in library
 */
async function uploadTrackToServer(file, trackReference) {
  const formData = new FormData();
  formData.append('song', file);

  try {
    const res = await fetch('/api/upload', {
      method: 'POST',
      body: formData
    });
    if (!res.ok) throw new Error("Upload failed");
    const data = await res.json();
    
    // Update local object URL reference to use server URL so it works in future sessions
    trackReference.url = data.song.url;
    trackReference.type = 'uploaded';
    renderPlaylist();
    console.log("Track successfully uploaded to local library backend.");
  } catch (err) {
    console.warn("Could not save track to server library. Playing in browser session only.", err);
  }
}

/* ==========================================================================
   TAB NAVIGATION (STUDIO vs LYRICS) & TAGGER
   ========================================================================== */

function setupLyricsTabsListeners() {
  const tabBtns = document.querySelectorAll('.tab-btn');
  tabBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      tabBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      
      const tabId = btn.dataset.tab;
      document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
      document.getElementById(tabId).classList.add('active');
    });
  });

  // Sub tabs (Screen vs Creator)
  const viewLyricsBtn = document.getElementById('btn-view-lyrics');
  const syncLyricsBtn = document.getElementById('btn-sync-lyrics');
  const displayWrapper = document.getElementById('lyrics-display-wrapper');
  const syncPanel = document.getElementById('lyrics-sync-panel');

  viewLyricsBtn.addEventListener('click', () => {
    viewLyricsBtn.classList.add('active');
    syncLyricsBtn.classList.remove('active');
    displayWrapper.style.display = 'block';
    syncPanel.style.display = 'none';
  });

  syncLyricsBtn.addEventListener('click', () => {
    syncLyricsBtn.classList.add('active');
    viewLyricsBtn.classList.remove('active');
    displayWrapper.style.display = 'none';
    syncPanel.style.display = 'flex';
  });

  // Tagger Sync Initializer
  const btnStartSync = document.getElementById('btn-start-sync');
  const rawInput = document.getElementById('raw-lyrics-input');
  const inputArea = document.getElementById('lyrics-input-area');
  const taggerArea = document.getElementById('lyrics-tagger-area');

  btnStartSync.addEventListener('click', () => {
    const text = rawInput.value.trim();
    if (!text) {
      showNotification("Please paste some lyrics first.", false);
      return;
    }
    
    lyricsEngine.loadRawLyrics(text);
    inputArea.style.display = 'none';
    taggerArea.style.display = 'flex';
    
    document.getElementById('tagger-list').innerHTML = '';
    updateTaggerHelperLine();
  });

  // Tag line button
  const btnTagLine = document.getElementById('btn-tag-line');
  btnTagLine.addEventListener('click', tagCurrentLine);

  // Reset tagger sync
  document.getElementById('btn-reset-sync').addEventListener('click', () => {
    inputArea.style.display = 'block';
    taggerArea.style.display = 'none';
  });

  // Save tagged LRC
  document.getElementById('btn-save-sync').addEventListener('click', () => {
    const lrcContent = lyricsEngine.exportLRC();
    if (!lrcContent) {
      showNotification("No timestamps tagged yet.", false);
      return;
    }

    // Save locally to currently active track
    if (currentTrackIndex !== -1) {
      playlist[currentTrackIndex].lrcText = lrcContent;
      lyricsEngine.parseLRC(lrcContent);
      lyricsEngine.renderLyrics('lyrics-container');
    }

    // Trigger file download
    const blob = new Blob([lrcContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${nowPlayingTitle.innerText || 'song'}.lrc`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);
    }, 100);

    showNotification("LRC File generated and downloaded!");
    
    // Switch back to viewer screen
    viewLyricsBtn.click();
  });
}

function tagCurrentLine() {
  const result = lyricsEngine.tagCurrentLine(elapsedSeconds);
  if (!result) {
    showNotification("All lines are already synchronized!");
    return;
  }

  // Update visually tagged list
  const li = document.createElement('li');
  li.className = 'tagger-item';
  li.innerHTML = `
    <span class="tagger-item-text">${result.tagged.text}</span>
    <span class="tagger-item-time">${formatTime(result.tagged.time)}</span>
  `;
  const listEl = document.getElementById('tagger-list');
  listEl.appendChild(li);
  // Scroll list to bottom
  listEl.parentElement.scrollTop = listEl.parentElement.scrollHeight;

  updateTaggerHelperLine();
}

function updateTaggerHelperLine() {
  const taggerArea = document.getElementById('lyrics-tagger-area');
  if (taggerArea.style.display === 'none') return;

  const lines = lyricsEngine.getTaggerLines();
  document.getElementById('tagger-line-prev').innerText = lines.prev;
  document.getElementById('tagger-line-current').innerText = lines.current;
  document.getElementById('tagger-line-next').innerText = lines.next;
}

/* ==========================================================================
   SONG DOWNLOADER & SEARCH ENGINE (JioSaavn integration)
   ========================================================================== */

let searchCacheResults = [];

function setupSearchListeners() {
  btnSearch.addEventListener('click', executeExternalSearch);
  
  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      executeExternalSearch();
    }
  });

  btnCloseSearch.addEventListener('click', () => {
    searchResultsWrapper.style.display = 'none';
  });

}

async function executeExternalSearch() {
  const query = searchInput.value.trim();
  if (!query) {
    showNotification("Please enter a song name or artist to search.", false);
    return;
  }

  await ensureAudioEngineInitialized();

  // Show search results box with loading spinner
  searchResultsWrapper.style.display = 'block';
  searchResultsList.innerHTML = `
    <div style="text-align:center; padding: 20px; color: var(--text-muted);">
      <i class="fa-solid fa-circle-notch fa-spin" style="margin-right: 8px; color: var(--color-secondary);"></i>
      Searching external database...
    </div>
  `;

  try {
    const res = await fetch(`/api/search-external?query=${encodeURIComponent(query)}`);
    if (!res.ok) throw new Error("Search request failed");
    
    const data = await res.json();
    if (data.success && Array.isArray(data.results)) {
      searchCacheResults = data.results;
      renderSearchResults(data.results);
    } else {
      throw new Error("Invalid response");
    }
  } catch (err) {
    console.error("Search failed:", err);
    searchResultsList.innerHTML = `
      <div style="text-align:center; padding: 20px; color: var(--color-primary);">
        <i class="fa-solid fa-triangle-exclamation" style="margin-right: 8px;"></i>
        Search failed. Please try a different query or try again later.
      </div>
    `;
    showNotification("Failed to retrieve search results.", false);
  }
}

function renderSearchResults(results) {
  searchResultsList.innerHTML = '';
  
  if (results.length === 0) {
    searchResultsList.innerHTML = `
      <div style="text-align:center; padding: 20px; color: var(--text-muted);">
        No songs found. Try other keywords.
      </div>
    `;
    return;
  }

  results.forEach((song, idx) => {
    const li = document.createElement('li');
    li.className = 'search-result-item';

    const defaultImg = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="#888" stroke-width="2"><rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="12" cy="12" r="3"/><path d="M12 2v2M12 20v2M4 12H2M22 12h-2"/></svg>');
    const imgUrl = song.image || defaultImg;

    li.innerHTML = `
      <img src="${imgUrl}" class="result-img" onerror="this.src='${defaultImg}'">
      <div class="result-info">
        <span class="result-title" title="${song.title}">${song.title}</span>
        <span class="result-artist" title="${song.artist}">${song.artist} • ${song.album || 'Single'}</span>
      </div>
      <div class="result-actions">
        <button class="result-act-btn play" data-idx="${idx}" title="Play CDN Stream"><i class="fa-solid fa-play"></i></button>
        <button class="result-act-btn download" data-idx="${idx}" title="Download to Library"><i class="fa-solid fa-download"></i></button>
      </div>
    `;

    // Hook play button
    li.querySelector('.result-act-btn.play').addEventListener('click', (e) => {
      e.stopPropagation();
      playExternalStreamDirectly(idx);
    });

    // Hook download button
    li.querySelector('.result-act-btn.download').addEventListener('click', (e) => {
      e.stopPropagation();
      downloadExternalStreamToLibrary(idx);
    });

    searchResultsList.appendChild(li);
  });
}

/**
 * Plays a song instantly from the JioSaavn CDN streaming link
 */
async function playExternalStreamDirectly(index) {
  const song = searchCacheResults[index];
  if (!song) return;

  await ensureAudioEngineInitialized();

  const proxyUrl = `/api/proxy-stream?url=${encodeURIComponent(song.streamUrl)}`;
  // Create temporary playlist entry
  const newTrack = {
    name: song.title,
    url: proxyUrl,
    displayName: `${song.title} - ${song.artist}`,
    type: 'stream',
    image: song.image,
    id: song.id
  };

  // Check if this track is already in the playlist (matching by proxy URL)
  let playlistIndex = playlist.findIndex(t => t.url === proxyUrl);
  if (playlistIndex === -1) {
    playlist.push(newTrack);
    playlistIndex = playlist.length - 1;
    renderPlaylist();
  }

  showNotification(`Streaming instantly from CDN: ${song.title}...`);
  loadTrack(playlistIndex);
}

/**
 * Downloads a song stream buffer on the backend and saves it permanently to library uploads
 */
async function downloadExternalStreamToLibrary(index) {
  const song = searchCacheResults[index];
  if (!song) return;

  const downloadBtn = document.querySelectorAll('.result-act-btn.download')[index];
  const originalHtml = downloadBtn.innerHTML;
  
  // Show spinner on the specific download button
  downloadBtn.disabled = true;
  downloadBtn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i>';

  const displayName = `${song.title} - ${song.artist}`;
  showNotification(`Downloading and saving: ${song.title} to library...`);

  try {
    const res = await fetch('/api/download-external', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        streamUrl: song.streamUrl,
        displayName: displayName,
        image: song.image,
        id: song.id
      })
    });

    if (!res.ok) throw new Error("Download request failed on backend");
    const data = await res.json();

    if (data.success && data.song) {
      // Add downloaded song to playlist
      const newTrack = {
        name: data.song.name,
        url: data.song.url,
        displayName: data.song.displayName,
        type: 'uploaded',
        image: song.image, // Keep JioSaavn image!
        id: song.id
      };

      playlist.push(newTrack);
      renderPlaylist();
      
      showNotification(`"${song.title}" saved offline inside Library!`, true);
      
      // Auto-load and play it
      loadTrack(playlist.length - 1);
    } else {
      throw new Error("Invalid response format");
    }
  } catch (err) {
    console.error("Download failed:", err);
    showNotification(`Failed to save offline: ${song.title}`, false);
  } finally {
    downloadBtn.disabled = false;
    downloadBtn.innerHTML = originalHtml;
  }
}

/* ==========================================================================
   HELPER UTILITIES
   ========================================================================== */

function formatTime(seconds) {
  if (isNaN(seconds) || seconds === Infinity) return "0:00";
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}
