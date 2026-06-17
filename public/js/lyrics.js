/**
 * Vocalise Lyrics Sync Engine
 * Handles LRC file parsing, real-time scrolling, and interactive LRC creation/stamping.
 */

class LyricsEngine {
  constructor() {
    this.lyrics = []; // Array of { time: seconds, text: string }
    this.rawLines = []; // Array of strings (for tagger)
    this.currentIndex = -1;
    this.activeLineElement = null;

    // Tagger State
    this.taggedLyrics = []; // Array of { time: seconds, text: string }
    this.taggerPointer = 0;
  }

  /**
   * Parses standard LRC text format
   * @param {string} lrcText 
   */
  parseLRC(lrcText) {
    this.lyrics = [];
    this.currentIndex = -1;
    
    const lines = lrcText.split('\n');
    // Timestamp matching [01:23.45] or [01:23] or [01:23:45]
    const timeRegex = /\[(\d{2}):(\d{2})(?:\.(\d{2,3}))?\]/g;

    lines.forEach(line => {
      const text = line.replace(/\[\d{2}:\d{2}(?:\.\d{2,3})?\]/g, '').trim();
      
      // Ignore metadata headers like [ar:Artist]
      if (line.startsWith('[ar:') || line.startsWith('[ti:') || line.startsWith('[al:') || line.startsWith('[by:')) {
        return;
      }

      // Find all timestamps in the line (a line can have multiple timestamps)
      let match;
      // Reset regex index
      timeRegex.lastIndex = 0;
      while ((match = timeRegex.exec(line)) !== null) {
        const min = parseInt(match[1]);
        const sec = parseInt(match[2]);
        const ms = match[3] ? parseFloat("0." + match[3]) : 0;
        const totalSeconds = min * 60 + sec + ms;

        this.lyrics.push({
          time: totalSeconds,
          text: text
        });
      }
    });

    // Sort lyrics chronologically
    this.lyrics.sort((a, b) => a.time - b.time);
  }

  /**
   * Given current playback time, finds active lyric index
   */
  findActiveIndex(currentTime) {
    if (this.lyrics.length === 0) return -1;
    
    // Find the last lyric line that has time <= currentTime
    let activeIdx = -1;
    for (let i = 0; i < this.lyrics.length; i++) {
      if (currentTime >= this.lyrics[i].time) {
        activeIdx = i;
      } else {
        break; // Lyrics are sorted, so we can stop
      }
    }
    return activeIdx;
  }

  /**
   * Syncs the scrolling HTML lyrics container
   */
  updatePlayback(currentTime, containerId) {
    if (this.lyrics.length === 0) return;
    
    const activeIdx = this.findActiveIndex(currentTime);
    if (activeIdx === this.currentIndex) return; // No change

    this.currentIndex = activeIdx;
    const container = document.getElementById(containerId);
    if (!container) return;

    // Reset styles on all children
    const lines = container.getElementsByClassName('lyric-line');
    for (let i = 0; i < lines.length; i++) {
      lines[i].classList.remove('active', 'passed');
      if (i < activeIdx) {
        lines[i].classList.add('passed');
      } else if (i === activeIdx) {
        lines[i].classList.add('active');
        this.activeLineElement = lines[i];
      }
    }

    // Scroll active element to the vertical center of the lyrics wrapper
    if (this.activeLineElement) {
      const wrapper = container.parentElement;
      const scrollPos = this.activeLineElement.offsetTop - (wrapper.clientHeight / 2) + (this.activeLineElement.clientHeight / 2);
      wrapper.scrollTo({
        top: scrollPos,
        behavior: 'smooth'
      });
    }
  }

  /**
   * Renders the lyrics on the screen
   */
  renderLyrics(containerId) {
    const container = document.getElementById(containerId);
    if (!container) return;
    container.innerHTML = '';

    if (this.lyrics.length === 0) {
      container.innerHTML = '<div class="lyric-prompt">No synced lyrics loaded.<br>Click "Lyrics Creator" above to create some!</div>';
      return;
    }

    this.lyrics.forEach((line, index) => {
      const lineEl = document.createElement('div');
      lineEl.className = 'lyric-line';
      
      if (line.isBilingual) {
        lineEl.innerHTML = `
          <div class="bilingual-lyric-line">
            <span class="lyric-orig">${line.text}</span>
            ${line.romanized ? `<span class="lyric-rom">${line.romanized}</span>` : ''}
            ${line.translated ? `<span class="lyric-trans">${line.translated}</span>` : ''}
          </div>
        `;
      } else {
        lineEl.innerText = line.text || '♪ Instrumental ♪';
      }

      if (line.time !== undefined && line.time !== null) {
        lineEl.dataset.time = line.time;
        lineEl.dataset.index = index;

        // Allow clicking a lyric line to seek directly to it
        lineEl.addEventListener('click', () => {
          if (window.audioEngine) {
            window.audioEngine.seek(line.time);
          }
        });
      }

      container.appendChild(lineEl);
    });
  }

  /* ==========================================================================
     LYRICS CREATOR / SYNC TAGGER
     ========================================================================== */

  /**
   * Loads raw un-timestamped lyrics string
   */
  loadRawLyrics(text) {
    this.rawLines = text.split('\n')
      .map(line => line.trim())
      .filter(line => line.length > 0);
    
    this.taggedLyrics = [];
    this.taggerPointer = 0;
  }

  /**
   * Tags the current line with the provided timestamp in seconds
   */
  tagCurrentLine(time) {
    if (this.taggerPointer >= this.rawLines.length) return null;

    const currentText = this.rawLines[this.taggerPointer];
    const taggedObj = {
      time: time,
      text: currentText
    };

    this.taggedLyrics.push(taggedObj);
    this.taggerPointer++;

    return {
      tagged: taggedObj,
      pointer: this.taggerPointer,
      total: this.rawLines.length
    };
  }

  /**
   * Returns line text relative to tagger pointer
   */
  getTaggerLines() {
    return {
      prev: this.taggerPointer > 0 ? this.rawLines[this.taggerPointer - 1] : "---",
      current: this.taggerPointer < this.rawLines.length ? this.rawLines[this.taggerPointer] : "--- All Lines Synchronized! ---",
      next: this.taggerPointer + 1 < this.rawLines.length ? this.rawLines[this.taggerPointer + 1] : "---"
    };
  }

  /**
   * Formats seconds to LRC [mm:ss.xx]
   */
  formatSecondsToLrcTime(totalSec) {
    const min = Math.floor(totalSec / 60);
    const sec = Math.floor(totalSec % 60);
    const ms = Math.floor((totalSec % 1) * 100);

    const minStr = min.toString().padStart(2, '0');
    const secStr = sec.toString().padStart(2, '0');
    const msStr = ms.toString().padStart(2, '0');

    return `[${minStr}:${secStr}.${msStr}]`;
  }

  /**
   * Generates full downloadable LRC file content
   */
  exportLRC() {
    if (this.taggedLyrics.length === 0) return '';
    
    return this.taggedLyrics.map(line => {
      const timeStr = this.formatSecondsToLrcTime(line.time);
      return `${timeStr}${line.text}`;
    }).join('\n');
  }
}

// Instantiate global lyrics engine
const lyricsEngine = new LyricsEngine();
