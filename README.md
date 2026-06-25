# Vocalise - Advanced AI Karaoke Player & Vocal Extractor

**Vocalise** is a premium, standalone web-based audio processing dashboard and karaoke player. Powered by Tone.js and the Web Audio API, Vocalise enables real-time vocal suppression, key shifting, tempo manipulation, studio-grade sound effects, and interactive multi-language lyrics synchronization.

---

## 🎨 Design & Aesthetics
Vocalise features a sleek, high-fidelity **Neo-Cyberpunk / Synthwave Dashboard** built with:
*   **Reactive Visualizer Canvas**: concentric rings rendering frequency spectrum rays and stereo waveforms in real-time.
*   **Interactive Particle System**: background micro-sparks that pulsate and accelerate in sync with the sub-bass/beats.
*   **Amplitude Waveform Progress Bar**: dynamically analyzes loaded audio buffers to render custom peak maps, updating with glowing color fills as playback progresses.
*   **Glassmorphic Design**: translucent cards with neon glows (pink/cyan) and smooth animations.

---

## 🎤 Key Features

### 1. Real-Time Vocal Suppressor & Extractor
*   **2-Band Crossover Filter**: Splits audio into bass frequencies (<130Hz) and mid/high vocals frequencies (>130Hz).
*   **Out-of-Phase Cancellation**: Subtracts center-panned vocals from the stereo field (`L - R`) without degrading stereo width, kick, or bass.
*   **Vocal Isolation Mode**: Allows users to isolate and listen solely to the vocal stems (Acapella mode).

### 2. Karaoke Adjustments (Pitch & Tempo)
*   **Key (Pitch) Transposition**: Shift key up or down by 6 semitones in real-time *without* altering playback speed.
*   **Tempo (Speed) Scale**: Scale playback speed from 50% to 150% *without* altering the pitch.
*   **Visual Speed Sync**: Canvas background particle speed dynamically scales with the active tempo.

### 3. Studio Effects & Mixing Console
*   **Reverb & Delay**: Fully adjustable feedback delay and room reverb wet-mix controls.
*   **3-Band Graphic EQ**: Independent vertical sliders to boost/cut Bass, Mid, and Treble frequencies.
*   **Physical Master Volume**: Control output gain safely from the control panel.

### 4. Microphone Input (Sing Along)
*   **Direct Monitoring**: Hear yourself in real-time through your headphones (Mic Monitor toggle).
*   **Anti-Mute Protection**: Resumes the browser's `AudioContext` automatically during activation to prevent Bluetooth HFP redirection or browser permission prompts from silening playback.
*   **Independent Volume**: Control mic volume independently from the backing music.

### 5. Real-Time Performance Recorder
*   Records your vocal performance mixed with the backing track.
*   Compiles and auto-downloads the mix as a high-quality `.wav` file.
*   Automatically uploads your performance to the server library for permanent offline retrieval.
*   Adds the recording directly into the sidebar playlist for instant in-app playback.
*   **Auto-Clear Playback**: Plays back your recordings in "original and clear" quality by automatically bypassing any active vocal-cut filters or pitch shifts.

### 6. Bilingual Lyrics Engine
*   **Multi-API Integration**: Fetches plain lyrics from external sources, Romanizes Hindi/Devanagari text into Hinglish pronunciations, and translates them line-by-line to English.
*   **Stacked Multilingual Viewer**: Displays the original Devanagari script, Romanized script, and English translation simultaneously.
*   **Interactive LRC Tagger**: Simple UI to tag timestamps on lyrics by pressing the `[SPACEBAR]` during playback.

---

## 🚀 Setup & Installation

### Prerequisites
*   Node.js (v16.x or higher recommended)
*   NPM (v8.x or higher)

### 1. Install Dependencies
Run the following command in the project root directory:
```bash
npm install
```

### 2. Launch the Server
Start the development server:
```bash
npm run dev
```
The application will launch on **[http://localhost:3010](http://localhost:3010)**.

---

## 📂 Project Structure
```
├── public/
│   ├── css/
│   │   └── styles.css          # Cyberpunk/glassmorphism styling system
│   ├── js/
│   │   ├── app.js              # UI controller, event listeners, state orchestrator
│   │   ├── audio-processor.js  # Tone.js pipeline, DSP routing, custom crossover graph
│   │   ├── visualizers.js      # Particle engine & concentric circular waveform canvas
│   │   ├── lyrics.js           # Multi-language lyrics rendering & creator
│   │   └── lib/
│   │       └── Tone.js         # Tone.js framework (offline copy)
│   ├── songs/                  # Local demo synthesis files
│   ├── uploads/                # Downloaded tracks and recorded WAV performances
│   └── index.html              # Studio dashboard view
├── server.js                   # Node Express backend proxy & down-loader
├── package.json
└── README.md
```
