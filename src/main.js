// Main application — Adam & Lina's Space 2.0
import './style.css';
import {
  USERS,
  MOOD_PRESETS,
  login,
  logout,
  onAuthChange,
  getCurrentUser,
  getPartnerName,
  getPartnerKey,
  getPartnerMeta,
  getMyPresenceState,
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
  isSoundMuted,
  toggleSoundMute,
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

// ─── Global App State ───
let roomActive = false;
let roomListenersWired = false;
let roomCleanups = [];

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

let currentYouTubeId = null;
let currentQueueItems = [];
let currentNetflixData = {};
let lastCountdownStart = 0;
let lastPauseSignalAt = 0;
let activeCountdownInterval = null;

let isSharingScreen = false;
let currentWatchlistItems = [];
let watchlistFilter = 'all';

// ─── Particles Background ───
function createParticles() {
  const container = document.getElementById('particles-bg');
  if (!container) return;
  container.innerHTML = '';
  const colors = ['rgba(196,181,253,0.4)', 'rgba(249,168,212,0.35)', 'rgba(252,211,77,0.28)', 'rgba(94,234,212,0.28)'];

  for (let i = 0; i < 28; i++) {
    const particle = document.createElement('div');
    particle.className = 'particle';
    const size = Math.random() * 2.4 + 1;
    particle.style.width = `${size}px`;
    particle.style.height = `${size}px`;
    particle.style.left = `${Math.random() * 100}%`;
    particle.style.background = colors[Math.floor(Math.random() * colors.length)];
    particle.style.animationDuration = `${Math.random() * 22 + 16}s`;
    particle.style.animationDelay = `${Math.random() * 16}s`;
    container.appendChild(particle);
  }
}

function showScreen(screenId) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  const target = document.getElementById(screenId);
  if (target) target.classList.add('active');
}

function hideSplash() {
  const splash = document.getElementById('auth-splash');
  if (splash) splash.classList.add('fade-out');
}

// ─── Login UI ───
function initLogin() {
  const modal = document.getElementById('password-modal');
  const modalAvatar = document.getElementById('modal-avatar');
  const modalTitle = document.getElementById('modal-title');
  const passwordInput = document.getElementById('password-input');
  const togglePwBtn = document.getElementById('btn-toggle-pw');
  const passwordForm = document.getElementById('password-form');
  const loginError = document.getElementById('login-error');
  const modalClose = document.getElementById('modal-close');
  let selectedUser = null;

  function openModal(userKey) {
    selectedUser = userKey;
    const isAdam = userKey === 'adam';
    modalAvatar.textContent = USERS[userKey].emoji;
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

  modalClose.addEventListener('click', () => {
    modal.classList.remove('show');
    selectedUser = null;
  });

  modal.addEventListener('click', (e) => {
    if (e.target === modal) {
      modal.classList.remove('show');
      selectedUser = null;
    }
  });

  togglePwBtn.addEventListener('click', () => {
    passwordInput.type = passwordInput.type === 'password' ? 'text' : 'password';
    passwordInput.focus();
  });

  passwordForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!selectedUser) return;

    const password = passwordInput.value;
    const btn = document.getElementById('btn-enter');
    btn.textContent = 'Opening space…';
    btn.disabled = true;
    loginError.textContent = '';

    try {
      await login(selectedUser, password);
      modal.classList.remove('show');
      // onAuthChange will automatically call enterRoom()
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

  // Wire static DOM controls once
  if (!roomListenersWired) {
    wireStaticRoomControls();
    roomListenersWired = true;
  }

  // Reset per-session UI state
  partnerWasOnline = null;
  lastRenderedMsgCount = 0;
  unreadCount = 0;
  updateUnreadBadges();
  updateSelfHeaderIdentity();

  // Start Live Presence Engine
  startPresenceEngine(handleSelfPresenceUpdate, handlePartnerPresenceUpdate);

  // Start Real-Time Subscriptions
  startChatSubscription();
  startVideoAndQueueSubscriptions();
  startScreenShareSubscription();
  startDoodleSubscription();
  startWatchlistSubscription();
  startInteractionsSubscription();

  // Load YouTube API proactively
  loadYouTubeAPI();

  // Mark chat read on entry
  markChatRead();
}

async function leaveRoom(doSignOut = true) {
  roomActive = false;
  stopPresenceEngine();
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

  roomCleanups.forEach(fn => {
    try { fn(); } catch { /* ignore */ }
  });
  roomCleanups = [];

  document.body.classList.remove('user-adam', 'user-lina', 'both-online');

  if (doSignOut) {
    await logout();
  }
  showScreen('login-screen');
}

// ─── Live Presence Header & Mood Popover ───
function updateSelfHeaderIdentity() {
  const user = getCurrentUser();
  const partner = getPartnerMeta();
  if (!user || !partner) return;

  document.getElementById('self-avatar').textContent = user.emoji;
  document.getElementById('self-presence-name').textContent = user.name;
  document.getElementById('partner-avatar').textContent = partner.emoji;
  document.getElementById('partner-name').textContent = partner.displayName;

  const mood = getMyPresenceState().mood;
  if (mood) {
    document.getElementById('self-mood-display').textContent = `${mood.emoji} ${mood.label}`;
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
    btn.textContent = `${preset.emoji} ${preset.label}`;
    btn.addEventListener('click', async () => {
      const user = getCurrentUser();
      if (user) localStorage.setItem(`mood_${user.key}`, JSON.stringify(preset));
      await updateMyMood(preset);
      document.getElementById('self-mood-display').textContent = `${preset.emoji} ${preset.label}`;
      renderMoodPresets();
      document.getElementById('status-popover').classList.add('hidden');
      showToast({ icon: preset.emoji, title: 'Status updated', message: `Now showing "${preset.label}"`, duration: 2200 });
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
  selfIsOnline = info.state === 'online';

  pill.classList.toggle('is-online', !isAway);
  pill.classList.toggle('is-away', isAway);
  dot.className = `presence-dot ${isAway ? 'away' : 'online'}`;
  tag.textContent = isAway ? 'AWAY' : 'LIVE';
  tag.classList.toggle('away', isAway);
  toggleBtn.classList.toggle('away', isAway);
  toggleText.textContent = isAway ? 'Away' : 'Online';
  descEl.textContent = isAway
    ? 'Showing as Away to your partner'
    : 'Online & active — visible live to your partner';

  if (info.mood?.label) {
    moodEl.textContent = `${info.mood.emoji || '✨'} ${info.mood.label}`;
  }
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

  pill.classList.toggle('is-online', info.state === 'online');
  pill.classList.toggle('is-away', info.state === 'away');
  pill.classList.toggle('is-offline', info.state === 'offline');
  dot.className = `presence-dot ${info.state}`;

  if (info.state === 'online') {
    activityEl.textContent = `Online • ${info.activity || 'In the space'}`;
    if (miniStatus) miniStatus.textContent = `${partnerName} is online`;
  } else if (info.state === 'away') {
    activityEl.textContent = `Away • Tab in background`;
    if (miniStatus) miniStatus.textContent = `${partnerName} is away`;
  } else {
    activityEl.textContent = info.lastSeen
      ? `Last seen ${formatRelativeTime(info.lastSeen)}`
      : 'Offline';
    if (miniStatus) miniStatus.textContent = info.lastSeen ? `Seen ${formatRelativeTime(info.lastSeen)}` : 'Offline';
  }

  if (info.isOnline && info.mood?.label) {
    moodChip.textContent = `${info.mood.emoji || '✨'} ${info.mood.label}`;
    moodChip.classList.remove('hidden');
  } else {
    moodChip.classList.add('hidden');
  }

  // Celebrate when partner transitions from offline -> online while we are already here!
  if (partnerWasOnline === false && info.isOnline) {
    playPartnerOnlineChime();
    showToast({
      icon: getPartnerMeta()?.emoji || '✨',
      title: `${partnerName} is online!`,
      message: info.mood?.label ? `${info.mood.emoji || ''} ${info.mood.label}` : 'Just stepped into your space',
      variant: 'online',
      duration: 5500,
      actionLabel: 'Wave 👋',
      onAction: () => sendInteraction('wave', '👋')
    });
  }
  partnerWasOnline = info.isOnline;

  syncTogetherState();
  // Refresh seen checkmark if messages exist
  if (chatMessages.length > 0) {
    updateSeenIndicator();
  }
}

function syncTogetherState() {
  const bothOnline = selfIsOnline && partnerIsOnline;
  const bridge = document.getElementById('together-bridge');
  const heart = document.getElementById('bridge-heart');
  document.body.classList.toggle('both-online', bothOnline);
  if (bridge) {
    bridge.classList.toggle('connected', bothOnline);
    bridge.title = bothOnline ? 'You are both online together!' : 'Waiting for both to be online';
  }
  if (heart) {
    heart.textContent = bothOnline ? '♥' : '✦';
  }
}

// ─── Static Room Controls (wired once) ───
function wireStaticRoomControls() {
  // 1. Self Status Popover
  const selfPill = document.getElementById('self-presence-pill');
  const statusPopover = document.getElementById('status-popover');
  const toggleAwayBtn = document.getElementById('btn-toggle-away');
  const customMoodForm = document.getElementById('custom-mood-form');
  const customMoodInput = document.getElementById('custom-mood-input');

  selfPill.addEventListener('click', (e) => {
    e.stopPropagation();
    document.getElementById('theme-popover').classList.add('hidden');
    statusPopover.classList.toggle('hidden');
  });

  toggleAwayBtn.addEventListener('click', async () => {
    const currentlyAway = getMyPresenceState().manualAway;
    await setManualAway(!currentlyAway);
  });

  customMoodForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const raw = customMoodInput.value.trim();
    if (!raw) return;
    const mood = { emoji: '💭', label: raw };
    const user = getCurrentUser();
    if (user) localStorage.setItem(`mood_${user.key}`, JSON.stringify(mood));
    await updateMyMood(mood);
    customMoodInput.value = '';
    renderMoodPresets();
    statusPopover.classList.add('hidden');
    showToast({ icon: '💭', title: 'Custom status set', message: raw, duration: 2200 });
  });

  // 2. Partner Pill Click -> Send Wave / Thinking of you
  let waveCooldown = false;
  document.getElementById('partner-presence-pill').addEventListener('click', async () => {
    if (waveCooldown) return;
    waveCooldown = true;
    setTimeout(() => { waveCooldown = false; }, 2500);
    await sendInteraction('wave', '👋');
    showToast({
      icon: '👋',
      title: `Waved at ${getPartnerName()}`,
      message: 'Sent a warm nudge across the space ✨',
      variant: 'love',
      duration: 2400
    });
  });

  // 3. Theme Switcher
  const themeBtn = document.getElementById('btn-theme');
  const themePopover = document.getElementById('theme-popover');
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
        themePopover.classList.add('hidden');
      });
      themeList.appendChild(btn);
    });
  }
  renderThemeOptions();

  themeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    statusPopover.classList.add('hidden');
    themePopover.classList.toggle('hidden');
  });

  // 4. Sound Mute Toggle
  const soundBtn = document.getElementById('btn-sound');
  const syncSoundIcons = () => {
    const muted = isSoundMuted();
    document.getElementById('icon-sound-on').classList.toggle('hidden', muted);
    document.getElementById('icon-sound-off').classList.toggle('hidden', !muted);
    soundBtn.title = muted ? 'Unmute cozy sounds' : 'Mute cozy sounds';
  };
  syncSoundIcons();
  soundBtn.addEventListener('click', () => {
    const muted = toggleSoundMute();
    syncSoundIcons();
    showToast({
      icon: muted ? '🔇' : '🔔',
      title: muted ? 'Sounds muted' : 'Cozy sounds enabled',
      duration: 1800
    });
  });

  // 5. Desktop Theater Mode Toggle
  const theaterBtn = document.getElementById('btn-theater');
  const roomBody = document.getElementById('room-body');
  theaterBtn.addEventListener('click', () => {
    const isTheater = roomBody.classList.toggle('theater-mode');
    theaterBtn.classList.toggle('active', isTheater);
    if (!isTheater) {
      clearUnread();
    }
  });

  // 6. Mobile View Switcher (Stage / Split / Chat)
  document.querySelectorAll('.mobile-view-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const view = btn.dataset.view;
      document.querySelectorAll('.mobile-view-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      roomBody.setAttribute('data-mobile-view', view);
      if (view === 'chat' || view === 'split') {
        clearUnread();
      }
    });
  });

  // 7. Heart Burst & Quick Screen Reactions
  let reactThrottle = false;
  const triggerReactionSend = async (emoji, type = 'reaction') => {
    if (reactThrottle) return;
    reactThrottle = true;
    setTimeout(() => { reactThrottle = false; }, 1100);
    await sendInteraction(type, emoji);
  };

  document.getElementById('btn-heart-burst').addEventListener('click', () => {
    triggerReactionSend('💖', 'heart');
  });

  document.querySelectorAll('.quick-react-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      triggerReactionSend(btn.dataset.emoji, 'reaction');
    });
  });

  // 8. Logout
  document.getElementById('btn-logout').addEventListener('click', async () => {
    const ok = await showConfirm({
      title: 'Leave the space?',
      message: 'You will be signed out and shown as offline to your partner.',
      confirmText: 'Leave',
      cancelText: 'Stay'
    });
    if (ok) {
      await leaveRoom(true);
    }
  });

  // 9. Global click-away to close popovers
  document.addEventListener('click', (e) => {
    if (!statusPopover.contains(e.target) && !selfPill.contains(e.target)) {
      statusPopover.classList.add('hidden');
    }
    if (!themePopover.contains(e.target) && !themeBtn.contains(e.target)) {
      themePopover.classList.add('hidden');
    }
    const emojiPicker = document.getElementById('emoji-picker');
    const emojiBtn = document.getElementById('btn-emoji');
    if (emojiPicker && !emojiPicker.contains(e.target) && !emojiBtn.contains(e.target)) {
      emojiPicker.classList.add('hidden');
    }
    if (!e.target.closest('.reaction-picker-popover') && !e.target.closest('.react-trigger-btn')) {
      document.querySelectorAll('.reaction-picker-popover').forEach(p => p.classList.add('hidden'));
      document.querySelectorAll('.message').forEach(m => m.classList.remove('has-open-picker'));
    }
  });

  wireChatControls();
  wireVideoAndNetflixControls();
  wireScreenShareControls();
  wireDoodleControls();
  wireWatchlistControls();
}

function isChatCurrentlyHidden() {
  const roomBody = document.getElementById('room-body');
  if (roomBody.classList.contains('theater-mode') && window.innerWidth > 900) return true;
  if (window.innerWidth <= 900 && roomBody.getAttribute('data-mobile-view') === 'stage') return true;
  return false;
}

function updateUnreadBadges() {
  const theaterBadge = document.getElementById('theater-unread-badge');
  const mobileBadge = document.getElementById('mobile-unread-badge');
  [theaterBadge, mobileBadge].forEach(el => {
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

// ─── Real-Time Interactions (Heart Burst, Live Reactions, Waves) ───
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
  } catch (err) {
    console.error('Interaction error:', err);
  }
}

function startInteractionsSubscription() {
  let lastBurstTime = null;
  const unsub = onSnapshot(doc(db, 'interactions', 'burst'), (snap) => {
    const data = snap.data();
    if (!data?.timestamp) return;
    if (lastBurstTime === null) {
      lastBurstTime = data.timestamp;
      return;
    }
    if (data.timestamp !== lastBurstTime) {
      lastBurstTime = data.timestamp;
      const user = getCurrentUser();
      const fromPartner = data.triggeredBy && data.triggeredBy !== user?.key;

      if (data.type === 'wave') {
        if (fromPartner) {
          playNudgeChime();
          showToast({
            icon: '👋',
            title: `${data.triggeredByName || getPartnerName()} waved at you!`,
            message: 'Thinking of you right now 💕',
            variant: 'love',
            duration: 4500,
            actionLabel: 'Wave back',
            onAction: () => sendInteraction('heart', '💖')
          });
        }
        launchFloatingBurst(['👋', '✨', '💕'], 10);
      } else if (data.type === 'heart') {
        playHeartChime();
        launchFloatingBurst(['💖', '💝', '💕', '💗', '❤️', '✨'], 24);
      } else {
        playHeartChime();
        const em = data.emoji || '✨';
        launchFloatingBurst([em, em, '✨'], 14);
      }
    }
  });
  roomCleanups.push(unsub);
}

function launchFloatingBurst(symbols, count = 20) {
  for (let i = 0; i < count; i++) {
    setTimeout(() => {
      const el = document.createElement('div');
      el.className = 'floating-heart';
      el.textContent = symbols[Math.floor(Math.random() * symbols.length)];
      const startX = Math.random() * (window.innerWidth - 40) + 20;
      const endOffset = Math.random() * 240 - 120;
      const rot = Math.random() * 70 - 35;
      const duration = 2 + Math.random() * 1.3;

      el.style.left = `${startX}px`;
      el.style.setProperty('--end-x', `${endOffset}px`);
      el.style.setProperty('--rot', `${rot}deg`);
      el.style.animationDuration = `${duration}s`;
      document.body.appendChild(el);
      setTimeout(() => el.remove(), duration * 1000);
    }, i * 55);
  }
}

// ─── Chat 2.0 ───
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

  emojiBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    emojiPicker.classList.toggle('hidden');
  });

  closeReplyBtn.addEventListener('click', () => {
    activeReplyTo = null;
    replyPreviewBar.classList.add('hidden');
  });

  scrollBottomBtn.addEventListener('click', () => {
    chatContainer.scrollTo({ top: chatContainer.scrollHeight, behavior: 'smooth' });
    scrollBottomBtn.classList.add('hidden');
  });

  chatContainer.addEventListener('scroll', () => {
    const distFromBottom = chatContainer.scrollHeight - chatContainer.scrollTop - chatContainer.clientHeight;
    if (distFromBottom < 80) {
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
    if (hasText) {
      typingDebounce = setTimeout(() => setTyping(false), 2000);
    }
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

  // Photo Upload in Chat
  photoInput.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    photoInput.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showToast({ icon: '⚠️', title: 'Unsupported file', message: 'Please pick an image file.', variant: 'error' });
      return;
    }

    try {
      showToast({ icon: '🖼️', title: 'Sending photo…', duration: 1600 });
      const dataUrl = await compressImageToDataUrl(file);
      const replyPayload = activeReplyTo;
      activeReplyTo = null;
      replyPreviewBar.classList.add('hidden');
      await sendImageMessage(dataUrl, '', replyPayload);
    } catch (err) {
      console.error(err);
      showToast({ icon: '😢', title: 'Photo failed', message: 'Could not send this image.', variant: 'error' });
    }
  });

  // Voice Recording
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
    mediaRecorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) audioChunks.push(ev.data);
    };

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
        } catch (err) {
          console.error('Voice send failed:', err);
          showToast({ icon: '😢', title: 'Voice note failed', message: 'Please try a shorter recording.', variant: 'error' });
        }
      }
      stream.getTracks().forEach(t => t.stop());
      emojiBtn.classList.remove('hidden');
      photoLabel.classList.remove('hidden');
      chatInput.classList.remove('hidden');
      voiceRecordContainer.classList.add('hidden');
      voiceBtn.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/></svg>`;
      voiceBtn.title = 'Record voice message';
      voiceBtn.classList.remove('recording-active');
      mediaRecorder = null;
    };

    mediaRecorder.start();
    recordStartTime = Date.now();
    recordTimerEl.textContent = '0:00';
    recordTimerInterval = setInterval(() => {
      const elapsed = Math.floor((Date.now() - recordStartTime) / 1000);
      const mins = Math.floor(elapsed / 60);
      const secs = elapsed % 60;
      recordTimerEl.textContent = `${mins}:${secs < 10 ? '0' : ''}${secs}`;
      if (elapsed >= 45 && mediaRecorder && mediaRecorder.state === 'recording') {
        mediaRecorder.stop();
      }
    }, 500);

    emojiBtn.classList.add('hidden');
    photoLabel.classList.add('hidden');
    chatInput.classList.add('hidden');
    voiceRecordContainer.classList.remove('hidden');
    voiceBtn.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><polyline points="20 6 9 17 4 12"/></svg>`;
    voiceBtn.title = 'Send voice message';
    voiceBtn.classList.add('recording-active');
  } catch (err) {
    console.error('Mic access failed:', err);
    showToast({ icon: '🎤', title: 'Microphone unavailable', message: 'Check browser permissions to send voice notes.', variant: 'error' });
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

      if (newestFromPartner) {
        playMessageChime();
        if (isChatCurrentlyHidden() || document.hidden) {
          unreadCount++;
          updateUnreadBadges();
          if (isChatCurrentlyHidden()) {
            showToast({
              icon: '💬',
              title: newest.senderName,
              message: newest.type === 'audio' ? '🎙️ Sent a voice note' : newest.type === 'image' ? '🖼️ Sent a photo' : newest.text,
              duration: 3200
            });
          }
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

function linkifyText(rawText) {
  const escaped = escapeText(rawText || '');
  const urlRegex = /(https?:\/\/[^\s<]+)/g;
  return escaped.replace(urlRegex, '<a class="chat-link" href="$1" target="_blank" rel="noopener noreferrer">$1</a>');
}

function buildWaveformHeights(seedStr) {
  let hash = 0;
  for (let i = 0; i < seedStr.length; i++) hash = ((hash << 5) - hash) + seedStr.charCodeAt(i);
  const heights = [];
  for (let i = 0; i < 18; i++) {
    const val = Math.abs(Math.sin(hash + i * 1.7));
    heights.push(Math.round(5 + val * 14));
  }
  return heights;
}

function renderMessages(container, messages, user) {
  if (messages.length === 0) {
    container.innerHTML = `
      <div class="chat-welcome">
        <span>🌙</span>
        <p>Welcome to your space — say something sweet 💕</p>
      </div>
    `;
    return;
  }

  container.innerHTML = '';
  let lastDateStr = '';
  let lastMyMsgId = null;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].sender === user.key) {
      lastMyMsgId = messages[i].id;
      break;
    }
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
    const isGrouped = Boolean(
      prevMsg &&
      prevMsg.sender === msg.sender &&
      new Date(prevMs).toDateString() === dateStr &&
      (tsMs - prevMs) < 120000
    );

    const isMine = msg.sender === user.key;
    const reactions = msg.reactions || {};
    const hasReactions = Object.keys(reactions).length > 0;

    const div = document.createElement('div');
    div.className = `message ${isMine ? 'mine' : 'theirs'} ${isGrouped ? 'grouped' : ''} ${hasReactions ? 'has-reactions' : ''}`;
    div.dataset.msgId = msg.id;

    // Reactions Pill
    let reactionsHtml = '';
    if (hasReactions) {
      const emojiCounts = {};
      Object.values(reactions).forEach(em => { emojiCounts[em] = (emojiCounts[em] || 0) + 1; });
      reactionsHtml = '<div class="message-reactions-pill">';
      Object.entries(emojiCounts).forEach(([emoji, count]) => {
        const active = reactions[user.key] === emoji;
        reactionsHtml += `<span class="reaction-emoji-badge ${active ? 'active' : ''}" data-emoji="${emoji}">${emoji}${count > 1 ? `<span class="reaction-count">${count}</span>` : ''}</span>`;
      });
      reactionsHtml += '</div>';
    }

    // Quoted Reply
    let replyHtml = '';
    if (msg.replyTo) {
      replyHtml = `
        <div class="message-reply-preview">
          <span class="reply-sender">${escapeText(msg.replyTo.senderName)}</span>
          <span class="reply-text">${escapeText(msg.replyTo.text || '🎙️ Voice Message')}</span>
        </div>
      `;
    }

    // Message Body
    let messageBody = '';
    if (msg.type === 'audio' || msg.audioUrl) {
      const isPlaying = (activeAudioId === msg.id && activeAudio && !activeAudio.paused);
      const bars = buildWaveformHeights(msg.id);
      const barsHtml = bars.map((h, i) => `<span class="voice-bar" data-bar-idx="${i}" style="height:${h}px"></span>`).join('');
      const durText = msg.durationSec ? formatAudioTime(msg.durationSec) : '0:00';
      messageBody = `
        <div class="voice-message-player" id="voice-player-${msg.id}">
          <button type="button" class="voice-play-btn" data-url="${msg.audioUrl}" data-id="${msg.id}">${isPlaying ? '⏸' : '▶'}</button>
          <div class="voice-progress-container">
            <div class="voice-waveform" id="voice-wave-${msg.id}" data-id="${msg.id}">${barsHtml}</div>
            <span class="voice-duration" id="voice-duration-${msg.id}">${durText}</span>
          </div>
        </div>
      `;
    } else if (msg.type === 'image' || msg.imageUrl) {
      messageBody = `
        <img class="chat-photo" src="${msg.imageUrl}" alt="Shared photo" loading="lazy" />
        ${msg.text ? `<div class="chat-photo-caption">${linkifyText(msg.text)}</div>` : ''}
      `;
    } else {
      const ytId = extractYouTubeId((msg.text || '').match(/https?:\/\/[^\s]+/)?.[0] || '');
      let ytCard = '';
      if (ytId) {
        ytCard = `
          <div class="chat-yt-card">
            <img src="${getYouTubeThumb(ytId)}" alt="YouTube preview" loading="lazy" />
            <div class="chat-yt-card-footer">
              <span>YouTube Video</span>
              <button type="button" class="btn-watch-from-chat" data-yt-id="${ytId}">Watch Together ▶</button>
            </div>
          </div>
        `;
      }
      messageBody = `${linkifyText(msg.text)}${ytCard}`;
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
          <button type="button" class="msg-action-btn btn-reply-msg" title="Reply">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><polyline points="9 17 4 12 9 7"/><path d="M20 18v-2a4 4 0 0 0-4-4H4"/></svg>
          </button>
          <button type="button" class="msg-action-btn react-trigger-btn" title="React">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" y1="9" x2="9.01" y2="9"/><line x1="15" y1="9" x2="15.01" y2="9"/></svg>
          </button>
          ${isMine ? `<button type="button" class="msg-action-btn delete btn-delete-msg" title="Unsend">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>
          </button>` : ''}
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
        ${isMine && msg.id === lastMyMsgId ? `<span class="message-seen" id="last-msg-seen">${isSeen ? 'Seen ✓✓' : 'Sent ✓'}</span>` : ''}
      </div>
    `;

    // Double-click bubble to quick heart ❤️
    div.querySelector('.message-bubble').addEventListener('dblclick', () => {
      toggleReaction(msg.id, reactions, '❤️').catch(() => {});
    });

    // Reaction popover trigger
    const reactBtn = div.querySelector('.react-trigger-btn');
    const popover = div.querySelector('.reaction-picker-popover');
    reactBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      document.querySelectorAll('.reaction-picker-popover').forEach(p => {
        if (p !== popover) p.classList.add('hidden');
      });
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

    // Reply handler
    div.querySelector('.btn-reply-msg').addEventListener('click', (e) => {
      e.stopPropagation();
      const previewLabel = msg.type === 'audio' ? '🎙️ Voice Message' : msg.type === 'image' ? '🖼️ Photo' : msg.text;
      activeReplyTo = { id: msg.id, text: previewLabel, senderName: msg.senderName };
      document.getElementById('reply-preview-name').textContent = msg.senderName;
      document.getElementById('reply-preview-text').textContent = previewLabel;
      document.getElementById('chat-reply-preview').classList.remove('hidden');
      document.getElementById('chat-input').focus();
    });

    // Delete / Unsend own message
    const delBtn = div.querySelector('.btn-delete-msg');
    if (delBtn) {
      delBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const ok = await showConfirm({
          title: 'Unsend message?',
          message: 'This removes the message for both of you.',
          confirmText: 'Unsend',
          danger: true
        });
        if (ok) await deleteMessage(msg.id);
      });
    }

    // Photo Lightbox
    const photoEl = div.querySelector('.chat-photo');
    if (photoEl) {
      photoEl.addEventListener('click', () => openImageLightbox(msg.imageUrl, msg.text || `Shared by ${msg.senderName}`));
    }

    // Watch YouTube from Chat
    const watchYtBtn = div.querySelector('.btn-watch-from-chat');
    if (watchYtBtn) {
      watchYtBtn.addEventListener('click', () => {
        const ytId = watchYtBtn.dataset.ytId;
        switchSourceTab('youtube');
        document.getElementById('youtube-url').value = `https://youtube.com/watch?v=${ytId}`;
        playYouTubeVideo(ytId, 0, true, false);
      });
    }

    // Voice Playback & Seek
    const voiceBtn = div.querySelector('.voice-play-btn');
    if (voiceBtn) {
      voiceBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        handleVoicePlayback(msg.id, voiceBtn.dataset.url, voiceBtn);
      });
    }
    const waveEl = div.querySelector('.voice-waveform');
    if (waveEl) {
      waveEl.addEventListener('click', (e) => {
        if (activeAudioId === msg.id && activeAudio && activeAudio.duration) {
          const rect = waveEl.getBoundingClientRect();
          const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
          activeAudio.currentTime = ratio * activeAudio.duration;
        }
      });
    }

    container.appendChild(div);
  });
}

function updateSeenIndicator() {
  const user = getCurrentUser();
  if (!user) return;
  const seenEl = document.getElementById('last-msg-seen');
  if (!seenEl) return;
  for (let i = chatMessages.length - 1; i >= 0; i--) {
    if (chatMessages[i].sender === user.key) {
      const tsMs = getMessageTimestampMs(chatMessages[i]);
      seenEl.textContent = partnerLastReadAt >= (tsMs - 2000) ? 'Seen ✓✓' : 'Sent ✓';
      break;
    }
  }
}

function handleVoicePlayback(id, url, btn) {
  if (activeAudioId === id && activeAudio) {
    if (activeAudio.paused) {
      activeAudio.play();
      btn.textContent = '⏸';
    } else {
      activeAudio.pause();
      btn.textContent = '▶';
    }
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
      const litCount = Math.round(pct * bars.length);
      bars.forEach((b, idx) => b.classList.toggle('played', idx < litCount));
    }
    if (durEl && duration) {
      durEl.textContent = `${formatAudioTime(activeAudio.currentTime)} / ${formatAudioTime(duration)}`;
    }
  };

  activeAudio.onended = () => {
    const curBtn = document.querySelector(`.voice-play-btn[data-id="${id}"]`);
    if (curBtn) curBtn.textContent = '▶';
    const wave = document.getElementById(`voice-wave-${id}`);
    if (wave) wave.querySelectorAll('.voice-bar').forEach(b => b.classList.remove('played'));
    activeAudio = null;
    activeAudioId = null;
  };
}

function formatAudioTime(seconds) {
  if (!seconds || isNaN(seconds) || !isFinite(seconds)) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

// ─── Stage Tabs, Video Sync, Watch Queue & Netflix Sync 2.0 ───
const SOURCE_ACTIVITIES = {
  youtube: 'Watching YouTube',
  upload: 'Watching uploaded video',
  netflix: 'In Netflix Sync',
  screenshare: 'In Screen Share',
  doodle: 'Playing Doodle',
  watchlist: 'Browsing Watchlist'
};

function switchSourceTab(source) {
  document.querySelectorAll('.source-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.source === source);
  });
  setCurrentSource(source);
  updateMyActivity(SOURCE_ACTIVITIES[source] || 'In the space');

  document.getElementById('youtube-input-bar').classList.toggle('hidden', source !== 'youtube');
  document.getElementById('upload-input-bar').classList.toggle('hidden', source !== 'upload');
  document.getElementById('netflix-panel').classList.toggle('hidden', source !== 'netflix');
  document.getElementById('screenshare-panel').classList.toggle('hidden', source !== 'screenshare');
  document.getElementById('doodle-panel').classList.toggle('hidden', source !== 'doodle');
  document.getElementById('watchlist-panel').classList.toggle('hidden', source !== 'watchlist');

  const hidePlayer = source === 'netflix' || source === 'doodle' || source === 'watchlist';
  document.getElementById('player-container').classList.toggle('hidden', hidePlayer);
  document.getElementById('watch-queue-card').classList.toggle('hidden', source !== 'youtube' || currentQueueItems.length === 0);

  const placeholder = document.getElementById('player-placeholder');
  const ytContainer = document.getElementById('youtube-player');
  const localPlayer = document.getElementById('local-player');
  const screensharePlayer = document.getElementById('screenshare-player');

  if (source === 'screenshare') {
    const hasStream = Boolean(screensharePlayer.srcObject);
    screensharePlayer.classList.toggle('hidden', !hasStream);
    placeholder.classList.toggle('hidden', hasStream);
    ytContainer.classList.add('hidden');
    localPlayer.classList.add('hidden');
  } else if (!hidePlayer) {
    screensharePlayer.classList.add('hidden');
    if (source === 'youtube' && currentYouTubeId) {
      ytContainer.classList.remove('hidden');
      placeholder.classList.add('hidden');
      localPlayer.classList.add('hidden');
    } else if (source === 'upload' && localPlayer.src) {
      localPlayer.classList.remove('hidden');
      placeholder.classList.add('hidden');
      ytContainer.classList.add('hidden');
    } else {
      placeholder.classList.remove('hidden');
      ytContainer.classList.add('hidden');
      localPlayer.classList.add('hidden');
    }
  }
}

function wireVideoAndNetflixControls() {
  document.querySelectorAll('.source-btn').forEach(btn => {
    btn.addEventListener('click', () => switchSourceTab(btn.dataset.source));
  });

  // Watch YouTube
  const ytInput = document.getElementById('youtube-url');
  document.getElementById('btn-load-yt').addEventListener('click', async () => {
    const videoId = extractYouTubeId(ytInput.value);
    if (!videoId) {
      ytInput.style.borderColor = '#fb7185';
      showToast({ icon: '🔗', title: 'Invalid YouTube link', message: 'Paste a YouTube watch, youtu.be, or Shorts link.', variant: 'error' });
      setTimeout(() => { ytInput.style.borderColor = ''; }, 1800);
      return;
    }
    await playYouTubeVideo(videoId, 0, true, false);
  });

  ytInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      document.getElementById('btn-load-yt').click();
    }
  });

  // Add to Shared Watch Queue
  document.getElementById('btn-queue-yt').addEventListener('click', async () => {
    const videoId = extractYouTubeId(ytInput.value);
    if (!videoId) {
      showToast({ icon: '📋', title: 'Paste a YouTube link first', duration: 2200 });
      return;
    }
    await addToWatchQueue(currentQueueItems, videoId, `YouTube • ${videoId}`);
    ytInput.value = '';
    showToast({ icon: '✨', title: 'Added to Up Next Queue', duration: 2200 });
  });

  // Re-sync button
  document.getElementById('btn-resync').addEventListener('click', () => {
    const state = getLatestVideoState();
    if (!state) return;
    if (state.type === 'youtube' && state.videoId) {
      const elapsed = state.playing && state.syncedAt ? (Date.now() - state.syncedAt) / 1000 : 0;
      playYouTubeVideo(state.videoId, (state.currentTime || 0) + elapsed, state.playing, true);
      showToast({ icon: '↻', title: 'Synced with partner', duration: 1800 });
    } else if (state.type === 'upload' && state.url) {
      playLocalVideo(state.url, state.currentTime || 0, state.playing, true);
      showToast({ icon: '↻', title: 'Synced with partner', duration: 1800 });
    }
  });

  // Upload Video File with Live Progress
  document.getElementById('file-upload').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    document.getElementById('file-name').textContent = file.name;
    const localUrl = URL.createObjectURL(file);
    playLocalVideo(localUrl, 0, false, false);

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
        showToast({ icon: '🎬', title: 'Video synced!', message: 'Your partner can watch it now too.', variant: 'success' });
      }
    } catch {
      showToast({ icon: '📁', title: 'Playing locally', message: 'Cloud sync unavailable, playing locally.', duration: 3000 });
    } finally {
      setTimeout(() => progWrap.classList.add('hidden'), 1400);
    }
  });

  // Netflix / External Sync 2.0
  let titleDebounce;
  const nfTitleInput = document.getElementById('netflix-title');
  nfTitleInput.addEventListener('input', () => {
    clearTimeout(titleDebounce);
    titleDebounce = setTimeout(() => {
      updateNetflixTitle(nfTitleInput.value.trim());
    }, 550);
  });

  document.getElementById('btn-netflix-ready').addEventListener('click', () => {
    toggleNetflixReady(currentNetflixData.ready || {});
  });

  document.getElementById('btn-countdown').addEventListener('click', () => {
    startNetflixCountdown();
  });

  document.getElementById('btn-netflix-pause').addEventListener('click', () => {
    sendNetflixPauseSignal('Quick snack/pause break!');
  });
}

function startVideoAndQueueSubscriptions() {
  // Video sync listener
  watchVideoState((state) => {
    if (state.type === 'youtube' && state.videoId) {
      document.getElementById('youtube-url').value = `https://youtube.com/watch?v=${state.videoId}`;
      const elapsed = state.playing && state.syncedAt ? Math.max(0, (Date.now() - state.syncedAt) / 1000) : 0;
      playYouTubeVideo(state.videoId, (state.currentTime || 0) + elapsed, state.playing, true);
    } else if (state.type === 'upload' && state.url) {
      playLocalVideo(state.url, state.currentTime || 0, state.playing, true);
    }

    updateNowWatchingBar(
      `${state.playing ? 'Playing' : 'Paused'} • Controlled by ${state.updatedByName || getPartnerName()}`,
      true
    );
  });

  // Watch Queue listener
  const unsubQueue = watchQueue((items) => {
    currentQueueItems = items;
    renderWatchQueue(items);
  });
  roomCleanups.push(unsubQueue);

  // Netflix Sync listener
  const unsubNf = watchNetflixCountdown((data) => {
    currentNetflixData = data;
    const user = getCurrentUser();
    const titleInput = document.getElementById('netflix-title');
    if (data.title && document.activeElement !== titleInput && data.titleUpdatedBy !== user?.key) {
      titleInput.value = data.title;
    }

    // Update Ready chips
    const ready = data.ready || {};
    ['adam', 'lina'].forEach(k => {
      const isR = Boolean(ready[k]);
      document.getElementById(`ready-chip-${k}`)?.classList.toggle('is-ready', isR);
      const st = document.getElementById(`ready-state-${k}`);
      if (st) st.textContent = isR ? 'Ready ✓' : 'Waiting';
    });
    const myReady = Boolean(user && ready[user.key]);
    const readyBtn = document.getElementById('btn-netflix-ready');
    readyBtn.classList.toggle('active', myReady);
    readyBtn.textContent = myReady ? 'Ready ✓' : "I'm Ready ✓";

    // Handle Pause Signal
    if (data.pauseSignalAt && data.pauseSignalAt !== lastPauseSignalAt) {
      lastPauseSignalAt = data.pauseSignalAt;
      if (Date.now() - data.pauseSignalAt < 10000) {
        playNudgeChime();
        const who = data.pauseBy === user?.key ? 'You' : (data.pauseByName || getPartnerName());
        document.getElementById('countdown-msg').textContent = `⏸ ${who} requested a pause break!`;
        showToast({
          icon: '⏸️',
          title: `${who} hit Pause Break`,
          message: 'Pause your player so you stay in sync!',
          duration: 4500
        });
      }
    }

    // Handle Synchronized 3-2-1 Countdown
    if (data.countdownStart && data.countdownStart !== lastCountdownStart) {
      lastCountdownStart = data.countdownStart;
      if (Date.now() - data.countdownStart < 8000) {
        runSynchronizedCountdown(data);
      }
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
  numEl.textContent = String(count);
  playCountdownTick(false);

  activeCountdownInterval = setInterval(() => {
    count--;
    if (count > 0) {
      numEl.textContent = String(count);
      playCountdownTick(false);
    } else if (count === 0) {
      numEl.textContent = 'GO!';
      msgEl.textContent = `PRESS PLAY ON "${title.toUpperCase()}" NOW! 🎬`;
      playCountdownTick(true);
    } else {
      clearInterval(activeCountdownInterval);
      activeCountdownInterval = null;
      setTimeout(() => {
        display.classList.add('hidden');
        msgEl.textContent = `Watching: ${title} 🍿`;
      }, 2500);
    }
  }, 1000);
}

function renderWatchQueue(items) {
  const card = document.getElementById('watch-queue-card');
  const strip = document.getElementById('queue-strip');
  const countEl = document.getElementById('queue-count');
  const activeTab = document.querySelector('.source-btn.active')?.dataset.source;

  countEl.textContent = String(items.length);
  card.classList.toggle('hidden', items.length === 0 || activeTab !== 'youtube');

  strip.innerHTML = '';
  items.forEach(item => {
    const el = document.createElement('div');
    el.className = 'queue-item';
    el.innerHTML = `
      <img class="queue-thumb" src="${getYouTubeThumb(item.videoId)}" alt="" loading="lazy" />
      <div class="queue-info">
        <div class="queue-item-title">${escapeText(item.title)}</div>
        <div class="queue-item-by">Added by ${escapeText(item.addedByName || '')}</div>
      </div>
      <button type="button" class="queue-remove-btn" title="Remove">&times;</button>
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
  const dot = document.getElementById('sync-pulse-dot');
  const textEl = document.getElementById('now-watching-text');
  const resyncBtn = document.getElementById('btn-resync');
  if (textEl) textEl.textContent = text;
  if (dot) dot.classList.toggle('synced', showResync);
  if (resyncBtn) resyncBtn.classList.toggle('hidden', !showResync);
}

async function playYouTubeVideo(videoId, startTime = 0, shouldPlay = true, fromRemote = false) {
  const placeholder = document.getElementById('player-placeholder');
  const ytContainer = document.getElementById('youtube-player');
  const localPlayer = document.getElementById('local-player');
  const screensharePlayer = document.getElementById('screenshare-player');

  const isSameVideo = currentYouTubeId === videoId;
  currentYouTubeId = videoId;

  placeholder.classList.add('hidden');
  localPlayer.classList.add('hidden');
  screensharePlayer.classList.add('hidden');
  ytContainer.classList.remove('hidden');

  await loadYouTubeAPI();
  const player = getYTPlayer();

  if (fromRemote) suppressLocalSync(2000);

  if (player && isYTReady()) {
    if (!isSameVideo) {
      loadYouTubeVideo(videoId, startTime, shouldPlay);
    } else {
      const current = player.getCurrentTime ? player.getCurrentTime() : 0;
      if (Math.abs(current - startTime) > 2.5) {
        player.seekTo(startTime, true);
      }
      if (shouldPlay) player.playVideo();
      else player.pauseVideo();
    }
  } else {
    await initYouTubePlayer('youtube-player', (event) => {
      if (isSyncSuppressed()) return;
      const ytP = getYTPlayer();
      if (!ytP || !currentYouTubeId) return;

      if (event.data === window.YT.PlayerState.PLAYING) {
        syncVideoState({
          type: 'youtube',
          videoId: currentYouTubeId,
          playing: true,
          currentTime: ytP.getCurrentTime()
        });
        updateNowWatchingBar('Playing in real-time sync', true);
      } else if (event.data === window.YT.PlayerState.PAUSED) {
        syncVideoState({
          type: 'youtube',
          videoId: currentYouTubeId,
          playing: false,
          currentTime: ytP.getCurrentTime()
        });
        updateNowWatchingBar('Paused • Synced', true);
      }
    });

    if (fromRemote) suppressLocalSync(2200);
    loadYouTubeVideo(videoId, startTime, shouldPlay);
  }

  if (!fromRemote) {
    await syncVideoState({
      type: 'youtube',
      videoId,
      playing: shouldPlay,
      currentTime: startTime
    });
    updateNowWatchingBar('Watching YouTube together', true);
  }
}

function playLocalVideo(url, startTime = 0, shouldPlay = true, fromRemote = false) {
  const placeholder = document.getElementById('player-placeholder');
  const ytContainer = document.getElementById('youtube-player');
  const localPlayer = document.getElementById('local-player');

  placeholder.classList.add('hidden');
  ytContainer.classList.add('hidden');
  localPlayer.classList.remove('hidden');

  if (fromRemote) suppressLocalSync(1800);

  if (localPlayer.src !== url) {
    localPlayer.src = url;
  }
  if (Math.abs(localPlayer.currentTime - startTime) > 2) {
    localPlayer.currentTime = startTime;
  }

  if (shouldPlay) localPlayer.play().catch(() => {});
  else localPlayer.pause();

  localPlayer.onplay = () => {
    if (isSyncSuppressed()) return;
    syncVideoState({ type: 'upload', url, playing: true, currentTime: localPlayer.currentTime });
  };
  localPlayer.onpause = () => {
    if (isSyncSuppressed()) return;
    syncVideoState({ type: 'upload', url, playing: false, currentTime: localPlayer.currentTime });
  };
  localPlayer.onseeked = () => {
    if (isSyncSuppressed()) return;
    syncVideoState({ type: 'upload', url, playing: !localPlayer.paused, currentTime: localPlayer.currentTime });
  };
}

// ─── Screen Share 2.0 ───
function wireScreenShareControls() {
  const shareBtn = document.getElementById('btn-toggle-share');
  const shareStatus = document.getElementById('share-status-text');
  const screensharePlayer = document.getElementById('screenshare-player');
  const fullscreenBtn = document.getElementById('btn-player-fullscreen');
  const rotateBtn = document.getElementById('btn-player-rotate');
  const pipBtn = document.getElementById('btn-player-pip');
  const muteBtn = document.getElementById('btn-player-mute');
  const playerContainer = document.getElementById('player-container');

  function handleLocalShareStopped() {
    isSharingScreen = false;
    screensharePlayer.srcObject = null;
    shareBtn.disabled = false;
    shareBtn.textContent = 'Start Screen Share';
    shareBtn.classList.remove('sharing');
    shareStatus.textContent = 'Share your browser tab, window, or full screen with audio.';
    deactivateScreenshareView();
  }

  shareBtn.addEventListener('click', async () => {
    if (isSharingScreen) {
      await stopScreenSharing();
      handleLocalShareStopped();
    } else {
      shareBtn.disabled = true;
      shareBtn.textContent = 'Connecting…';
      shareStatus.textContent = 'Select a screen, window, or tab to share…';
      try {
        await startScreenSharing(
          (stream) => {
            isSharingScreen = true;
            screensharePlayer.srcObject = stream;
            screensharePlayer.muted = true;
            activateScreenshareView(true);
            shareBtn.disabled = false;
            shareBtn.textContent = 'Stop Sharing';
            shareBtn.classList.add('sharing');
            shareStatus.textContent = 'Streaming live to your partner…';
          },
          () => {
            // Browser native "Stop sharing" clicked!
            handleLocalShareStopped();
            showToast({ icon: '🖥️', title: 'Screen share ended', duration: 2200 });
          },
          (state) => {
            if (state === 'connected') {
              shareStatus.textContent = `Connected live with ${getPartnerName()}!`;
            } else if (state === 'disconnected' || state === 'failed') {
              shareStatus.textContent = 'Reconnecting stream…';
            }
          }
        );
      } catch {
        handleLocalShareStopped();
      }
    }
  });

  // Overlay Controls
  muteBtn.addEventListener('click', () => {
    screensharePlayer.muted = !screensharePlayer.muted;
    muteBtn.textContent = screensharePlayer.muted ? '🔇 Muted' : '🔊 Audio';
  });

  pipBtn.addEventListener('click', async () => {
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (screensharePlayer.requestPictureInPicture) {
        await screensharePlayer.requestPictureInPicture();
      }
    } catch {
      showToast({ icon: '⧉', title: 'PiP not supported in this browser', duration: 2200 });
    }
  });

  rotateBtn.addEventListener('click', () => {
    if (!document.fullscreenElement && !document.webkitFullscreenElement) {
      (playerContainer.requestFullscreen || playerContainer.webkitRequestFullscreen)?.call(playerContainer);
    }
    const rotated = screensharePlayer.classList.toggle('rotated-90');
    rotateBtn.textContent = rotated ? '↻ Normal' : '↻ Flip';
  });

  fullscreenBtn.addEventListener('click', () => {
    if (!document.fullscreenElement && !document.webkitFullscreenElement) {
      if (playerContainer.requestFullscreen) playerContainer.requestFullscreen();
      else if (playerContainer.webkitRequestFullscreen) playerContainer.webkitRequestFullscreen();
      else if (screensharePlayer.webkitEnterFullscreen) screensharePlayer.webkitEnterFullscreen();
    } else {
      (document.exitFullscreen || document.webkitExitFullscreen)?.call(document);
    }
  });

  const syncFs = () => {
    const isFs = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
    fullscreenBtn.textContent = isFs ? '✕ Exit' : '⛶ Fullscreen';
    if (!isFs) {
      screensharePlayer.classList.remove('rotated-90');
      rotateBtn.textContent = '↻ Flip';
    }
  };
  document.addEventListener('fullscreenchange', syncFs);
  document.addEventListener('webkitfullscreenchange', syncFs);
}

function startScreenShareSubscription() {
  const screensharePlayer = document.getElementById('screenshare-player');
  const shareStatus = document.getElementById('share-status-text');
  const shareBtn = document.getElementById('btn-toggle-share');

  const unsub = listenForIncomingShare(
    (stream, senderName) => {
      screensharePlayer.srcObject = stream;
      screensharePlayer.muted = false;
      activateScreenshareView(false, senderName);
      shareStatus.textContent = `${senderName} is sharing their screen live`;
      shareBtn.classList.add('hidden');
      showToast({ icon: '🖥️', title: `${senderName} started screen share`, variant: 'online', duration: 3500 });
    },
    () => {
      screensharePlayer.srcObject = null;
      shareStatus.textContent = 'Share your browser tab, window, or full screen with audio.';
      shareBtn.classList.remove('hidden');
      deactivateScreenshareView();
    }
  );
  roomCleanups.push(unsub);
}

function activateScreenshareView(isLocalShare, partnerName = '') {
  switchSourceTab('screenshare');
  document.getElementById('player-placeholder').classList.add('hidden');
  document.getElementById('screenshare-player').classList.remove('hidden');
  document.getElementById('player-overlay-controls').classList.remove('hidden');
  document.getElementById('live-stream-badge').classList.remove('hidden');
  document.getElementById('live-stream-label').textContent = isLocalShare ? 'LIVE • YOU' : `LIVE • ${partnerName.toUpperCase()}`;
  document.getElementById('btn-player-mute').classList.toggle('hidden', isLocalShare);
  document.getElementById('btn-player-mute').textContent = '🔊 Audio';
  updateNowWatchingBar(isLocalShare ? 'You are sharing your screen live' : `Watching ${partnerName}'s screen live`, false);
}

function deactivateScreenshareView() {
  document.getElementById('screenshare-player').classList.add('hidden');
  document.getElementById('player-overlay-controls').classList.add('hidden');
  document.getElementById('live-stream-badge').classList.add('hidden');
  updateNowWatchingBar('Ready to watch together', false);
  const activeTab = document.querySelector('.source-btn.active')?.dataset.source || 'youtube';
  switchSourceTab(activeTab);
}

// ─── Doodle Game & Co-Op Canvas 2.0 ───
let doodleState = null;
let doodleStrokes = [];
let brushSettings = { color: '#f472b6', width: 6, isEraser: false };
let doodleCanDraw = false;
let doodleStrokesUnsub = null;

function wireDoodleControls() {
  const canvas = document.getElementById('doodle-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');

  // Colors
  const colorBtns = document.querySelectorAll('.color-btn');
  colorBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      colorBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      brushSettings.color = btn.dataset.color;
      brushSettings.isEraser = false;
      document.getElementById('btn-tool-eraser')?.classList.remove('active');
    });
  });

  // Brush Sizes
  const sizeBtns = document.querySelectorAll('.size-btn');
  sizeBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      sizeBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      brushSettings.width = parseInt(btn.dataset.size, 10);
    });
  });

  // Mode Switch (Guess & Draw vs Co-op Canvas)
  document.getElementById('btn-mode-pictionary').addEventListener('click', () => {
    if (doodleState) switchDoodleMode('pictionary', doodleState);
  });
  document.getElementById('btn-mode-freedraw').addEventListener('click', () => {
    if (doodleState) switchDoodleMode('freedraw', doodleState);
  });

  // Undo
  document.getElementById('btn-tool-undo').addEventListener('click', async () => {
    if (!doodleCanDraw) return;
    const user = getCurrentUser();
    const authorFilter = doodleState?.mode === 'freedraw' ? user?.key : null;
    await undoLastStrokeInDb(doodleStrokes, authorFilter);
  });

  // Eraser
  document.getElementById('btn-tool-eraser').addEventListener('click', (e) => {
    brushSettings.isEraser = !brushSettings.isEraser;
    e.currentTarget.classList.toggle('active', brushSettings.isEraser);
  });

  // Clear Canvas
  document.getElementById('btn-tool-clear').addEventListener('click', async () => {
    if (!doodleCanDraw || !doodleState) return;
    const activeVersion = doodleState.mode === 'freedraw' ? doodleState.freeDrawVersion : doodleState.version;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    await clearStrokesInDb(activeVersion);
  });

  // Skip Word
  document.getElementById('btn-skip-word').addEventListener('click', async () => {
    if (!doodleState || doodleState.mode !== 'pictionary') return;
    await skipCurrentWord(doodleState);
  });

  // Give Hint
  document.getElementById('btn-give-hint').addEventListener('click', async () => {
    if (!doodleState || doodleState.mode !== 'pictionary') return;
    await revealHint();
    showToast({ icon: '💡', title: 'Hint revealed!', message: 'Your partner can now see the first letter.', duration: 2200 });
  });

  // Send Drawing
  document.getElementById('btn-send-drawing').addEventListener('click', async () => {
    const user = getCurrentUser();
    if (!doodleState || doodleState.drawer !== user?.key || doodleState.status !== 'drawing') return;
    await submitDrawing();
  });

  // Guess Submit
  const guessInput = document.getElementById('doodle-guess-input');
  const doGuess = async () => {
    const user = getCurrentUser();
    if (!doodleState || doodleState.guesser !== user?.key || doodleState.status !== 'guessing') return;
    const guess = guessInput.value.trim();
    if (!guess) return;
    guessInput.value = '';
    const isCorrect = await submitGuess(guess, doodleState);
    const fb = document.getElementById('guess-feedback');
    if (isCorrect) {
      playCelebrationChime();
      launchFloatingBurst(['🎉', '✨', '🎨', '💖'], 20);
    } else {
      fb.textContent = `"${guess}" isn't it — try again!`;
      setTimeout(() => { if (fb) fb.textContent = ''; }, 2600);
    }
  };
  document.getElementById('btn-submit-guess').addEventListener('click', doGuess);
  guessInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); doGuess(); }
  });

  // Next Round
  document.getElementById('btn-next-round').addEventListener('click', async () => {
    if (doodleState) await startNewGameRound(doodleState);
  });

  // Save Artwork PNG
  document.getElementById('btn-save-doodle').addEventListener('click', () => {
    downloadCanvasAsPng(canvas, `adam-lina-doodle-${Date.now()}.png`);
    showToast({ icon: '📸', title: 'Drawing saved!', message: 'Downloaded as PNG.', variant: 'success', duration: 2200 });
  });

  // Reset Scores
  document.getElementById('btn-reset-scores').addEventListener('click', async () => {
    const ok = await showConfirm({
      title: 'Reset Doodle Game?',
      message: 'This clears the current canvas and resets scores to 0.',
      confirmText: 'Reset',
      danger: true
    });
    if (ok) await resetWholeGame();
  });

  // Responsive High-DPI Canvas Resize
  const resizeCanvas = () => {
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
  };
  const ro = new ResizeObserver(resizeCanvas);
  ro.observe(canvas);

  initCanvasDrawing(
    canvas,
    () => ({ ...brushSettings, canDraw: doodleCanDraw, author: getCurrentUser()?.key || '' }),
    async (strokeData) => {
      if (!doodleCanDraw || !doodleState) return;
      const version = doodleState.mode === 'freedraw' ? doodleState.freeDrawVersion : doodleState.version;
      await pushStrokeToDb(strokeData, version);
    }
  );
}

function startDoodleSubscription() {
  const canvas = document.getElementById('doodle-canvas');
  const ctx = canvas.getContext('2d');
  let activeSubscribedVersion = null;

  const unsub = initDoodleGame((state) => {
    const user = getCurrentUser();
    if (!user) return;

    const prevStatus = doodleState?.status;
    doodleState = state;
    const isFreeDraw = state.mode === 'freedraw';
    const isDrawer = state.drawer === user.key;
    const partnerName = getPartnerName();

    // Celebrate for both when guessed correctly
    if (prevStatus === 'guessing' && state.status === 'correct') {
      playCelebrationChime();
    }

    // Mode toggle pills
    document.getElementById('btn-mode-pictionary').classList.toggle('active', !isFreeDraw);
    document.getElementById('btn-mode-freedraw').classList.toggle('active', isFreeDraw);
    document.getElementById('doodle-score-wrap').classList.toggle('hidden', isFreeDraw);

    // Scores & Streak
    document.getElementById('score-adam').textContent = state.score?.adam || 0;
    document.getElementById('score-lina').textContent = state.score?.lina || 0;
    const streakBadge = document.getElementById('doodle-streak-badge');
    const streak = state.streak || 0;
    streakBadge.classList.toggle('hidden', streak < 2);
    document.getElementById('doodle-streak').textContent = String(streak);

    doodleCanDraw = isFreeDraw || (isDrawer && state.status === 'drawing');

    // Toolbars
    const drawerTb = document.getElementById('doodle-drawer-toolbar');
    const guesserTb = document.getElementById('doodle-guesser-toolbar');
    drawerTb.classList.toggle('hidden', !doodleCanDraw);
    guesserTb.classList.toggle('hidden', isFreeDraw || isDrawer || state.status !== 'guessing');

    document.getElementById('btn-send-drawing').classList.toggle('hidden', isFreeDraw);
    document.getElementById('btn-skip-word').classList.toggle('hidden', isFreeDraw);
    document.getElementById('btn-give-hint').classList.toggle('hidden', isFreeDraw || state.hintRevealed);

    // Overlays
    const placeholderOverlay = document.getElementById('canvas-placeholder-overlay');
    placeholderOverlay.classList.toggle('hidden', isFreeDraw || isDrawer || state.status !== 'drawing');
    if (!isFreeDraw && !isDrawer && state.status === 'drawing') {
      document.getElementById('placeholder-overlay-text').textContent = `${partnerName} is sketching a secret word… 🎨`;
    }

    const celebOverlay = document.getElementById('canvas-celebration-overlay');
    celebOverlay.classList.toggle('hidden', isFreeDraw || (state.status !== 'correct' && state.status !== 'failed'));
    if (!isFreeDraw && (state.status === 'correct' || state.status === 'failed')) {
      const h2 = celebOverlay.querySelector('h2');
      h2.textContent = state.status === 'correct' ? 'Correct! 🎉' : 'Out of Guesses! 😅';
      h2.style.color = state.status === 'correct' ? '' : '#fb7185';
      document.getElementById('correct-word-reveal').textContent = (state.word || '').toUpperCase();
    }

    // Status Banner
    const statusText = document.getElementById('doodle-status-text');
    const extras = document.getElementById('doodle-banner-extras');
    extras.innerHTML = '';

    if (isFreeDraw) {
      statusText.innerHTML = `✨ Co-op Canvas — Draw together live with ${escapeText(partnerName)}!`;
    } else if (state.status === 'drawing') {
      if (isDrawer) {
        statusText.innerHTML = `Your turn to draw: <span class="secret-word-chip">${escapeText(state.word)}</span>`;
        if (state.category) extras.innerHTML = `<span class="doodle-cat-pill">${escapeText(state.category)}</span>`;
      } else {
        statusText.textContent = `${partnerName} is drawing…`;
        if (state.category) extras.innerHTML = `<span class="doodle-cat-pill">Category: ${escapeText(state.category)}</span>`;
      }
    } else if (state.status === 'guessing') {
      const remaining = Math.max(0, MAX_WRONG_GUESSES - (state.wrongGuesses || 0));
      if (isDrawer) {
        statusText.textContent = `Waiting for ${partnerName} to guess "${state.word}" (${remaining} tries left)`;
      } else {
        statusText.textContent = `Guess ${partnerName}'s drawing! (${remaining} ${remaining === 1 ? 'try' : 'tries'} left)`;
        if (state.category) extras.innerHTML = `<span class="doodle-cat-pill">${escapeText(state.category)}</span>`;
      }
      // Update word blanks & wrong guesses chips
      document.getElementById('doodle-word-pattern').textContent = buildWordHintPattern(state.word, state.hintRevealed);
      const chips = document.getElementById('wrong-guesses-chips');
      chips.innerHTML = (state.wrongWords || []).map(w => `<span class="wrong-chip">${escapeText(w)}</span>`).join('');
    } else {
      statusText.textContent = state.status === 'correct' ? 'Nice guess! Roles swap next round.' : 'Round over! Roles swap next round.';
    }

    // Subscribe to active canvas strokes version
    const targetVersion = isFreeDraw ? state.freeDrawVersion : state.version;
    if (targetVersion && targetVersion !== activeSubscribedVersion) {
      activeSubscribedVersion = targetVersion;
      if (doodleStrokesUnsub) doodleStrokesUnsub();
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      doodleStrokes = [];
      doodleStrokesUnsub = syncIncomingStrokes(targetVersion, (strokes) => {
        doodleStrokes = strokes;
        drawStrokes(canvas, strokes);
      });
    }
  });

  roomCleanups.push(() => {
    unsub();
    if (doodleStrokesUnsub) {
      doodleStrokesUnsub();
      doodleStrokesUnsub = null;
    }
  });
}

// ─── Shared Watchlist ───
function wireWatchlistControls() {
  const form = document.getElementById('watchlist-form');
  const titleIn = document.getElementById('watchlist-title-input');
  const catIn = document.getElementById('watchlist-cat-select');
  const linkIn = document.getElementById('watchlist-link-input');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = titleIn.value.trim();
    if (!title) return;
    await addWatchlistItem(currentWatchlistItems, {
      title,
      category: catIn.value,
      link: linkIn.value.trim()
    });
    titleIn.value = '';
    linkIn.value = '';
    showToast({ icon: '🍿', title: 'Added to Watchlist', message: title, duration: 2200 });
  });

  document.querySelectorAll('#watchlist-filters .filter-chip').forEach(btn => {
    btn.addEventListener('click', () => {
      watchlistFilter = btn.dataset.filter;
      document.querySelectorAll('#watchlist-filters .filter-chip').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      renderWatchlist(currentWatchlistItems);
    });
  });

  // Spin & Pick Tonight's Movie!
  document.getElementById('btn-spin-movie').addEventListener('click', () => {
    const unwatched = currentWatchlistItems.filter(i => !i.watched);
    if (unwatched.length === 0) {
      showToast({ icon: '🍿', title: 'Nothing unwatched yet', message: 'Add some movies or shows to your list first!' });
      return;
    }
    const picked = unwatched[Math.floor(Math.random() * unwatched.length)];
    playCelebrationChime();
    showToast({
      icon: '🎲',
      title: `Tonight's Pick: ${picked.title}`,
      message: `${picked.category} • Added by ${picked.addedByName || 'you'}`,
      variant: 'love',
      duration: 6000
    });
    renderWatchlist(currentWatchlistItems, picked.id);
  });
}

function startWatchlistSubscription() {
  const unsub = watchWatchlist((items) => {
    currentWatchlistItems = items;
    renderWatchlist(items);
  });
  roomCleanups.push(unsub);
}

function renderWatchlist(items, highlightedId = null) {
  const container = document.getElementById('watchlist-items');
  const user = getCurrentUser();
  if (!container) return;

  const filtered = items.filter(item => {
    if (watchlistFilter === 'unwatched') return !item.watched;
    if (watchlistFilter === 'watched') return item.watched;
    return true;
  });

  if (filtered.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <span>🍿</span>
        <p>${watchlistFilter === 'watched' ? 'No watched titles yet!' : 'Add movies & shows you want to watch together!'}</p>
      </div>
    `;
    return;
  }

  container.innerHTML = '';
  filtered.forEach(item => {
    const loved = Array.isArray(item.lovedBy) ? item.lovedBy : [];
    const iLoved = user && loved.includes(user.key);
    const ytId = item.link ? extractYouTubeId(item.link) : null;

    const row = document.createElement('div');
    row.className = `watchlist-item ${item.watched ? 'is-watched' : ''} ${item.id === highlightedId ? 'is-picked' : ''}`;
    row.innerHTML = `
      <button type="button" class="wl-check" title="Mark watched">${item.watched ? '✓' : ''}</button>
      <div class="wl-main">
        <div class="wl-title">${escapeText(item.title)}</div>
        <div class="wl-meta">
          <span class="wl-cat">${escapeText(item.category || 'Movie')}</span>
          <span>by ${escapeText(item.addedByName || '')}</span>
        </div>
      </div>
      <div class="wl-actions">
        ${ytId ? `<button type="button" class="wl-btn wl-play" title="Watch on YouTube">▶</button>` : (item.link ? `<a class="wl-btn" href="${escapeText(item.link)}" target="_blank" rel="noopener">↗</a>` : '')}
        <button type="button" class="wl-btn wl-love ${iLoved ? 'loved' : ''}" title="Vote favorite">♥ ${loved.length}</button>
        <button type="button" class="wl-btn delete wl-del" title="Remove">&times;</button>
      </div>
    `;

    row.querySelector('.wl-check').addEventListener('click', () => toggleWatchlistWatched(currentWatchlistItems, item.id));
    row.querySelector('.wl-love').addEventListener('click', () => toggleWatchlistLove(currentWatchlistItems, item.id));
    row.querySelector('.wl-del').addEventListener('click', () => removeWatchlistItem(currentWatchlistItems, item.id));

    const playBtn = row.querySelector('.wl-play');
    if (playBtn && ytId) {
      playBtn.addEventListener('click', () => {
        switchSourceTab('youtube');
        document.getElementById('youtube-url').value = `https://youtube.com/watch?v=${ytId}`;
        playYouTubeVideo(ytId, 0, true, false);
      });
    }

    container.appendChild(row);
  });
}

// ─── App Bootstrap ───
document.addEventListener('DOMContentLoaded', () => {
  applyTheme(getSavedTheme());
  createParticles();
  initLogin();

  // Seamless auto-login persistence via Firebase Auth state
  let firstAuthResolved = false;
  onAuthChange((user) => {
    if (!firstAuthResolved) {
      firstAuthResolved = true;
      setTimeout(hideSplash, 220);
    }
    if (user) {
      enterRoom();
    } else if (roomActive) {
      leaveRoom(false);
    } else {
      showScreen('login-screen');
    }
  });
});
