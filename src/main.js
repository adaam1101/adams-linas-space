// Main application — Adam & Lina's Space
import './style.css';
import { initLivingCanvas, bindTiltCards } from './motion.js';
import {
  USERS,
  MOOD_PRESETS,
  login,
  logout,
  onAuthChange,
  getCurrentUser,
  getPartnerName,
  getPartnerMeta,
  getMyPresenceState,
  getEstimatedServerNow,
  startPresenceEngine,
  stopPresenceEngine,
  updateMyMood,
  updateMyActivity,
  setManualAway,
  markChatRead
} from './auth.js';
import {
  initChat,
  sendMessage,
  sendVoiceMessage,
  sendImageMessage,
  deleteMessage,
  setTyping,
  destroyChat,
  compressImageToDataUrl,
  getMessageTimestampMs,
  formatTime,
  formatDateDivider,
  toggleReaction
} from './chat.js';
import {
  loadYouTubeAPI,
  extractYouTubeId,
  getYouTubeThumb,
  initYouTubePlayer,
  loadYouTubeVideo,
  getYTPlayer,
  isYTReady,
  getLatestVideoState,
  suppressLocalSync,
  isSyncSuppressed,
  syncVideoState,
  watchVideoState,
  watchQueue,
  addToWatchQueue,
  removeFromWatchQueue,
  uploadVideoFile,
  updateNetflixTitle,
  toggleNetflixReady,
  startNetflixCountdown,
  sendNetflixPauseSignal,
  watchNetflixCountdown,
  setCurrentSource,
  destroyPlayer
} from './player.js';
import { createEmojiPicker } from './emoji.js';
import { startScreenSharing, listenForIncomingShare, stopScreenSharing } from './screenShare.js';
import {
  canHostMusicAudioStream,
  isHostingMusicStream,
  startHostingMusicStream,
  stopHostingMusicStream,
  listenForIncomingMusicStream
} from './musicStream.js';
import { db } from './firebase.js';
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import {
  initCanvasDrawing,
  drawStrokes,
  syncIncomingStrokes,
  pushStrokeToDb,
  undoLastStrokeInDb,
  clearStrokesInDb,
  downloadCanvasAsPng
} from './doodle.js';
import {
  MAX_WRONG_GUESSES,
  initDoodleGame,
  switchDoodleMode,
  startNewGameRound,
  skipCurrentWord,
  revealHint,
  submitDrawing,
  submitGuess,
  buildWordHintPattern,
  resetWholeGame
} from './doodleGame.js';
import {
  watchWatchlist,
  addWatchlistItem,
  toggleWatchlistWatched,
  toggleWatchlistLove,
  removeWatchlistItem
} from './watchlist.js';
import {
  AMBIENT_CHANNELS,
  AMBIENT_PRESETS,
  setAmbientLevel,
  applyAmbientPreset,
  getAmbientLevels,
  isAnyAmbientActive,
  toggleAmbientMasterMute,
  isAmbientMasterMuted,
  stopAllAmbient
} from './ambience.js';
import {
  parseSpotifyInput,
  getSpotifyEmbedUrl,
  getSpotifyRedirectUri,
  formatTrackDuration,
  fetchSpotifyMeta,
  watchSpotifyRoom,
  playSpotifyInRoom,
  publishSharedRoomLibrary,
  sendRoomRemoteCommand,
  searchPublicMusicCatalog,
  addToSpotifyQueue,
  removeFromSpotifyQueue,
  saveSpotifyClientId,
  getSavedSpotifyClientId,
  startSpotifyPKCELogin,
  handleSpotifyRedirectIfPresent,
  isSpotifyLinked,
  hasSpotifyLibraryScopes,
  hasSpotifyPlaybackScopes,
  clearSpotifySessionCache,
  searchSpotifyCatalog,
  fetchMyLikedTracks,
  fetchMyPlaylists,
  fetchPlaylistItems,
  initSpotifyWebPlayer,
  destroySpotifyWebPlayer,
  onSpotifyPlayerStateChange,
  getSpotifyWebPlayerInfo,
  setActiveSpotifyDevice,
  fetchSpotifyDevices,
  fetchSpotifyPlaybackState,
  transferSpotifyPlayback,
  startFullSpotifyPlayback,
  toggleSpotifyPlayPause,
  skipSpotifyNext,
  skipSpotifyPrevious,
  seekSpotifyPosition,
  setSpotifyVolume,
  setSpotifyShuffle,
  setSpotifyRepeat,
  disconnectSpotifyAccount,
  startSpotifyNowPlayingSync,
  stopSpotifyNowPlayingSync
} from './spotify.js';
import {
  isSoundMuted,
  toggleSoundMute,
  playSoftTap,
  playMessageChime,
  playPartnerOnlineChime,
  playHeartChime,
  playCountdownTick,
  playCelebrationChime,
  playNudgeChime
} from './sound.js';
import {
  THEMES,
  getSavedTheme,
  applyTheme,
  showToast,
  showConfirm,
  openImageLightbox,
  formatRelativeTime,
  escapeText
} from './ui.js';

// ─── Global State ───
let roomActive = false;
let roomListenersWired = false;
let roomCleanups = [];
let activeRoomPage = 'home'; // 'home' (Our Space) | 'cinema' (Watch + Live Chat)

let chatMessages = [];
let activeReplyTo = null;
let activeAudio = null;
let activeAudioId = null;
let lastRenderedMsgCount = 0;
let unreadCount = 0;
let partnerLastReadAt = 0;
let partnerWasOnline = null;
let selfIsOnline = true;
let partnerIsOnline = false;

let activeWatchSubMode = 'youtube';
let currentYouTubeId = null;
let currentQueueItems = [];
let queueDrawerOpen = false;
let currentNetflixData = {};
let lastCountdownStart = 0;
let lastPauseSignalAt = 0;
let activeCountdownInterval = null;

let isSharingScreen = false;
let currentWatchlistItems = [];
let watchlistFilter = 'all';
let isSpinningWatchlist = false;

let currentSpotifyRoom = { current: null, queue: [], clientId: '' };
let lastRenderedSpotifyEmbedKey = '';
let selfSpotifyNowPlaying = null;
let partnerSpotifyNowPlaying = null;

function showScreen(screenId) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById(screenId)?.classList.add('active');
  document.body.classList.toggle('in-room', screenId === 'room-screen');
  document.body.classList.toggle('on-login', screenId === 'login-screen');
}

function hideSplash() {
  document.getElementById('auth-splash')?.classList.add('fade-out');
}

function replayPanelAnimation(el) {
  if (!el) return;
  el.classList.remove('panel-enter');
  void el.offsetWidth;
  el.classList.add('panel-enter');
}

// ─── Login UI ───
function initLogin() {
  const modal = document.getElementById('password-modal');
  const modalImg = document.getElementById('modal-avatar-img');
  const modalRing = document.getElementById('modal-avatar-ring');
  const modalTitle = document.getElementById('modal-title');
  const passwordInput = document.getElementById('password-input');
  const togglePwBtn = document.getElementById('btn-toggle-pw');
  const passwordForm = document.getElementById('password-form');
  const loginError = document.getElementById('login-error');
  const modalClose = document.getElementById('modal-close');
  let selectedUser = null;

  bindTiltCards('.profile-card');

  function openModal(userKey) {
    selectedUser = userKey;
    const isAdam = userKey === 'adam';
    modalImg.src = USERS[userKey].avatarUrl;
    modalImg.className = `avatar-photo ${isAdam ? 'photo-adam' : 'photo-lina'}`;
    modalRing.className = `modal-avatar-ring ${isAdam ? '' : 'lina'}`;
    modalTitle.textContent = isAdam ? 'Welcome back, Adam' : 'Welcome back, Lina';
    passwordInput.className = isAdam ? '' : 'lina-focus';
    passwordInput.type = 'password';
    loginError.textContent = '';
    passwordInput.value = '';
    modal.classList.add('show');
    setTimeout(() => passwordInput.focus(), 80);
  }

  document.getElementById('login-adam').addEventListener('click', () => openModal('adam'));
  document.getElementById('login-lina').addEventListener('click', () => openModal('lina'));

  modalClose.addEventListener('click', () => { modal.classList.remove('show'); selectedUser = null; });
  modal.addEventListener('click', (e) => {
    if (e.target === modal) { modal.classList.remove('show'); selectedUser = null; }
  });

  togglePwBtn.addEventListener('click', () => {
    passwordInput.type = passwordInput.type === 'password' ? 'text' : 'password';
    passwordInput.focus();
  });

  passwordForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!selectedUser) return;
    const btn = document.getElementById('btn-enter');
    btn.textContent = 'Entering…';
    btn.disabled = true;
    loginError.textContent = '';

    try {
      await login(selectedUser, passwordInput.value);
      modal.classList.remove('show');
    } catch (err) {
      loginError.textContent = err.message;
    } finally {
      btn.textContent = 'Enter Space';
      btn.disabled = false;
    }
  });
}

// ─── Enter & Leave Room ───
function enterRoom() {
  const user = getCurrentUser();
  if (!user || roomActive) return;
  roomActive = true;

  document.body.classList.remove('user-adam', 'user-lina', 'both-online');
  document.body.classList.add(`user-${user.key}`);
  showScreen('room-screen');

  if (!roomListenersWired) {
    wireStaticRoomControls();
    roomListenersWired = true;
  }

  // Reset per-session UI state & open on Page 1 ("Our Space" intro + pics + chat)
  switchRoomPage('home');
  partnerWasOnline = null;
  lastRenderedMsgCount = 0;
  unreadCount = 0;
  updateUnreadBadges();
  updateSelfHeaderIdentity();

  startPresenceEngine(handleSelfPresenceUpdate, handlePartnerPresenceUpdate);
  startChatSubscription();
  startVideoAndQueueSubscriptions();
  startSpotifySubscription();
  startScreenShareSubscription();
  startDoodleSubscription();
  startWatchlistSubscription();
  startInteractionsSubscription();

  loadYouTubeAPI();
  markChatRead();
}

async function leaveRoom(doSignOut = true) {
  roomActive = false;
  stopPresenceEngine();
  stopSpotifyNowPlayingSync();
  stopAllAmbient();
  destroyChat();
  destroyPlayer();

  if (isSharingScreen) {
    await stopScreenSharing();
    isSharingScreen = false;
  }
  if (activeCountdownInterval) {
    clearInterval(activeCountdownInterval);
    activeCountdownInterval = null;
  }
  if (activeAudio) {
    activeAudio.pause();
    activeAudio = null;
    activeAudioId = null;
  }

  roomCleanups.forEach(fn => { try { fn(); } catch { /* ignore */ } });
  roomCleanups = [];

  document.body.classList.remove('user-adam', 'user-lina', 'both-online');
  if (doSignOut) await logout();
  showScreen('login-screen');
}

// ─── Header Identity & Live Presence ───
function updateSelfHeaderIdentity() {
  const user = getCurrentUser();
  const partner = getPartnerMeta();
  if (!user || !partner) return;

  const selfImg = document.getElementById('self-avatar-img');
  const partnerImg = document.getElementById('partner-avatar-img');
  selfImg.src = user.avatarUrl;
  selfImg.className = `presence-photo ${user.key === 'adam' ? 'photo-adam' : 'photo-lina'}`;
  partnerImg.src = partner.avatarUrl;
  partnerImg.className = `presence-photo ${user.key === 'adam' ? 'photo-lina' : 'photo-adam'}`;

  document.getElementById('self-presence-name').textContent = user.name;
  document.getElementById('partner-name').textContent = partner.displayName;

  const mood = getMyPresenceState().mood;
  if (mood?.label) {
    document.getElementById('self-mood-display').textContent = mood.label;
  }
  renderMoodPresets();
}

function renderMoodPresets() {
  const grid = document.getElementById('mood-presets-grid');
  if (!grid) return;
  const activeMood = getMyPresenceState().mood;
  grid.innerHTML = '';
  MOOD_PRESETS.forEach(preset => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `mood-preset-btn ${activeMood?.label === preset.label ? 'active' : ''}`;
    btn.innerHTML = `<span class="mood-dot" style="background:${preset.dot}"></span><span>${escapeText(preset.label)}</span>`;
    btn.addEventListener('click', async () => {
      const user = getCurrentUser();
      if (user) localStorage.setItem(`mood_${user.key}`, JSON.stringify(preset));
      await updateMyMood(preset);
      document.getElementById('self-mood-display').textContent = preset.label;
      renderMoodPresets();
      document.getElementById('status-popover').classList.add('hidden');
      showToast({ title: 'Status updated', message: preset.label, variant: 'success', duration: 2000 });
    });
    grid.appendChild(btn);
  });
}

function handleSelfPresenceUpdate(info) {
  const pill = document.getElementById('self-presence-pill');
  const dot = document.getElementById('self-status-dot');
  const tag = document.getElementById('self-live-tag');
  const toggleBtn = document.getElementById('btn-toggle-away');
  const toggleText = document.getElementById('away-toggle-text');
  const moodEl = document.getElementById('self-mood-display');
  const descEl = document.getElementById('popover-live-desc');

  const isAway = info.state === 'away';
  selfIsOnline = !isAway;

  pill.classList.toggle('is-online', !isAway);
  pill.classList.toggle('is-away', isAway);
  dot.className = `presence-dot ${isAway ? 'away' : 'online'}`;
  tag.textContent = isAway ? 'AWAY' : 'ONLINE';
  tag.classList.toggle('away', isAway);
  toggleBtn.classList.toggle('away', isAway);
  toggleText.textContent = isAway ? 'Away' : 'Online';
  descEl.textContent = isAway ? 'Showing as Away' : 'Online live right now';

  selfSpotifyNowPlaying = info.spotifyNowPlaying || null;
  if (selfSpotifyNowPlaying?.title) {
    moodEl.textContent = `Listening · ${selfSpotifyNowPlaying.title}`;
  } else if (info.mood?.label) {
    moodEl.textContent = info.mood.label;
  }
  updateHomeNowPlayingBanner();
  syncTogetherState();
}

function handlePartnerPresenceUpdate(info) {
  const partnerName = getPartnerName() || 'Partner';
  const pill = document.getElementById('partner-presence-pill');
  const dot = document.getElementById('partner-status-dot');
  const activityEl = document.getElementById('partner-activity-text');
  const moodChip = document.getElementById('partner-mood-chip');
  const miniStatus = document.getElementById('chat-partner-mini');

  partnerLastReadAt = info.lastReadAt || 0;
  partnerIsOnline = info.isOnline;
  partnerSpotifyNowPlaying = info.spotifyNowPlaying || null;

  pill.classList.toggle('is-online', info.state === 'online');
  pill.classList.toggle('is-away', info.state === 'away');
  pill.classList.toggle('is-offline', info.state === 'offline');
  dot.className = `presence-dot ${info.state}`;

  const serverNow = getEstimatedServerNow();

  if (info.state === 'online') {
    if (partnerSpotifyNowPlaying?.title) {
      activityEl.textContent = `Listening · ${partnerSpotifyNowPlaying.title}`;
    } else {
      activityEl.textContent = `Online · ${info.activity || 'In the space'}`;
    }
    if (miniStatus) miniStatus.textContent = `${partnerName} is online`;
  } else if (info.state === 'away') {
    activityEl.textContent = 'Away · In another tab';
    if (miniStatus) miniStatus.textContent = `${partnerName} is away`;
  } else {
    const seenLabel = info.lastSeenMs ? `Last seen ${formatRelativeTime(info.lastSeenMs, serverNow)}` : 'Offline';
    activityEl.textContent = seenLabel;
    if (miniStatus) miniStatus.textContent = seenLabel;
  }

  updateHomeNowPlayingBanner();

  if (info.isOnline && info.mood?.label) {
    moodChip.textContent = info.mood.label;
    moodChip.classList.remove('hidden');
  } else {
    moodChip.classList.add('hidden');
  }

  if (partnerWasOnline === false && info.isOnline) {
    playPartnerOnlineChime();
    showToast({
      title: `${partnerName} is online`,
      message: info.mood?.label || 'Just entered the space',
      variant: 'online',
      duration: 5000,
      actionLabel: 'Nudge',
      onAction: () => sendInteraction('wave', '❤️')
    });
  }
  partnerWasOnline = info.isOnline;

  syncTogetherState();
  if (chatMessages.length > 0) updateSeenIndicator();
}

function switchRoomPage(page) {
  activeRoomPage = page === 'cinema' ? 'cinema' : page === 'music' ? 'music' : 'home';
  const homePage = document.getElementById('page-home');
  const cinemaPage = document.getElementById('page-cinema');
  const musicPage = document.getElementById('page-music');
  const chatSection = document.getElementById('chat-section');
  const homeChatDock = document.getElementById('home-chat-dock');
  const cinemaChatDock = document.getElementById('cinema-chat-dock');
  const musicChatDock = document.getElementById('music-chat-dock');
  const theaterBtn = document.getElementById('btn-theater');

  document.querySelectorAll('.page-switch-btn').forEach(btn => {
    const isActive = btn.dataset.page === activeRoomPage;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-selected', String(isActive));
  });

  homePage?.classList.toggle('hidden', activeRoomPage !== 'home');
  cinemaPage?.classList.toggle('hidden', activeRoomPage !== 'cinema');
  musicPage?.classList.toggle('hidden', activeRoomPage !== 'music');
  theaterBtn?.classList.toggle('hidden', activeRoomPage === 'home');

  // Seamlessly move the single live Chat panel across Our Space, Cinema, and Music
  if (chatSection) {
    if (activeRoomPage === 'home' && homeChatDock && chatSection.parentElement !== homeChatDock) {
      homeChatDock.appendChild(chatSection);
    } else if (activeRoomPage === 'cinema' && cinemaChatDock && chatSection.parentElement !== cinemaChatDock) {
      cinemaChatDock.appendChild(chatSection);
    } else if (activeRoomPage === 'music' && musicChatDock && chatSection.parentElement !== musicChatDock) {
      musicChatDock.appendChild(chatSection);
    }
  }

  // Keep latest messages visible after docking
  const cm = document.getElementById('chat-messages');
  if (cm) {
    requestAnimationFrame(() => { cm.scrollTop = cm.scrollHeight; });
  }

  if (activeRoomPage === 'home') {
    updateMyActivity('In Our Space');
    clearUnread();
  } else if (activeRoomPage === 'music') {
    updateMyActivity('In Music Lounge');
    clearUnread();
    onMusicPageEntered();
  } else {
    const activeSrc = document.querySelector('.rail-btn.active')?.dataset.source || 'youtube';
    updateMyActivity(SOURCE_ACTIVITIES[activeSrc] || 'In Cinema');
  }
}

function syncTogetherState() {
  const bothOnline = selfIsOnline && partnerIsOnline;
  const bridge = document.getElementById('together-bridge');
  const heroLine = document.getElementById('hero-status-line');
  const heroDot = document.getElementById('hero-live-dot');
  document.body.classList.toggle('both-online', bothOnline);
  if (bridge) {
    bridge.classList.toggle('connected', bothOnline);
    bridge.title = bothOnline ? 'Both online together' : 'Waiting for partner';
  }
  if (heroLine) {
    heroLine.textContent = bothOnline
      ? 'Adam & Lina are both online together right now'
      : 'Our private corner under the stars';
  }
  if (heroDot) {
    heroDot.style.background = bothOnline ? '#34d399' : '#fb7185';
  }
}

// ─── Static Room Controls ───
function wireStaticRoomControls() {
  // 2-Page Switcher & Home Page Hero / Gallery controls
  document.querySelectorAll('.page-switch-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      playSoftTap();
      switchRoomPage(btn.dataset.page);
    });
  });

  document.getElementById('btn-enter-cinema')?.addEventListener('click', () => {
    playSoftTap();
    switchRoomPage('cinema');
  });

  document.getElementById('btn-enter-music')?.addEventListener('click', () => {
    playSoftTap();
    switchRoomPage('music');
  });

  document.getElementById('btn-home-watch-shortcut')?.addEventListener('click', () => {
    playSoftTap();
    switchRoomPage('cinema');
  });

  document.getElementById('btn-scroll-to-chat')?.addEventListener('click', () => {
    document.getElementById('home-chat-anchor')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  document.getElementById('home-hero-img')?.addEventListener('click', () => {
    openImageLightbox('/space-bg.jpg', 'Adam & Lina — Our Space');
  });

  document.querySelectorAll('.gallery-photo-card').forEach(card => {
    card.addEventListener('click', () => {
      openImageLightbox(card.dataset.photo, card.dataset.caption || '');
    });
  });

  const selfPill = document.getElementById('self-presence-pill');
  const statusPopover = document.getElementById('status-popover');
  const settingsBtn = document.getElementById('btn-settings');
  const settingsPopover = document.getElementById('settings-popover');
  const toggleAwayBtn = document.getElementById('btn-toggle-away');
  const customMoodForm = document.getElementById('custom-mood-form');
  const customMoodInput = document.getElementById('custom-mood-input');

  selfPill.addEventListener('click', (e) => {
    e.stopPropagation();
    settingsPopover.classList.add('hidden');
    statusPopover.classList.toggle('hidden');
  });

  toggleAwayBtn.addEventListener('click', async () => {
    await setManualAway(!getMyPresenceState().manualAway);
  });

  customMoodForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const raw = customMoodInput.value.trim();
    if (!raw) return;
    const mood = { dot: '#a78bfa', label: raw };
    const user = getCurrentUser();
    if (user) localStorage.setItem(`mood_${user.key}`, JSON.stringify(mood));
    await updateMyMood(mood);
    customMoodInput.value = '';
    renderMoodPresets();
    statusPopover.classList.add('hidden');
    showToast({ title: 'Status updated', message: raw, variant: 'success', duration: 2000 });
  });

  let waveCooldown = false;
  document.getElementById('partner-presence-pill').addEventListener('click', async () => {
    if (waveCooldown) return;
    waveCooldown = true;
    setTimeout(() => { waveCooldown = false; }, 2500);
    await sendInteraction('wave', '❤️');
    showToast({ title: `Sent a nudge to ${getPartnerName()}`, variant: 'love', duration: 2200 });
  });

  const themeList = document.getElementById('theme-list');
  function renderThemeOptions() {
    const current = getSavedTheme();
    themeList.innerHTML = '';
    THEMES.forEach(t => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `theme-option-btn ${t.id === current ? 'active' : ''}`;
      btn.innerHTML = `<span class="theme-swatch" style="background:${t.swatch}"></span><span>${t.name}</span>`;
      btn.addEventListener('click', () => {
        applyTheme(t.id);
        renderThemeOptions();
      });
      themeList.appendChild(btn);
    });
  }
  renderThemeOptions();

  settingsBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    statusPopover.classList.add('hidden');
    settingsPopover.classList.toggle('hidden');
  });

  // Backdrop Photo Mode toggle (On -> Dim -> Off)
  const BG_MODES = ['on', 'dim', 'off'];
  const BG_LABELS = { on: 'Backdrop: On', dim: 'Backdrop: Dim', off: 'Backdrop: Off' };
  const bgLabel = document.getElementById('bg-mode-label');
  const applyBgMode = (mode) => {
    const valid = BG_MODES.includes(mode) ? mode : 'on';
    document.body.setAttribute('data-bg-mode', valid);
    localStorage.setItem('adam_lina_bg_mode', valid);
    if (bgLabel) bgLabel.textContent = BG_LABELS[valid];
  };
  applyBgMode(localStorage.getItem('adam_lina_bg_mode') || 'on');
  document.getElementById('btn-bg-mode').addEventListener('click', () => {
    const cur = document.body.getAttribute('data-bg-mode') || 'on';
    const next = BG_MODES[(BG_MODES.indexOf(cur) + 1) % BG_MODES.length];
    applyBgMode(next);
  });

  const soundLabel = document.getElementById('sound-row-label');
  const syncSoundLabel = () => {
    soundLabel.textContent = isSoundMuted() ? 'Sounds: Off' : 'Sounds: On';
  };
  syncSoundLabel();
  document.getElementById('btn-sound').addEventListener('click', () => {
    toggleSoundMute();
    syncSoundLabel();
  });

  const theaterBtn = document.getElementById('btn-theater');
  const roomBody = document.getElementById('room-body');
  const musicBody = document.getElementById('music-body');
  theaterBtn.addEventListener('click', () => {
    const isTheater = roomBody.classList.toggle('theater-mode');
    musicBody?.classList.toggle('theater-mode', isTheater);
    theaterBtn.classList.toggle('active', isTheater);
    if (!isTheater) clearUnread();
  });

  // Keep chat scrolled smoothly when mobile soft keyboard opens
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', () => {
      if (window.innerWidth <= 900) {
        const cm = document.getElementById('chat-messages');
        if (cm) cm.scrollTop = cm.scrollHeight;
      }
    });
  }

  document.querySelectorAll('#mobile-view-bar .mobile-view-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      setMobileViewMode(btn.dataset.view);
    });
  });

  document.querySelectorAll('#music-mobile-view-bar .mobile-view-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      setMusicMobileViewMode(btn.dataset.musicView);
    });
  });

  let reactThrottle = false;
  const triggerReactionSend = async (emoji, type = 'reaction') => {
    if (reactThrottle) return;
    reactThrottle = true;
    setTimeout(() => { reactThrottle = false; }, 1000);
    await sendInteraction(type, emoji);
  };
  document.getElementById('btn-heart-burst').addEventListener('click', () => triggerReactionSend('❤️', 'heart'));
  document.querySelectorAll('.quick-react-btn').forEach(btn => {
    btn.addEventListener('click', () => triggerReactionSend(btn.dataset.emoji, 'reaction'));
  });

  document.getElementById('btn-logout').addEventListener('click', async () => {
    settingsPopover.classList.add('hidden');
    const ok = await showConfirm({
      title: 'Leave the space?',
      message: 'You will be signed out and shown as offline.',
      confirmText: 'Leave',
      cancelText: 'Stay'
    });
    if (ok) await leaveRoom(true);
  });

  document.addEventListener('click', (e) => {
    if (!statusPopover.contains(e.target) && !selfPill.contains(e.target)) statusPopover.classList.add('hidden');
    if (!settingsPopover.contains(e.target) && !settingsBtn.contains(e.target)) settingsPopover.classList.add('hidden');

    const ambPop = document.getElementById('ambience-popover');
    const ambBtn = document.getElementById('btn-ambience');
    if (ambPop && !ambPop.contains(e.target) && !ambBtn.contains(e.target)) ambPop.classList.add('hidden');

    const emojiPicker = document.getElementById('emoji-picker');
    const emojiBtn = document.getElementById('btn-emoji');
    if (emojiPicker && !emojiPicker.contains(e.target) && !emojiBtn.contains(e.target)) emojiPicker.classList.add('hidden');

    if (!e.target.closest('.reaction-picker-popover') && !e.target.closest('.react-trigger-btn')) {
      document.querySelectorAll('.reaction-picker-popover').forEach(p => p.classList.add('hidden'));
      document.querySelectorAll('.message').forEach(m => m.classList.remove('has-open-picker'));
    }
  });

  wireAmbienceControls();
  wireSpotifyControls();
  wireChatControls();
  wireVideoAndNetflixControls();
  wireScreenShareControls();
  wireDoodleControls();
  wireWatchlistControls();
}

function setMobileViewMode(view) {
  const roomBody = document.getElementById('room-body');
  if (!roomBody) return;
  document.querySelectorAll('#mobile-view-bar .mobile-view-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.view === view);
  });
  roomBody.setAttribute('data-mobile-view', view);
  if (view === 'chat' || view === 'split') clearUnread();
}

function setMusicMobileViewMode(view) {
  const musicBody = document.getElementById('music-body');
  if (!musicBody) return;
  document.querySelectorAll('#music-mobile-view-bar .mobile-view-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.musicView === view);
  });
  musicBody.setAttribute('data-mobile-view', view);
  if (view === 'chat' || view === 'split') clearUnread();
}

function isChatCurrentlyHidden() {
  if (activeRoomPage === 'home') return false;
  const activeBody = activeRoomPage === 'music'
    ? document.getElementById('music-body')
    : document.getElementById('room-body');
  if (!activeBody) return false;
  if (activeBody.classList.contains('theater-mode') && window.innerWidth > 900) return true;
  if (window.innerWidth <= 900 && activeBody.getAttribute('data-mobile-view') === 'stage') return true;
  return false;
}

function updateUnreadBadges() {
  const theaterBadge = document.getElementById('theater-unread-badge');
  const mobileBadge = document.getElementById('mobile-unread-badge');
  const musicBadge = document.getElementById('music-unread-badge');
  [theaterBadge, mobileBadge, musicBadge].forEach(el => {
    if (!el) return;
    el.textContent = unreadCount > 99 ? '99+' : String(unreadCount);
    el.classList.toggle('hidden', unreadCount === 0);
  });
}

function clearUnread() {
  unreadCount = 0;
  updateUnreadBadges();
  markChatRead();
}

// ─── Real-Time Interactions ───
async function sendInteraction(type, emoji) {
  const user = getCurrentUser();
  if (!user) return;
  try {
    await setDoc(doc(db, 'interactions', 'burst'), {
      type,
      emoji,
      timestamp: Date.now(),
      triggeredBy: user.key,
      triggeredByName: user.name
    }, { merge: true });
  } catch { /* ignore */ }
}

function startInteractionsSubscription() {
  let lastBurstTime = null;
  const unsub = onSnapshot(doc(db, 'interactions', 'burst'), (snap) => {
    const data = snap.data();
    if (!data?.timestamp) return;
    if (lastBurstTime === null) { lastBurstTime = data.timestamp; return; }
    if (data.timestamp !== lastBurstTime) {
      lastBurstTime = data.timestamp;
      const user = getCurrentUser();
      const fromPartner = data.triggeredBy && data.triggeredBy !== user?.key;

      if (data.type === 'wave') {
        if (fromPartner) {
          playNudgeChime();
          showToast({
            title: `${data.triggeredByName || getPartnerName()} nudged you`,
            message: 'Thinking of you right now',
            variant: 'love',
            duration: 4500,
            actionLabel: 'Send back',
            onAction: () => sendInteraction('heart', '❤️')
          });
        }
        launchFloatingBurst(['❤️', '♡'], 10);
      } else if (data.type === 'heart') {
        playHeartChime();
        launchFloatingBurst(['❤️', '💕', '♡'], 18);
      } else {
        playHeartChime();
        launchFloatingBurst([data.emoji || '❤️'], 12);
      }
    }
  });
  roomCleanups.push(unsub);
}

function launchFloatingBurst(symbols, count = 16) {
  for (let i = 0; i < count; i++) {
    setTimeout(() => {
      const el = document.createElement('div');
      el.className = 'floating-heart';
      el.textContent = symbols[Math.floor(Math.random() * symbols.length)];
      const startX = Math.random() * (window.innerWidth - 40) + 20;
      const endOffset = Math.random() * 200 - 100;
      const rot = Math.random() * 50 - 25;
      const duration = 2 + Math.random() * 1.1;

      el.style.left = `${startX}px`;
      el.style.setProperty('--end-x', `${endOffset}px`);
      el.style.setProperty('--rot', `${rot}deg`);
      el.style.animationDuration = `${duration}s`;
      document.body.appendChild(el);
      setTimeout(() => el.remove(), duration * 1000);
    }, i * 55);
  }
}

// ─── Chat ───
let mediaRecorder = null;
let audioChunks = [];
let recordTimerInterval = null;
let recordStartTime = 0;
let isRecordCancelled = false;

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

function wireChatControls() {
  const chatContainer = document.getElementById('chat-messages');
  const chatForm = document.getElementById('chat-form');
  const chatInput = document.getElementById('chat-input');
  const emojiBtn = document.getElementById('btn-emoji');
  const emojiPicker = document.getElementById('emoji-picker');
  const emojiGrid = document.getElementById('emoji-grid');
  const photoInput = document.getElementById('chat-photo-input');
  const replyPreviewBar = document.getElementById('chat-reply-preview');
  const closeReplyBtn = document.getElementById('btn-close-reply');
  const voiceBtn = document.getElementById('btn-voice');
  const voiceCancelBtn = document.getElementById('btn-voice-cancel');
  const sendBtn = document.getElementById('btn-send');
  const scrollBottomBtn = document.getElementById('btn-scroll-bottom');

  createEmojiPicker(emojiGrid, (emoji) => {
    chatInput.value += emoji;
    chatInput.focus();
    sendBtn.classList.remove('hidden');
    voiceBtn.classList.add('hidden');
  });

  emojiBtn.addEventListener('click', (e) => { e.stopPropagation(); emojiPicker.classList.toggle('hidden'); });
  closeReplyBtn.addEventListener('click', () => { activeReplyTo = null; replyPreviewBar.classList.add('hidden'); });
  scrollBottomBtn.addEventListener('click', () => {
    chatContainer.scrollTo({ top: chatContainer.scrollHeight, behavior: 'smooth' });
    scrollBottomBtn.classList.add('hidden');
  });
  chatContainer.addEventListener('scroll', () => {
    if ((chatContainer.scrollHeight - chatContainer.scrollTop - chatContainer.clientHeight) < 80) {
      scrollBottomBtn.classList.add('hidden');
    }
  });

  let typingDebounce;
  chatInput.addEventListener('input', () => {
    const hasText = chatInput.value.trim().length > 0;
    sendBtn.classList.toggle('hidden', !hasText);
    voiceBtn.classList.toggle('hidden', hasText);
    setTyping(hasText);
    clearTimeout(typingDebounce);
    if (hasText) typingDebounce = setTimeout(() => setTyping(false), 2000);
  });

  chatForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = chatInput.value.trim();
    if (!text) return;
    chatInput.value = '';
    sendBtn.classList.add('hidden');
    voiceBtn.classList.remove('hidden');
    const replyPayload = activeReplyTo;
    activeReplyTo = null;
    replyPreviewBar.classList.add('hidden');
    await sendMessage(text, replyPayload);
    markChatRead();
  });

  photoInput.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    photoInput.value = '';
    if (!file || !file.type.startsWith('image/')) return;
    try {
      showToast({ title: 'Sending photo…', duration: 1500 });
      const dataUrl = await compressImageToDataUrl(file);
      const replyPayload = activeReplyTo;
      activeReplyTo = null;
      replyPreviewBar.classList.add('hidden');
      await sendImageMessage(dataUrl, '', replyPayload);
    } catch {
      showToast({ title: 'Could not send photo', variant: 'error' });
    }
  });

  voiceBtn.addEventListener('click', async () => {
    if (mediaRecorder && mediaRecorder.state === 'recording') {
      isRecordCancelled = false;
      mediaRecorder.stop();
    } else {
      await startVoiceRecording();
    }
  });

  voiceCancelBtn.addEventListener('click', () => {
    if (mediaRecorder && mediaRecorder.state === 'recording') {
      isRecordCancelled = true;
      mediaRecorder.stop();
    }
  });
}

async function startVoiceRecording() {
  const emojiBtn = document.getElementById('btn-emoji');
  const photoLabel = document.getElementById('btn-photo-label');
  const chatInput = document.getElementById('chat-input');
  const voiceRecordContainer = document.getElementById('voice-record-container');
  const recordTimerEl = document.getElementById('recording-timer');
  const voiceBtn = document.getElementById('btn-voice');
  const replyPreviewBar = document.getElementById('chat-reply-preview');

  audioChunks = [];
  isRecordCancelled = false;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    let options = { mimeType: 'audio/webm' };
    if (!MediaRecorder.isTypeSupported('audio/webm')) {
      options = MediaRecorder.isTypeSupported('audio/ogg') ? { mimeType: 'audio/ogg' } : {};
    }

    mediaRecorder = new MediaRecorder(stream, options);
    mediaRecorder.ondataavailable = (ev) => { if (ev.data.size > 0) audioChunks.push(ev.data); };
    mediaRecorder.onstop = async () => {
      clearInterval(recordTimerInterval);
      const elapsedSec = Math.max(1, Math.round((Date.now() - recordStartTime) / 1000));
      if (!isRecordCancelled && audioChunks.length > 0) {
        const audioBlob = new Blob(audioChunks, { type: mediaRecorder.mimeType || 'audio/webm' });
        recordTimerEl.textContent = 'Sending…';
        try {
          const replyPayload = activeReplyTo;
          activeReplyTo = null;
          replyPreviewBar.classList.add('hidden');
          const base64Url = await blobToBase64(audioBlob);
          await sendVoiceMessage(base64Url, elapsedSec, replyPayload);
        } catch {
          showToast({ title: 'Voice note failed', variant: 'error' });
        }
      }
      stream.getTracks().forEach(t => t.stop());
      emojiBtn.classList.remove('hidden');
      photoLabel.classList.remove('hidden');
      chatInput.classList.remove('hidden');
      voiceRecordContainer.classList.add('hidden');
      voiceBtn.innerHTML = `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/></svg>`;
      voiceBtn.classList.remove('recording-active');
      mediaRecorder = null;
    };

    mediaRecorder.start();
    recordStartTime = Date.now();
    recordTimerEl.textContent = '0:00';
    recordTimerInterval = setInterval(() => {
      const elapsed = Math.floor((Date.now() - recordStartTime) / 1000);
      recordTimerEl.textContent = `${Math.floor(elapsed / 60)}:${elapsed % 60 < 10 ? '0' : ''}${elapsed % 60}`;
      if (elapsed >= 45 && mediaRecorder && mediaRecorder.state === 'recording') mediaRecorder.stop();
    }, 500);

    emojiBtn.classList.add('hidden');
    photoLabel.classList.add('hidden');
    chatInput.classList.add('hidden');
    voiceRecordContainer.classList.remove('hidden');
    voiceBtn.innerHTML = `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><polyline points="20 6 9 17 4 12"/></svg>`;
    voiceBtn.classList.add('recording-active');
  } catch {
    showToast({ title: 'Microphone unavailable', message: 'Check browser permissions.', variant: 'error' });
  }
}

function startChatSubscription() {
  const chatContainer = document.getElementById('chat-messages');
  const msgCount = document.getElementById('msg-count');
  const typingIndicator = document.getElementById('typing-indicator');
  const typingNameEl = document.getElementById('typing-name');
  const scrollBottomBtn = document.getElementById('btn-scroll-bottom');

  initChat(
    (messages) => {
      const user = getCurrentUser();
      if (!user) return;
      const wasAtBottom = (chatContainer.scrollHeight - chatContainer.scrollTop - chatContainer.clientHeight) < 110;
      const isNewMessage = lastRenderedMsgCount > 0 && messages.length > lastRenderedMsgCount;
      const newest = messages[messages.length - 1];
      const newestFromPartner = isNewMessage && newest && newest.sender !== user.key;

      chatMessages = messages;
      msgCount.textContent = messages.length;
      renderMessages(chatContainer, messages, user);
      renderSharedMomentsFromChat(messages);

      if (newestFromPartner) {
        playMessageChime();
        if (isChatCurrentlyHidden() || document.hidden) {
          unreadCount++;
          updateUnreadBadges();
        } else {
          markChatRead();
        }
      }

      if (lastRenderedMsgCount === 0 || wasAtBottom || (isNewMessage && newest?.sender === user.key)) {
        chatContainer.scrollTop = chatContainer.scrollHeight;
        scrollBottomBtn.classList.add('hidden');
      } else if (isNewMessage) {
        scrollBottomBtn.classList.remove('hidden');
      }
      lastRenderedMsgCount = messages.length;
    },
    (isTyping, who) => {
      typingIndicator.classList.toggle('hidden', !isTyping);
      typingNameEl.textContent = who === 'adam' ? 'Adam is typing' : 'Lina is typing';
    }
  );
}

function renderSharedMomentsFromChat(messages) {
  const wrap = document.getElementById('shared-moments-wrap');
  const strip = document.getElementById('shared-moments-strip');
  if (!wrap || !strip) return;

  const photos = messages.filter(m => m.imageUrl).slice(-12).reverse();
  wrap.classList.toggle('hidden', photos.length === 0);
  if (photos.length === 0) return;

  strip.innerHTML = '';
  photos.forEach(p => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'shared-moment-thumb';
    btn.innerHTML = `<img src="${p.imageUrl}" alt="Shared photo" loading="lazy" />`;
    btn.addEventListener('click', () => openImageLightbox(p.imageUrl, p.text || `Shared by ${p.senderName}`));
    strip.appendChild(btn);
  });
}

function linkifyText(rawText) {
  const escaped = escapeText(rawText || '');
  return escaped.replace(/(https?:\/\/[^\s<]+)/g, '<a class="chat-link" href="$1" target="_blank" rel="noopener noreferrer">$1</a>');
}

function buildWaveformHeights(seedStr) {
  let hash = 0;
  for (let i = 0; i < seedStr.length; i++) hash = ((hash << 5) - hash) + seedStr.charCodeAt(i);
  return Array.from({ length: 18 }, (_, i) => Math.round(5 + Math.abs(Math.sin(hash + i * 1.7)) * 13));
}

function renderMessages(container, messages, user) {
  if (messages.length === 0) {
    container.innerHTML = `<div class="chat-welcome"><p>No messages yet. Say hello.</p></div>`;
    return;
  }

  container.innerHTML = '';
  let lastDateStr = '';
  let lastMyMsgId = null;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].sender === user.key) { lastMyMsgId = messages[i].id; break; }
  }

  messages.forEach((msg, index) => {
    const tsMs = getMessageTimestampMs(msg);
    const dateStr = new Date(tsMs).toDateString();

    if (dateStr !== lastDateStr) {
      lastDateStr = dateStr;
      const divider = document.createElement('div');
      divider.className = 'date-divider';
      divider.textContent = formatDateDivider(tsMs);
      container.appendChild(divider);
    }

    const prevMsg = messages[index - 1];
    const prevMs = prevMsg ? getMessageTimestampMs(prevMsg) : 0;
    const isGrouped = Boolean(prevMsg && prevMsg.sender === msg.sender && new Date(prevMs).toDateString() === dateStr && (tsMs - prevMs) < 120000);
    const isMine = msg.sender === user.key;
    const reactions = msg.reactions || {};
    const hasReactions = Object.keys(reactions).length > 0;

    const div = document.createElement('div');
    div.className = `message ${isMine ? 'mine' : 'theirs'} ${isGrouped ? 'grouped' : ''} ${hasReactions ? 'has-reactions' : ''}`;

    let reactionsHtml = '';
    if (hasReactions) {
      const counts = {};
      Object.values(reactions).forEach(em => { counts[em] = (counts[em] || 0) + 1; });
      reactionsHtml = '<div class="message-reactions-pill">' +
        Object.entries(counts).map(([emoji, count]) => `<span class="reaction-emoji-badge" data-emoji="${emoji}">${emoji}${count > 1 ? `<span class="reaction-count">${count}</span>` : ''}</span>`).join('') +
        '</div>';
    }

    let replyHtml = '';
    if (msg.replyTo) {
      replyHtml = `<div class="message-reply-preview"><span class="reply-sender">${escapeText(msg.replyTo.senderName)}</span><span class="reply-text">${escapeText(msg.replyTo.text || 'Voice message')}</span></div>`;
    }

    let messageBody = '';
    if (msg.type === 'audio' || msg.audioUrl) {
      const isPlaying = activeAudioId === msg.id && activeAudio && !activeAudio.paused;
      const barsHtml = buildWaveformHeights(msg.id).map((h, i) => `<span class="voice-bar" data-bar-idx="${i}" style="height:${h}px"></span>`).join('');
      messageBody = `
        <div class="voice-message-player" id="voice-player-${msg.id}">
          <button type="button" class="voice-play-btn" data-url="${msg.audioUrl}" data-id="${msg.id}">${isPlaying ? '⏸' : '▶'}</button>
          <div class="voice-progress-container">
            <div class="voice-waveform" id="voice-wave-${msg.id}" data-id="${msg.id}">${barsHtml}</div>
            <span class="voice-duration" id="voice-duration-${msg.id}">${msg.durationSec ? formatAudioTime(msg.durationSec) : '0:00'}</span>
          </div>
        </div>
      `;
    } else if (msg.type === 'image' || msg.imageUrl) {
      messageBody = `<img class="chat-photo" src="${msg.imageUrl}" alt="Shared photo" loading="lazy" />${msg.text ? `<div class="chat-photo-caption">${linkifyText(msg.text)}</div>` : ''}`;
    } else {
      const matchedUrl = (msg.text || '').match(/https?:\/\/[^\s]+/)?.[0] || '';
      const ytId = extractYouTubeId(matchedUrl);
      const spParsed = parseSpotifyInput(matchedUrl);
      const ytCard = ytId ? `<div class="chat-yt-card"><img src="${getYouTubeThumb(ytId)}" alt="" loading="lazy" /><div class="chat-yt-card-footer"><span>YouTube Video</span><button type="button" class="btn-watch-from-chat" data-yt-id="${ytId}">Watch</button></div></div>` : '';
      const spCard = spParsed ? `<div class="chat-spotify-card"><span class="chat-spotify-label"><svg width="14" height="14" viewBox="0 0 24 24" fill="#1DB954" aria-hidden="true"><path d="M12 2C6.477 2 2 6.477 2 12s4.477 10 10 10 10-4.477 10-10S17.523 2 12 2zm4.586 14.424a.622.622 0 0 1-.857.207c-2.348-1.435-5.304-1.76-8.785-.964a.622.622 0 1 1-.277-1.215c3.809-.87 7.076-.496 9.713 1.115a.623.623 0 0 1 .206.857zm1.223-2.722a.78.78 0 0 1-1.072.257c-2.687-1.652-6.785-2.131-9.965-1.166a.78.78 0 0 1-.973-.519.781.781 0 0 1 .519-.972c3.632-1.102 8.147-.568 11.234 1.328a.78.78 0 0 1 .257 1.072zm.105-2.835C14.692 8.95 9.375 8.775 6.297 9.71a.937.937 0 1 1-.543-1.794c3.532-1.072 9.404-.865 13.115 1.338a.937.937 0 0 1-.955 1.613z"/></svg><span>Spotify ${escapeText(spParsed.type)}</span></span><button type="button" class="btn-play-spotify-chat" data-sp-url="${escapeText(spParsed.url)}">Play in Room</button></div>` : '';
      messageBody = `${linkifyText(msg.text)}${ytCard}${spCard}`;
    }

    const isSeen = isMine && msg.id === lastMyMsgId && partnerLastReadAt >= (tsMs - 2000);

    div.innerHTML = `
      <div class="message-content-container">
        <div class="message-bubble">
          ${replyHtml}
          <div class="message-bubble-body">${messageBody}</div>
          ${reactionsHtml}
        </div>
        <div class="msg-actions">
          <button type="button" class="msg-action-btn btn-reply-msg" title="Reply"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><polyline points="9 17 4 12 9 7"/><path d="M20 18v-2a4 4 0 0 0-4-4H4"/></svg></button>
          <button type="button" class="msg-action-btn react-trigger-btn" title="React"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" y1="9" x2="9.01" y2="9"/><line x1="15" y1="9" x2="15.01" y2="9"/></svg></button>
          ${isMine ? `<button type="button" class="msg-action-btn delete btn-delete-msg" title="Unsend"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg></button>` : ''}
        </div>
        <div class="reaction-picker-popover hidden">
          <button type="button" class="picker-emoji-btn" data-emoji="❤️">❤️</button>
          <button type="button" class="picker-emoji-btn" data-emoji="😂">😂</button>
          <button type="button" class="picker-emoji-btn" data-emoji="🥹">🥹</button>
          <button type="button" class="picker-emoji-btn" data-emoji="😮">😮</button>
          <button type="button" class="picker-emoji-btn" data-emoji="🔥">🔥</button>
          <button type="button" class="picker-emoji-btn" data-emoji="👍">👍</button>
        </div>
      </div>
      <div class="message-meta">
        ${!isGrouped ? `<span class="message-sender">${escapeText(msg.senderName)}</span>` : ''}
        <span class="message-time">${formatTime(msg.createdAt, msg.clientTime)}</span>
        ${isMine && msg.id === lastMyMsgId ? `<span class="message-seen" id="last-msg-seen">${isSeen ? 'Seen' : 'Sent'}</span>` : ''}
      </div>
    `;

    div.querySelector('.message-bubble').addEventListener('dblclick', () => toggleReaction(msg.id, reactions, '❤️').catch(() => {}));

    const reactBtn = div.querySelector('.react-trigger-btn');
    const popover = div.querySelector('.reaction-picker-popover');
    reactBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      document.querySelectorAll('.reaction-picker-popover').forEach(p => { if (p !== popover) p.classList.add('hidden'); });
      popover.classList.toggle('hidden');
      document.querySelectorAll('.message').forEach(m => m.classList.remove('has-open-picker'));
      if (!popover.classList.contains('hidden')) div.classList.add('has-open-picker');
    });

    div.querySelectorAll('.picker-emoji-btn').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        popover.classList.add('hidden');
        div.classList.remove('has-open-picker');
        await toggleReaction(msg.id, reactions, btn.dataset.emoji).catch(() => {});
      });
    });

    div.querySelectorAll('.reaction-emoji-badge').forEach(badge => {
      badge.addEventListener('click', async (e) => {
        e.stopPropagation();
        await toggleReaction(msg.id, reactions, badge.dataset.emoji).catch(() => {});
      });
    });

    div.querySelector('.btn-reply-msg').addEventListener('click', (e) => {
      e.stopPropagation();
      const label = msg.type === 'audio' ? 'Voice message' : msg.type === 'image' ? 'Photo' : msg.text;
      activeReplyTo = { id: msg.id, text: label, senderName: msg.senderName };
      document.getElementById('reply-preview-name').textContent = msg.senderName;
      document.getElementById('reply-preview-text').textContent = label;
      document.getElementById('chat-reply-preview').classList.remove('hidden');
      document.getElementById('chat-input').focus();
    });

    const delBtn = div.querySelector('.btn-delete-msg');
    if (delBtn) {
      delBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const ok = await showConfirm({ title: 'Unsend message?', message: 'This removes the message for both of you.', confirmText: 'Unsend', danger: true });
        if (ok) await deleteMessage(msg.id);
      });
    }

    const photoEl = div.querySelector('.chat-photo');
    if (photoEl) photoEl.addEventListener('click', () => openImageLightbox(msg.imageUrl, msg.text || `Shared by ${msg.senderName}`));

    const watchYtBtn = div.querySelector('.btn-watch-from-chat');
    if (watchYtBtn) {
      watchYtBtn.addEventListener('click', () => {
        const ytId = watchYtBtn.dataset.ytId;
        switchRoomPage('cinema');
        switchSourceTab('youtube');
        setWatchSubMode('youtube');
        document.getElementById('youtube-url').value = `https://youtube.com/watch?v=${ytId}`;
        playYouTubeVideo(ytId, 0, true, false);
      });
    }

    const playSpBtn = div.querySelector('.btn-play-spotify-chat');
    if (playSpBtn) {
      playSpBtn.addEventListener('click', async () => {
        const parsed = parseSpotifyInput(playSpBtn.dataset.spUrl);
        if (!parsed) return;
        switchRoomPage('music');
        const meta = await fetchSpotifyMeta(parsed.url, parsed.type);
        await playSpotifyInRoom(parsed, meta);
      });
    }

    const voiceBtn = div.querySelector('.voice-play-btn');
    if (voiceBtn) voiceBtn.addEventListener('click', (e) => { e.stopPropagation(); handleVoicePlayback(msg.id, voiceBtn.dataset.url, voiceBtn); });

    const waveEl = div.querySelector('.voice-waveform');
    if (waveEl) {
      waveEl.addEventListener('click', (e) => {
        if (activeAudioId === msg.id && activeAudio && activeAudio.duration) {
          const rect = waveEl.getBoundingClientRect();
          activeAudio.currentTime = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) * activeAudio.duration;
        }
      });
    }

    container.appendChild(div);
  });
}

function updateSeenIndicator() {
  const user = getCurrentUser();
  const seenEl = document.getElementById('last-msg-seen');
  if (!user || !seenEl) return;
  for (let i = chatMessages.length - 1; i >= 0; i--) {
    if (chatMessages[i].sender === user.key) {
      const tsMs = getMessageTimestampMs(chatMessages[i]);
      seenEl.textContent = partnerLastReadAt >= (tsMs - 2000) ? 'Seen' : 'Sent';
      break;
    }
  }
}

function handleVoicePlayback(id, url, btn) {
  if (activeAudioId === id && activeAudio) {
    if (activeAudio.paused) { activeAudio.play(); btn.textContent = '⏸'; }
    else { activeAudio.pause(); btn.textContent = '▶'; }
    return;
  }
  if (activeAudio) {
    activeAudio.pause();
    const oldBtn = document.querySelector(`.voice-play-btn[data-id="${activeAudioId}"]`);
    if (oldBtn) oldBtn.textContent = '▶';
  }
  activeAudio = new Audio(url);
  activeAudioId = id;
  btn.textContent = '⏸';
  activeAudio.play().catch(() => {});
  activeAudio.ontimeupdate = () => {
    const wave = document.getElementById(`voice-wave-${id}`);
    const durEl = document.getElementById(`voice-duration-${id}`);
    const duration = activeAudio?.duration || 0;
    const pct = duration ? (activeAudio.currentTime / duration) : 0;
    if (wave) {
      const bars = wave.querySelectorAll('.voice-bar');
      const lit = Math.round(pct * bars.length);
      bars.forEach((b, idx) => b.classList.toggle('played', idx < lit));
    }
    if (durEl && duration) durEl.textContent = `${formatAudioTime(activeAudio.currentTime)} / ${formatAudioTime(duration)}`;
  };
  activeAudio.onended = () => {
    const curBtn = document.querySelector(`.voice-play-btn[data-id="${id}"]`);
    if (curBtn) curBtn.textContent = '▶';
    document.getElementById(`voice-wave-${id}`)?.querySelectorAll('.voice-bar').forEach(b => b.classList.remove('played'));
    activeAudio = null;
    activeAudioId = null;
  };
}

function formatAudioTime(seconds) {
  if (!seconds || isNaN(seconds) || !isFinite(seconds)) return '0:00';
  return `${Math.floor(seconds / 60)}:${Math.floor(seconds % 60) < 10 ? '0' : ''}${Math.floor(seconds % 60)}`;
}

// ─── Left Rail Navigation + Watch Mode ───
const SOURCE_ACTIVITIES = {
  youtube: 'Watching together',
  spotify: 'Listening to Spotify',
  netflix: 'In Netflix Sync',
  screenshare: 'In Screen Share',
  doodle: 'Playing Doodle',
  watchlist: 'Browsing Watchlist'
};

function setWatchSubMode(sub) {
  activeWatchSubMode = sub;
  document.getElementById('sub-yt').classList.toggle('active', sub === 'youtube');
  document.getElementById('sub-upload').classList.toggle('active', sub === 'upload');
  document.getElementById('youtube-input-bar').classList.toggle('hidden', sub !== 'youtube');
  document.getElementById('upload-input-bar').classList.toggle('hidden', sub !== 'upload');
  if (sub !== 'youtube') {
    queueDrawerOpen = false;
    document.getElementById('watch-queue-card').classList.add('hidden');
  }
  syncWatchPlayerVisibility();
}

function syncWatchPlayerVisibility() {
  const placeholder = document.getElementById('player-placeholder');
  const ytContainer = document.getElementById('youtube-player');
  const localPlayer = document.getElementById('local-player');
  const screensharePlayer = document.getElementById('screenshare-player');

  screensharePlayer.classList.add('hidden');
  if (activeWatchSubMode === 'youtube' && currentYouTubeId) {
    ytContainer.classList.remove('hidden');
    placeholder.classList.add('hidden');
    localPlayer.classList.add('hidden');
  } else if (activeWatchSubMode === 'upload' && localPlayer.src) {
    localPlayer.classList.remove('hidden');
    placeholder.classList.add('hidden');
    ytContainer.classList.add('hidden');
  } else {
    placeholder.classList.remove('hidden');
    ytContainer.classList.add('hidden');
    localPlayer.classList.add('hidden');
  }
}

function switchSourceTab(source) {
  document.querySelectorAll('.rail-btn').forEach(b => b.classList.toggle('active', b.dataset.source === source));
  setCurrentSource(source);
  updateMyActivity(SOURCE_ACTIVITIES[source] || 'In the space');

  const panels = {
    youtube: document.getElementById('watch-toolbar'),
    netflix: document.getElementById('netflix-panel'),
    screenshare: document.getElementById('screenshare-panel'),
    doodle: document.getElementById('doodle-panel'),
    watchlist: document.getElementById('watchlist-panel')
  };

  Object.entries(panels).forEach(([key, el]) => {
    if (!el) return;
    const show = key === source;
    el.classList.toggle('hidden', !show);
    if (show) replayPanelAnimation(el);
  });

  if (source !== 'youtube') {
    document.getElementById('watch-queue-card').classList.add('hidden');
  } else if (queueDrawerOpen && currentQueueItems.length > 0) {
    document.getElementById('watch-queue-card').classList.remove('hidden');
  }

  const hidePlayer = source === 'netflix' || source === 'doodle' || source === 'watchlist';
  document.getElementById('player-container').classList.toggle('hidden', hidePlayer);
  document.getElementById('stage-footer-bar').classList.toggle('hidden', source === 'doodle' || source === 'watchlist');

  if (source === 'screenshare') {
    const sp = document.getElementById('screenshare-player');
    const hasStream = Boolean(sp.srcObject);
    sp.classList.toggle('hidden', !hasStream);
    document.getElementById('player-placeholder').classList.toggle('hidden', hasStream);
    document.getElementById('youtube-player').classList.add('hidden');
    document.getElementById('local-player').classList.add('hidden');
  } else if (source === 'youtube') {
    syncWatchPlayerVisibility();
  }
}

function wireVideoAndNetflixControls() {
  document.querySelectorAll('.rail-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      playSoftTap();
      const source = btn.dataset.source;
      switchSourceTab(source);
      // On mobile phones, give full-height Stage to Doodle/Netflix/List so they never feel cramped
      if (window.innerWidth <= 900) {
        const roomBody = document.getElementById('room-body');
        const currentView = roomBody?.getAttribute('data-mobile-view');
        if (source === 'doodle' || source === 'watchlist' || source === 'netflix') {
          if (currentView === 'split') setMobileViewMode('stage');
        } else if (currentView === 'stage' && (source === 'youtube' || source === 'screenshare')) {
          setMobileViewMode('split');
        }
      }
    });
  });

  document.getElementById('sub-yt').addEventListener('click', () => setWatchSubMode('youtube'));
  document.getElementById('sub-upload').addEventListener('click', () => setWatchSubMode('upload'));

  const ytInput = document.getElementById('youtube-url');
  document.getElementById('btn-load-yt').addEventListener('click', async () => {
    const videoId = extractYouTubeId(ytInput.value);
    if (!videoId) {
      showToast({ title: 'Invalid YouTube link', message: 'Paste a YouTube watch, youtu.be, or Shorts link.', variant: 'error' });
      return;
    }
    await playYouTubeVideo(videoId, 0, true, false);
  });
  ytInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); document.getElementById('btn-load-yt').click(); } });

  document.getElementById('btn-queue-yt').addEventListener('click', async () => {
    const videoId = extractYouTubeId(ytInput.value);
    if (!videoId) { showToast({ title: 'Paste a YouTube link first', duration: 2000 }); return; }
    await addToWatchQueue(currentQueueItems, videoId, `YouTube · ${videoId}`);
    ytInput.value = '';
    queueDrawerOpen = true;
    document.getElementById('watch-queue-card').classList.remove('hidden');
    showToast({ title: 'Added to Up Next Queue', variant: 'success', duration: 2000 });
  });

  document.getElementById('btn-toggle-queue').addEventListener('click', () => {
    if (currentQueueItems.length === 0) {
      showToast({ title: 'Queue is empty', message: 'Paste a YouTube link and click + Queue.', duration: 2500 });
      return;
    }
    queueDrawerOpen = !queueDrawerOpen;
    document.getElementById('watch-queue-card').classList.toggle('hidden', !queueDrawerOpen);
  });

  document.getElementById('btn-close-queue').addEventListener('click', () => {
    queueDrawerOpen = false;
    document.getElementById('watch-queue-card').classList.add('hidden');
  });

  document.getElementById('btn-resync').addEventListener('click', () => {
    const state = getLatestVideoState();
    if (!state) return;
    if (state.type === 'youtube' && state.videoId) {
      const elapsed = state.playing && state.syncedAt ? (Date.now() - state.syncedAt) / 1000 : 0;
      playYouTubeVideo(state.videoId, (state.currentTime || 0) + elapsed, state.playing, true);
      showToast({ title: 'Synced with partner', variant: 'success', duration: 1600 });
    } else if (state.type === 'upload' && state.url) {
      playLocalVideo(state.url, state.currentTime || 0, state.playing, true);
    }
  });

  document.getElementById('file-upload').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    document.getElementById('file-name').textContent = file.name;
    playLocalVideo(URL.createObjectURL(file), 0, false, false);

    const progWrap = document.getElementById('upload-progress-wrap');
    const progFill = document.getElementById('upload-progress-fill');
    const progLabel = document.getElementById('upload-progress-label');
    progWrap.classList.remove('hidden');
    progFill.style.width = '0%';
    progLabel.textContent = 'Uploading 0%';

    try {
      const downloadUrl = await uploadVideoFile(file, (pct) => {
        progFill.style.width = `${pct}%`;
        progLabel.textContent = pct < 100 ? `Uploading ${pct}%` : 'Finishing…';
      });
      if (downloadUrl) {
        await syncVideoState({ type: 'upload', url: downloadUrl, playing: false, currentTime: 0 });
        showToast({ title: 'Video synced', variant: 'success', duration: 2400 });
      }
    } catch {
      showToast({ title: 'Playing locally', duration: 2400 });
    } finally {
      setTimeout(() => progWrap.classList.add('hidden'), 1200);
    }
  });

  let titleDebounce;
  const nfTitle = document.getElementById('netflix-title');
  nfTitle.addEventListener('input', () => {
    clearTimeout(titleDebounce);
    titleDebounce = setTimeout(() => updateNetflixTitle(nfTitle.value.trim()), 550);
  });
  document.getElementById('btn-netflix-ready').addEventListener('click', () => toggleNetflixReady(currentNetflixData.ready || {}));
  document.getElementById('btn-countdown').addEventListener('click', () => startNetflixCountdown());
  document.getElementById('btn-netflix-pause').addEventListener('click', () => sendNetflixPauseSignal());
}

function startVideoAndQueueSubscriptions() {
  watchVideoState((state) => {
    if (state.type === 'youtube' && state.videoId) {
      setWatchSubMode('youtube');
      document.getElementById('youtube-url').value = `https://youtube.com/watch?v=${state.videoId}`;
      const elapsed = state.playing && state.syncedAt ? Math.max(0, (Date.now() - state.syncedAt) / 1000) : 0;
      playYouTubeVideo(state.videoId, (state.currentTime || 0) + elapsed, state.playing, true);
    } else if (state.type === 'upload' && state.url) {
      setWatchSubMode('upload');
      playLocalVideo(state.url, state.currentTime || 0, state.playing, true);
    }
    updateNowWatchingBar(`${state.playing ? 'Playing' : 'Paused'} · ${state.updatedByName || getPartnerName()}`, true);
  });

  const unsubQ = watchQueue((items) => {
    currentQueueItems = items;
    renderWatchQueue(items);
  });
  roomCleanups.push(unsubQ);

  const unsubNf = watchNetflixCountdown((data) => {
    currentNetflixData = data;
    const user = getCurrentUser();
    const titleInput = document.getElementById('netflix-title');
    if (data.title && document.activeElement !== titleInput && data.titleUpdatedBy !== user?.key) {
      titleInput.value = data.title;
    }

    const ready = data.ready || {};
    ['adam', 'lina'].forEach(k => {
      const isR = Boolean(ready[k]);
      document.getElementById(`ready-chip-${k}`)?.classList.toggle('is-ready', isR);
      const st = document.getElementById(`ready-state-${k}`);
      if (st) st.textContent = isR ? 'Ready' : 'Waiting';
    });
    const myReady = Boolean(user && ready[user.key]);
    const readyBtn = document.getElementById('btn-netflix-ready');
    readyBtn.classList.toggle('active', myReady);
    readyBtn.textContent = myReady ? 'Ready' : "I'm Ready";

    if (data.pauseSignalAt && data.pauseSignalAt !== lastPauseSignalAt) {
      lastPauseSignalAt = data.pauseSignalAt;
      if (Date.now() - data.pauseSignalAt < 10000) {
        playNudgeChime();
        const who = data.pauseBy === user?.key ? 'You' : (data.pauseByName || getPartnerName());
        document.getElementById('countdown-msg').textContent = `${who} requested a pause break.`;
        showToast({ title: `${who} hit Pause Break`, message: 'Pause your player to stay synced.', duration: 4000 });
      }
    }

    if (data.countdownStart && data.countdownStart !== lastCountdownStart) {
      lastCountdownStart = data.countdownStart;
      if (Date.now() - data.countdownStart < 8000) runSynchronizedCountdown(data);
    }
  });
  roomCleanups.push(unsubNf);
}

function runSynchronizedCountdown(data) {
  if (activeCountdownInterval) clearInterval(activeCountdownInterval);
  const display = document.getElementById('countdown-display');
  const numEl = document.getElementById('countdown-number');
  const msgEl = document.getElementById('countdown-msg');
  const title = data.title || 'Movie Night';
  const startedBy = data.startedBy === getCurrentUser()?.key ? 'You' : (data.startedByName || getPartnerName());

  display.classList.remove('hidden');
  msgEl.textContent = `${startedBy} started sync for "${title}"`;
  let count = 3;
  numEl.textContent = '3';
  playCountdownTick(false);

  activeCountdownInterval = setInterval(() => {
    count--;
    if (count > 0) {
      numEl.textContent = String(count);
      playCountdownTick(false);
    } else if (count === 0) {
      numEl.textContent = 'GO';
      msgEl.textContent = `Press play on "${title}" now.`;
      playCountdownTick(true);
    } else {
      clearInterval(activeCountdownInterval);
      activeCountdownInterval = null;
      setTimeout(() => {
        display.classList.add('hidden');
        msgEl.textContent = `Watching: ${title}`;
      }, 2400);
    }
  }, 1000);
}

function renderWatchQueue(items) {
  const card = document.getElementById('watch-queue-card');
  const strip = document.getElementById('queue-strip');
  const countEl = document.getElementById('queue-count');
  countEl.textContent = String(items.length);
  if (items.length === 0) {
    queueDrawerOpen = false;
    card.classList.add('hidden');
  }
  strip.innerHTML = '';
  items.forEach(item => {
    const el = document.createElement('div');
    el.className = 'queue-item';
    el.innerHTML = `
      <img class="queue-thumb" src="${getYouTubeThumb(item.videoId)}" alt="" loading="lazy" />
      <div class="queue-info">
        <div class="queue-item-title">${escapeText(item.title)}</div>
        <div class="queue-item-by">by ${escapeText(item.addedByName || '')}</div>
      </div>
      <button type="button" class="queue-remove-btn">&times;</button>
    `;
    el.addEventListener('click', (e) => {
      if (e.target.closest('.queue-remove-btn')) return;
      document.getElementById('youtube-url').value = `https://youtube.com/watch?v=${item.videoId}`;
      playYouTubeVideo(item.videoId, 0, true, false);
      removeFromWatchQueue(currentQueueItems, item.id);
    });
    el.querySelector('.queue-remove-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      removeFromWatchQueue(currentQueueItems, item.id);
    });
    strip.appendChild(el);
  });
}

function updateNowWatchingBar(text, showResync = false) {
  document.getElementById('now-watching-text').textContent = text;
  document.getElementById('sync-pulse-dot').classList.toggle('synced', showResync);
  document.getElementById('btn-resync').classList.toggle('hidden', !showResync);
}

async function playYouTubeVideo(videoId, startTime = 0, shouldPlay = true, fromRemote = false) {
  const isSame = currentYouTubeId === videoId;
  currentYouTubeId = videoId;

  document.getElementById('player-placeholder').classList.add('hidden');
  document.getElementById('local-player').classList.add('hidden');
  document.getElementById('screenshare-player').classList.add('hidden');
  document.getElementById('youtube-player').classList.remove('hidden');

  await loadYouTubeAPI();
  const player = getYTPlayer();
  if (fromRemote) suppressLocalSync(2000);

  if (player && isYTReady()) {
    if (!isSame) loadYouTubeVideo(videoId, startTime, shouldPlay);
    else {
      const cur = player.getCurrentTime ? player.getCurrentTime() : 0;
      if (Math.abs(cur - startTime) > 2.5) player.seekTo(startTime, true);
      if (shouldPlay) player.playVideo();
      else player.pauseVideo();
    }
  } else {
    await initYouTubePlayer('youtube-player', (event) => {
      if (isSyncSuppressed()) return;
      const ytP = getYTPlayer();
      if (!ytP || !currentYouTubeId) return;
      if (event.data === window.YT.PlayerState.PLAYING) {
        syncVideoState({ type: 'youtube', videoId: currentYouTubeId, playing: true, currentTime: ytP.getCurrentTime() });
        updateNowWatchingBar('Playing in sync', true);
      } else if (event.data === window.YT.PlayerState.PAUSED) {
        syncVideoState({ type: 'youtube', videoId: currentYouTubeId, playing: false, currentTime: ytP.getCurrentTime() });
        updateNowWatchingBar('Paused · Synced', true);
      }
    });
    if (fromRemote) suppressLocalSync(2200);
    loadYouTubeVideo(videoId, startTime, shouldPlay);
  }

  if (!fromRemote) {
    await syncVideoState({ type: 'youtube', videoId, playing: shouldPlay, currentTime: startTime });
    updateNowWatchingBar('Watching YouTube together', true);
  }
}

function playLocalVideo(url, startTime = 0, shouldPlay = true, fromRemote = false) {
  const localPlayer = document.getElementById('local-player');
  document.getElementById('player-placeholder').classList.add('hidden');
  document.getElementById('youtube-player').classList.add('hidden');
  localPlayer.classList.remove('hidden');

  if (fromRemote) suppressLocalSync(1800);
  if (localPlayer.src !== url) localPlayer.src = url;
  if (Math.abs(localPlayer.currentTime - startTime) > 2) localPlayer.currentTime = startTime;
  if (shouldPlay) localPlayer.play().catch(() => {});
  else localPlayer.pause();

  localPlayer.onplay = () => { if (!isSyncSuppressed()) syncVideoState({ type: 'upload', url, playing: true, currentTime: localPlayer.currentTime }); };
  localPlayer.onpause = () => { if (!isSyncSuppressed()) syncVideoState({ type: 'upload', url, playing: false, currentTime: localPlayer.currentTime }); };
  localPlayer.onseeked = () => { if (!isSyncSuppressed()) syncVideoState({ type: 'upload', url, playing: !localPlayer.paused, currentTime: localPlayer.currentTime }); };
}

// ─── Screen Share ───
function wireScreenShareControls() {
  const shareBtn = document.getElementById('btn-toggle-share');
  const shareStatus = document.getElementById('share-status-text');
  const sp = document.getElementById('screenshare-player');
  const fsBtn = document.getElementById('btn-player-fullscreen');
  const rotBtn = document.getElementById('btn-player-rotate');
  const pipBtn = document.getElementById('btn-player-pip');
  const muteBtn = document.getElementById('btn-player-mute');
  const pc = document.getElementById('player-container');

  const supportsDisplayCapture = Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getDisplayMedia === 'function');
  if (!supportsDisplayCapture) {
    shareBtn.classList.add('hidden');
    shareStatus.textContent = 'Ready to watch your partner’s live screen share here.';
  }

  function handleStop() {
    isSharingScreen = false;
    sp.srcObject = null;
    shareBtn.disabled = false;
    shareBtn.textContent = 'Start Screen Share';
    shareBtn.classList.remove('sharing');
    shareStatus.textContent = supportsDisplayCapture
      ? 'Share your browser tab, window, or full screen with audio.'
      : 'Ready to watch your partner’s live screen share here.';
    deactivateScreenshareView();
  }

  shareBtn.addEventListener('click', async () => {
    if (isSharingScreen) { await stopScreenSharing(); handleStop(); return; }
    shareBtn.disabled = true;
    shareBtn.textContent = 'Connecting…';
    try {
      await startScreenSharing(
        (stream) => {
          isSharingScreen = true;
          sp.srcObject = stream;
          sp.muted = true;
          activateScreenshareView(true);
          shareBtn.disabled = false;
          shareBtn.textContent = 'Stop Sharing';
          shareBtn.classList.add('sharing');
          shareStatus.textContent = 'Streaming live to your partner…';
        },
        () => { handleStop(); showToast({ title: 'Screen share ended', duration: 2000 }); },
        (state) => {
          if (state === 'connected') shareStatus.textContent = `Connected live with ${getPartnerName()}`;
          else if (state === 'disconnected' || state === 'failed') shareStatus.textContent = 'Reconnecting…';
        }
      );
    } catch { handleStop(); }
  });

  muteBtn.addEventListener('click', () => { sp.muted = !sp.muted; muteBtn.textContent = sp.muted ? 'Muted' : 'Audio'; });
  pipBtn.addEventListener('click', async () => {
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else if (sp.requestPictureInPicture) await sp.requestPictureInPicture();
    } catch { showToast({ title: 'PiP unavailable in this browser', duration: 2000 }); }
  });
  rotBtn.addEventListener('click', () => {
    if (!document.fullscreenElement && !document.webkitFullscreenElement) (pc.requestFullscreen || pc.webkitRequestFullscreen)?.call(pc);
    const rotated = sp.classList.toggle('rotated-90');
    rotBtn.textContent = rotated ? 'Normal' : 'Flip';
  });
  fsBtn.addEventListener('click', () => {
    if (!document.fullscreenElement && !document.webkitFullscreenElement) {
      if (pc.requestFullscreen) pc.requestFullscreen();
      else if (pc.webkitRequestFullscreen) pc.webkitRequestFullscreen();
      else if (sp.webkitEnterFullscreen) sp.webkitEnterFullscreen();
    } else (document.exitFullscreen || document.webkitExitFullscreen)?.call(document);
  });
  const syncFs = () => {
    const isFs = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
    fsBtn.textContent = isFs ? 'Exit' : 'Fullscreen';
    if (!isFs) { sp.classList.remove('rotated-90'); rotBtn.textContent = 'Flip'; }
  };
  document.addEventListener('fullscreenchange', syncFs);
  document.addEventListener('webkitfullscreenchange', syncFs);
}

function startScreenShareSubscription() {
  const sp = document.getElementById('screenshare-player');
  const shareStatus = document.getElementById('share-status-text');
  const shareBtn = document.getElementById('btn-toggle-share');
  const unsub = listenForIncomingShare(
    (stream, senderName) => {
      sp.srcObject = stream;
      sp.muted = false;
      activateScreenshareView(false, senderName);
      shareStatus.textContent = `${senderName} is sharing live`;
      shareBtn.classList.add('hidden');
      showToast({ title: `${senderName} started screen share`, variant: 'online', duration: 3200 });
    },
    () => {
      const canShare = Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getDisplayMedia === 'function');
      sp.srcObject = null;
      shareStatus.textContent = canShare
        ? 'Share your browser tab, window, or full screen with audio.'
        : 'Ready to watch your partner’s live screen share here.';
      if (canShare) shareBtn.classList.remove('hidden');
      deactivateScreenshareView();
    }
  );
  roomCleanups.push(unsub);
}

function activateScreenshareView(isLocal, partnerName = '') {
  switchRoomPage('cinema');
  switchSourceTab('screenshare');
  document.getElementById('player-placeholder').classList.add('hidden');
  document.getElementById('screenshare-player').classList.remove('hidden');
  document.getElementById('player-overlay-controls').classList.remove('hidden');
  document.getElementById('live-stream-badge').classList.remove('hidden');
  document.getElementById('live-stream-label').textContent = isLocal ? 'LIVE · YOU' : `LIVE · ${partnerName.toUpperCase()}`;
  document.getElementById('btn-player-mute').classList.toggle('hidden', isLocal);
  updateNowWatchingBar(isLocal ? 'Sharing your screen live' : `Watching ${partnerName}'s screen live`, false);
}

function deactivateScreenshareView() {
  document.getElementById('screenshare-player').classList.add('hidden');
  document.getElementById('player-overlay-controls').classList.add('hidden');
  document.getElementById('live-stream-badge').classList.add('hidden');
  updateNowWatchingBar('Ready to watch together', false);
  const activeTab = document.querySelector('.rail-btn.active')?.dataset.source || 'youtube';
  switchSourceTab(activeTab);
}

// ─── Doodle Game & Co-Op Canvas ───
let doodleState = null;
let doodleStrokes = [];
let brushSettings = { color: '#f472b6', width: 6, isEraser: false };
let doodleCanDraw = false;
let doodleStrokesUnsub = null;

function wireDoodleControls() {
  const canvas = document.getElementById('doodle-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');

  document.querySelectorAll('.color-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.color-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      brushSettings.color = btn.dataset.color;
      brushSettings.isEraser = false;
      document.getElementById('btn-tool-eraser')?.classList.remove('active');
    });
  });

  document.querySelectorAll('.size-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.size-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      brushSettings.width = parseInt(btn.dataset.size, 10);
    });
  });

  document.getElementById('btn-mode-pictionary').addEventListener('click', () => { if (doodleState) switchDoodleMode('pictionary', doodleState); });
  document.getElementById('btn-mode-freedraw').addEventListener('click', () => { if (doodleState) switchDoodleMode('freedraw', doodleState); });

  document.getElementById('btn-tool-undo').addEventListener('click', async () => {
    if (!doodleCanDraw) return;
    await undoLastStrokeInDb(doodleStrokes, doodleState?.mode === 'freedraw' ? getCurrentUser()?.key : null);
  });
  document.getElementById('btn-tool-eraser').addEventListener('click', (e) => {
    brushSettings.isEraser = !brushSettings.isEraser;
    e.currentTarget.classList.toggle('active', brushSettings.isEraser);
  });
  document.getElementById('btn-tool-clear').addEventListener('click', async () => {
    if (!doodleCanDraw || !doodleState) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    await clearStrokesInDb(doodleState.mode === 'freedraw' ? doodleState.freeDrawVersion : doodleState.version);
  });
  document.getElementById('btn-skip-word').addEventListener('click', () => { if (doodleState?.mode === 'pictionary') skipCurrentWord(doodleState); });
  document.getElementById('btn-give-hint').addEventListener('click', async () => {
    if (doodleState?.mode === 'pictionary') {
      await revealHint();
      showToast({ title: 'Hint revealed', message: 'First letter is now visible.', duration: 2000 });
    }
  });
  document.getElementById('btn-send-drawing').addEventListener('click', () => {
    if (doodleState && doodleState.drawer === getCurrentUser()?.key && doodleState.status === 'drawing') submitDrawing();
  });

  const guessInput = document.getElementById('doodle-guess-input');
  const doGuess = async () => {
    if (!doodleState || doodleState.guesser !== getCurrentUser()?.key || doodleState.status !== 'guessing') return;
    const guess = guessInput.value.trim();
    if (!guess) return;
    guessInput.value = '';
    const ok = await submitGuess(guess, doodleState);
    if (ok) { playCelebrationChime(); }
    else {
      const fb = document.getElementById('guess-feedback');
      fb.textContent = `"${guess}" isn't it — try again.`;
      setTimeout(() => { if (fb) fb.textContent = ''; }, 2400);
    }
  };
  document.getElementById('btn-submit-guess').addEventListener('click', doGuess);
  guessInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); doGuess(); } });

  document.getElementById('btn-next-round').addEventListener('click', () => { if (doodleState) startNewGameRound(doodleState); });
  document.getElementById('btn-save-doodle').addEventListener('click', () => {
    downloadCanvasAsPng(canvas, `adam-lina-doodle-${Date.now()}.png`);
    showToast({ title: 'Drawing saved as PNG', variant: 'success', duration: 2000 });
  });
  document.getElementById('btn-reset-scores').addEventListener('click', async () => {
    const ok = await showConfirm({ title: 'Reset Doodle Game?', message: 'Clears the canvas and resets scores to 0.', confirmText: 'Reset', danger: true });
    if (ok) await resetWholeGame();
  });

  const ro = new ResizeObserver(() => {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.floor(rect.width * dpr);
    const h = Math.floor(rect.height * dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      drawStrokes(canvas, doodleStrokes);
    }
  });
  ro.observe(canvas);

  initCanvasDrawing(
    canvas,
    () => ({ ...brushSettings, canDraw: doodleCanDraw, author: getCurrentUser()?.key || '' }),
    async (strokeData) => {
      if (!doodleCanDraw || !doodleState) return;
      await pushStrokeToDb(strokeData, doodleState.mode === 'freedraw' ? doodleState.freeDrawVersion : doodleState.version);
    }
  );
}

function startDoodleSubscription() {
  const canvas = document.getElementById('doodle-canvas');
  const ctx = canvas.getContext('2d');
  let activeVersion = null;

  const unsub = initDoodleGame((state) => {
    const user = getCurrentUser();
    if (!user) return;
    const prevStatus = doodleState?.status;
    doodleState = state;
    const isFree = state.mode === 'freedraw';
    const isDrawer = state.drawer === user.key;
    const partnerName = getPartnerName();

    if (prevStatus === 'guessing' && state.status === 'correct') playCelebrationChime();

    document.getElementById('btn-mode-pictionary').classList.toggle('active', !isFree);
    document.getElementById('btn-mode-freedraw').classList.toggle('active', isFree);
    document.getElementById('doodle-score-wrap').classList.toggle('hidden', isFree);
    document.getElementById('score-adam').textContent = state.score?.adam || 0;
    document.getElementById('score-lina').textContent = state.score?.lina || 0;

    const streak = state.streak || 0;
    document.getElementById('doodle-streak-badge').classList.toggle('hidden', streak < 2);
    document.getElementById('doodle-streak').textContent = String(streak);

    doodleCanDraw = isFree || (isDrawer && state.status === 'drawing');
    document.getElementById('doodle-drawer-toolbar').classList.toggle('hidden', !doodleCanDraw);
    document.getElementById('doodle-guesser-toolbar').classList.toggle('hidden', isFree || isDrawer || state.status !== 'guessing');
    document.getElementById('btn-send-drawing').classList.toggle('hidden', isFree);
    document.getElementById('btn-skip-word').classList.toggle('hidden', isFree);
    document.getElementById('btn-give-hint').classList.toggle('hidden', isFree || state.hintRevealed);

    const ph = document.getElementById('canvas-placeholder-overlay');
    ph.classList.toggle('hidden', isFree || isDrawer || state.status !== 'drawing');
    if (!isFree && !isDrawer && state.status === 'drawing') {
      document.getElementById('placeholder-overlay-text').textContent = `${partnerName} is sketching a secret word…`;
    }

    const cel = document.getElementById('canvas-celebration-overlay');
    cel.classList.toggle('hidden', isFree || (state.status !== 'correct' && state.status !== 'failed'));
    if (!isFree && (state.status === 'correct' || state.status === 'failed')) {
      const h2 = cel.querySelector('h2');
      h2.textContent = state.status === 'correct' ? 'Correct' : 'Out of Guesses';
      h2.style.color = state.status === 'correct' ? '' : '#fb7185';
      document.getElementById('correct-word-reveal').textContent = (state.word || '').toUpperCase();
    }

    const statusText = document.getElementById('doodle-status-text');
    const extras = document.getElementById('doodle-banner-extras');
    extras.innerHTML = '';

    if (isFree) {
      statusText.textContent = `Co-op Canvas — Draw together live with ${partnerName}`;
    } else if (state.status === 'drawing') {
      statusText.innerHTML = isDrawer
        ? `Draw: <span class="secret-word-chip">${escapeText(state.word)}</span>`
        : `${partnerName} is drawing…`;
      if (state.category) extras.innerHTML = `<span class="doodle-cat-pill">${escapeText(state.category)}</span>`;
    } else if (state.status === 'guessing') {
      const rem = Math.max(0, MAX_WRONG_GUESSES - (state.wrongGuesses || 0));
      statusText.textContent = isDrawer
        ? `Waiting for ${partnerName} to guess "${state.word}" (${rem} left)`
        : `Guess ${partnerName}'s drawing (${rem} ${rem === 1 ? 'try' : 'tries'} left)`;
      document.getElementById('doodle-word-pattern').textContent = buildWordHintPattern(state.word, state.hintRevealed);
      document.getElementById('wrong-guesses-chips').innerHTML = (state.wrongWords || []).map(w => `<span class="wrong-chip">${escapeText(w)}</span>`).join('');
    } else {
      statusText.textContent = 'Roles swap next round.';
    }

    const ver = isFree ? state.freeDrawVersion : state.version;
    if (ver && ver !== activeVersion) {
      activeVersion = ver;
      if (doodleStrokesUnsub) doodleStrokesUnsub();
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      doodleStrokes = [];
      doodleStrokesUnsub = syncIncomingStrokes(ver, (strokes) => {
        doodleStrokes = strokes;
        drawStrokes(canvas, strokes);
      });
    }
  });

  roomCleanups.push(() => { unsub(); if (doodleStrokesUnsub) { doodleStrokesUnsub(); doodleStrokesUnsub = null; } });
}

// ─── Shared Watchlist + Animated Roulette Spin ───
function wireWatchlistControls() {
  const form = document.getElementById('watchlist-form');
  const titleIn = document.getElementById('watchlist-title-input');
  const catIn = document.getElementById('watchlist-cat-select');
  const linkIn = document.getElementById('watchlist-link-input');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = titleIn.value.trim();
    if (!title) return;
    await addWatchlistItem(currentWatchlistItems, { title, category: catIn.value, link: linkIn.value.trim() });
    titleIn.value = '';
    linkIn.value = '';
    showToast({ title: 'Added to Watchlist', message: title, variant: 'success', duration: 2000 });
  });

  document.querySelectorAll('#watchlist-filters .filter-chip').forEach(btn => {
    btn.addEventListener('click', () => {
      watchlistFilter = btn.dataset.filter;
      document.querySelectorAll('#watchlist-filters .filter-chip').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      renderWatchlist(currentWatchlistItems);
    });
  });

  document.getElementById('btn-spin-movie').addEventListener('click', () => {
    if (isSpinningWatchlist) return;
    const unwatched = currentWatchlistItems.filter(i => !i.watched);
    if (unwatched.length === 0) {
      showToast({ title: 'No unwatched titles yet', message: 'Add some movies or shows first.' });
      return;
    }
    if (unwatched.length === 1) {
      playCelebrationChime();
      renderWatchlist(currentWatchlistItems, unwatched[0].id);
      showToast({ title: `Tonight's Pick: ${unwatched[0].title}`, message: unwatched[0].category, variant: 'love', duration: 5000 });
      return;
    }

    // Animated ease-out roulette scan across unwatched items
    isSpinningWatchlist = true;
    const winner = unwatched[Math.floor(Math.random() * unwatched.length)];
    const totalSteps = 12;
    let step = 0;

    function tick() {
      step++;
      const candidate = step === totalSteps ? winner : unwatched[step % unwatched.length];
      playSoftTap();
      renderWatchlist(currentWatchlistItems, step === totalSteps ? winner.id : null, step < totalSteps ? candidate.id : null);

      if (step < totalSteps) {
        const delay = 65 + Math.pow(step, 1.55) * 8;
        setTimeout(tick, delay);
      } else {
        isSpinningWatchlist = false;
        playCelebrationChime();
        showToast({ title: `Tonight's Pick: ${winner.title}`, message: winner.category, variant: 'love', duration: 5500 });
      }
    }
    tick();
  });
}

function startWatchlistSubscription() {
  const unsub = watchWatchlist((items) => { currentWatchlistItems = items; renderWatchlist(items); });
  roomCleanups.push(unsub);
}

function renderWatchlist(items, highlightedId = null, scanningId = null) {
  const container = document.getElementById('watchlist-items');
  const user = getCurrentUser();
  if (!container) return;

  const filtered = items.filter(i => watchlistFilter === 'unwatched' ? !i.watched : watchlistFilter === 'watched' ? i.watched : true);
  if (filtered.length === 0) {
    container.innerHTML = `<div class="empty-state"><p>${watchlistFilter === 'watched' ? 'No watched titles yet.' : 'Add movies and shows you want to watch together.'}</p></div>`;
    return;
  }

  container.innerHTML = '';
  filtered.forEach(item => {
    const loved = Array.isArray(item.lovedBy) ? item.lovedBy : [];
    const iLoved = user && loved.includes(user.key);
    const ytId = item.link ? extractYouTubeId(item.link) : null;

    const row = document.createElement('div');
    row.className = `watchlist-item ${item.watched ? 'is-watched' : ''} ${item.id === highlightedId ? 'is-picked' : ''} ${item.id === scanningId ? 'is-scanning' : ''}`;
    row.innerHTML = `
      <button type="button" class="wl-check">${item.watched ? '✓' : ''}</button>
      <div class="wl-main">
        <div class="wl-title">${escapeText(item.title)}</div>
        <div class="wl-meta"><span class="wl-cat">${escapeText(item.category || 'Movie')}</span><span>by ${escapeText(item.addedByName || '')}</span></div>
      </div>
      <div class="wl-actions">
        ${ytId ? `<button type="button" class="wl-btn wl-play">Play</button>` : (item.link ? `<a class="wl-btn" href="${escapeText(item.link)}" target="_blank" rel="noopener">Open</a>` : '')}
        <button type="button" class="wl-btn wl-love ${iLoved ? 'loved' : ''}">♥ ${loved.length}</button>
        <button type="button" class="wl-btn delete wl-del">&times;</button>
      </div>
    `;
    row.querySelector('.wl-check').addEventListener('click', () => toggleWatchlistWatched(currentWatchlistItems, item.id));
    row.querySelector('.wl-love').addEventListener('click', () => toggleWatchlistLove(currentWatchlistItems, item.id));
    row.querySelector('.wl-del').addEventListener('click', () => removeWatchlistItem(currentWatchlistItems, item.id));
    const playBtn = row.querySelector('.wl-play');
    if (playBtn && ytId) {
      playBtn.addEventListener('click', () => {
        switchSourceTab('youtube');
        setWatchSubMode('youtube');
        document.getElementById('youtube-url').value = `https://youtube.com/watch?v=${ytId}`;
        playYouTubeVideo(ytId, 0, true, false);
      });
    }
    container.appendChild(row);
  });
}

// ─── Cozy Ambient Sound Mixer UI ───
function wireAmbienceControls() {
  const ambBtn = document.getElementById('btn-ambience');
  const ambPop = document.getElementById('ambience-popover');
  const presetsWrap = document.getElementById('ambience-presets');
  const slidersWrap = document.getElementById('ambience-sliders');
  const muteBtn = document.getElementById('btn-ambience-mute');
  const activeDot = document.getElementById('ambience-active-dot');

  if (!ambBtn || !ambPop) return;

  function syncAmbienceUI() {
    const cur = getAmbientLevels();
    const playing = isAnyAmbientActive();
    ambBtn.classList.toggle('is-playing', playing);
    activeDot?.classList.toggle('hidden', !playing);
    muteBtn.classList.toggle('muted', isAmbientMasterMuted());
    muteBtn.textContent = isAmbientMasterMuted() ? 'Unmute' : 'Mute';

    AMBIENT_CHANNELS.forEach(ch => {
      const slider = document.getElementById(`amb-slider-${ch.id}`);
      const valEl = document.getElementById(`amb-val-${ch.id}`);
      if (slider) slider.value = String(cur[ch.id] || 0);
      if (valEl) valEl.textContent = `${cur[ch.id] || 0}%`;
    });
  }

  // Render quick presets
  presetsWrap.innerHTML = '';
  AMBIENT_PRESETS.forEach(preset => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ambience-preset-btn';
    btn.textContent = preset.name;
    btn.addEventListener('click', () => {
      if (isAmbientMasterMuted() && preset.id !== 'off') toggleAmbientMasterMute();
      applyAmbientPreset(preset.levels);
      presetsWrap.querySelectorAll('.ambience-preset-btn').forEach(b => b.classList.remove('active'));
      if (preset.id !== 'off') btn.classList.add('active');
      syncAmbienceUI();
    });
    presetsWrap.appendChild(btn);
  });

  // Render 4 independent volume sliders
  slidersWrap.innerHTML = '';
  AMBIENT_CHANNELS.forEach(ch => {
    const row = document.createElement('div');
    row.className = 'ambience-channel-row';
    row.innerHTML = `
      <div class="ambience-channel-head">
        <span class="ambience-ch-title">
          <span class="ambience-ch-dot" style="background:${ch.color}"></span>
          <span>${escapeText(ch.name)}</span>
        </span>
        <span class="ambience-ch-val" id="amb-val-${ch.id}">0%</span>
      </div>
      <input type="range" min="0" max="100" value="0" class="ambience-range" id="amb-slider-${ch.id}" aria-label="${escapeText(ch.name)}" />
    `;
    const slider = row.querySelector('input');
    slider.addEventListener('input', () => {
      if (isAmbientMasterMuted() && Number(slider.value) > 0) toggleAmbientMasterMute();
      setAmbientLevel(ch.id, Number(slider.value));
      presetsWrap.querySelectorAll('.ambience-preset-btn').forEach(b => b.classList.remove('active'));
      syncAmbienceUI();
    });
    slidersWrap.appendChild(row);
  });

  muteBtn.addEventListener('click', () => {
    toggleAmbientMasterMute();
    syncAmbienceUI();
  });

  ambBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    document.getElementById('status-popover')?.classList.add('hidden');
    document.getElementById('settings-popover')?.classList.add('hidden');
    ambPop.classList.toggle('hidden');
  });

  syncAmbienceUI();
}

// ─── Dedicated Music Lounge: Browse, Liked Songs, Playlists & Shared Queue ───
let activeMusicTab = 'browse';
let activeSearchType = 'all';
let lastSearchQuery = '';
let likedTracksCache = [];
let likedTotal = 0;
let likedNextOffset = 0;
let likedHasMore = false;
let likedLoadedOnce = false;
let playlistsCache = [];
let playlistsLoadedOnce = false;
let pendingOpenMusicAfterAuth = false;
let livePlayerState = null;
let isSeekingScrubBar = false;
let lastPlayerVolume = 75;
let playerMuted = false;
let playerTickerInterval = null;
let playerInitStarted = false;
let lastHandledRemoteCmdId = '';
let guestAudio = null;
let guestAudioTrack = null;
let hostLibrarySyncedOnce = false;
let liveMusicStreamActive = false;
let liveMusicStreamHostName = '';

async function playAudiblePreviewForTrack(item) {
  if (!item?.title) return false;
  if (item.previewUrl) {
    return playGuestAudioTrack(item);
  }
  const q = `${item.title} ${item.artist || ''}`.trim();
  const res = await searchPublicMusicCatalog(q);
  const match = res.ok ? (res.data?.tracks || []).find(t => t.previewUrl) : null;
  if (match) {
    return playGuestAudioTrack({
      ...item,
      previewUrl: match.previewUrl,
      thumbnail: item.thumbnail || match.thumbnail
    });
  }
  return false;
}

function updateStreamHostButtonUI(statusText = '') {
  const btn = document.getElementById('btn-stream-music-audio');
  const txt = document.getElementById('stream-audio-btn-text');
  if (!btn) return;
  const streaming = isHostingMusicStream();
  btn.classList.toggle('is-streaming', streaming);
  if (txt) {
    txt.textContent = statusText || (streaming ? 'Streaming Live' : 'Stream Audio');
  }
}

function unlockLiveMusicAudioPlayback() {
  const audioEl = document.getElementById('live-music-stream-audio');
  const unlockBtn = document.getElementById('btn-unlock-live-audio');
  const textEl = document.getElementById('live-audio-listener-text');
  if (!audioEl || !audioEl.srcObject) return;

  audioEl.muted = playerMuted;
  audioEl.volume = (lastPlayerVolume || 75) / 100;
  audioEl.play()
    .then(() => {
      unlockBtn?.classList.add('hidden');
      if (textEl) textEl.textContent = `Listening live with ${liveMusicStreamHostName || getPartnerName() || 'Partner'} · Stereo`;
      renderInteractivePlayerDeck();
    })
    .catch(() => {
      unlockBtn?.classList.remove('hidden');
      if (textEl) textEl.textContent = `${liveMusicStreamHostName || getPartnerName() || 'Partner'} is streaming live music`;
    });
}

function stopGuestAudio() {
  if (guestAudio) {
    try { guestAudio.pause(); } catch { /* ignore */ }
    guestAudio.src = '';
  }
  guestAudioTrack = null;
}

function playGuestAudioTrack(item) {
  if (!item?.previewUrl) return false;
  if (!guestAudio) {
    guestAudio = new Audio();
    guestAudio.volume = (lastPlayerVolume || 75) / 100;
    guestAudio.addEventListener('timeupdate', () => renderInteractivePlayerDeck());
    guestAudio.addEventListener('ended', () => renderInteractivePlayerDeck());
    guestAudio.addEventListener('play', () => renderInteractivePlayerDeck());
    guestAudio.addEventListener('pause', () => renderInteractivePlayerDeck());
  }
  guestAudioTrack = {
    id: item.id,
    title: item.title,
    artist: item.artist || '',
    thumbnail: item.thumbnail || '',
    url: item.url || '',
    previewUrl: item.previewUrl,
    durationMs: 30000
  };
  guestAudio.src = item.previewUrl;
  guestAudio.currentTime = 0;
  guestAudio.play().catch(() => {});
  renderInteractivePlayerDeck();
  return true;
}

async function preloadAndShareHostLibrary() {
  if (hostLibrarySyncedOnce) return;
  if (!isSpotifyLinked() || !hasSpotifyLibraryScopes()) return;
  hostLibrarySyncedOnce = true;

  try {
    const [likedRes, plRes] = await Promise.all([
      fetchMyLikedTracks(0, 25, false),
      fetchMyPlaylists(0, 16, false)
    ]);
    const payload = {};
    if (likedRes.ok && likedRes.data?.items?.length) {
      likedLoadedOnce = true;
      likedTotal = likedRes.data.total;
      likedNextOffset = likedRes.data.nextOffset;
      likedHasMore = likedRes.data.hasMore;
      likedTracksCache = likedRes.data.items;
      payload.liked = likedRes.data.items;
      if (activeMusicTab === 'liked') renderLikedTracksList();
    }
    if (plRes.ok && plRes.data?.items?.length) {
      playlistsLoadedOnce = true;
      playlistsCache = plRes.data.items;
      payload.playlists = plRes.data.items;
      if (activeMusicTab === 'playlists') renderPlaylistsGrid();
    }
    if (payload.liked || payload.playlists) {
      await publishSharedRoomLibrary(payload);
    }
  } catch { /* ignore */ }
}

async function handleIncomingRemoteCommand(cmd) {
  if (!cmd || !cmd.id || cmd.id === lastHandledRemoteCmdId) return;
  const user = getCurrentUser();
  if (!user || cmd.by === user.key) return;
  // Ignore stale commands older than 15 seconds
  if (cmd.ts && (Date.now() - cmd.ts) > 15000) {
    lastHandledRemoteCmdId = cmd.id;
    return;
  }
  if (!isSpotifyLinked() || !hasSpotifyPlaybackScopes()) return;
  lastHandledRemoteCmdId = cmd.id;

  const partnerLabel = cmd.byName || getPartnerName() || 'Partner';
  if (cmd.action === 'toggle') {
    await toggleSpotifyPlayPause();
    showToast({ title: `${partnerLabel} toggled playback`, duration: 1800 });
  } else if (cmd.action === 'next') {
    await skipSpotifyNext();
    showToast({ title: `${partnerLabel} skipped to next`, duration: 1800 });
  } else if (cmd.action === 'prev') {
    await skipSpotifyPrevious();
    showToast({ title: `${partnerLabel} went to previous`, duration: 1800 });
  } else if (cmd.action === 'seek' && typeof cmd.positionMs === 'number') {
    await seekSpotifyPosition(cmd.positionMs);
  } else if (cmd.action === 'play' && cmd.item) {
    const it = cmd.item;
    if (it.source === 'public' || String(it.id || '').startsWith('pub_')) {
      // Look up matching full Spotify track so host plays full song!
      const q = `${it.title || ''} ${it.artist || ''}`.trim();
      const sRes = await searchSpotifyCatalog(q, 'track');
      const match = sRes.ok ? sRes.data?.tracks?.[0] : null;
      if (match) {
        await playSpotifyEverywhere(match);
        showToast({ title: `${partnerLabel} picked ${match.title}`, variant: 'success', duration: 2400 });
      }
    } else {
      await startFullSpotifyPlayback({ type: it.type || 'track', id: it.id });
      showToast({ title: `${partnerLabel} picked ${it.title || 'a song'}`, variant: 'success', duration: 2400 });
    }
  }
}

const SPOTIFY_ICON_SVG = `<svg width="13" height="13" viewBox="0 0 24 24" fill="#1DB954" aria-hidden="true"><path d="M12 2C6.477 2 2 6.477 2 12s4.477 10 10 10 10-4.477 10-10S17.523 2 12 2zm4.586 14.424a.622.622 0 0 1-.857.207c-2.348-1.435-5.304-1.76-8.785-.964a.622.622 0 1 1-.277-1.215c3.809-.87 7.076-.496 9.713 1.115a.623.623 0 0 1 .206.857zm1.223-2.722a.78.78 0 0 1-1.072.257c-2.687-1.652-6.785-2.131-9.965-1.166a.78.78 0 0 1-.973-.519.781.781 0 0 1 .519-.972c3.632-1.102 8.147-.568 11.234 1.328a.78.78 0 0 1 .257 1.072zm.105-2.835C14.692 8.95 9.375 8.775 6.297 9.71a.937.937 0 1 1-.543-1.794c3.532-1.072 9.404-.865 13.115 1.338a.937.937 0 0 1-.955 1.613z"/></svg>`;

function onMusicPageEntered() {
  ensureFullWebPlayerReady();
  if (activeMusicTab === 'liked') {
    ensureLikedTracksLoaded(false);
  } else if (activeMusicTab === 'playlists') {
    ensurePlaylistsLoaded(false);
  }
}

async function ensureFullWebPlayerReady() {
  syncPlayerUpgradeBar();
  if (!isSpotifyLinked() || !hasSpotifyPlaybackScopes()) return;
  if (playerInitStarted) return;
  playerInitStarted = true;

  const badge = document.getElementById('player-device-badge');
  if (badge) badge.textContent = 'Connecting full Spotify player…';

  const res = await initSpotifyWebPlayer({
    onReady: () => {
      syncPlayerUpgradeBar();
      refreshSpotifyDeviceList();
      fetchSpotifyPlaybackState();
    },
    onError: (err) => {
      if (err?.premiumRequired) {
        document.getElementById('spotify-embed-fallback')?.classList.remove('hidden');
      }
      showToast({ title: err.title || 'Spotify Player', message: err.message, variant: 'error', duration: 6000 });
    }
  });

  if (!res.ready) {
    playerInitStarted = false;
    refreshSpotifyDeviceList();
  }
}

function syncPlayerUpgradeBar() {
  const upgradeBar = document.getElementById('full-player-upgrade-bar');
  const embedBox = document.getElementById('spotify-embed-fallback');
  const embedBtn = document.getElementById('btn-toggle-embed-fallback');
  const deviceWrap = document.getElementById('spotify-device-select');
  const refreshDevBtn = document.getElementById('btn-refresh-devices');
  const linked = isSpotifyLinked();
  const hasPlayback = linked && hasSpotifyPlaybackScopes();

  // Only show upgrade bar to a user who ALREADY linked Spotify with older scopes
  upgradeBar?.classList.toggle('hidden', !linked || hasPlayback);

  // Keep device dropdown visible only when user has Spotify playback controls
  deviceWrap?.classList.toggle('hidden', !hasPlayback);
  refreshDevBtn?.classList.toggle('hidden', !hasPlayback);

  // For unlinked guests (e.g. Lina on phone/PC), automatically show the Spotify Embed whenever a Spotify song is active
  const cur = currentSpotifyRoom.current;
  const isSpotifyTrack = Boolean(cur && cur.id && cur.source !== 'public' && !String(cur.id).startsWith('pub_'));
  if (!hasPlayback && isSpotifyTrack) {
    embedBox?.classList.remove('hidden');
    if (embedBtn) embedBtn.textContent = 'Hide Embed';
  }
}

async function refreshSpotifyDeviceList() {
  const select = document.getElementById('spotify-device-select');
  if (!select || !isSpotifyLinked() || !hasSpotifyPlaybackScopes()) return;

  const info = getSpotifyWebPlayerInfo();
  const res = await fetchSpotifyDevices();
  const devices = res.ok ? res.data : [];

  select.innerHTML = '';
  const seenIds = new Set();

  if (info.ready && info.deviceId) {
    seenIds.add(info.deviceId);
    const opt = document.createElement('option');
    opt.value = info.deviceId;
    opt.textContent = "This Browser (Adam & Lina's Space)";
    select.appendChild(opt);
  }

  devices.forEach(d => {
    if (!d.id || seenIds.has(d.id)) return;
    seenIds.add(d.id);
    const opt = document.createElement('option');
    opt.value = d.id;
    opt.textContent = `${d.name}${d.is_active ? ' · Active' : ''}`;
    select.appendChild(opt);
  });

  if (select.options.length === 0) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = 'No Spotify device found';
    select.appendChild(opt);
  } else {
    const target = info.activeTargetDeviceId || select.options[0].value;
    select.value = target;
    setActiveSpotifyDevice(select.value);
  }
}

async function playSpotifyEverywhere(item, { uris = null } = {}) {
  if (!item || !item.id || !item.type) return;
  playSoftTap();

  const isPublic = item.source === 'public' || String(item.id).startsWith('pub_');

  // If guest picked a public Browse track, play its audio natively inside the vertical player with ZERO login!
  if (isPublic && !hasSpotifyPlaybackScopes()) {
    playGuestAudioTrack(item);
    await playSpotifyInRoom(
      { type: 'track', id: item.id, url: item.url || '' },
      { title: item.title, artist: item.artist || '', thumbnail: item.thumbnail || '', source: 'public', previewUrl: item.previewUrl || '', durationMs: item.durationMs || 30000 }
    );
    if (currentSpotifyRoom.hostKey) {
      sendRoomRemoteCommand('play', { item: { id: item.id, type: 'track', title: item.title, artist: item.artist || '', source: 'public' } });
    }
    showToast({ title: 'Playing', message: item.title, variant: 'success', duration: 2000 });
    return;
  }

  stopGuestAudio();

  // Always update shared room so partner sees & can listen too
  await playSpotifyInRoom(
    { type: item.type, id: item.id, url: item.url },
    { title: item.title, artist: item.artist || '', thumbnail: item.thumbnail || '', durationMs: item.durationMs || 0 }
  );

  // If user has Spotify linked with full playback scopes, stream full song in our custom player!
  if (isSpotifyLinked() && hasSpotifyPlaybackScopes()) {
    const res = await startFullSpotifyPlayback({
      type: item.type,
      id: item.id,
      uris: uris || undefined
    });
    if (!res.ok) {
      if (res.error.needsScopes) {
        syncPlayerUpgradeBar();
        showToast({ title: res.error.title, message: res.error.message, variant: 'error', duration: 5500 });
      } else if (res.error.premiumRequired) {
        document.getElementById('spotify-embed-fallback')?.classList.remove('hidden');
        showToast({ title: res.error.title, message: res.error.message, variant: 'error', duration: 6000 });
      } else {
        showToast({ title: res.error.title, message: res.error.message, variant: 'error', duration: 5000 });
      }
      return;
    }
    setTimeout(() => {
      if (!getSpotifyWebPlayerInfo().ready) fetchSpotifyPlaybackState();
    }, 600);
    showToast({ title: 'Playing full track', message: item.title, variant: 'success', duration: 2200 });
  } else {
    // Guest without Spotify login: never ask for email!
    // 1. If partner is streaming live audio, let partner's Spotify play the full song over WebRTC!
    if (liveMusicStreamActive && currentSpotifyRoom.hostKey) {
      await sendRoomRemoteCommand('play', { item: { id: item.id, type: item.type, title: item.title, artist: item.artist || '' } });
      showToast({ title: `Playing live with ${currentSpotifyRoom.hostName || 'Partner'}`, message: item.title, variant: 'success', duration: 2200 });
    } else {
      // 2. Otherwise ALSO play audible preview immediately on Lina's own speakers so she NEVER hears silence!
      if (currentSpotifyRoom.hostKey) {
        sendRoomRemoteCommand('play', { item: { id: item.id, type: item.type, title: item.title, artist: item.artist || '' } });
      }
      const playedLocally = await playAudiblePreviewForTrack(item);
      document.getElementById('spotify-embed-fallback')?.classList.remove('hidden');
      const embedBtn = document.getElementById('btn-toggle-embed-fallback');
      if (embedBtn) embedBtn.textContent = 'Hide Embed';
      if (playedLocally) {
        showToast({ title: 'Playing audio', message: `${item.title} (ask ${currentSpotifyRoom.hostName || 'Adam'} to tap Stream Audio for full live songs)`, duration: 3600 });
      } else {
        showToast({ title: 'Loaded in Spotify player below', message: item.title, variant: 'success', duration: 2400 });
      }
    }
  }
}

function renderInteractivePlayerDeck() {
  const artImg = document.getElementById('deck-track-art');
  const artFallback = document.getElementById('deck-art-fallback');
  const artWrap = document.getElementById('deck-art-wrap');
  const artAmbient = document.getElementById('deck-art-ambient');
  const titleEl = document.getElementById('spotify-room-title');
  const artistEl = document.getElementById('spotify-room-by');
  const badgeEl = document.getElementById('player-device-badge');
  const dotEl = document.getElementById('deck-status-dot');
  const openLink = document.getElementById('spotify-room-open-link');
  const playIcon = document.getElementById('icon-sp-play');
  const pauseIcon = document.getElementById('icon-sp-pause');
  const shuffleBtn = document.getElementById('btn-sp-shuffle');
  const repeatBtn = document.getElementById('btn-sp-repeat');
  const repeatDot = document.getElementById('repeat-one-dot');
  const elapsedEl = document.getElementById('player-time-elapsed');
  const totalEl = document.getElementById('player-time-total');
  const seekBar = document.getElementById('player-seek-bar');
  const syncRoomBtn = document.getElementById('btn-sync-room-track');

  const sdkTrack = livePlayerState?.track;
  const roomCur = currentSpotifyRoom.current;
  const info = getSpotifyWebPlayerInfo();
  const isGuestAudioActive = Boolean(guestAudio && guestAudioTrack);
  const isPlaying = isGuestAudioActive
    ? !guestAudio.paused
    : livePlayerState
      ? Boolean(livePlayerState.isPlaying)
      : Boolean(roomCur?.isPlaying);

  const displayTrack = isGuestAudioActive
    ? guestAudioTrack
    : (sdkTrack || (roomCur ? {
      id: roomCur.id,
      title: roomCur.title,
      artist: roomCur.artist || (roomCur.startedByName ? `Started by ${roomCur.startedByName}` : 'Shared Music Lounge'),
      thumbnail: roomCur.thumbnail || '',
      url: roomCur.url || `https://open.spotify.com/${roomCur.type}/${roomCur.id}`
    } : null));

  if (titleEl) titleEl.textContent = displayTrack?.title || 'Ready to Play';
  if (artistEl) artistEl.textContent = displayTrack?.artist || 'Browse, Liked Songs, or Playlists below';
  if (openLink) {
    if (displayTrack?.url) {
      openLink.href = displayTrack.url;
      openLink.classList.remove('hidden');
    } else {
      openLink.classList.add('hidden');
    }
  }

  if (displayTrack?.thumbnail && artImg) {
    artImg.src = displayTrack.thumbnail;
    artImg.classList.remove('hidden');
    artFallback?.classList.add('hidden');
    if (artAmbient) {
      artAmbient.style.backgroundImage = `url("${displayTrack.thumbnail}")`;
      artAmbient.style.opacity = isPlaying ? '0.32' : '0.18';
    }
  } else {
    artImg?.classList.add('hidden');
    artFallback?.classList.remove('hidden');
    if (artAmbient) {
      artAmbient.style.backgroundImage = 'none';
      artAmbient.style.opacity = '0';
    }
  }

  // Highlight active playing track in visible track rows
  const activeTrackId = displayTrack?.id || '';
  document.querySelectorAll('.music-track-row[data-track-id]').forEach(el => {
    el.classList.toggle('is-active-track', Boolean(activeTrackId && el.dataset.trackId === activeTrackId));
  });

  artWrap?.classList.toggle('is-playing', isPlaying);
  dotEl?.classList.toggle('is-live', isPlaying || info.ready || Boolean(currentSpotifyRoom.hostName));

  if (badgeEl) {
    if (isGuestAudioActive) {
      badgeEl.textContent = isPlaying ? 'Playing in Music Lounge' : 'Paused · Music Lounge';
    } else if (livePlayerState?.isPlaying) {
      badgeEl.textContent = livePlayerState?.deviceName
        ? `Playing on ${livePlayerState.deviceName}`
        : 'Playing full track · In Browser';
    } else if (info.ready) {
      badgeEl.textContent = 'Full Browser Player Ready';
    } else if (isSpotifyLinked() && !hasSpotifyPlaybackScopes()) {
      badgeEl.textContent = 'Click Enable Full Player above';
    } else if (currentSpotifyRoom.hostName && roomCur) {
      badgeEl.textContent = isPlaying
        ? `Live with ${currentSpotifyRoom.hostName}`
        : `Hosted by ${currentSpotifyRoom.hostName} · Paused`;
    } else if (currentSpotifyRoom.hostName) {
      badgeEl.textContent = `Hosted by ${currentSpotifyRoom.hostName}`;
    } else if (roomCur?.startedByName) {
      badgeEl.textContent = `Room song by ${roomCur.startedByName}`;
    } else {
      badgeEl.textContent = 'Pick any song below to play';
    }
  }

  // Show "Play Room Song" shortcut only for linked hosts when partner started a different track
  const showSyncBtn = Boolean(
    isSpotifyLinked() &&
    hasSpotifyPlaybackScopes() &&
    roomCur?.id &&
    roomCur.source !== 'public' &&
    sdkTrack?.id !== roomCur.id
  );
  syncRoomBtn?.classList.toggle('hidden', !showSyncBtn);

  playIcon?.classList.toggle('hidden', isPlaying);
  pauseIcon?.classList.toggle('hidden', !isPlaying);
  shuffleBtn?.classList.toggle('is-active', Boolean(livePlayerState?.shuffle));

  const rep = livePlayerState?.repeatMode || 'off';
  repeatBtn?.classList.toggle('is-active', rep !== 'off');
  if (repeatBtn) repeatBtn.title = rep === 'track' ? 'Repeat: One' : rep === 'context' ? 'Repeat: All' : 'Repeat: Off';
  repeatDot?.classList.toggle('hidden', rep !== 'track');

  // Update progress bar & times (supports SDK, native guest audio, AND live synced host progress!)
  let durationMs = 0;
  let posMs = 0;
  if (isGuestAudioActive) {
    durationMs = Math.round((guestAudio.duration || 30) * 1000);
    posMs = Math.round((guestAudio.currentTime || 0) * 1000);
  } else if (livePlayerState) {
    durationMs = livePlayerState.durationMs || 0;
    posMs = livePlayerState.positionMs || 0;
    if (livePlayerState.isPlaying && livePlayerState.updatedAt) {
      posMs = Math.min(durationMs, posMs + (Date.now() - livePlayerState.updatedAt));
    }
  } else if (roomCur) {
    durationMs = roomCur.durationMs || 0;
    posMs = roomCur.positionMs || 0;
    if (roomCur.isPlaying && roomCur.syncedAt) {
      posMs = Math.min(durationMs, posMs + (Date.now() - roomCur.syncedAt));
    }
  }

  if (!isSeekingScrubBar) {
    if (elapsedEl) elapsedEl.textContent = formatTrackDuration(posMs);
    if (totalEl) totalEl.textContent = formatTrackDuration(durationMs);
    if (seekBar) {
      seekBar.value = durationMs > 0 ? String(Math.round((posMs / durationMs) * 1000)) : '0';
      seekBar.disabled = durationMs <= 0;
    }
  }
}

function triggerSpotifyReconnect() {
  const cid = currentSpotifyRoom.clientId || getSavedSpotifyClientId();
  if (!cid) {
    document.getElementById('spotify-oauth-card')?.classList.remove('hidden');
    document.getElementById('spotify-client-id-input')?.focus();
    showToast({ title: 'Enter Client ID first', message: 'Paste your Spotify Client ID in Link Spotify.', variant: 'error' });
    return;
  }
  startSpotifyPKCELogin(cid).catch(err => {
    showToast({ title: 'Spotify connect error', message: err.message, variant: 'error', duration: 6000 });
  });
}

function renderMusicConnectPrompt(container, { title, desc, buttonLabel = 'Connect Spotify' }) {
  container.innerHTML = `
    <div class="music-state-box">
      <div class="music-state-title">${SPOTIFY_ICON_SVG}<span>${escapeText(title)}</span></div>
      <p>${escapeText(desc)}</p>
      <button type="button" class="btn-spotify-action music-state-cta">${escapeText(buttonLabel)}</button>
    </div>
  `;
  container.querySelector('.music-state-cta')?.addEventListener('click', () => {
    if (isSpotifyLinked() || currentSpotifyRoom.clientId || getSavedSpotifyClientId()) {
      triggerSpotifyReconnect();
    } else {
      document.getElementById('spotify-oauth-card')?.classList.remove('hidden');
      document.getElementById('spotify-client-id-input')?.focus();
    }
  });
}

function createSpotifyTrackRow(item, contextTracks = null) {
  const row = document.createElement('div');
  const activeId = livePlayerState?.track?.id || currentSpotifyRoom.current?.id || '';
  row.className = `music-track-row ${activeId && activeId === item.id ? 'is-active-track' : ''}`;
  row.dataset.trackId = item.id || '';
  const badge = item.type === 'track'
    ? (item.durationMs ? formatTrackDuration(item.durationMs) : 'Track')
    : item.type === 'album'
      ? (item.subtitle || 'Album')
      : (item.trackCount != null ? `${item.trackCount} songs` : 'Playlist');

  row.innerHTML = `
    <div class="music-row-art-wrap">
      ${item.thumbnail ? `<img class="music-row-art" src="${escapeText(item.thumbnail)}" alt="" loading="lazy" />` : `<div class="music-row-art music-art-placeholder">${SPOTIFY_ICON_SVG}</div>`}
      <button type="button" class="music-art-play-overlay" title="Play full song" aria-label="Play ${escapeText(item.title)}">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>
      </button>
    </div>
    <div class="music-row-info">
      <div class="music-row-title">${escapeText(item.title)}</div>
      <div class="music-row-sub">${escapeText(item.artist || item.album || 'Spotify')}</div>
    </div>
    <span class="music-row-meta">${escapeText(badge)}</span>
    <div class="music-row-actions">
      <button type="button" class="music-act-btn queue-btn" title="Add to Shared Queue">+</button>
      <a href="${escapeText(item.url)}" target="_blank" rel="noopener noreferrer" class="music-act-btn open-sp-btn" title="Open on Spotify">${SPOTIFY_ICON_SVG}</a>
    </div>
  `;

  const doPlay = async () => {
    let uris = null;
    if (item.type === 'track' && Array.isArray(contextTracks) && contextTracks.length > 1) {
      const idx = contextTracks.findIndex(t => t.id === item.id);
      if (idx >= 0) {
        uris = contextTracks.slice(idx, idx + 20).map(t => `spotify:track:${t.id}`);
      }
    }
    await playSpotifyEverywhere(item, { uris });
  };

  row.addEventListener('click', (e) => {
    if (e.target.closest('.queue-btn') || e.target.closest('.open-sp-btn')) return;
    doPlay();
  });
  row.querySelector('.music-art-play-overlay')?.addEventListener('click', (e) => { e.stopPropagation(); doPlay(); });
  row.querySelector('.queue-btn')?.addEventListener('click', async (e) => {
    e.stopPropagation();
    playSoftTap();
    await addToSpotifyQueue(
      currentSpotifyRoom.queue,
      { type: item.type, id: item.id, url: item.url },
      { title: item.artist ? `${item.title} — ${item.artist}` : item.title, thumbnail: item.thumbnail }
    );
    showToast({ title: 'Added to Shared Queue', message: item.title, variant: 'success', duration: 2000 });
  });

  return row;
}

function switchMusicBrowserTab(tab) {
  activeMusicTab = tab;
  document.querySelectorAll('#music-browser-tabs .music-tab-btn').forEach(b => {
    const active = b.dataset.musicTab === tab;
    b.classList.toggle('active', active);
    b.setAttribute('aria-selected', String(active));
  });
  ['browse', 'liked', 'playlists', 'queue'].forEach(t => {
    document.getElementById(`music-pane-${t}`)?.classList.toggle('hidden', t !== tab);
  });

  if (tab === 'liked') ensureLikedTracksLoaded(false);
  if (tab === 'playlists') ensurePlaylistsLoaded(false);
}

async function runSpotifyBrowseSearch(query) {
  const resultsEl = document.getElementById('music-browse-results');
  if (!resultsEl) return;

  const clean = (query || '').trim();
  lastSearchQuery = clean;
  if (!clean) {
    resultsEl.innerHTML = '<div class="music-state-box"><p>Search any artist, song, album, or tap a vibe above to browse Spotify together.</p></div>';
    return;
  }

  // If user is not linked to Spotify, seamlessly browse public catalog (ZERO email / login required!)
  if (!isSpotifyLinked()) {
    resultsEl.innerHTML = '<div class="music-state-box"><p>Searching music…</p></div>';
    const pubRes = await searchPublicMusicCatalog(clean);
    if (!pubRes.ok) {
      resultsEl.innerHTML = `<div class="music-state-box is-error"><p>${escapeText(pubRes.error.message)}</p></div>`;
      return;
    }
    const pubTracks = pubRes.data?.tracks || [];
    if (pubTracks.length === 0) {
      resultsEl.innerHTML = `<div class="music-state-box"><p>No songs found for "${escapeText(clean)}".</p></div>`;
      return;
    }
    resultsEl.innerHTML = '';
    pubTracks.forEach(item => resultsEl.appendChild(createSpotifyTrackRow(item, pubTracks)));
    return;
  }

  resultsEl.innerHTML = '<div class="music-state-box"><p>Searching Spotify…</p></div>';
  const res = await searchSpotifyCatalog(clean, activeSearchType);
  if (!res.ok) {
    if (res.error.needsReauth) {
      renderMusicConnectPrompt(resultsEl, { title: res.error.title, desc: res.error.message, buttonLabel: 'Reconnect Spotify' });
      syncSpotifyAccountUI();
    } else {
      resultsEl.innerHTML = `<div class="music-state-box is-error"><p><strong>${escapeText(res.error.title)}:</strong> ${escapeText(res.error.message)}</p></div>`;
    }
    return;
  }

  const { tracks = [], albums = [], playlists = [] } = res.data;
  const totalFound = tracks.length + albums.length + playlists.length;
  if (totalFound === 0) {
    resultsEl.innerHTML = `<div class="music-state-box"><p>No Spotify results found for "${escapeText(clean)}".</p></div>`;
    return;
  }

  resultsEl.innerHTML = '';
  const appendSection = (heading, list) => {
    if (!list.length) return;
    if (activeSearchType === 'all') {
      const h = document.createElement('div');
      h.className = 'music-section-label';
      h.textContent = heading;
      resultsEl.appendChild(h);
    }
    list.forEach(item => resultsEl.appendChild(createSpotifyTrackRow(item)));
  };

  appendSection('Songs', tracks);
  appendSection('Albums', albums);
  appendSection('Playlists', playlists);
}

function renderLikedTracksList() {
  const container = document.getElementById('music-liked-results');
  const filterVal = (document.getElementById('liked-filter-input')?.value || '').trim().toLowerCase();
  const loadMoreWrap = document.getElementById('liked-load-more-wrap');
  const badge = document.getElementById('liked-total-badge');
  if (!container) return;

  const usingShared = !isSpotifyLinked();
  const sourceList = usingShared ? (currentSpotifyRoom.sharedLiked || []) : likedTracksCache;

  if (badge) {
    const countVal = usingShared ? sourceList.length : (likedTotal || sourceList.length);
    badge.textContent = String(countVal);
    badge.classList.toggle('hidden', countVal === 0);
  }

  const filtered = filterVal
    ? sourceList.filter(t =>
      t.title.toLowerCase().includes(filterVal) ||
      (t.artist || '').toLowerCase().includes(filterVal) ||
      (t.album || '').toLowerCase().includes(filterVal)
    )
    : sourceList;

  if (filtered.length === 0) {
    const emptyMsg = filterVal
      ? 'No songs match that filter.'
      : usingShared
        ? `When ${getPartnerName() || 'your partner'} opens Music Lounge with Spotify linked, their Liked Songs appear right here automatically.`
        : 'No Liked Songs found in your Spotify library.';
    container.innerHTML = `<div class="music-state-box"><p>${escapeText(emptyMsg)}</p></div>`;
  } else {
    container.innerHTML = '';
    if (usingShared && currentSpotifyRoom.hostName) {
      const lbl = document.createElement('div');
      lbl.className = 'music-section-label';
      lbl.textContent = `${currentSpotifyRoom.hostName}'s Liked Songs`;
      container.appendChild(lbl);
    }
    filtered.forEach(track => container.appendChild(createSpotifyTrackRow(track, filtered)));
  }

  loadMoreWrap?.classList.toggle('hidden', usingShared || !likedHasMore || Boolean(filterVal));
}

async function ensureLikedTracksLoaded(forceRefresh = false, appendMore = false) {
  const container = document.getElementById('music-liked-results');
  const loadMoreWrap = document.getElementById('liked-load-more-wrap');
  const loadMoreBtn = document.getElementById('btn-liked-load-more');
  if (!container) return;

  // For unlinked partner (Lina): NEVER ask for Spotify email/login — display host's shared Liked Songs!
  if (!isSpotifyLinked()) {
    loadMoreWrap?.classList.add('hidden');
    renderLikedTracksList();
    return;
  }

  if (!hasSpotifyLibraryScopes()) {
    loadMoreWrap?.classList.add('hidden');
    renderMusicConnectPrompt(container, {
      title: 'Unlock Liked Songs & Playlists',
      desc: 'You connected before Liked Songs browsing was added. Tap below to approve library read access in one step.',
      buttonLabel: 'Approve Liked Songs Access'
    });
    return;
  }

  if (likedLoadedOnce && !forceRefresh && !appendMore) {
    renderLikedTracksList();
    return;
  }

  const offset = appendMore ? likedNextOffset : 0;
  if (!appendMore) {
    container.innerHTML = '<div class="music-state-box"><p>Loading your Liked Songs…</p></div>';
    loadMoreWrap?.classList.add('hidden');
  } else if (loadMoreBtn) {
    loadMoreBtn.disabled = true;
    loadMoreBtn.textContent = 'Loading…';
  }

  const res = await fetchMyLikedTracks(offset, 25, forceRefresh);

  if (loadMoreBtn) {
    loadMoreBtn.disabled = false;
    loadMoreBtn.textContent = 'Load More Liked Songs';
  }

  if (!res.ok) {
    if (res.error.needsScopes || res.error.needsReauth) {
      renderMusicConnectPrompt(container, {
        title: res.error.title,
        desc: res.error.message,
        buttonLabel: res.error.needsScopes ? 'Approve Liked Songs Access' : 'Reconnect Spotify'
      });
      syncSpotifyAccountUI();
    } else {
      container.innerHTML = `<div class="music-state-box is-error"><p><strong>${escapeText(res.error.title)}:</strong> ${escapeText(res.error.message)}</p></div>`;
    }
    return;
  }

  likedLoadedOnce = true;
  likedTotal = res.data.total;
  likedNextOffset = res.data.nextOffset;
  likedHasMore = res.data.hasMore;
  likedTracksCache = appendMore ? [...likedTracksCache, ...res.data.items] : res.data.items;
  publishSharedRoomLibrary({ liked: likedTracksCache });
  renderLikedTracksList();
}

function renderPlaylistsGrid() {
  const grid = document.getElementById('music-playlists-grid');
  const tracksEl = document.getElementById('music-playlist-tracks');
  const backBtn = document.getElementById('btn-playlists-back');
  const headingEl = document.getElementById('playlists-heading-label');
  if (!grid) return;

  const usingShared = !isSpotifyLinked();
  const list = usingShared ? (currentSpotifyRoom.sharedPlaylists || []) : playlistsCache;

  tracksEl?.classList.add('hidden');
  grid.classList.remove('hidden');
  backBtn?.classList.add('hidden');
  if (headingEl) {
    headingEl.textContent = usingShared && currentSpotifyRoom.hostName
      ? `${currentSpotifyRoom.hostName}'s Spotify Playlists`
      : 'Your Spotify Playlists';
  }

  if (list.length === 0) {
    const emptyMsg = usingShared
      ? `When ${getPartnerName() || 'your partner'} opens Music Lounge with Spotify linked, their Playlists appear right here.`
      : 'No playlists found in your Spotify account.';
    grid.innerHTML = `<div class="music-state-box"><p>${escapeText(emptyMsg)}</p></div>`;
    return;
  }

  grid.innerHTML = '';
  list.forEach(pl => {
    const card = document.createElement('div');
    card.className = 'music-playlist-card';
    card.innerHTML = `
      <div class="playlist-cover-wrap">
        ${pl.thumbnail ? `<img src="${escapeText(pl.thumbnail)}" alt="" class="playlist-cover-img" loading="lazy" />` : `<div class="playlist-cover-fallback">${SPOTIFY_ICON_SVG}</div>`}
      </div>
      <div class="playlist-card-body">
        <div class="playlist-card-title">${escapeText(pl.title)}</div>
        <div class="playlist-card-sub">${escapeText(pl.trackCount != null ? `${pl.trackCount} tracks` : pl.artist)}</div>
        <div class="playlist-card-actions">
          <button type="button" class="music-act-btn play-btn">Play</button>
          ${!usingShared ? '<button type="button" class="music-act-btn open-tracks-btn">Tracks</button>' : ''}
          <a href="${escapeText(pl.url)}" target="_blank" rel="noopener noreferrer" class="music-act-btn open-sp-btn" title="Open on Spotify">${SPOTIFY_ICON_SVG}</a>
        </div>
      </div>
    `;

    const doPlayPl = async (e) => {
      e?.stopPropagation();
      await playSpotifyEverywhere({ type: 'playlist', id: pl.id, url: pl.url, title: pl.title, artist: pl.artist, thumbnail: pl.thumbnail });
    };

    card.querySelector('.play-btn')?.addEventListener('click', doPlayPl);
    card.querySelector('.open-tracks-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      openPlaylistTracksView(pl);
    });

    card.addEventListener('click', (e) => {
      if (e.target.closest('.open-sp-btn')) return;
      if (usingShared) doPlayPl(e);
      else openPlaylistTracksView(pl);
    });
    grid.appendChild(card);
  });
}

async function openPlaylistTracksView(pl) {
  const grid = document.getElementById('music-playlists-grid');
  const tracksEl = document.getElementById('music-playlist-tracks');
  const backBtn = document.getElementById('btn-playlists-back');
  const headingEl = document.getElementById('playlists-heading-label');
  if (!tracksEl) return;

  grid?.classList.add('hidden');
  tracksEl.classList.remove('hidden');
  backBtn?.classList.remove('hidden');
  if (headingEl) headingEl.textContent = pl.title;
  tracksEl.innerHTML = '<div class="music-state-box"><p>Loading playlist tracks…</p></div>';

  const res = await fetchPlaylistItems(pl.id, 0, 30);
  if (!res.ok) {
    tracksEl.innerHTML = `
      <div class="music-state-box">
        <p><strong>${escapeText(res.error.title)}:</strong> ${escapeText(res.error.message)}</p>
        <button type="button" class="btn-spotify-action" id="btn-play-pl-fallback">Play Full Playlist in Embed</button>
      </div>
    `;
    tracksEl.querySelector('#btn-play-pl-fallback')?.addEventListener('click', async () => {
      await playSpotifyInRoom({ type: 'playlist', id: pl.id, url: pl.url }, { title: pl.title, thumbnail: pl.thumbnail });
      showToast({ title: 'Playing playlist together', message: pl.title, variant: 'success', duration: 2200 });
    });
    return;
  }

  if (!res.data.items.length) {
    tracksEl.innerHTML = '<div class="music-state-box"><p>No tracks listed in this playlist.</p></div>';
    return;
  }

  tracksEl.innerHTML = '';
  res.data.items.forEach(track => tracksEl.appendChild(createSpotifyTrackRow(track, res.data.items)));
}

async function ensurePlaylistsLoaded(forceRefresh = false) {
  const grid = document.getElementById('music-playlists-grid');
  const tracksEl = document.getElementById('music-playlist-tracks');
  const backBtn = document.getElementById('btn-playlists-back');
  if (!grid) return;

  tracksEl?.classList.add('hidden');
  grid.classList.remove('hidden');
  backBtn?.classList.add('hidden');

  // For unlinked partner (Lina): NEVER ask for Spotify email/login — display host's shared Playlists!
  if (!isSpotifyLinked()) {
    renderPlaylistsGrid();
    return;
  }

  if (!hasSpotifyLibraryScopes()) {
    renderMusicConnectPrompt(grid, {
      title: 'Unlock Your Spotify Playlists',
      desc: 'Reconnect once to approve playlist read access.',
      buttonLabel: 'Approve Library Access'
    });
    return;
  }

  if (playlistsLoadedOnce && !forceRefresh) {
    renderPlaylistsGrid();
    return;
  }

  grid.innerHTML = '<div class="music-state-box"><p>Loading your playlists…</p></div>';
  const res = await fetchMyPlaylists(0, 20, forceRefresh);
  if (!res.ok) {
    if (res.error.needsScopes || res.error.needsReauth) {
      renderMusicConnectPrompt(grid, {
        title: res.error.title,
        desc: res.error.message,
        buttonLabel: res.error.needsScopes ? 'Approve Library Access' : 'Reconnect Spotify'
      });
      syncSpotifyAccountUI();
    } else {
      grid.innerHTML = `<div class="music-state-box is-error"><p><strong>${escapeText(res.error.title)}:</strong> ${escapeText(res.error.message)}</p></div>`;
    }
    return;
  }

  playlistsLoadedOnce = true;
  playlistsCache = res.data.items;
  publishSharedRoomLibrary({ playlists: playlistsCache });
  renderPlaylistsGrid();
}

function wireSpotifyControls() {
  const urlInput = document.getElementById('spotify-url-input');
  const playBtn = document.getElementById('btn-spotify-play');
  const queueBtn = document.getElementById('btn-spotify-queue');
  const toggleOauthBtn = document.getElementById('btn-toggle-spotify-connect');
  const oauthCard = document.getElementById('spotify-oauth-card');
  const clientIdInput = document.getElementById('spotify-client-id-input');
  const authBtn = document.getElementById('btn-spotify-auth');
  const disconnectBtn = document.getElementById('btn-spotify-disconnect');
  const redirectEl = document.getElementById('spotify-redirect-uri');

  if (redirectEl) redirectEl.textContent = getSpotifyRedirectUri();

  document.getElementById('btn-open-music-from-home')?.addEventListener('click', () => {
    playSoftTap();
    switchRoomPage('music');
  });

  // Browser Tab Switching
  document.querySelectorAll('#music-browser-tabs .music-tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      playSoftTap();
      switchMusicBrowserTab(btn.dataset.musicTab);
    });
  });

  // Browse Search & Filter Chips
  const searchForm = document.getElementById('music-search-form');
  const searchInput = document.getElementById('music-search-input');
  searchForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    runSpotifyBrowseSearch(searchInput?.value || '');
  });

  document.querySelectorAll('#music-search-type-filters .filter-chip').forEach(btn => {
    btn.addEventListener('click', () => {
      activeSearchType = btn.dataset.searchType || 'all';
      document.querySelectorAll('#music-search-type-filters .filter-chip').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      if (lastSearchQuery) runSpotifyBrowseSearch(lastSearchQuery);
    });
  });

  document.querySelectorAll('#music-vibe-chips .vibe-chip').forEach(btn => {
    btn.addEventListener('click', () => {
      const q = btn.dataset.query || '';
      if (searchInput) searchInput.value = q;
      runSpotifyBrowseSearch(q);
    });
  });

  // Liked Songs Controls
  document.getElementById('liked-filter-input')?.addEventListener('input', () => renderLikedTracksList());
  document.getElementById('btn-refresh-liked')?.addEventListener('click', () => {
    clearSpotifySessionCache();
    likedLoadedOnce = false;
    ensureLikedTracksLoaded(true, false);
  });
  document.getElementById('btn-liked-load-more')?.addEventListener('click', () => {
    ensureLikedTracksLoaded(false, true);
  });

  // Playlists Controls
  document.getElementById('btn-refresh-playlists')?.addEventListener('click', () => {
    clearSpotifySessionCache();
    playlistsLoadedOnce = false;
    ensurePlaylistsLoaded(true);
  });
  document.getElementById('btn-playlists-back')?.addEventListener('click', () => renderPlaylistsGrid());

  toggleOauthBtn?.addEventListener('click', () => {
    oauthCard?.classList.toggle('hidden');
    if (clientIdInput && !clientIdInput.value) {
      clientIdInput.value = currentSpotifyRoom.clientId || getSavedSpotifyClientId();
    }
  });

  // Stream Live Tab Audio Button (Adam's PC -> Lina's Phone & PC)
  const streamAudioBtn = document.getElementById('btn-stream-music-audio');
  if (streamAudioBtn) {
    if (!canHostMusicAudioStream()) {
      streamAudioBtn.classList.add('hidden');
    } else {
      streamAudioBtn.addEventListener('click', async () => {
        if (isHostingMusicStream()) {
          await stopHostingMusicStream();
          updateStreamHostButtonUI();
          showToast({ title: 'Stopped live audio stream', duration: 2200 });
          return;
        }
        streamAudioBtn.disabled = true;
        updateStreamHostButtonUI('Pick This Tab…');
        try {
          await startHostingMusicStream({
            onStateChange: (state) => {
              if (state === 'connected') {
                updateStreamHostButtonUI(`Live · ${getPartnerName()} Listening`);
                showToast({ title: `${getPartnerName()} is now hearing your music live!`, variant: 'online', duration: 3500 });
              } else if (state === 'connecting') {
                updateStreamHostButtonUI('Connecting…');
              } else if (state === 'disconnected' || state === 'failed') {
                updateStreamHostButtonUI('Streaming Live');
              }
            },
            onEnded: () => {
              updateStreamHostButtonUI();
              showToast({ title: 'Music audio stream ended', duration: 2200 });
            }
          });
          updateStreamHostButtonUI('Streaming Live');
          showToast({
            title: 'Live Music Audio ON',
            message: `${getPartnerName()} can now hear your full Spotify songs live on phone & PC.`,
            variant: 'online',
            duration: 4500
          });
        } catch (err) {
          updateStreamHostButtonUI();
          if (err?.name !== 'NotAllowedError') {
            showToast({ title: 'Audio stream error', message: err.message, variant: 'error', duration: 5500 });
          }
        } finally {
          streamAudioBtn.disabled = false;
        }
      });
    }
  }

  document.getElementById('btn-unlock-live-audio')?.addEventListener('click', () => {
    unlockLiveMusicAudioPlayback();
  });

  // Full Interactive Player Deck Controls
  document.getElementById('btn-toggle-url-bar')?.addEventListener('click', () => {
    const drawer = document.getElementById('spotify-url-drawer');
    if (!drawer) return;
    const isNowHidden = drawer.classList.toggle('hidden');
    if (!isNowHidden) document.getElementById('spotify-url-input')?.focus();
  });

  document.getElementById('btn-enable-full-player')?.addEventListener('click', () => triggerSpotifyReconnect());

  document.getElementById('btn-toggle-embed-fallback')?.addEventListener('click', (e) => {
    const box = document.getElementById('spotify-embed-fallback');
    if (!box) return;
    const hidden = box.classList.toggle('hidden');
    e.currentTarget.textContent = hidden ? 'Embed' : 'Hide Embed';
  });

  document.getElementById('btn-sync-room-track')?.addEventListener('click', async () => {
    const cur = currentSpotifyRoom.current;
    if (!cur) return;
    await playSpotifyEverywhere({
      type: cur.type,
      id: cur.id,
      url: cur.url,
      title: cur.title,
      artist: cur.artist || '',
      thumbnail: cur.thumbnail || ''
    });
  });

  const handleControlErr = (res) => {
    if (res && !res.ok && res.error) {
      if (res.error.needsScopes) syncPlayerUpgradeBar();
      showToast({ title: res.error.title, message: res.error.message, variant: 'error', duration: 4800 });
    }
  };

  document.getElementById('btn-sp-playpause')?.addEventListener('click', async () => {
    // 1. Native guest audio (from public Browse) — works with ZERO Spotify login!
    if (guestAudio && guestAudioTrack) {
      if (guestAudio.paused) guestAudio.play().catch(() => {});
      else guestAudio.pause();
      renderInteractivePlayerDeck();
      return;
    }

    // 2. Unlinked guest (Lina) — NEVER redirect to Spotify email login!
    if (!isSpotifyLinked()) {
      // If Adam is streaming live audio, unlock her audio or toggle remote playback!
      const liveAudioEl = document.getElementById('live-music-stream-audio');
      if (liveMusicStreamActive && liveAudioEl?.srcObject) {
        if (liveAudioEl.paused) {
          unlockLiveMusicAudioPlayback();
          return;
        }
        await sendRoomRemoteCommand('toggle');
        showToast({ title: `Toggled live playback with ${currentSpotifyRoom.hostName || 'Adam'}`, duration: 1800 });
        return;
      }

      // Otherwise play audible preview right on Lina's speakers so she ALWAYS hears music!
      if (currentSpotifyRoom.current) {
        const played = await playAudiblePreviewForTrack(currentSpotifyRoom.current);
        document.getElementById('spotify-embed-fallback')?.classList.remove('hidden');
        if (played) {
          showToast({ title: 'Playing preview', message: `Ask ${currentSpotifyRoom.hostName || 'Adam'} to tap "Stream Audio" for full live songs`, duration: 3600 });
        } else if (currentSpotifyRoom.hostKey) {
          await sendRoomRemoteCommand('toggle');
        }
      } else {
        showToast({ title: 'Pick any song in Browse or Liked to play', duration: 2200 });
      }
      return;
    }

    // 3. Linked user missing playback scopes -> show inline upgrade banner
    if (!hasSpotifyPlaybackScopes()) {
      syncPlayerUpgradeBar();
      showToast({ title: 'Tap "Enable Full Player" above', duration: 3000 });
      return;
    }

    if (!livePlayerState?.track && currentSpotifyRoom.current) {
      const cur = currentSpotifyRoom.current;
      await playSpotifyEverywhere({ type: cur.type, id: cur.id, url: cur.url, title: cur.title, artist: cur.artist || '', thumbnail: cur.thumbnail || '' });
      return;
    }
    const res = await toggleSpotifyPlayPause();
    handleControlErr(res);
    setTimeout(() => {
      if (!getSpotifyWebPlayerInfo().ready) fetchSpotifyPlaybackState();
    }, 350);
  });

  document.getElementById('btn-sp-next')?.addEventListener('click', async () => {
    if (!isSpotifyLinked()) {
      if (currentSpotifyRoom.hostKey) {
        await sendRoomRemoteCommand('next');
        showToast({ title: `Skipped next on ${currentSpotifyRoom.hostName || 'room'}`, duration: 1800 });
      }
      return;
    }
    if (!hasSpotifyPlaybackScopes()) { syncPlayerUpgradeBar(); return; }
    const res = await skipSpotifyNext();
    handleControlErr(res);
    setTimeout(() => { if (!getSpotifyWebPlayerInfo().ready) fetchSpotifyPlaybackState(); }, 450);
  });

  document.getElementById('btn-sp-prev')?.addEventListener('click', async () => {
    if (guestAudio && guestAudioTrack) {
      guestAudio.currentTime = 0;
      return;
    }
    if (!isSpotifyLinked()) {
      if (currentSpotifyRoom.hostKey) {
        await sendRoomRemoteCommand('prev');
        showToast({ title: `Previous track on ${currentSpotifyRoom.hostName || 'room'}`, duration: 1800 });
      }
      return;
    }
    if (!hasSpotifyPlaybackScopes()) { syncPlayerUpgradeBar(); return; }
    const res = await skipSpotifyPrevious();
    handleControlErr(res);
    setTimeout(() => { if (!getSpotifyWebPlayerInfo().ready) fetchSpotifyPlaybackState(); }, 450);
  });

  document.getElementById('btn-sp-shuffle')?.addEventListener('click', async () => {
    if (!isSpotifyLinked() || !hasSpotifyPlaybackScopes()) return;
    const nextState = !Boolean(livePlayerState?.shuffle);
    const res = await setSpotifyShuffle(nextState);
    handleControlErr(res);
    if (res.ok && livePlayerState) {
      livePlayerState.shuffle = nextState;
      renderInteractivePlayerDeck();
    }
  });

  document.getElementById('btn-sp-repeat')?.addEventListener('click', async () => {
    if (!isSpotifyLinked() || !hasSpotifyPlaybackScopes()) return;
    const order = ['off', 'context', 'track'];
    const curMode = livePlayerState?.repeatMode || 'off';
    const nextMode = order[(order.indexOf(curMode) + 1) % order.length];
    const res = await setSpotifyRepeat(nextMode);
    handleControlErr(res);
    if (res.ok && livePlayerState) {
      livePlayerState.repeatMode = nextMode;
      renderInteractivePlayerDeck();
    }
  });

  // Draggable Seek Scrubber (works for Spotify Web Player, native guest audio, AND remote host!)
  const seekBar = document.getElementById('player-seek-bar');
  const elapsedEl = document.getElementById('player-time-elapsed');
  const getCurrentDurationMs = () => {
    if (guestAudio && guestAudioTrack) return Math.round((guestAudio.duration || 30) * 1000);
    if (livePlayerState?.durationMs) return livePlayerState.durationMs;
    return currentSpotifyRoom.current?.durationMs || 0;
  };
  seekBar?.addEventListener('input', () => {
    isSeekingScrubBar = true;
    const dur = getCurrentDurationMs();
    const previewMs = Math.round((Number(seekBar.value) / 1000) * dur);
    if (elapsedEl) elapsedEl.textContent = formatTrackDuration(previewMs);
  });
  seekBar?.addEventListener('change', async () => {
    const dur = getCurrentDurationMs();
    const targetMs = Math.round((Number(seekBar.value) / 1000) * dur);
    isSeekingScrubBar = false;
    if (dur <= 0) return;

    if (guestAudio && guestAudioTrack) {
      guestAudio.currentTime = targetMs / 1000;
      renderInteractivePlayerDeck();
      return;
    }
    if (!isSpotifyLinked()) {
      if (currentSpotifyRoom.hostKey) await sendRoomRemoteCommand('seek', { positionMs: targetMs });
      return;
    }
    if (!hasSpotifyPlaybackScopes()) return;
    const res = await seekSpotifyPosition(targetMs);
    handleControlErr(res);
    if (res.ok && livePlayerState) {
      livePlayerState.positionMs = targetMs;
      livePlayerState.updatedAt = Date.now();
      renderInteractivePlayerDeck();
    }
  });

  // Volume Slider + Mute Toggle (controls both Spotify Web Player AND native guest audio!)
  const volBar = document.getElementById('player-volume-bar');
  const volPctEl = document.getElementById('player-vol-pct');
  const muteBtn = document.getElementById('btn-sp-mute');
  let volDebounce = null;
  const applyVol = (val) => {
    const clean = Math.min(100, Math.max(0, Math.round(val)));
    if (volBar) volBar.value = String(clean);
    if (volPctEl) volPctEl.textContent = `${clean}%`;
    muteBtn?.classList.toggle('is-muted', clean === 0);
    if (guestAudio) guestAudio.volume = clean / 100;
    const liveAudioEl = document.getElementById('live-music-stream-audio');
    if (liveAudioEl) {
      liveAudioEl.volume = clean / 100;
      liveAudioEl.muted = clean === 0;
    }
    clearTimeout(volDebounce);
    volDebounce = setTimeout(() => {
      if (isSpotifyLinked() && hasSpotifyPlaybackScopes()) setSpotifyVolume(clean);
    }, 90);
  };
  volBar?.addEventListener('input', () => {
    const v = Number(volBar.value);
    if (v > 0) { lastPlayerVolume = v; playerMuted = false; }
    applyVol(v);
  });
  muteBtn?.addEventListener('click', () => {
    playerMuted = !playerMuted;
    applyVol(playerMuted ? 0 : (lastPlayerVolume || 75));
  });

  // Spotify Connect Device Picker
  const deviceSelect = document.getElementById('spotify-device-select');
  deviceSelect?.addEventListener('change', async () => {
    const devId = deviceSelect.value;
    if (!devId) return;
    setActiveSpotifyDevice(devId);
    const res = await transferSpotifyPlayback(devId, Boolean(livePlayerState?.isPlaying));
    handleControlErr(res);
    if (res.ok) showToast({ title: 'Switched Spotify device', message: deviceSelect.options[deviceSelect.selectedIndex]?.textContent || '', duration: 2200 });
  });
  document.getElementById('btn-refresh-devices')?.addEventListener('click', async () => {
    await refreshSpotifyDeviceList();
    showToast({ title: 'Refreshed Spotify devices', duration: 1600 });
  });

  playBtn?.addEventListener('click', async () => {
    const parsed = parseSpotifyInput(urlInput.value);
    if (!parsed) {
      showToast({ title: 'Invalid Spotify link', message: 'Paste a Spotify track, album, or playlist URL.', variant: 'error' });
      return;
    }
    playBtn.disabled = true;
    playBtn.textContent = 'Loading…';
    try {
      const meta = await fetchSpotifyMeta(parsed.url, parsed.type);
      await playSpotifyEverywhere({ type: parsed.type, id: parsed.id, url: parsed.url, title: meta.title, thumbnail: meta.thumbnail });
      urlInput.value = '';
    } finally {
      playBtn.disabled = false;
      playBtn.textContent = 'Play';
    }
  });

  urlInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); playBtn?.click(); }
  });

  queueBtn?.addEventListener('click', async () => {
    const parsed = parseSpotifyInput(urlInput.value);
    if (!parsed) {
      showToast({ title: 'Paste a Spotify link first', duration: 2200 });
      return;
    }
    const meta = await fetchSpotifyMeta(parsed.url, parsed.type);
    await addToSpotifyQueue(currentSpotifyRoom.queue, parsed, meta);
    urlInput.value = '';
    showToast({ title: 'Added to Shared Queue', message: meta.title, variant: 'success', duration: 2200 });
  });

  authBtn?.addEventListener('click', async () => {
    const cid = (clientIdInput?.value || '').trim();
    const errEl = document.getElementById('spotify-error-banner');
    if (errEl) { errEl.textContent = ''; errEl.classList.add('hidden'); }
    if (!cid) {
      showToast({ title: 'Client ID required', message: 'Paste your Spotify App Client ID first.', variant: 'error' });
      return;
    }
    try {
      await saveSpotifyClientId(cid);
      await startSpotifyPKCELogin(cid);
    } catch (err) {
      if (errEl) {
        errEl.textContent = err.message;
        errEl.classList.remove('hidden');
      }
      showToast({ title: 'Spotify connect error', message: err.message, variant: 'error', duration: 6000 });
    }
  });

  disconnectBtn?.addEventListener('click', async () => {
    const errEl = document.getElementById('spotify-error-banner');
    if (errEl) { errEl.textContent = ''; errEl.classList.add('hidden'); }
    await disconnectSpotifyAccount();
    selfSpotifyNowPlaying = null;
    livePlayerState = null;
    playerInitStarted = false;
    likedTracksCache = [];
    likedLoadedOnce = false;
    playlistsCache = [];
    playlistsLoadedOnce = false;
    syncSpotifyAccountUI();
    syncPlayerUpgradeBar();
    renderInteractivePlayerDeck();
    updateHomeNowPlayingBanner();
    if (activeMusicTab === 'liked') ensureLikedTracksLoaded(false);
    if (activeMusicTab === 'playlists') ensurePlaylistsLoaded(false);
    showToast({ title: 'Spotify disconnected', duration: 2200 });
  });

  syncSpotifyAccountUI();
}

function syncSpotifyAccountUI() {
  const linked = isSpotifyLinked();
  const hostName = currentSpotifyRoom.hostName || '';
  const btn = document.getElementById('btn-toggle-spotify-connect');
  const btnText = document.getElementById('spotify-connect-btn-text');
  const disconnectBtn = document.getElementById('btn-spotify-disconnect');
  const authBtn = document.getElementById('btn-spotify-auth');
  const liveBanner = document.getElementById('spotify-self-live-banner');
  const liveText = document.getElementById('spotify-self-live-text');

  btn?.classList.toggle('connected', linked || Boolean(hostName));
  if (btnText) {
    btnText.textContent = linked
      ? 'Spotify Linked'
      : hostName
        ? `Hosted by ${hostName}`
        : 'Link Spotify';
  }
  disconnectBtn?.classList.toggle('hidden', !linked);
  if (authBtn) authBtn.textContent = linked ? 'Reconnect' : 'Connect Account';
  liveBanner?.classList.toggle('hidden', !linked);
  if (liveText) {
    liveText.textContent = selfSpotifyNowPlaying?.title
      ? `Live on your profile: ${selfSpotifyNowPlaying.title} — ${selfSpotifyNowPlaying.artist || ''}`
      : 'Connected — play anything on Spotify to show it live on your profile';
  }
}

function startSpotifySubscription() {
  const unsub = watchSpotifyRoom((roomData) => {
    currentSpotifyRoom = roomData;
    const cidInput = document.getElementById('spotify-client-id-input');
    if (cidInput && roomData.clientId && !cidInput.value) {
      cidInput.value = roomData.clientId;
    }
    syncSpotifyAccountUI();
    syncPlayerUpgradeBar();
    renderSpotifyRoom(roomData);
    renderInteractivePlayerDeck();
    updateHomeNowPlayingBanner();

    // Update guest Liked/Playlists count & list live when host publishes them
    if (!isSpotifyLinked()) {
      const likedBadge = document.getElementById('liked-total-badge');
      const sharedCount = (roomData.sharedLiked || []).length;
      if (likedBadge) {
        likedBadge.textContent = String(sharedCount);
        likedBadge.classList.toggle('hidden', sharedCount === 0);
      }
      if (activeMusicTab === 'liked') renderLikedTracksList();
      if (activeMusicTab === 'playlists') renderPlaylistsGrid();
    }

    // Execute partner's remote control commands if we are the connected Spotify host
    if (roomData.remoteCommand) {
      handleIncomingRemoteCommand(roomData.remoteCommand);
    }
  });
  roomCleanups.push(unsub);

  const unsubPlayer = onSpotifyPlayerStateChange((state) => {
    livePlayerState = state;
    renderInteractivePlayerDeck();
  });
  roomCleanups.push(unsubPlayer);

  if (playerTickerInterval) clearInterval(playerTickerInterval);
  playerTickerInterval = setInterval(() => {
    const anyPlaying = Boolean(livePlayerState?.isPlaying || currentSpotifyRoom.current?.isPlaying || (guestAudio && !guestAudio.paused));
    if (anyPlaying && !isSeekingScrubBar) {
      renderInteractivePlayerDeck();
    }
  }, 500);
  const unsubMusicStream = listenForIncomingMusicStream({
    onStream: (stream, senderName) => {
      liveMusicStreamActive = true;
      liveMusicStreamHostName = senderName || getPartnerName() || 'Partner';
      stopGuestAudio();

      const audioEl = document.getElementById('live-music-stream-audio');
      const banner = document.getElementById('live-audio-listener-banner');
      const textEl = document.getElementById('live-audio-listener-text');
      const unlockBtn = document.getElementById('btn-unlock-live-audio');

      if (audioEl) {
        audioEl.srcObject = stream;
        audioEl.muted = false;
        audioEl.volume = (lastPlayerVolume || 75) / 100;
      }
      banner?.classList.remove('hidden');
      if (textEl) textEl.textContent = `${liveMusicStreamHostName} is streaming live music`;

      // Hide Spotify Embed fallback while live stereo stream is active so audio never doubles!
      document.getElementById('spotify-embed-fallback')?.classList.add('hidden');
      const embedBtn = document.getElementById('btn-toggle-embed-fallback');
      if (embedBtn) embedBtn.textContent = 'Embed';

      unlockLiveMusicAudioPlayback();

      showToast({
        title: `${liveMusicStreamHostName} started live music`,
        message: 'Tap Listen to hear full songs live in stereo.',
        variant: 'online',
        duration: 6000,
        actionLabel: 'Listen',
        onAction: () => {
          switchRoomPage('music');
          unlockLiveMusicAudioPlayback();
        }
      });
    },
    onStatus: (status, senderName) => {
      const banner = document.getElementById('live-audio-listener-banner');
      const textEl = document.getElementById('live-audio-listener-text');
      if (status === 'connecting') {
        banner?.classList.remove('hidden');
        if (textEl) textEl.textContent = `Connecting to ${senderName || 'partner'}'s live audio…`;
      }
    },
    onEnded: () => {
      liveMusicStreamActive = false;
      liveMusicStreamHostName = '';
      const audioEl = document.getElementById('live-music-stream-audio');
      if (audioEl) { audioEl.pause(); audioEl.srcObject = null; }
      document.getElementById('live-audio-listener-banner')?.classList.add('hidden');
      document.getElementById('btn-unlock-live-audio')?.classList.add('hidden');
      renderInteractivePlayerDeck();
    }
  });
  roomCleanups.push(unsubMusicStream);

  roomCleanups.push(() => {
    clearInterval(playerTickerInterval);
    playerTickerInterval = null;
    stopGuestAudio();
    stopHostingMusicStream();
    destroySpotifyWebPlayer();
    playerInitStarted = false;
    hostLibrarySyncedOnce = false;
    liveMusicStreamActive = false;
  });

  if (isSpotifyLinked()) {
    startSpotifyNowPlayingSync(
      (np) => {
        const errEl = document.getElementById('spotify-error-banner');
        if (errEl) { errEl.textContent = ''; errEl.classList.add('hidden'); }
        selfSpotifyNowPlaying = np;
        syncSpotifyAccountUI();
        updateHomeNowPlayingBanner();
      },
      (err) => {
        const errEl = document.getElementById('spotify-error-banner');
        if (errEl) {
          errEl.textContent = `${err.title}: ${err.message}`;
          errEl.classList.remove('hidden');
        }
        showToast({ title: err.title, message: err.message, variant: 'error', duration: 6000 });
        if (err.code === 401) {
          selfSpotifyNowPlaying = null;
          updateHomeNowPlayingBanner();
        }
        syncSpotifyAccountUI();
      }
    );
    ensureFullWebPlayerReady();
    preloadAndShareHostLibrary();
  }
  syncSpotifyAccountUI();
  syncPlayerUpgradeBar();
  renderInteractivePlayerDeck();
}

function renderSpotifyRoom(roomData) {
  const emptyEl = document.getElementById('spotify-empty');
  const activeWrap = document.getElementById('spotify-active-wrap');
  const iframe = document.getElementById('spotify-embed-iframe');
  const qCount = document.getElementById('spotify-queue-count');
  const qList = document.getElementById('spotify-queue-list');

  const cur = roomData.current;
  const isSpotifyTrack = Boolean(cur && cur.id && cur.type && cur.source !== 'public' && !String(cur.id).startsWith('pub_'));
  if (isSpotifyTrack) {
    emptyEl?.classList.add('hidden');
    activeWrap?.classList.remove('hidden');

    const key = `${cur.type}:${cur.id}`;
    if (iframe && key !== lastRenderedSpotifyEmbedKey) {
      lastRenderedSpotifyEmbedKey = key;
      iframe.src = getSpotifyEmbedUrl(cur.type, cur.id);
      iframe.classList.toggle('is-playlist', cur.type === 'playlist' || cur.type === 'album');
    }
  } else {
    emptyEl?.classList.remove('hidden');
    activeWrap?.classList.add('hidden');
  }

  const queue = roomData.queue || [];
  if (qCount) qCount.textContent = String(queue.length);
  if (!qList) return;

  if (queue.length === 0) {
    qList.innerHTML = '<div class="spotify-queue-empty">Queue is empty — paste any Spotify link and tap + Queue.</div>';
    return;
  }

  qList.innerHTML = '';
  queue.forEach(item => {
    const row = document.createElement('div');
    row.className = 'spotify-queue-item';
    row.innerHTML = `
      ${item.thumbnail ? `<img class="spotify-q-thumb" src="${escapeText(item.thumbnail)}" alt="" loading="lazy" />` : '<div class="spotify-q-thumb"></div>'}
      <div class="spotify-q-info">
        <div class="spotify-q-title">${escapeText(item.title)}</div>
        <div class="spotify-q-meta">${escapeText(item.type)} · added by ${escapeText(item.addedByName || '')}</div>
      </div>
      <button type="button" class="queue-remove-btn" title="Remove">&times;</button>
    `;
    row.addEventListener('click', async (e) => {
      if (e.target.closest('.queue-remove-btn')) return;
      await playSpotifyEverywhere({ type: item.type, id: item.id, url: item.url, title: item.title, artist: item.artist || '', thumbnail: item.thumbnail || '' });
      await removeFromSpotifyQueue(currentSpotifyRoom.queue, item.uid);
    });
    row.querySelector('.queue-remove-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      removeFromSpotifyQueue(currentSpotifyRoom.queue, item.uid);
    });
    qList.appendChild(row);
  });
}

function updateHomeNowPlayingBanner() {
  const banner = document.getElementById('home-now-playing');
  const art = document.getElementById('home-np-art');
  const fallback = document.getElementById('home-np-fallback');
  const label = document.getElementById('home-np-label');
  const title = document.getElementById('home-np-title');
  const sub = document.getElementById('home-np-sub');
  const spLink = document.getElementById('home-np-spotify-link');
  if (!banner) return;

  const partnerName = getPartnerName() || 'Partner';
  let display = null;

  if (partnerSpotifyNowPlaying?.title) {
    display = {
      label: `${partnerName} is listening on Spotify`,
      title: partnerSpotifyNowPlaying.title,
      sub: partnerSpotifyNowPlaying.artist || 'Live Spotify',
      art: partnerSpotifyNowPlaying.albumArt || '',
      url: partnerSpotifyNowPlaying.url || ''
    };
  } else if (selfSpotifyNowPlaying?.title) {
    display = {
      label: 'You are listening on Spotify',
      title: selfSpotifyNowPlaying.title,
      sub: selfSpotifyNowPlaying.artist || 'Live Spotify',
      art: selfSpotifyNowPlaying.albumArt || '',
      url: selfSpotifyNowPlaying.url || ''
    };
  } else if (currentSpotifyRoom.current?.title) {
    display = {
      label: 'Shared Spotify Music Room',
      title: currentSpotifyRoom.current.title,
      sub: currentSpotifyRoom.current.startedByName ? `Queued by ${currentSpotifyRoom.current.startedByName}` : 'Listening together',
      art: currentSpotifyRoom.current.thumbnail || '',
      url: currentSpotifyRoom.current.url || ''
    };
  }

  banner.classList.toggle('hidden', !display);
  if (!display) return;

  if (label) label.textContent = display.label;
  if (title) title.textContent = display.title;
  if (sub) sub.textContent = display.sub;

  if (spLink) {
    if (display.url) {
      spLink.href = display.url;
      spLink.classList.remove('hidden');
    } else {
      spLink.classList.add('hidden');
    }
  }

  if (display.art && art) {
    art.src = display.art;
    art.classList.remove('hidden');
    fallback?.classList.add('hidden');
  } else {
    art?.classList.add('hidden');
    fallback?.classList.remove('hidden');
  }
}

// ─── Bootstrap ───
document.addEventListener('DOMContentLoaded', async () => {
  applyTheme(getSavedTheme());
  document.body.setAttribute('data-bg-mode', localStorage.getItem('adam_lina_bg_mode') || 'on');
  initLivingCanvas('starfield-canvas');
  initLogin();

  // Complete Spotify PKCE redirect if returning from Spotify OAuth
  const spRedirect = await handleSpotifyRedirectIfPresent();
  if (spRedirect.handled) {
    if (spRedirect.success) {
      pendingOpenMusicAfterAuth = true;
      setTimeout(() => showToast({ title: 'Spotify connected', message: 'Your Liked Songs, Playlists & live Now Playing are ready.', variant: 'online', duration: 4200 }), 600);
    } else if (spRedirect.error) {
      setTimeout(() => showToast({ title: 'Spotify link cancelled', message: spRedirect.error, variant: 'error', duration: 4000 }), 600);
    }
  }

  let firstAuth = false;
  onAuthChange((user) => {
    if (!firstAuth) { firstAuth = true; setTimeout(hideSplash, 220); }
    if (user) {
      enterRoom();
      if (pendingOpenMusicAfterAuth) {
        pendingOpenMusicAfterAuth = false;
        switchRoomPage('music');
        switchMusicBrowserTab('liked');
      }
    }
    else if (roomActive) leaveRoom(false);
    else showScreen('login-screen');
  });
});
