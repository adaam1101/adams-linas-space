// Video player, sync, shared queue & Netflix sync module for Adam & Lina's Space
import { db, storage } from './firebase.js';
import { doc, setDoc, onSnapshot, serverTimestamp } from 'firebase/firestore';
import { ref, uploadBytesResumable, getDownloadURL } from 'firebase/storage';
import { getCurrentUser } from './auth.js';

let ytPlayer = null;
let ytReady = false;
let syncUnsubscribe = null;
let queueUnsubscribe = null;
let netflixUnsubscribe = null;
let ignoreSyncUntil = 0;
let currentSource = 'youtube'; // 'youtube' | 'upload' | 'netflix' | 'screenshare' | 'doodle' | 'watchlist'
let latestRemoteVideoState = null;

// YouTube IFrame API loader
export function loadYouTubeAPI() {
  return new Promise((resolve) => {
    if (window.YT && window.YT.Player) {
      resolve();
      return;
    }
    const existing = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
    if (!existing) {
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      document.head.appendChild(tag);
    }
    const prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (prevReady) prevReady();
      resolve();
    };
  });
}

// Extract YouTube video ID from standard, short, shorts, live, embed, mobile URLs or raw ID
export function extractYouTubeId(url) {
  if (!url) return null;
  const trimmed = url.trim();
  const patterns = [
    /(?:youtube\.com\/watch\?.*v=|youtu\.be\/|youtube\.com\/embed\/|youtube\.com\/shorts\/|youtube\.com\/live\/)([a-zA-Z0-9_-]{11})/,
    /^([a-zA-Z0-9_-]{11})$/
  ];
  for (const pattern of patterns) {
    const match = trimmed.match(pattern);
    if (match) return match[1];
  }
  return null;
}

export function getYouTubeThumb(videoId) {
  return `https://img.youtube.com/vi/${videoId}/mqdefault.jpg`;
}

// Initialize YouTube player
export function initYouTubePlayer(containerId, onStateChange) {
  return new Promise((resolve) => {
    if (ytPlayer) {
      try { ytPlayer.destroy(); } catch { /* ignore */ }
      ytPlayer = null;
      ytReady = false;
    }

    ytPlayer = new window.YT.Player(containerId, {
      height: '100%',
      width: '100%',
      playerVars: {
        autoplay: 0,
        controls: 1,
        modestbranding: 1,
        rel: 0,
        fs: 1,
        playsinline: 1
      },
      events: {
        onReady: () => {
          ytReady = true;
          resolve(ytPlayer);
        },
        onStateChange: (event) => {
          if (onStateChange) onStateChange(event);
        }
      }
    });
  });
}

export function loadYouTubeVideo(videoId, startSeconds = 0, shouldPlay = true) {
  if (ytPlayer && ytReady) {
    if (shouldPlay) {
      ytPlayer.loadVideoById({ videoId, startSeconds });
    } else {
      ytPlayer.cueVideoById({ videoId, startSeconds });
    }
  }
}

export function getYTPlayer() {
  return ytPlayer;
}

export function isYTReady() {
  return ytReady;
}

export function getLatestVideoState() {
  return latestRemoteVideoState;
}

export function suppressLocalSync(ms = 1800) {
  ignoreSyncUntil = Math.max(ignoreSyncUntil, Date.now() + ms);
}

export function isSyncSuppressed() {
  return Date.now() < ignoreSyncUntil;
}

// Sync video state to Firestore
export async function syncVideoState(state) {
  const user = getCurrentUser();
  if (!user) return;

  ignoreSyncUntil = Date.now() + 1800;

  try {
    const payload = {
      ...state,
      updatedBy: user.key,
      updatedByName: user.name,
      syncedAt: Date.now(),
      updatedAt: serverTimestamp()
    };
    latestRemoteVideoState = payload;
    await setDoc(doc(db, 'room', 'videoState'), payload, { merge: true });
  } catch (e) {
    console.error('Sync error:', e);
  }
}

// Listen for video state changes from partner
export function watchVideoState(callback) {
  if (syncUnsubscribe) {
    syncUnsubscribe();
    syncUnsubscribe = null;
  }

  syncUnsubscribe = onSnapshot(doc(db, 'room', 'videoState'), (snap) => {
    const data = snap.data();
    if (!data) return;

    latestRemoteVideoState = data;
    const user = getCurrentUser();
    // Only auto-apply partner's changes
    if (data.updatedBy === user?.key) return;
    if (Date.now() < ignoreSyncUntil) return;

    callback(data);
  });
}

// ─── Shared Watch Queue (stored in room/watchQueue) ───
export function watchQueue(callback) {
  if (queueUnsubscribe) {
    queueUnsubscribe();
    queueUnsubscribe = null;
  }

  queueUnsubscribe = onSnapshot(doc(db, 'room', 'watchQueue'), (snap) => {
    const data = snap.data();
    callback(Array.isArray(data?.items) ? data.items : []);
  });

  return () => {
    if (queueUnsubscribe) {
      queueUnsubscribe();
      queueUnsubscribe = null;
    }
  };
}

export async function addToWatchQueue(currentItems, videoId, title = '') {
  const user = getCurrentUser();
  if (!user || !videoId) return;

  const newItem = {
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    videoId,
    title: title.trim() || `YouTube Video (${videoId})`,
    addedBy: user.key,
    addedByName: user.name,
    addedAt: Date.now()
  };

  const nextItems = [...(currentItems || []), newItem].slice(-25);
  await setDoc(doc(db, 'room', 'watchQueue'), {
    items: nextItems,
    updatedAt: serverTimestamp()
  });
}

export async function removeFromWatchQueue(currentItems, itemId) {
  const nextItems = (currentItems || []).filter(item => item.id !== itemId);
  await setDoc(doc(db, 'room', 'watchQueue'), {
    items: nextItems,
    updatedAt: serverTimestamp()
  });
}

// Upload video file to Firebase Storage with live progress callback
export function uploadVideoFile(file, onProgress) {
  const user = getCurrentUser();
  if (!user || !file) return Promise.resolve(null);

  const storageRef = ref(storage, `videos/${Date.now()}_${file.name}`);

  return new Promise((resolve, reject) => {
    const task = uploadBytesResumable(storageRef, file);

    task.on(
      'state_changed',
      (snapshot) => {
        const pct = Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100);
        if (onProgress) onProgress(pct);
      },
      (err) => {
        console.error('Upload error:', err);
        reject(new Error('Failed to upload video'));
      },
      async () => {
        try {
          const url = await getDownloadURL(task.snapshot.ref);
          resolve(url);
        } catch (err) {
          reject(err);
        }
      }
    );
  });
}

// ─── Netflix / External Sync 2.0 (room/netflix) ───
export async function updateNetflixTitle(title) {
  const user = getCurrentUser();
  if (!user) return;
  await setDoc(doc(db, 'room', 'netflix'), {
    title,
    titleUpdatedBy: user.key,
    updatedAt: serverTimestamp()
  }, { merge: true });
}

export async function toggleNetflixReady(currentReadyMap = {}) {
  const user = getCurrentUser();
  if (!user) return;
  const nextVal = !currentReadyMap[user.key];
  await setDoc(doc(db, 'room', 'netflix'), {
    ready: {
      ...currentReadyMap,
      [user.key]: nextVal
    },
    updatedAt: serverTimestamp()
  }, { merge: true });
}

export async function startNetflixCountdown(titleOverride = '') {
  const user = getCurrentUser();
  if (!user) return;

  const titleInput = document.getElementById('netflix-title')?.value?.trim();
  await setDoc(doc(db, 'room', 'netflix'), {
    countdownStart: Date.now() + 450,
    startedBy: user.key,
    startedByName: user.name,
    title: titleOverride || titleInput || 'Movie Night',
    pauseSignalAt: null,
    ready: { adam: false, lina: false },
    updatedAt: serverTimestamp()
  }, { merge: true });
}

export async function sendNetflixPauseSignal(reason = 'Quick break!') {
  const user = getCurrentUser();
  if (!user) return;

  await setDoc(doc(db, 'room', 'netflix'), {
    pauseSignalAt: Date.now(),
    pauseBy: user.key,
    pauseByName: user.name,
    pauseReason: reason,
    updatedAt: serverTimestamp()
  }, { merge: true });
}

export function watchNetflixCountdown(callback) {
  if (netflixUnsubscribe) {
    netflixUnsubscribe();
    netflixUnsubscribe = null;
  }

  netflixUnsubscribe = onSnapshot(doc(db, 'room', 'netflix'), (snap) => {
    const data = snap.data();
    if (data) callback(data);
  });

  return () => {
    if (netflixUnsubscribe) {
      netflixUnsubscribe();
      netflixUnsubscribe = null;
    }
  };
}

export function setCurrentSource(source) {
  currentSource = source;
}

export function getCurrentSource() {
  return currentSource;
}

export function destroyPlayer() {
  if (ytPlayer) {
    try { ytPlayer.destroy(); } catch { /* ignore */ }
    ytPlayer = null;
    ytReady = false;
  }
  if (syncUnsubscribe) {
    syncUnsubscribe();
    syncUnsubscribe = null;
  }
  if (queueUnsubscribe) {
    queueUnsubscribe();
    queueUnsubscribe = null;
  }
  if (netflixUnsubscribe) {
    netflixUnsubscribe();
    netflixUnsubscribe = null;
  }
  latestRemoteVideoState = null;
}
