const express = require('express');
const cors = require('cors');
const path = require('path');
const multer = require('multer');
const fs = require('fs');
const { Readable } = require('stream');

const app = express();
const PORT = process.env.PORT || 3010;

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Ensure upload and songs directories exist
const uploadDir = path.join(__dirname, 'public', 'uploads');
const songsDir = path.join(__dirname, 'public', 'songs');
const metadataPath = path.join(uploadDir, 'metadata.json');

[uploadDir, songsDir].forEach(dir => {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
});

// Metadata helpers for saving album art and song details
const readMetadata = () => {
  try {
    if (fs.existsSync(metadataPath)) {
      return JSON.parse(fs.readFileSync(metadataPath, 'utf8'));
    }
  } catch (err) {
    console.error("Error reading metadata.json:", err);
  }
  return {};
};

const writeMetadata = (data) => {
  try {
    fs.writeFileSync(metadataPath, JSON.stringify(data, null, 2), 'utf8');
  } catch (err) {
    console.error("Error writing metadata.json:", err);
  }
};

// Serve static files from the public directory
app.use(express.static(path.join(__dirname, 'public')));

// Set up storage engine for Multer
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, uploadDir);
  },
  filename: function (req, file, cb) {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    const ext = path.extname(file.originalname);
    cb(null, 'track-' + uniqueSuffix + ext);
  }
});

const upload = multer({
  storage: storage,
  fileFilter: (req, file, cb) => {
    const allowedTypes = /\.(mp3|wav|ogg|m4a|flac)$/i;
    if (allowedTypes.test(file.originalname)) {
      return cb(null, true);
    }
    cb(new Error('Only standard audio files (mp3, wav, ogg, m4a, flac) are allowed!'));
  },
  limits: { fileSize: 50 * 1024 * 1024 } // 50MB limit
});

// API endpoint to retrieve list of local songs
app.get('/api/songs', (req, res) => {
  const metadata = readMetadata();
  const getAudioFiles = (dirPath, prefix = '') => {
    if (!fs.existsSync(dirPath)) return [];
    return fs.readdirSync(dirPath)
      .filter(file => /\.(mp3|wav|ogg|m4a|flac)$/i.test(file))
      .map(file => {
        const meta = metadata[file] || {};
        return {
          name: file,
          url: prefix + '/' + file,
          displayName: meta.displayName || file.replace(/\.[^/.]+$/, "").replace(/[-_]/g, ' '),
          image: meta.image || null,
          id: meta.id || null
        };
      });
  };

  const defaultSongs = getAudioFiles(songsDir, '/songs');
  const uploadedSongs = getAudioFiles(uploadDir, '/uploads');

  res.json({
    default: defaultSongs,
    uploaded: uploadedSongs
  });
});

// API endpoint to upload a song
app.post('/api/upload', upload.single('song'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'Please upload a valid audio file.' });
  }
  res.json({
    message: 'Song uploaded successfully!',
    song: {
      name: req.file.filename,
      url: '/uploads/' + req.file.filename,
      displayName: req.file.originalname.replace(/\.[^/.]+$/, "")
    }
  });
});

// API endpoint to search JioSaavn (with automatic failover)
app.get('/api/search-external', async (req, res) => {
  const query = req.query.query;
  if (!query) {
    return res.status(400).json({ error: 'Query parameter is required' });
  }

  const hosts = [
    'https://saavn.dev/api/search/songs',
    'https://saavn.sumit.co/api/search/songs'
  ];

  let lastError = null;

  for (const host of hosts) {
    try {
      const targetUrl = `${host}?query=${encodeURIComponent(query)}`;
      console.log(`Searching JioSaavn wrapper: ${targetUrl}`);
      const response = await fetch(targetUrl);
      if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
      
      const json = await response.json();
      
      // Parse results defensively based on variations in wrapper responses
      let resultsList = [];
      if (json.success && json.data) {
        if (Array.isArray(json.data.results)) {
          resultsList = json.data.results;
        } else if (json.data.songs && Array.isArray(json.data.songs.results)) {
          resultsList = json.data.songs.results;
        } else if (Array.isArray(json.data)) {
          resultsList = json.data;
        }
      } else if (json.results && Array.isArray(json.results)) {
        resultsList = json.results;
      }

      // Map parsed tracks to a clean structure for our frontend
      const mappedSongs = resultsList.map(song => {
        // Find best stream quality (320kbps -> 160kbps -> 96kbps -> last item)
        let streamUrl = null;
        if (Array.isArray(song.downloadUrl) && song.downloadUrl.length > 0) {
          const targets = ['320kbps', '160kbps', '96kbps'];
          for (const q of targets) {
            const match = song.downloadUrl.find(item => item.quality === q);
            if (match) {
              streamUrl = match.url || match.link;
              break;
            }
          }
          if (!streamUrl) {
            const last = song.downloadUrl[song.downloadUrl.length - 1];
            streamUrl = last.url || last.link;
          }
        }

        // Find best album image (highest resolution)
        let imageUrl = null;
        if (Array.isArray(song.image) && song.image.length > 0) {
          const lastImg = song.image[song.image.length - 1];
          imageUrl = lastImg.url || lastImg.link;
        }

        // Parse artist name(s)
        let artistName = 'Unknown Artist';
        if (song.artist) {
          artistName = song.artist;
        } else if (song.artists && song.artists.primary && Array.isArray(song.artists.primary) && song.artists.primary.length > 0) {
          artistName = song.artists.primary.map(a => a.name).join(', ');
        } else if (song.artists && Array.isArray(song.artists) && song.artists.length > 0) {
          artistName = song.artists.map(a => a.name).join(', ');
        }

        return {
          id: song.id,
          title: song.title || song.name,
          artist: artistName,
          album: song.album && typeof song.album === 'object' ? (song.album.name || song.album.title) : (song.album || ''),
          image: imageUrl,
          streamUrl: streamUrl
        };
      }).filter(song => song.streamUrl !== null); // Filter out tracks with no stream URL

      return res.json({ success: true, results: mappedSongs });
    } catch (err) {
      console.warn(`Host ${host} failed. Error: ${err.message}`);
      lastError = err;
    }
  }

  // If both fail
  res.status(500).json({
    error: 'External search API failed: ' + (lastError ? lastError.message : 'Unknown error')
  });
});

// API endpoint to download external streaming tracks to local storage
app.post('/api/download-external', async (req, res) => {
  const { streamUrl, displayName, image, id } = req.body;
  if (!streamUrl || !displayName) {
    return res.status(400).json({ error: 'Missing streamUrl or displayName' });
  }

  try {
    const response = await fetch(streamUrl);
    if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
    
    // Download and write file buffer
    const arrayBuffer = await response.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    
    // Generate clean filename
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    const filename = `dl-${uniqueSuffix}.mp3`;
    const destPath = path.join(uploadDir, filename);
    
    await fs.promises.writeFile(destPath, buffer);
    console.log(`Successfully saved track to: ${destPath}`);

    // Save metadata
    const metadata = readMetadata();
    metadata[filename] = {
      displayName: displayName,
      image: image || null,
      id: id || null
    };
    writeMetadata(metadata);

    res.json({
      success: true,
      message: 'Song downloaded to local library!',
      song: {
        name: filename,
        url: '/uploads/' + filename,
        displayName: displayName
      }
    });
  } catch (err) {
    console.error("External download error:", err);
    res.status(500).json({ error: 'Failed to download track: ' + err.message });
  }
});

// API endpoint to fetch lyrics and perform translation/transliteration
// API endpoint to fetch lyrics and perform translation/transliteration
app.get('/api/lyrics-external', async (req, res) => {
  const songId = req.query.id;
  if (!songId) {
    return res.status(400).json({ error: 'Song ID parameter is required' });
  }

  let rawLyrics = null;
  let lastError = null;

  // 1. Try public HTML scraping method
  try {
    const detailsUrl = `https://www.jiosaavn.com/api.php?__call=song.getDetails&pids=${songId}&_format=json&_marker=0&api_version=4&ctx=web64s`;
    console.log(`Fetching song details to find perma_url for lyrics...`);
    const detailsRes = await fetch(detailsUrl);
    const detailsJson = await detailsRes.json();
    
    const songData = detailsJson[songId];
    if (songData && songData.perma_url) {
      const permaUrl = songData.perma_url;
      const match = permaUrl.match(/\/song\/([^\/]+)\/([^\/]+)/);
      if (match) {
        const songName = match[1];
        const token = match[2];
        const lyricsUrl = `https://www.jiosaavn.com/lyrics/${songName}-lyrics/${token}`;
        console.log(`Fetching lyrics HTML from: ${lyricsUrl}`);
        
        const lyricsRes = await fetch(lyricsUrl);
        if (lyricsRes.ok) {
          const html = await lyricsRes.text();
          const startIdx = html.indexOf('u-disable-select');
          if (startIdx !== -1) {
            const pStartIdx = html.indexOf('<p', startIdx);
            if (pStartIdx !== -1) {
              const pEndIdx = html.indexOf('</p>', pStartIdx);
              if (pEndIdx !== -1) {
                const pContent = html.substring(pStartIdx, pEndIdx);
                const lines = [];
                const regex = /<span>(.*?)<\/span>/g;
                let m;
                while ((m = regex.exec(pContent)) !== null) {
                  lines.push(m[1].replace(/<br\s*\/?>/gi, '').trim());
                }
                if (lines.length > 0) {
                  rawLyrics = lines.join('<br/>');
                  console.log(`HTML parsing succeeded! Extracted ${lines.length} lines.`);
                }
              }
            }
          }
        }
      }
    }
  } catch (err) {
    console.warn(`HTML scraping method failed: ${err.message}`);
    lastError = err;
  }

  // 2. Fallback: try direct JioSaavn getLyrics API
  if (!rawLyrics) {
    try {
      const directUrl = `https://www.jiosaavn.com/api.php?__call=lyrics.getLyrics&lyrics_id=${songId}&_format=json&_marker=0&api_version=4&ctx=web64s`;
      console.log(`Fallback: Fetching from direct getLyrics API: ${directUrl}`);
      const res = await fetch(directUrl);
      const json = await res.json();
      if (json && json.lyrics) {
        rawLyrics = json.lyrics;
        console.log(`Direct getLyrics API succeeded!`);
      }
    } catch (err) {
      console.warn(`Direct getLyrics API fallback failed: ${err.message}`);
      lastError = err;
    }
  }

  // 3. Last fallback: try the sumit.co wrapper
  if (!rawLyrics) {
    try {
      const wrapperUrl = `https://saavn.sumit.co/api/songs/${songId}/lyrics`;
      console.log(`Last fallback: Fetching from sumit.co wrapper: ${wrapperUrl}`);
      const response = await fetch(wrapperUrl);
      if (response.ok) {
        const json = await response.json();
        if (json.success && json.data && json.data.lyrics) {
          rawLyrics = json.data.lyrics;
          console.log(`sumit.co wrapper succeeded!`);
        }
      }
    } catch (err) {
      console.warn(`sumit.co wrapper failed: ${err.message}`);
      lastError = err;
    }
  }

  if (!rawLyrics) {
    return res.json({ success: false, message: 'Lyrics not available for this song.' });
  }

  try {
    // Replaces HTML breaks with newlines and resolves double quotes
    const cleanLyrics = rawLyrics.replace(/<br\s*\/?>/gi, '\n').replace(/&quot;/g, '"');

    // Call Google Translate to translate & transliterate the lyrics block
    const translateUrl = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=en&dt=t&dt=rm&q=${encodeURIComponent(cleanLyrics)}`;
    const transResponse = await fetch(translateUrl);
    
    if (!transResponse.ok) throw new Error("Google Translate API error");
    const transJson = await transResponse.json();

    let translatedText = '';
    let romanizedText = '';

    if (Array.isArray(transJson[0])) {
      // Loop through segments to reconstruct translated text
      transJson[0].forEach(segment => {
        if (segment && segment[0]) {
          translatedText += segment[0];
        }
      });

      // Retrieve the Romanization index from Google response
      const lastItem = transJson[0][transJson[0].length - 1];
      if (Array.isArray(lastItem) && lastItem.length >= 4 && lastItem[3]) {
        romanizedText = lastItem[3];
      } else {
        transJson[0].forEach(segment => {
          if (segment && segment[3]) {
            romanizedText += segment[3] + '\n';
          }
        });
      }
    }

    // Split each version by newlines
    const origLines = cleanLyrics.split('\n').map(l => l.trim());
    const romLines = romanizedText.split('\n').map(l => l.trim());
    const transLines = translatedText.split('\n').map(l => l.trim());

    // Align and zip lines
    const zipped = [];
    const maxLines = origLines.length;

    for (let i = 0; i < maxLines; i++) {
      const orig = origLines[i];
      if (!orig) continue; // Skip empty lines

      zipped.push({
        original: orig,
        romanized: romLines[i] || '',
        translated: transLines[i] || ''
      });
    }

    res.json({
      success: true,
      lyrics: zipped
    });
  } catch (err) {
    console.error("Lyrics processing error:", err);
    // If translation/transliteration fails, return original lyrics line-by-line as fallback
    const lines = rawLyrics.replace(/<br\s*\/?>/gi, '\n').split('\n').map(l => l.trim()).filter(l => l.length > 0);
    const fallbackZipped = lines.map(line => ({
      original: line,
      romanized: '',
      translated: ''
    }));
    
    res.json({
      success: true,
      lyrics: fallbackZipped,
      warning: 'Translation/transliteration service failed.'
    });
  }
});

// API endpoint to proxy external audio streams to bypass CORS restrictions
app.get('/api/proxy-stream', async (req, res) => {
  const streamUrl = req.query.url;
  if (!streamUrl) {
    return res.status(400).json({ error: 'URL parameter is required' });
  }

  try {
    console.log(`Proxying stream request: ${streamUrl}`);
    const response = await fetch(streamUrl);
    if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);

    // Set correct headers
    res.setHeader('Content-Type', response.headers.get('Content-Type') || 'audio/mpeg');
    res.setHeader('Accept-Ranges', 'bytes');
    
    const contentLength = response.headers.get('Content-Length');
    if (contentLength) {
      res.setHeader('Content-Length', contentLength);
    }
    
    // Pipe the stream using Readable.fromWeb
    Readable.fromWeb(response.body).pipe(res);
  } catch (err) {
    console.error("Stream proxy error:", err);
    res.status(500).json({ error: 'Failed to proxy audio stream: ' + err.message });
  }
});

// Catch-all route to serve index.html for SPA behavior
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Error handling middleware
app.use((err, req, res, next) => {
  res.status(500).json({
    error: err.message || 'Internal Server Error'
  });
});

app.listen(PORT, () => {
  console.log(`Server is running at http://localhost:${PORT}`);
});
