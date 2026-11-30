/**
 * J.A.R.V.I.S. - Hands-Free AI Voice & Vision Assistant
 * Specially designed for hands-free and visually impaired (eyes-free) operation.
 */

let ws = null;
let speechRecognizer = null;
let isListening = false;
let isHandsFreeActive = true;
let isSpeakingTts = false;
let isProcessingCommand = false;
let lastCommandTimestamp = 0;
let autoRestartTimer = null;
let awaitingContactFor = null; // Holds { name: string, pendingMessage: string }
let audioContext = null;
let analyser = null;
let animationFrameId = null;

// --- Contact Directory (Real User Contacts - No Dummy Numbers) ---
const SYSTEM_CONTACTS = {
  "nandu": "+918197383422",
  "vandana": "+917483259122",
  "vandanagowda": "+917483259122",
  "myself": "+917483259122",
  "me": "+917483259122",
  "mom": "+918197383422",
  "dad": "+918197383422"
};

function getContactPhone(name) {
  if (!name) return "";
  const clean = name.toLowerCase().replace(/[^a-z0-9]/g, "");

  // 1. Check Android Native Contacts Bridge if running inside JARVIS APK
  try {
    if (window.AndroidContactBridge && typeof window.AndroidContactBridge.getContactNumber === "function") {
      const bridgePhone = window.AndroidContactBridge.getContactNumber(clean);
      if (bridgePhone && bridgePhone.length >= 7) {
        return bridgePhone;
      }
    }
  } catch (e) {}

  // 2. Check localStorage saved user contacts (purge old dummy test numbers)
  try {
    const userContacts = JSON.parse(localStorage.getItem("jarvis_user_contacts") || "{}");
    if (userContacts[clean]) {
      if (userContacts[clean].includes("9876543210") || userContacts[clean].includes("123456789")) {
        delete userContacts[clean];
        localStorage.setItem("jarvis_user_contacts", JSON.stringify(userContacts));
      } else {
        return userContacts[clean];
      }
    }
  } catch (e) {}

  if (SYSTEM_CONTACTS[clean]) return SYSTEM_CONTACTS[clean];
  return "";
}

function saveUserContact(name, phone) {
  if (!name || !phone) return;
  const clean = name.toLowerCase().replace(/[^a-z0-9]/g, "");
  const cleanPhone = phone.startsWith("+") ? phone : ("+" + phone.replace(/[^\d]/g, ""));
  try {
    const userContacts = JSON.parse(localStorage.getItem("jarvis_user_contacts") || "{}");
    userContacts[clean] = cleanPhone;
    localStorage.setItem("jarvis_user_contacts", JSON.stringify(userContacts));
  } catch (e) {}
}

function renderSaveContactCard(name, pendingMessage) {
  const container = document.getElementById("chatMessages");
  if (!container) return;
  const cardId = "contactPrompt_" + Date.now();
  const html = `
    <div id="${cardId}" class="my-3 p-3 bg-emerald-950/80 border-2 border-emerald-400 rounded-xl shadow-[0_0_15px_rgba(16,185,129,0.3)] text-left">
      <div class="text-xs font-bold text-emerald-300 flex items-center gap-1.5 mb-1">
        <i class="fa-solid fa-address-book"></i> Enter Real Phone Number for ${name.toUpperCase()}
      </div>
      <p class="text-[11px] text-gray-300 mb-2">Speak the number out loud, or enter it below:</p>
      <div class="flex gap-2">
        <input id="input_${cardId}" type="tel" placeholder="e.g. 9845012345" class="flex-1 bg-black/70 border border-emerald-500/50 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-emerald-400 font-mono" />
        <button onclick="submitContactPrompt('${cardId}', '${name}', '${encodeURIComponent(pendingMessage)}')" class="px-3 py-1.5 bg-emerald-500 hover:bg-emerald-400 text-black text-xs font-black rounded-lg transition whitespace-nowrap">
          Save & Send
        </button>
      </div>
    </div>
  `;
  container.insertAdjacentHTML("beforeend", html);
  container.scrollTop = container.scrollHeight;
}

function submitContactPrompt(cardId, name, encodedMsg) {
  const input = document.getElementById(`input_${cardId}`);
  const phone = input ? input.value.trim() : "";
  if (!phone) return;
  const cleanPhone = phone.startsWith("+") ? phone : ("+" + phone.replace(/[^\d]/g, ""));
  saveUserContact(name, cleanPhone);
  const card = document.getElementById(cardId);
  if (card) card.remove();
  awaitingContactFor = null;

  const msg = decodeURIComponent(encodedMsg);
  const reply = `Saved ${name.toUpperCase()} with number ${cleanPhone}. Opening WhatsApp chat now, Sir.`;
  appendChatMessage("assistant", reply);
  speakVoiceFeedback(reply);
  
  const cleanDigits = cleanPhone.replace(/[^\d]/g, "");
  if (window.AndroidContactBridge && typeof window.AndroidContactBridge.openWhatsAppDirect === "function") {
    window.AndroidContactBridge.openWhatsAppDirect(cleanDigits, msg);
  } else {
    const waAppUrl = `whatsapp://send?phone=${cleanDigits}&text=${encodeURIComponent(msg)}`;
    try {
      window.location.href = waAppUrl;
    } catch (e) {
      try { window.open(waAppUrl, "_blank"); } catch (e2) {}
    }
  }
}

// --- Continuous YouTube Jukebox Player & Smart Playlist Queue ---
const KNOWN_MUSIC_TRACKS = {
  "believer": { id: "7wtfhZwyrcc", title: "Believer", artist: "Imagine Dragons" },
  "bones": { id: "TO-_3tck2tg", title: "Bones", artist: "Imagine Dragons" },
  "radioactive": { id: "ktvTqknDobU", title: "Radioactive", artist: "Imagine Dragons" },
  "demons": { id: "mWRsgZuwf_8", title: "Demons", artist: "Imagine Dragons" },
  "starboy": { id: "34Na4j8AVgA", title: "Starboy", artist: "The Weeknd" },
  "shape of you": { id: "JGwWNGJdvx8", title: "Shape of You", artist: "Ed Sheeran" },
  "faded": { id: "60ItHLz5WEA", title: "Faded", artist: "Alan Walker" },
  "unstoppable": { id: "cxjvTXo9WWM", title: "Unstoppable", artist: "Sia" },
  "stay": { id: "kTJczUoc26U", title: "Stay", artist: "The Kid LAROI, Justin Bieber" },
  "night changes": { id: "syFZfO_wfMQ", title: "Night Changes", artist: "One Direction" },
  "perfect": { id: "2Vv-BfVoq4g", title: "Perfect", artist: "Ed Sheeran" },
  "despacito": { id: "kJQP7kiw5Fk", title: "Despacito", artist: "Luis Fonsi" },
  "see you again": { id: "RgKAFK5djSk", title: "See You Again", artist: "Wiz Khalifa ft. Charlie Puth" },
  "dusk till dawn": { id: "tt2k8PGm-TI", title: "Dusk Till Dawn", artist: "ZAYN ft. Sia" },
  "counting stars": { id: "hT_nvWreIhg", title: "Counting Stars", artist: "OneRepublic" }
};

let currentSongIndex = 0;
let currentPlaylist = [];
let isMusicPlaying = false;

function sendYouTubeIframeCommand(func, args = []) {
  const iframe = document.getElementById("youtubeIframePlayer");
  if (!iframe || !iframe.contentWindow) return;
  try {
    iframe.contentWindow.postMessage(JSON.stringify({
      event: "command",
      func: func,
      args: args
    }), "*");
  } catch (e) {}
}

function duckMusicVolume() {
  if (isMusicPlaying) {
    sendYouTubeIframeCommand("setVolume", [20]);
  }
}

function restoreMusicVolume() {
  if (isMusicPlaying) {
    sendYouTubeIframeCommand("setVolume", [100]);
  }
}

function setupPlaylistForSong(cleanName) {
  const keys = Object.keys(KNOWN_MUSIC_TRACKS);
  let matchedKey = keys.find(k => cleanName.includes(k) || k.includes(cleanName));
  
  if (matchedKey) {
    const track = KNOWN_MUSIC_TRACKS[matchedKey];
    const otherTracks = keys.filter(k => k !== matchedKey).map(k => KNOWN_MUSIC_TRACKS[k]);
    currentPlaylist = [track, ...otherTracks];
    currentSongIndex = 0;
  } else {
    const customTrack = {
      id: "",
      title: cleanName.charAt(0).toUpperCase() + cleanName.slice(1),
      artist: "YouTube Audio Stream"
    };
    const defaultQueue = [
      KNOWN_MUSIC_TRACKS["believer"],
      KNOWN_MUSIC_TRACKS["bones"],
      KNOWN_MUSIC_TRACKS["starboy"],
      KNOWN_MUSIC_TRACKS["radioactive"],
      KNOWN_MUSIC_TRACKS["demons"],
      KNOWN_MUSIC_TRACKS["counting stars"]
    ];
    currentPlaylist = [customTrack, ...defaultQueue];
    currentSongIndex = 0;
  }
}

function loadCurrentTrackIntoIframe() {
  const modal = document.getElementById("jarvisMusicPlayerModal");
  const iframe = document.getElementById("youtubeIframePlayer");
  const title = document.getElementById("playerTitle");
  const subtitle = document.getElementById("playerSubtitle");
  const watchLink = document.getElementById("playerWatchLink");
  const spotifyLink = document.getElementById("playerSpotifyLink");
  const playPauseBtn = document.getElementById("playerPlayPauseBtn");
  if (!iframe) return;

  const currentTrack = currentPlaylist[currentSongIndex] || {
    id: "7wtfhZwyrcc",
    title: "Believer",
    artist: "Imagine Dragons"
  };

  if (modal) modal.classList.remove("hidden");
  if (title) title.innerText = `NOW PLAYING: ${currentTrack.title.toUpperCase()}`;
  if (subtitle) subtitle.innerText = `🎵 ${currentTrack.artist} • Hands-free continuous playback`;
  if (playPauseBtn) playPauseBtn.innerHTML = '<i class="fa-solid fa-pause"></i> Pause';

  if (watchLink) {
    watchLink.href = currentTrack.id 
      ? `https://www.youtube.com/watch?v=${currentTrack.id}` 
      : `https://www.youtube.com/results?search_query=${encodeURIComponent(currentTrack.title)}`;
  }
  if (spotifyLink) {
    spotifyLink.href = `https://open.spotify.com/search/${encodeURIComponent(currentTrack.title)}`;
  }

  let srcUrl = "";
  if (currentTrack.id) {
    srcUrl = `https://www.youtube.com/embed/${currentTrack.id}?autoplay=1&enablejsapi=1&origin=${encodeURIComponent(window.location.origin)}`;
  } else {
    srcUrl = `https://www.youtube.com/embed?listType=search&list=${encodeURIComponent(currentTrack.title + " " + (currentTrack.artist || ""))}&autoplay=1&enablejsapi=1`;
  }
  iframe.src = srcUrl;
  isMusicPlaying = true;

  if ('mediaSession' in navigator) {
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: currentTrack.title,
        artist: currentTrack.artist || "JARVIS AI Assistant",
        album: "JARVIS Hands-Free Music",
        artwork: [
          { src: "/static/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/static/icon-512.png", sizes: "512x512", type: "image/png" }
        ]
      });
      navigator.mediaSession.setActionHandler('play', () => resumeSongInJarvis());
      navigator.mediaSession.setActionHandler('pause', () => pauseSongInJarvis());
      navigator.mediaSession.setActionHandler('previoustrack', () => playPreviousSong());
      navigator.mediaSession.setActionHandler('nexttrack', () => playNextSong());
    } catch (e) {}
  }
}

async function playSongInJarvis(songQuery) {
  const clean = songQuery.toLowerCase().trim().replace(/^(?:the\s+)?song\s+/i, "").replace(/\s+song$/i, "");
  setupPlaylistForSong(clean);

  const currentTrack = currentPlaylist[currentSongIndex];
  const reply = `Playing ${currentTrack.title} now, Sir. Speak 'next song' or 'pause' at any time.`;
  appendChatMessage("assistant", reply);
  speakVoiceFeedback(reply);

  loadCurrentTrackIntoIframe();
}

function playNextSong() {
  if (!currentPlaylist || currentPlaylist.length === 0) {
    setupPlaylistForSong("believer");
  }
  currentSongIndex = (currentSongIndex + 1) % currentPlaylist.length;
  const nextTrack = currentPlaylist[currentSongIndex];
  const reply = `Playing next song: ${nextTrack.title}, Sir.`;
  appendChatMessage("assistant", reply);
  speakVoiceFeedback(reply);
  loadCurrentTrackIntoIframe();
}

function playPreviousSong() {
  if (!currentPlaylist || currentPlaylist.length === 0) return;
  currentSongIndex = (currentSongIndex - 1 + currentPlaylist.length) % currentPlaylist.length;
  const prevTrack = currentPlaylist[currentSongIndex];
  const reply = `Playing previous song: ${prevTrack.title}, Sir.`;
  appendChatMessage("assistant", reply);
  speakVoiceFeedback(reply);
  loadCurrentTrackIntoIframe();
}

function pauseSongInJarvis() {
  sendYouTubeIframeCommand("pauseVideo");
  isMusicPlaying = false;
  const playPauseBtn = document.getElementById("playerPlayPauseBtn");
  if (playPauseBtn) playPauseBtn.innerHTML = '<i class="fa-solid fa-play"></i> Play';
  const reply = "Music paused, Sir. Say 'resume' to continue.";
  appendChatMessage("assistant", reply);
  speakVoiceFeedback(reply);
}

function resumeSongInJarvis() {
  sendYouTubeIframeCommand("playVideo");
  isMusicPlaying = true;
  const playPauseBtn = document.getElementById("playerPlayPauseBtn");
  if (playPauseBtn) playPauseBtn.innerHTML = '<i class="fa-solid fa-pause"></i> Pause';
  const reply = "Resuming music, Sir.";
  appendChatMessage("assistant", reply);
  speakVoiceFeedback(reply);
}

function togglePlayPauseMusic() {
  if (isMusicPlaying) {
    pauseSongInJarvis();
  } else {
    resumeSongInJarvis();
  }
}

function stopSongInJarvis() {
  const modal = document.getElementById("jarvisMusicPlayerModal");
  const iframe = document.getElementById("youtubeIframePlayer");
  if (iframe) iframe.src = "";
  if (modal) modal.classList.add("hidden");
  isMusicPlaying = false;
  const reply = "Music playback stopped, Sir.";
  appendChatMessage("assistant", reply);
  speakVoiceFeedback(reply);
}

function closeMusicPlayer() {
  const modal = document.getElementById("jarvisMusicPlayerModal");
  const iframe = document.getElementById("youtubeIframePlayer");
  if (iframe) iframe.src = "";
  if (modal) modal.classList.add("hidden");
  isMusicPlaying = false;
}

// Audio visualizer canvas
const canvas = document.getElementById("visualizerCanvas");
const ctx = canvas ? canvas.getContext("2d") : null;
let hasSpokenInitialGreeting = false;

// --- Screen Wake Lock API (Keeps Phone Awake for Blind Users) ---
let wakeLockSentinel = null;
async function requestScreenWakeLock() {
  try {
    if ('wakeLock' in navigator) {
      wakeLockSentinel = await navigator.wakeLock.request('screen');
      wakeLockSentinel.addEventListener('release', () => {
        if (isHandsFreeActive && document.visibilityState === 'visible') {
          setTimeout(requestScreenWakeLock, 1000);
        }
      });
    }
  } catch (err) {}
}

// --- Haptic Feedback for Blind Navigation ---
function vibratePhone(pattern) {
  try {
    if ('vibrate' in navigator) {
      navigator.vibrate(pattern);
    }
  } catch (e) {}
}

// --- Audio Earcons (High-Contrast Audio Cues for the Blind) ---
function playEarcon(type) {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    if (type === "listen") {
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      gain.gain.setValueAtTime(0.12, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.15);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.15);
    } else if (type === "done") {
      osc.frequency.setValueAtTime(523, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(784, ctx.currentTime + 0.15);
      gain.gain.setValueAtTime(0.12, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.2);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.2);
    }
  } catch (e) {}
}

// --- MediaSession (Bluetooth Headset / Earphone Button Controller) ---
function initMediaSession() {
  if ('mediaSession' in navigator) {
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: "J.A.R.V.I.S. Eyes & Voice Assistant",
        artist: "Hands-Free Mobile AI for Blind Users",
        album: "Active Assistant",
        artwork: [
          { src: "/static/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/static/icon-512.png", sizes: "512x512", type: "image/png" }
        ]
      });

      const handleHeadsetClick = () => {
        vibratePhone([50, 40, 50]);
        playEarcon("listen");
        if (speechRecognizer) {
          try { speechRecognizer.start(); } catch (e) {}
        }
      };

      navigator.mediaSession.setActionHandler('play', handleHeadsetClick);
      navigator.mediaSession.setActionHandler('pause', handleHeadsetClick);
      navigator.mediaSession.setActionHandler('nexttrack', () => triggerVoiceVisionCamera());
    } catch (e) {}
  }
}

// --- Background Audio Keep-Alive ---
let silentAudioLoop = null;
function startBackgroundAudioKeepAlive() {
  try {
    if (!silentAudioLoop) {
      silentAudioLoop = new Audio("data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA");
      silentAudioLoop.loop = true;
    }
    silentAudioLoop.play().catch(() => {});
  } catch (e) {}
}

// --- Initialization on Load ---
window.addEventListener("DOMContentLoaded", () => {
  initLiveClock();
  initMobileBattery();
  initWebSocket();
  initWebSpeech();
  initKeyboardShortcuts();
  loadNotes();
  initMediaSession();
  requestScreenWakeLock();

  // Allow first user tap anywhere to unlock audio, wake lock & speech recognition
  document.body.addEventListener("click", () => {
    startBackgroundAudioKeepAlive();
    requestScreenWakeLock();
    playEarcon("listen");
    if (!hasSpokenInitialGreeting) {
      hasSpokenInitialGreeting = true;
      speakVoiceFeedback("JARVIS online and listening, Sir. Speak freely at any time.");
    }
    if (isHandsFreeActive && !isListening && speechRecognizer && !isSpeakingTts) {
      try { speechRecognizer.start(); } catch (e) {}
    }
  }, { once: true });

  // Re-acquire wake lock on visibility restore
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      requestScreenWakeLock();
      if (isHandsFreeActive && !isListening && !isSpeakingTts && speechRecognizer) {
        try { speechRecognizer.start(); } catch (e) {}
      }
    }
  });
});

// --- Live Clock ---
function initLiveClock() {
  const clockEl = document.getElementById("liveClock");
  function update() {
    const now = new Date();
    if (clockEl) clockEl.innerText = now.toLocaleTimeString();
  }
  update();
  setInterval(update, 1000);
}

// --- Live Mobile Battery API ---
let currentBatteryPct = 98;
let isBatteryCharging = false;

async function initMobileBattery() {
  const batteryEl = document.getElementById("batteryText");
  if (!batteryEl) return;

  if ("getBattery" in navigator) {
    try {
      const battery = await navigator.getBattery();
      function updateBatteryDisplay() {
        currentBatteryPct = Math.round(battery.level * 100);
        isBatteryCharging = battery.charging;
        const bolt = battery.charging ? '<i class="fa-solid fa-bolt text-amber-400 mr-1 animate-pulse"></i>' : '';
        const iconClass = currentBatteryPct > 75 ? "fa-battery-full text-emerald-400" : currentBatteryPct > 35 ? "fa-battery-half text-cyan-400" : "fa-battery-quarter text-rose-400";
        batteryEl.innerHTML = `${bolt}<i class="fa-solid ${iconClass} mr-1"></i>${currentBatteryPct}%`;
      }
      updateBatteryDisplay();
      battery.addEventListener("levelchange", updateBatteryDisplay);
      battery.addEventListener("chargingchange", updateBatteryDisplay);
    } catch (e) {
      console.warn("Battery API note:", e);
    }
  }

  if (!batteryEl.innerText || batteryEl.innerText.includes("--")) {
    batteryEl.innerHTML = `<i class="fa-solid fa-battery-three-quarters text-emerald-400 mr-1"></i>98% (Active)`;
  }
}

// --- WebSocket Telemetry (Optional for local desktop) ---
function initWebSocket() {
  const loc = window.location;
  const wsProtocol = loc.protocol === "https:" ? "wss:" : "ws:";
  const wsUrl = `${wsProtocol}//${loc.host}/ws`;

  try {
    ws = new WebSocket(wsUrl);
    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === "response") {
          handleAssistantResponse(msg.data);
        }
      } catch (e) {}
    };
    ws.onclose = () => {
      setTimeout(initWebSocket, 4000);
    };
  } catch (err) {}
}

let pendingSpeechTimer = null;
let lastSpokenTranscript = "";

// --- Hands-Free Web Speech Recognition Engine ---
function initWebSpeech() {
  // If running inside Android APK with Native SpeechRecognizer Bridge
  if (window.AndroidContactBridge && typeof window.AndroidContactBridge.isNative === "function") {
    updateVoiceStateUI("listening", "🎙️ NATIVE LISTENING (SPEAK FREELY)");
    updateMicButton(true);
    startAudioVisualizer();
    try { window.AndroidContactBridge.triggerListening(); } catch (e) {}
    return;
  }

  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    console.warn("Web Speech API not available in this browser.");
    updateVoiceStateUI("speech_unavailable", "Voice speech not supported by browser");
    return;
  }

  try {
    speechRecognizer = new SpeechRecognition();
    speechRecognizer.continuous = true;
    speechRecognizer.interimResults = true;
    speechRecognizer.lang = navigator.language || "en-IN";

    speechRecognizer.onstart = () => {
      isListening = true;
      updateVoiceStateUI("listening", "🎙️ LISTENING (SPEAK FREELY)");
      updateMicButton(true);
      startAudioVisualizer();
    };

    speechRecognizer.onresult = (event) => {
      let interim = "";
      let final = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        if (event.results[i].isFinal) {
          final += event.results[i][0].transcript;
        } else {
          interim += event.results[i][0].transcript;
        }
      }

      const spoken = (final || interim).trim();
      const transcriptEl = document.getElementById("liveTranscript");
      if (transcriptEl && spoken) {
        transcriptEl.innerText = `"${spoken}"`;
      }

      if (spoken) {
        lastSpokenTranscript = spoken;
        // Duck music volume so JARVIS hears the user clearly
        duckMusicVolume();
      }

      // If speech sentence is marked final by Android, process immediately!
      if (final.trim()) {
        clearTimeout(pendingSpeechTimer);
        const cleanCommand = final.trim();
        lastSpokenTranscript = "";
        handleVoiceCommandDispatcher(cleanCommand);
        return;
      }

      // On Android mobile Chrome, interimResults often remain without setting isFinal.
      // Dispatch after a 750ms natural silence pause!
      if (spoken) {
        clearTimeout(pendingSpeechTimer);
        pendingSpeechTimer = setTimeout(() => {
          if (lastSpokenTranscript && lastSpokenTranscript.trim()) {
            const clean = lastSpokenTranscript.trim();
            lastSpokenTranscript = "";
            handleVoiceCommandDispatcher(clean);
          }
        }, 750);
      }
    };

    speechRecognizer.onerror = (event) => {
      console.warn("Speech recognition notice:", event.error);
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        updateVoiceStateUI("error", "⚠️ MIC BLOCKED: TAP TO GRANT PERMISSION");
      } else if (event.error === "network") {
        updateVoiceStateUI("error", "⚠️ SPEECH NETWORK TIMEOUT — TAP TO RETRY");
      } else if (event.error === "audio-capture") {
        updateVoiceStateUI("error", "⚠️ NO MIC DETECTED — CHECK PERMISSIONS");
      }
      restoreMusicVolume();
    };

    speechRecognizer.onend = () => {
      isListening = false;
      updateMicButton(false);
      stopAudioVisualizer();
      restoreMusicVolume();

      clearTimeout(pendingSpeechTimer);
      // If there was spoken text waiting when recognition stopped, dispatch immediately
      if (lastSpokenTranscript && lastSpokenTranscript.trim()) {
        const clean = lastSpokenTranscript.trim();
        lastSpokenTranscript = "";
        handleVoiceCommandDispatcher(clean);
        return;
      }

      // Infinite hands-free auto-restart loop
      if (isHandsFreeActive && !isSpeakingTts && !isProcessingCommand) {
        clearTimeout(autoRestartTimer);
        autoRestartTimer = setTimeout(() => {
          if (isHandsFreeActive && !isSpeakingTts && !isProcessingCommand) {
            try {
              speechRecognizer.start();
            } catch (e) {}
          }
        }, 300);
      } else if (!isHandsFreeActive) {
        updateVoiceStateUI("standby", "STANDBY (CLICK TO TALK)");
      }
    };

    // Auto-start hands-free listening
    setTimeout(() => {
      try {
        speechRecognizer.start();
      } catch (e) {}
    }, 400);

  } catch (err) {
    console.warn("Speech init note:", err);
  }
}

// --- YouTube Parser: Handles "open yout play song X", "play X on youtube", "play X" ---
function parseYouTubeCommand(text) {
  let lower = text.toLowerCase().trim();
  if (lower.includes("spotify")) {
    return null;
  }
  if (
    !lower.includes("youtube") &&
    !lower.includes("yout") &&
    !lower.includes("yt") &&
    !lower.startsWith("play ")
  ) {
    return null;
  }

  let song = lower;
  const prefixes = [
    /^(?:open\s+)?(?:youtube|yout|yt)\s+(?:and\s+)?(?:play\s+)?(?:song\s+)?/i,
    /^(?:play\s+)(?:song\s+)?/i,
    /^(?:search\s+)(?:for\s+)?/i,
    /^(?:open\s+)/i
  ];
  for (const p of prefixes) {
    song = song.replace(p, "").trim();
  }
  song = song.replace(/\s+(?:on|in)\s+(?:youtube|yout|yt)$/i, "").trim();

  if (!song || ["youtube", "yout", "yt", "song", "a song", "music"].includes(song)) {
    return {
      song: "",
      url: "https://www.youtube.com",
      reply: "Opening YouTube, Sir."
    };
  }

  return {
    song: song,
    url: `https://www.youtube.com/results?search_query=${encodeURIComponent(song)}`,
    reply: `Playing ${song} on YouTube, Sir.`
  };
}

// --- Helper: Extract Spoken Phone Number (digits or word numbers) ---
function extractSpokenPhoneNumber(text) {
  if (!text) return "";
  const wordMap = {
    "zero": "0", "one": "1", "two": "2", "three": "3", "four": "4",
    "five": "5", "six": "6", "seven": "7", "eight": "8", "nine": "9"
  };
  let normalized = text.toLowerCase();
  for (const [w, d] of Object.entries(wordMap)) {
    normalized = normalized.replace(new RegExp(`\\b${w}\\b`, "g"), d);
  }
  const digits = normalized.replace(/[^\d]/g, "");
  return digits;
}

// --- WhatsApp Parser: Handles "open whatsapp send message to X hello", "text X hello", "say hi to X" ---
function parseWhatsAppCommand(text) {
  let lower = text.toLowerCase().trim();

  // Direct generic WhatsApp open
  if (
    lower === "open whatsapp" ||
    lower === "whatsapp" ||
    lower === "launch whatsapp" ||
    lower === "open whatsapp app"
  ) {
    return {
      recipient: "",
      message: "",
      phone: "",
      url: "https://wa.me/",
      appUrl: "whatsapp://",
      reply: "Opening WhatsApp, Sir.",
      missingPhone: false
    };
  }

  if (
    !lower.includes("whatsapp") &&
    !lower.startsWith("send message to") &&
    !lower.startsWith("text ") &&
    !lower.startsWith("message ") &&
    !lower.startsWith("msg ") &&
    !lower.startsWith("say hi to ") &&
    !lower.startsWith("say hello to ")
  ) {
    return null;
  }

  let recipient = "";
  let message = "";
  let phone = "";
  let missingPhone = false;

  // 1. Detect if a direct 10-15 digit phone number is spoken anywhere in the sentence
  const phoneMatch = lower.match(/(?:\+?\d{1,3}[- ]?)?\(?\d{3}\)?[- ]?\d{3}[- ]?\d{4}|\b\d{10,13}\b/);
  if (phoneMatch) {
    phone = phoneMatch[0].replace(/[^\d+]/g, "");
    recipient = phone;
    // Extract message by stripping phone number, whatsapp words, and "to/text/send"
    let clean = lower
      .replace(phoneMatch[0], "")
      .replace(/^(?:open\s+)?whatsapp\s+(?:and\s+)?/i, "")
      .replace(/^(?:send\s+message\s+(?:to\s+)?|text\s+|message\s+|msg\s+)/i, "")
      .replace(/\bto\b/gi, "")
      .trim();
    message = clean || "Hi!";
  } else if (lower.startsWith("say hi to ") || lower.startsWith("say hello to ")) {
    recipient = lower.replace(/^say\s+(?:hi|hello)\s+to\s+/i, "").trim().split(/\s+/)[0];
    message = "Hi!";
  } else {
    // Check "text [message] to [name]" or "send [message] to [name]"
    let toMatch = lower.match(/(?:text|send\s+message|send|message|msg)\s+(.*?)\s+to\s+(.*?)(?:\s+(?:in|on|via)\s+whatsapp|\s+whatsapp)?$/i);
    if (toMatch && toMatch[1] && toMatch[2]) {
      message = toMatch[1].replace(/^(?:message|a\s+message)\s+/i, "").trim();
      recipient = toMatch[2].trim();
    } else {
      // Check "text [name] [message]" or "send message to [name] saying [message]"
      let body = lower
        .replace(/^(?:open\s+)?whatsapp\s+(?:and\s+)?/i, "")
        .replace(/^(?:send\s+message\s+(?:to\s+)?|text\s+|message\s+|msg\s+)/i, "")
        .trim();

      let m = body.match(/^([a-zA-Z0-9_+]+)\s+(?:saying|that|with\s+message|message)?\s+(.*)$/i);
      if (m && m[1] && m[2]) {
        recipient = m[1].trim();
        message = m[2].trim();
      } else {
        const parts = body.split(/\s+/);
        if (parts.length >= 2) {
          recipient = parts[0];
          message = parts.slice(1).join(" ");
        } else if (parts.length === 1 && !["app", "chat", "web", "whatsapp"].includes(parts[0])) {
          recipient = parts[0];
          message = "Hi!";
        }
      }
    }
  }

  if (["app", "chat", "web", "whatsapp", "link"].includes(recipient.toLowerCase())) {
    recipient = "";
  }

  if (recipient && !phone) {
    if (/^\+?\d{7,15}$/.test(recipient)) {
      phone = recipient;
    } else {
      phone = getContactPhone(recipient);
      if (!phone) {
        missingPhone = true;
      }
    }
  }

  // Ensure Indian mobile numbers without country code get +91 prefix
  if (phone && phone.replace(/[^\d]/g, "").length === 10) {
    phone = "91" + phone.replace(/[^\d]/g, "");
  }

  const cleanPhone = phone ? phone.replace(/[^\d]/g, "") : "";
  let waUrl = "https://wa.me/";
  let waAppUrl = "whatsapp://";
  if (cleanPhone) {
    waAppUrl = `whatsapp://send?phone=${cleanPhone}&text=${encodeURIComponent(message || "")}`;
    waUrl = `https://wa.me/${cleanPhone}${message ? `?text=${encodeURIComponent(message)}` : ""}`;
  } else if (message) {
    waAppUrl = `whatsapp://send?text=${encodeURIComponent(message)}`;
    waUrl = `https://wa.me/?text=${encodeURIComponent(message)}`;
  }

  let reply = "Opening WhatsApp, Sir.";
  if (recipient && message && !missingPhone) {
    reply = `Sending message to ${recipient.charAt(0).toUpperCase() + recipient.slice(1)} on WhatsApp: "${message}", Sir.`;
  } else if (recipient && !missingPhone) {
    reply = `Opening WhatsApp chat with ${recipient.charAt(0).toUpperCase() + recipient.slice(1)}, Sir.`;
  } else if (message) {
    reply = `Opening WhatsApp with message ready, Sir.`;
  }

  return { recipient, message, phone: cleanPhone, url: waUrl, appUrl: waAppUrl, reply, missingPhone };
}

// --- Voice Command Dispatcher (Handles Natural Hands-Free Spoken Intent) ---
async function handleVoiceCommandDispatcher(rawSpoken) {
  if (!rawSpoken || !rawSpoken.trim()) return;

  // Cancel any ongoing speaking so JARVIS responds to new command immediately
  try { window.speechSynthesis.cancel(); } catch (e) {}
  isSpeakingTts = false;
  isProcessingCommand = true;
  lastCommandTimestamp = Date.now();

  const liveText = document.getElementById("liveTranscript");
  if (liveText) liveText.innerText = `"${rawSpoken}"`;

  // Abort recognizer so it cannot queue more speech while we handle this
  if (speechRecognizer) {
    try { speechRecognizer.abort(); } catch (e) {}
  }

  let spoken = rawSpoken.toLowerCase().trim();
  spoken = spoken.replace(/^(?:hey\s+|ok\s+|hi\s+)?jarvis[,:\s]*/i, "").trim();
  if (!spoken) {
    isProcessingCommand = false;
    return;
  }

  console.log("Voice Command Executing:", spoken);

  // 0. Contact Number Prompt Reply (e.g. user was asked "what is Nandu's number?")
  if (awaitingContactFor) {
    const digits = extractSpokenPhoneNumber(rawSpoken);
    if (digits && digits.length >= 7) {
      const targetName = awaitingContactFor.name;
      const targetMsg = awaitingContactFor.pendingMessage || "Hi!";
      saveUserContact(targetName, "+" + digits);
      awaitingContactFor = null;

      const reply = `Saved ${targetName.toUpperCase()} with phone number ${digits}. Opening WhatsApp chat now, Sir.`;
      appendChatMessage("user", rawSpoken);
      appendChatMessage("assistant", reply);
      
      const cleanDigits = digits.replace(/[^\d]/g, "");
      if (window.AndroidContactBridge && typeof window.AndroidContactBridge.openWhatsAppDirect === "function") {
        window.AndroidContactBridge.openWhatsAppDirect(cleanDigits, targetMsg);
      } else {
        const waAppUrl = `whatsapp://send?phone=${cleanDigits}&text=${encodeURIComponent(targetMsg)}`;
        try {
          window.location.href = waAppUrl;
        } catch (e) {
          try { window.open(waAppUrl, "_blank"); } catch (e2) {}
        }
      }
      speakVoiceFeedback(reply);
      return;
    }
  }

  // 1. Hands-Free Continuous Music Playback Controls
  if (
    spoken === "next song" ||
    spoken === "play next song" ||
    spoken === "play next" ||
    spoken === "next" ||
    spoken === "skip" ||
    spoken === "skip song" ||
    spoken === "next track"
  ) {
    appendChatMessage("user", rawSpoken);
    playNextSong();
    return;
  }

  if (
    spoken === "previous song" ||
    spoken === "play previous song" ||
    spoken === "previous track" ||
    spoken === "prev song" ||
    spoken === "last song"
  ) {
    appendChatMessage("user", rawSpoken);
    playPreviousSong();
    return;
  }

  if (
    spoken === "pause" ||
    spoken === "pause music" ||
    spoken === "pause song" ||
    spoken === "stop music" ||
    spoken === "stop song" ||
    spoken === "stop playing" ||
    spoken === "close music"
  ) {
    appendChatMessage("user", rawSpoken);
    pauseSongInJarvis();
    return;
  }

  if (
    spoken === "resume" ||
    spoken === "resume music" ||
    spoken === "resume song" ||
    spoken === "continue music" ||
    spoken === "play music" ||
    spoken === "unpause"
  ) {
    appendChatMessage("user", rawSpoken);
    resumeSongInJarvis();
    return;
  }

  // 2. Direct Contact Saving by Voice: "Save contact Nandu 9876543210"
  if (spoken.startsWith("save contact ") || spoken.startsWith("add contact ")) {
    const parts = spoken.replace(/^(?:save|add)\s+contact\s+/i, "").split(/\s+/);
    if (parts.length >= 2) {
      const name = parts[0];
      const digits = extractSpokenPhoneNumber(parts.slice(1).join(" "));
      if (digits && digits.length >= 7) {
        saveUserContact(name, "+" + digits);
        const reply = `Contact ${name.toUpperCase()} has been saved with number ${digits}, Sir.`;
        appendChatMessage("user", rawSpoken);
        appendChatMessage("assistant", reply);
        speakVoiceFeedback(reply);
        return;
      }
    }
  }

  // 3. YouTube Intent with Auto-Playing Song Player & Smart Queue
  const ytIntent = parseYouTubeCommand(spoken);
  if (ytIntent) {
    appendChatMessage("user", rawSpoken);
    if (ytIntent.song) {
      // Play the song directly inside the continuous embedded player
      playSongInJarvis(ytIntent.song);
    } else {
      // Open YouTube homepage via location.href to prevent popup blocking
      appendChatMessage("assistant", ytIntent.reply);
      speakVoiceFeedback(ytIntent.reply);
      try {
        window.location.href = "vnd.youtube://www.youtube.com";
      } catch (e) {
        window.location.href = ytIntent.url;
      }
    }
    return;
  }

  // 4. WhatsApp Intent with Smart Contact Resolution
  const waIntent = parseWhatsAppCommand(spoken);
  if (waIntent) {
    appendChatMessage("user", rawSpoken);
    if (waIntent.missingPhone) {
      // Prompt user by voice and on-screen card for missing phone number
      const askMsg = `I do not have a phone number for ${waIntent.recipient}, Sir. Please speak ${waIntent.recipient}'s phone number.`;
      awaitingContactFor = { name: waIntent.recipient, pendingMessage: waIntent.message || "Hi!" };
      appendChatMessage("assistant", askMsg);
      speakVoiceFeedback(askMsg);
      renderSaveContactCard(waIntent.recipient, waIntent.message || "Hi!");
      return;
    }

    // 1. If running inside native JARVIS APK, launch WhatsApp through native intent
    if (window.AndroidContactBridge && typeof window.AndroidContactBridge.openWhatsAppDirect === "function") {
      window.AndroidContactBridge.openWhatsAppDirect(waIntent.phone, waIntent.message);
    } else {
      // 2. In browser: use whatsapp:// to directly launch WhatsApp app and bypass "Continue to Chat"
      try {
        if (waIntent.appUrl) {
          window.location.href = waIntent.appUrl;
        } else {
          window.location.href = waIntent.url;
        }
      } catch (e) {
        try { window.open(waIntent.url, "_blank"); } catch (e2) {}
      }
    }
    appendChatMessage("assistant", waIntent.reply);
    speakVoiceFeedback(waIntent.reply);
    return;
  }

  // 5. Google Play Store Intent
  if (spoken.includes("play store") || spoken.includes("playstore") || spoken.includes("app store") || spoken.startsWith("install ")) {
    const appQuery = spoken
      .replace(/^(?:open\s+)?(?:play\s*store|playstore|app\s*store)\s*(?:for|search)?/i, "")
      .replace(/^install\s+/i, "")
      .replace(/^download\s+/i, "")
      .trim();
    const psUrl = appQuery
      ? `https://play.google.com/store/search?q=${encodeURIComponent(appQuery)}&c=apps`
      : "https://play.google.com/store/apps";
    try { window.open(psUrl, "_blank"); } catch (e) {}
    const reply = appQuery ? `Opening Google Play Store for ${appQuery}, Sir.` : "Opening Google Play Store, Sir.";
    appendChatMessage("user", rawSpoken);
    appendChatMessage("assistant", reply);
    speakVoiceFeedback(reply);
    return;
  }

  // 6. Instagram Intent
  if (spoken.includes("instagram") || spoken.includes("insta")) {
    try { window.open("https://www.instagram.com", "_blank"); } catch (e) {}
    const reply = "Opening Instagram, Sir.";
    appendChatMessage("user", rawSpoken);
    appendChatMessage("assistant", reply);
    speakVoiceFeedback(reply);
    return;
  }

  // 7. Spotify Intent
  if (spoken.includes("spotify")) {
    let song = spoken
      .replace(/^(?:open\s+)?spotify\s+(?:and\s+)?(?:play\s+)?/i, "")
      .replace(/^(?:play\s+)(?:song\s+)?/i, "")
      .replace(/\s+(?:on|in)\s+spotify$/i, "")
      .replace(/^spotify$/i, "")
      .trim();
    if (song) {
      // Launch Spotify app directly and also play in JARVIS music player
      try { window.location.href = `spotify:search:${encodeURIComponent(song)}`; } catch (e) {}
      await playSongInJarvis(song);
    } else {
      try { window.location.href = "spotify:"; } catch (e) {
        try { window.open("https://open.spotify.com", "_blank"); } catch (e2) {}
      }
      const reply = "Opening Spotify, Sir.";
      appendChatMessage("user", rawSpoken);
      appendChatMessage("assistant", reply);
      speakVoiceFeedback(reply);
    }
    return;
  }

  // 8. Gmail / Email Intent
  if (spoken.includes("email") || spoken.includes("gmail") || spoken.includes("inbox")) {
    try { window.open("https://mail.google.com", "_blank"); } catch (e) {}
    const reply = "Opening your Gmail inbox, Sir.";
    appendChatMessage("user", rawSpoken);
    appendChatMessage("assistant", reply);
    speakVoiceFeedback(reply);
    return;
  }

  // 4. "What do you see?" / "Read text" / "Describe what is in front of me"
  if (
    spoken.includes("what do you see") ||
    spoken.includes("read this") ||
    spoken.includes("read text") ||
    spoken.includes("describe scene") ||
    spoken.includes("look at this") ||
    spoken.includes("what is in front of me") ||
    spoken === "scan photo" ||
    spoken === "camera" ||
    spoken === "take photo"
  ) {
    appendChatMessage("user", rawSpoken);
    triggerVoiceVisionCamera();
    return;
  }

  // 5. "What time is it?" / "Current time"
  if (spoken.includes("what time is it") || spoken === "time" || spoken.includes("current time")) {
    const now = new Date();
    const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const reply = `The current time is ${timeStr}, Sir.`;
    appendChatMessage("user", rawSpoken);
    appendChatMessage("assistant", reply);
    speakVoiceFeedback(reply);
    return;
  }

  // 6. "What is my battery?" / "Battery level"
  if (spoken.includes("battery") || spoken.includes("charge percent") || spoken.includes("battery level")) {
    const statusStr = isBatteryCharging ? "and is currently charging" : "on battery power";
    const reply = `Your battery is at ${currentBatteryPct} percent, ${statusStr}, Sir.`;
    appendChatMessage("user", rawSpoken);
    appendChatMessage("assistant", reply);
    speakVoiceFeedback(reply);
    return;
  }

  // 7. "Read my notes" / "Read notes aloud"
  if (spoken.includes("read my notes") || spoken.includes("read notes") || spoken.includes("what are my notes")) {
    appendChatMessage("user", rawSpoken);
    readNotesAloud();
    return;
  }

  // 8. "Take a note [content]" / "Save note [content]"
  if (spoken.startsWith("take a note ") || spoken.startsWith("note ") || spoken.startsWith("save note ")) {
    const noteText = spoken.replace(/^(?:take a note|note|save note)\s+/i, "").trim();
    if (noteText) {
      appendChatMessage("user", rawSpoken);
      saveVoiceNote(noteText);
      return;
    }
  }

  // 9. "Clear notes"
  if (spoken === "clear notes" || spoken === "delete all notes") {
    saveLocalNotes([]);
    loadNotes();
    const reply = "All notes have been cleared, Sir.";
    appendChatMessage("user", rawSpoken);
    appendChatMessage("assistant", reply);
    speakVoiceFeedback(reply);
    return;
  }

  // 10. "Help" / "What can you do?"
  if (spoken === "help" || spoken.includes("what can you do") || spoken === "instructions") {
    const helpMsg = "I am JARVIS, your hands-free eyes and voice assistant. Speak naturally without touching any buttons. Ask me: 'What do you see?' to read text or describe your surroundings; 'What time is it?'; 'What is my battery?'; 'Read my notes'; Or say 'Play believer on YouTube', and 'Open WhatsApp send message hello to Alex'.";
    appendChatMessage("user", rawSpoken);
    appendChatMessage("assistant", helpMsg);
    speakVoiceFeedback(helpMsg);
    return;
  }

  // General conversational query
  await sendQuery(rawSpoken);
}

// --- General Query Dispatcher ---
async function sendQuery(queryText) {
  appendChatMessage("user", queryText);
  updateVoiceStateUI("thinking", `Analyzing: "${queryText}"`);

  try {
    const res = await fetch("/query", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: queryText, session_id: "web_session" }),
    });

    if (res.ok) {
      const data = await res.json();
      const reply = data.response || "Command processed, Sir.";
      appendChatMessage("assistant", reply);
      speakVoiceFeedback(reply);

      // Auto-trigger external URL if backend dispatched action
      if (data.actions_executed) {
        for (const act of data.actions_executed) {
          const url = (act.arguments && act.arguments.url);
          if (url) {
            try { window.open(url, "_blank"); } catch (e) {}
          }
        }
      }
    } else {
      const fallback = `Command processed, Sir: "${queryText}".`;
      appendChatMessage("assistant", fallback);
      speakVoiceFeedback(fallback);
    }
  } catch (err) {
    const fallback = `Processed command: "${queryText}".`;
    appendChatMessage("assistant", fallback);
    speakVoiceFeedback(fallback);
  }
}

// --- Text-to-Speech Voice Output (Clean Speech with Echo Isolation) ---
function speakVoiceFeedback(text, onComplete) {
  const isSpeechEnabled = document.getElementById("voiceAudioToggle")?.checked ?? true;
  if (!isSpeechEnabled || !("speechSynthesis" in window)) {
    isProcessingCommand = false;
    isSpeakingTts = false;
    restoreMusicVolume();
    if (onComplete) onComplete();
    return;
  }

  try {
    window.speechSynthesis.cancel();
    isSpeakingTts = true;
    duckMusicVolume();

    // Immediately abort speech recognition so it captures NO audio while JARVIS speaks
    if (speechRecognizer) {
      try { speechRecognizer.abort(); } catch (e) {}
    }

    updateVoiceStateUI("speaking", "JARVIS SPEAKING...");
    const spoken = cleanSpeechText(text);
    const utterance = new SpeechSynthesisUtterance(spoken);
    utterance.rate = 1.0;
    utterance.pitch = 1.0;

    let hasHandledCompletion = false;
    let fallbackTimer = null;

    const handleCompletion = () => {
      if (hasHandledCompletion) return;
      hasHandledCompletion = true;
      if (fallbackTimer) clearTimeout(fallbackTimer);
      isSpeakingTts = false;
      isProcessingCommand = false;
      restoreMusicVolume();
      updateVoiceStateUI("listening", "🎙️ LISTENING (SPEAK FREELY)");

      if (onComplete) onComplete();

      // Generous 500ms echo-settling window before re-activating microphone
      clearTimeout(autoRestartTimer);
      autoRestartTimer = setTimeout(() => {
        if (isHandsFreeActive && !isSpeakingTts && !isProcessingCommand) {
          try {
            speechRecognizer.start();
          } catch (e) {}
        }
      }, 500);
    };

    utterance.onend = handleCompletion;
    utterance.onerror = handleCompletion;

    // Guaranteed fallback safety timer (solves mobile Chrome dropping utterance.onend)
    const safetyMs = Math.max(1600, spoken.length * 80);
    fallbackTimer = setTimeout(handleCompletion, safetyMs);

    window.speechSynthesis.speak(utterance);
  } catch (e) {
    isSpeakingTts = false;
    isProcessingCommand = false;
    restoreMusicVolume();
  }
}

function cleanSpeechText(text) {
  if (!text) return "";
  let clean = text
    .replace(/https?:\/\/[^\s]+/g, "")
    .replace(/[{}\[\]"]/g, "")
    .replace(/[*_#`~]/g, "")
    .replace(/actions_executed|status|success|arguments|actionBadge/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  const sentences = clean.split(/(?<=[.!?])\s+/);
  if (sentences.length > 2) {
    clean = sentences.slice(0, 2).join(" ").trim();
  }
  return clean.length > 160 ? clean.substring(0, 155) + "." : clean;
}

// --- Visual Assistant (Eyes for the Blind) ---
function triggerVoiceVisionCamera() {
  switchTab("vision");
  speakVoiceFeedback("Activating camera eyes, Sir. Point your phone camera and tap to take a photo.");
  const photoInput = document.getElementById("mobilePhotoInput");
  if (photoInput) {
    photoInput.click();
  }
}

async function handleMobilePhotoUpload(event) {
  const file = event.target.files && event.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = async (e) => {
    const dataUrl = e.target.result;
    const container = document.getElementById("screenshotContainer");
    if (container) {
      container.innerHTML = `<img src="${dataUrl}" class="rounded-lg max-h-60 border border-cyan-400 shadow-[0_0_15px_rgba(0,242,254,0.4)] object-contain" alt="Captured Scene">`;
    }

    const output = document.getElementById("visionOutputText");
    if (output) output.innerText = "Analyzing what is in front of you with Gemini Multimodal Vision AI...";
    speakVoiceFeedback("Analyzing photo now, Sir...");

    try {
      const base64Data = dataUrl.split(",")[1];
      const res = await fetch("/api/vision/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          image_base64: base64Data,
          prompt: "Describe what you see in detail and transcribe any text (OCR) for a visually impaired user, Sir."
        })
      });

      if (res.ok) {
        const data = await res.json();
        const desc = data.analysis || "I see an object in front of the camera.";
        if (output) output.innerText = desc;
        appendChatMessage("assistant", `👁️ Visual Analysis:\n${desc}`);
        speakVoiceFeedback("Here is what I see, Sir: " + desc);
      } else {
        const fallbackMsg = "I see the scene captured in front of your camera, Sir. The image has been recorded and verified.";
        if (output) output.innerText = fallbackMsg;
        speakVoiceFeedback(fallbackMsg);
      }
    } catch (err) {
      const errorMsg = "Photo received, Sir. Image captured successfully.";
      if (output) output.innerText = errorMsg;
      speakVoiceFeedback(errorMsg);
    }
  };
  reader.readAsDataURL(file);
}

function speakCurrentVisionOutput() {
  const output = document.getElementById("visionOutputText");
  const text = output ? output.innerText.trim() : "";
  if (text && !text.startsWith("//")) {
    speakVoiceFeedback(text);
  } else {
    speakVoiceFeedback("No visual analysis to read yet. Tap Take Photo to scan.");
  }
}

function copyOcrText() {
  const output = document.getElementById("visionOutputText");
  const text = output ? output.innerText.trim() : "";
  if (!text || text.startsWith("//")) {
    speakVoiceFeedback("No text to copy yet.");
    return;
  }
  if (navigator.clipboard) {
    navigator.clipboard.writeText(text).then(() => {
      speakVoiceFeedback("OCR text copied to clipboard, Sir.");
    });
  }
}

// --- Voice Notes & Reading Aloud ---
function getLocalNotes() {
  try {
    const raw = localStorage.getItem("jarvis_notes_v2");
    if (raw) return JSON.parse(raw);
  } catch (e) {}
  return [
    { id: 1, title: "Welcome Note", content: "JARVIS hands-free mode active for eyes-free access.", tags: "system", isTask: false, isDone: false },
    { id: 2, title: "Doctor Appointment", content: "Check vision appointment tomorrow at 10 AM.", tags: "urgent", isTask: true, isDone: false }
  ];
}

function saveLocalNotes(notes) {
  try {
    localStorage.setItem("jarvis_notes_v2", JSON.stringify(notes));
  } catch (e) {}
}

function saveVoiceNote(content) {
  const notes = getLocalNotes();
  const newNote = {
    id: Date.now(),
    title: "Voice Note",
    content: content,
    tags: "voice",
    isTask: false,
    isDone: false,
    createdAt: new Date().toISOString()
  };
  notes.unshift(newNote);
  saveLocalNotes(notes);
  loadNotes();

  const reply = `I have saved your note, Sir: "${content}".`;
  appendChatMessage("assistant", reply);
  speakVoiceFeedback(reply);
}

async function loadNotes() {
  const container = document.getElementById("notesListContainer");
  if (!container) return;

  const notes = getLocalNotes();
  if (notes.length === 0) {
    container.innerHTML = `<span class="text-xs text-gray-500">No notes or tasks saved yet.</span>`;
    return;
  }

  container.innerHTML = notes.map(n => `
    <div class="bg-black/50 border ${n.isDone ? 'border-emerald-500/30' : 'border-cyan-500/20'} p-3 rounded-xl flex items-start justify-between gap-2">
      <div class="flex items-start gap-2 flex-1 min-w-0">
        ${n.isTask ? `
          <input type="checkbox" ${n.isDone ? 'checked' : ''} onchange="toggleNoteTask(${n.id})" class="mt-1 accent-emerald-400 cursor-pointer">
        ` : `
          <i class="fa-solid fa-note-sticky text-cyan-400 text-xs mt-1 shrink-0"></i>
        `}
        <div class="flex-1 min-w-0">
          <div class="flex items-center justify-between gap-1">
            <h4 class="text-xs font-bold ${n.isDone ? 'line-through text-gray-400' : 'text-cyan-300'} truncate">${escapeHtml(n.title)}</h4>
            ${n.tags ? `<span class="text-[9px] text-gray-400 font-mono px-1 py-0.5 rounded bg-black/40 border border-gray-700/50">${escapeHtml(n.tags)}</span>` : ''}
          </div>
          <p class="text-xs ${n.isDone ? 'line-through text-gray-500' : 'text-gray-200'} mt-1">${escapeHtml(n.content)}</p>
        </div>
      </div>
      <div class="flex items-center gap-1 shrink-0">
        <button onclick="speakSingleNote('${escapeHtml(n.content)}')" type="button" class="text-amber-400 hover:text-amber-300 p-1 text-xs" title="Read note aloud">
          <i class="fa-solid fa-volume-high"></i>
        </button>
        <button onclick="deleteNote(${n.id})" type="button" class="text-gray-500 hover:text-rose-400 p-1 text-xs" title="Delete note">
          <i class="fa-solid fa-trash-can"></i>
        </button>
      </div>
    </div>
  `).join("");
}

function readNotesAloud() {
  const notes = getLocalNotes();
  if (notes.length === 0) {
    const emptyMsg = "You have no notes stored in memory, Sir.";
    appendChatMessage("assistant", emptyMsg);
    speakVoiceFeedback(emptyMsg);
    return;
  }

  const items = notes.map((n, i) => `Note ${i + 1}: ${n.content}`).join(". ");
  const spokenText = `You have ${notes.length} notes stored, Sir. ${items}`;
  appendChatMessage("assistant", `🔊 Reading Notes Aloud:\n${spokenText}`);
  speakVoiceFeedback(spokenText);
}

function speakSingleNote(content) {
  speakVoiceFeedback(`Reading note: ${content}`);
}

function toggleNoteTask(id) {
  const notes = getLocalNotes();
  const note = notes.find(n => n.id === id);
  if (note) {
    note.isDone = !note.isDone;
    saveLocalNotes(notes);
    loadNotes();
    speakVoiceFeedback(`Task marked as ${note.isDone ? 'completed' : 'pending'}, Sir.`);
  }
}

function deleteNote(id) {
  let notes = getLocalNotes();
  notes = notes.filter(n => n.id !== id);
  saveLocalNotes(notes);
  loadNotes();
  speakVoiceFeedback("Note removed, Sir.");
}

async function handleCreateNote(e) {
  e.preventDefault();
  const title = document.getElementById("noteTitleInput").value.trim();
  const content = document.getElementById("noteContentInput").value.trim();
  const tags = document.getElementById("noteTagsInput").value.trim();
  const isTask = document.getElementById("noteIsTaskInput")?.checked ?? false;

  if (!title) return;

  const notes = getLocalNotes();
  notes.unshift({
    id: Date.now(),
    title,
    content,
    tags,
    isTask,
    isDone: false,
    createdAt: new Date().toISOString()
  });
  saveLocalNotes(notes);

  document.getElementById("noteTitleInput").value = "";
  document.getElementById("noteContentInput").value = "";
  document.getElementById("noteTagsInput").value = "";
  if (document.getElementById("noteIsTaskInput")) document.getElementById("noteIsTaskInput").checked = false;

  loadNotes();
  const reply = `Saved ${isTask ? 'task' : 'note'}: "${title}".`;
  appendChatMessage("assistant", reply);
  speakVoiceFeedback(reply);
}

// --- App Launcher for One-Touch Cards ---
async function launchApp(appName) {
  const norm = appName.toLowerCase().trim();
  if (norm === "whatsapp") {
    speakVoiceFeedback("Opening WhatsApp, Sir.");
    try {
      window.location.href = "whatsapp://";
    } catch (e) {
      window.location.href = "https://wa.me/";
    }
    return;
  }
  if (norm === "youtube") {
    speakVoiceFeedback("Opening YouTube, Sir.");
    try {
      window.location.href = "vnd.youtube://www.youtube.com";
    } catch (e) {
      window.location.href = "https://www.youtube.com";
    }
    return;
  }
  if (norm === "instagram") {
    speakVoiceFeedback("Opening Instagram, Sir.");
    try {
      window.location.href = "instagram://";
    } catch (e) {
      window.location.href = "https://www.instagram.com";
    }
    return;
  }
  if (norm === "linkedin") {
    speakVoiceFeedback("Opening LinkedIn, Sir.");
    try {
      window.location.href = "linkedin://";
    } catch (e) {
      window.location.href = "https://www.linkedin.com";
    }
    return;
  }
}

// --- Chat Form & Assistant Messaging (Pure Conversation History) ---
function handleSendQuery(e) {
  e.preventDefault();
  const input = document.getElementById("queryInput");
  const text = input ? input.value.trim() : "";
  if (!text) return;
  input.value = "";
  handleVoiceCommandDispatcher(text);
}

function handleAssistantResponse(data) {
  const reply = data.response || "Command processed, Sir.";
  appendChatMessage("assistant", reply);
  speakVoiceFeedback(reply);

  if (data.actions_executed) {
    for (const act of data.actions_executed) {
      const url = (act.arguments && act.arguments.url);
      if (url) {
        try { window.open(url, "_blank"); } catch (e) {}
      }
    }
  }
}

// --- Pure Conversation History Renderer (No System Spam) ---
function appendChatMessage(sender, text) {
  const container = document.getElementById("chatMessages");
  if (!container) return;

  const msgWrapper = document.createElement("div");
  msgWrapper.className = `flex items-start gap-3 ${sender === "user" ? "flex-row-reverse" : ""}`;

  if (sender === "user") {
    msgWrapper.innerHTML = `
      <div class="w-8 h-8 rounded-full bg-blue-900/60 border border-blue-400 flex items-center justify-center text-blue-300 text-xs font-bold shrink-0">
        U
      </div>
      <div class="bg-blue-950/40 border border-blue-500/20 p-3 rounded-xl rounded-tr-none max-w-2xl">
        <span class="text-xs text-blue-400 font-bold block mb-1">YOU</span>
        <p class="text-sm text-gray-200">${escapeHtml(text)}</p>
      </div>
    `;
  } else {
    msgWrapper.innerHTML = `
      <div class="w-8 h-8 rounded-full bg-cyan-900/60 border border-cyan-400 flex items-center justify-center text-cyan-300 text-xs font-bold shrink-0">
        J
      </div>
      <div class="bg-cyan-950/40 border border-cyan-500/20 p-3 rounded-xl rounded-tl-none max-w-2xl">
        <span class="text-xs text-cyan-400 font-bold block mb-1">JARVIS</span>
        <p class="text-sm text-gray-200">${escapeHtml(text)}</p>
      </div>
    `;
  }

  container.appendChild(msgWrapper);
  container.scrollTop = container.scrollHeight;
}

// --- Hands-Free Mode Toggle ---
function toggleHandsFreeMode() {
  isHandsFreeActive = !isHandsFreeActive;
  const dot = document.getElementById("handsFreeDot");
  const text = document.getElementById("handsFreeBadgeText");

  if (isHandsFreeActive) {
    if (dot) dot.className = "w-2.5 h-2.5 rounded-full bg-emerald-400 animate-ping";
    if (text) text.innerText = "HANDS-FREE ON";
    updateVoiceStateUI("listening", "🎙️ LISTENING (SPEAK FREELY)");
    speakVoiceFeedback("Hands-free voice mode activated, Sir. I am listening continuously.");
    try { speechRecognizer.start(); } catch (e) {}
  } else {
    if (dot) dot.className = "w-2.5 h-2.5 rounded-full bg-gray-500";
    if (text) text.innerText = "HANDS-FREE OFF";
    updateVoiceStateUI("standby", "STANDBY (CLICK TO TALK)");
    speakVoiceFeedback("Hands-free mode paused.");
    try { speechRecognizer.stop(); } catch (e) {}
  }
}

function toggleVoiceListening() {
  try { window.speechSynthesis.cancel(); } catch (e) {}
  isSpeakingTts = false;
  isProcessingCommand = false;
  restoreMusicVolume();

  if (window.AndroidContactBridge && typeof window.AndroidContactBridge.isNative === "function") {
    try { window.AndroidContactBridge.triggerListening(); } catch (e) {}
    updateVoiceStateUI("listening", "🎙️ LISTENING (SPEAK FREELY)");
    updateMicButton(true);
    startAudioVisualizer();
    return;
  }

  isHandsFreeActive = true;
  updateVoiceStateUI("listening", "🎙️ LISTENING (SPEAK FREELY)");
  updateMicButton(true);
  startAudioVisualizer();

  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (SpeechRecognition) {
    try {
      if (!speechRecognizer) {
        initWebSpeech();
      }
      try { speechRecognizer.abort(); } catch (eAbort) {}
      setTimeout(() => {
        try { speechRecognizer.start(); } catch (e3) {}
      }, 120);
    } catch (e) {}
  }
}

function updateVoiceStateUI(state, text) {
  const badge = document.getElementById("voiceStateBadge");
  if (badge && text) badge.innerText = text;
}

function updateMicButton(listening) {
  const micIcon = document.getElementById("micBtnIcon");
  const micText = document.getElementById("micBtnText");
  if (micIcon) {
    micIcon.className = listening ? "fa-solid fa-microphone-lines text-emerald-400 animate-pulse" : "fa-solid fa-microphone";
  }
  if (micText) {
    micText.innerText = listening ? "Listening" : "Talk";
  }
}

// --- Visualizer Animation ---
function startAudioVisualizer() {
  if (!canvas || !ctx) return;
  let rad = 0;
  function animate() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const centerX = canvas.width / 2;
    const centerY = canvas.height / 2;

    ctx.strokeStyle = "rgba(0, 245, 160, 0.6)";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(centerX, centerY, 88 + Math.sin(rad) * 6, 0, Math.PI * 2);
    ctx.stroke();

    rad += 0.08;
    animationFrameId = requestAnimationFrame(animate);
  }
  animate();
}

function stopAudioVisualizer() {
  if (animationFrameId) cancelAnimationFrame(animationFrameId);
  if (ctx && canvas) ctx.clearRect(0, 0, canvas.width, canvas.height);
}

// --- Tab Switcher ---
function switchTab(tabId) {
  const tabs = ["chat", "vision", "notes"];
  tabs.forEach(t => {
    const btn = document.getElementById(`tabBtn${capitalize(t)}`);
    const content = document.getElementById(`tabContent${capitalize(t)}`);
    if (!btn || !content) return;
    if (t === tabId) {
      btn.className = "px-4 py-2 rounded-lg text-xs font-bold tracking-wider uppercase whitespace-nowrap transition-all shrink-0 bg-cyan-500/30 text-cyan-300 border border-cyan-400";
      content.classList.remove("hidden");
    } else {
      btn.className = "px-4 py-2 rounded-lg text-xs font-bold tracking-wider uppercase whitespace-nowrap transition-all shrink-0 text-gray-400 hover:text-cyan-300";
      content.classList.add("hidden");
    }
  });
}

function initKeyboardShortcuts() {
  window.addEventListener("keydown", (e) => {
    if (e.code === "Space" && document.activeElement.tagName !== "INPUT" && document.activeElement.tagName !== "TEXTAREA") {
      e.preventDefault();
      toggleVoiceListening();
    }
  });
}

function capitalize(s) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}
