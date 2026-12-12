// Authentication & Server-Time-Calibrated Real-Time Presence for Adam & Lina's Space
import { auth, db } from './firebase.js';
import {
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged
} from 'firebase/auth';
import {
  doc,
  setDoc,
  onSnapshot,
  serverTimestamp
} from 'firebase/firestore';

export const USERS = {
  adam: {
    email: 'adam.ameyoud@ensb.dz',
    displayName: 'Adam',
    emoji: '👨‍💻',
    avatarUrl: '/adam.jpg',
    color: 'adam'
  },
  lina: {
    email: 'linalina@gmail.com',
    displayName: 'Lina',
    emoji: '👩‍🎨',
    avatarUrl: '/lina.jpg',
    color: 'lina'
  }
};

export const MOOD_PRESETS = [
  { dot: '#a78bfa', label: 'Ready to watch' },
  { dot: '#f472b6', label: 'Missing you' },
  { dot: '#fbbf24', label: 'Cozy mood' },
  { dot: '#38bdf8', label: 'Listening' },
  { dot: '#34d399', label: 'Feeling creative' },
  { dot: '#818cf8', label: 'Late night' },
  { dot: '#fb7185', label: 'Just chilling' },
  { dot: '#94a3b8', label: 'Sleepy' }
];

const HEARTBEAT_INTERVAL_MS = 20000;
const ONLINE_STALE_MS = 65000;
const PRESENCE_PROTOCOL_VERSION = 2;

let currentUser = null;
let partnerUnsubscribe = null;
let selfPresenceUnsubscribe = null;
let heartbeatTimer = null;
let stalenessCheckTimer = null;
let visibilityHandler = null;
let unloadHandler = null;

// Calibrated offset = (Firestore Server UTC ms) - (Local Date.now())
// Ensures accurate online detection even when devices have skewed system clocks.
let serverClockOffsetMs = null;

let myPresenceState = {
  online: true,
  manualAway: false,
  status: 'online',
  mood: MOOD_PRESETS[0],
  activity: 'In the space'
};

let latestPartnerRaw = null;
let partnerPresenceCallback = null;

export function getCurrentUser() {
  return currentUser;
}

export function getPartnerName() {
  if (!currentUser) return null;
  return currentUser.name === 'Adam' ? 'Lina' : 'Adam';
}

export function getPartnerKey() {
  if (!currentUser) return null;
  return currentUser.key === 'adam' ? 'lina' : 'adam';
}

export function getPartnerMeta() {
  const key = getPartnerKey();
  return key ? USERS[key] : null;
}

export function getMyPresenceState() {
  return { ...myPresenceState };
}

export function getEstimatedServerNow() {
  return serverClockOffsetMs !== null ? Date.now() + serverClockOffsetMs : Date.now();
}

export async function login(userKey, password) {
  const userData = USERS[userKey];
  if (!userData) throw new Error('Unknown user');

  try {
    const cred = await signInWithEmailAndPassword(auth, userData.email, password);
    currentUser = {
      uid: cred.user.uid,
      key: userKey,
      name: userData.displayName,
      emoji: userData.emoji,
      avatarUrl: userData.avatarUrl,
      color: userData.color
    };

    await writeMyPresence({ online: true, status: 'online' });
    return currentUser;
  } catch (err) {
    console.error('Login error:', err.code, err.message);
    if (err.code === 'auth/wrong-password' || err.code === 'auth/invalid-credential' || err.code === 'auth/invalid-password') {
      throw new Error('Incorrect password. Please try again.');
    }
    if (err.code === 'auth/user-not-found') {
      throw new Error('Account not found in Firebase Auth.');
    }
    if (err.code === 'auth/too-many-requests') {
      throw new Error('Too many attempts. Wait a minute and try again.');
    }
    throw new Error(`Login error: ${err.code || err.message}`);
  }
}

export async function logout() {
  stopPresenceEngine();
  if (currentUser) {
    try {
      await setDoc(doc(db, 'presence', currentUser.key), {
        online: false,
        status: 'offline',
        heartbeatVersion: PRESENCE_PROTOCOL_VERSION,
        lastSeen: serverTimestamp()
      }, { merge: true });
    } catch { /* ignore */ }
  }
  currentUser = null;
  await signOut(auth);
}

function getTimestampMillis(ts) {
  if (!ts) return null;
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (typeof ts === 'number') return ts;
  return null;
}

// Strictly compute effective partner presence using Firestore serverTimestamp (immune to clock skew & stale docs!)
function computePartnerPresence(raw) {
  if (!raw) {
    return {
      isOnline: false,
      state: 'offline',
      mood: null,
      activity: '',
      lastSeenMs: null,
      lastReadAt: 0
    };
  }

  const lastSeenMs = getTimestampMillis(raw.lastSeen);
  const lastReadAt = getTimestampMillis(raw.lastReadServerAt) || raw.lastReadAt || 0;

  // Must explicitly have online: true, protocol v2 heartbeat, AND a fresh serverTimestamp within 65s
  let isTrulyOnline = false;
  if (raw.online === true && raw.heartbeatVersion === PRESENCE_PROTOCOL_VERSION && lastSeenMs !== null) {
    if (serverClockOffsetMs !== null) {
      const serverNow = Date.now() + serverClockOffsetMs;
      const ageMs = serverNow - lastSeenMs;
      // Accept slight negative jitter (-10s) up to ONLINE_STALE_MS
      isTrulyOnline = ageMs >= -15000 && ageMs < ONLINE_STALE_MS;
    } else {
      // Wait for server clock calibration before declaring online (prevents false-online flicker!)
      isTrulyOnline = false;
    }
  }

  let state = 'offline';
  if (isTrulyOnline) {
    state = raw.status === 'away' ? 'away' : 'online';
  }

  return {
    isOnline: isTrulyOnline,
    state,
    mood: isTrulyOnline ? (raw.mood || null) : null,
    activity: isTrulyOnline ? (raw.activity || 'In the space') : '',
    spotifyNowPlaying: isTrulyOnline ? (raw.spotifyNowPlaying || null) : null,
    lastSeenMs,
    lastReadAt
  };
}

function computeSelfPresence(raw) {
  const isAway = myPresenceState.manualAway || document.hidden || raw?.status === 'away';
  return {
    isOnline: true,
    state: isAway ? 'away' : 'online',
    mood: raw?.mood || myPresenceState.mood,
    activity: raw?.activity || myPresenceState.activity,
    spotifyNowPlaying: raw?.spotifyNowPlaying || null
  };
}

export async function writeMyPresence(overrides = {}) {
  if (!currentUser) return;
  myPresenceState = { ...myPresenceState, ...overrides };

  const effectiveStatus = myPresenceState.manualAway
    ? 'away'
    : (document.hidden ? 'away' : (myPresenceState.status || 'online'));

  try {
    await setDoc(doc(db, 'presence', currentUser.key), {
      online: true,
      status: effectiveStatus,
      heartbeatVersion: PRESENCE_PROTOCOL_VERSION,
      mood: myPresenceState.mood,
      activity: myPresenceState.activity,
      lastSeen: serverTimestamp()
    }, { merge: true });
  } catch {
    // Non-critical
  }
}

export async function updateMyMood(mood) {
  myPresenceState.mood = mood;
  await writeMyPresence({ mood });
}

export async function updateMyActivity(activity) {
  if (myPresenceState.activity === activity) return;
  myPresenceState.activity = activity;
  await writeMyPresence({ activity });
}

export async function setManualAway(away) {
  myPresenceState.manualAway = Boolean(away);
  myPresenceState.status = away ? 'away' : 'online';
  await writeMyPresence({ status: myPresenceState.status });
}

export async function markChatRead() {
  if (!currentUser) return;
  try {
    await setDoc(doc(db, 'presence', currentUser.key), {
      lastReadServerAt: serverTimestamp(),
      lastReadAt: getEstimatedServerNow()
    }, { merge: true });
  } catch { /* ignore */ }
}

export function startPresenceEngine(onSelfUpdate, onPartnerUpdate) {
  stopPresenceEngine();
  if (!currentUser) return;

  partnerPresenceCallback = onPartnerUpdate;
  serverClockOffsetMs = null;

  try {
    const savedMood = JSON.parse(localStorage.getItem(`mood_${currentUser.key}`) || 'null');
    if (savedMood && savedMood.label) {
      myPresenceState.mood = savedMood;
    }
  } catch { /* ignore */ }

  // Watch own presence (and calibrate exact Firestore server clock offset from committed serverTimestamp!)
  selfPresenceUnsubscribe = onSnapshot(doc(db, 'presence', currentUser.key), (snap) => {
    const data = snap.data();
    if (!data) return;

    // When write is confirmed by server (not pending local write), calibrate server clock!
    if (!snap.metadata.hasPendingWrites && data.lastSeen && typeof data.lastSeen.toMillis === 'function') {
      const serverMs = data.lastSeen.toMillis();
      const prevCalibrated = serverClockOffsetMs !== null;
      serverClockOffsetMs = serverMs - Date.now();
      // Immediately re-evaluate partner presence now that we have exact server time
      if (!prevCalibrated && partnerPresenceCallback && latestPartnerRaw) {
        partnerPresenceCallback(computePartnerPresence(latestPartnerRaw));
      }
    }

    if (onSelfUpdate) {
      onSelfUpdate(computeSelfPresence(data));
    }
  });

  // Immediately publish our own presence heartbeat to trigger server clock calibration
  writeMyPresence({ online: true, status: 'online' });

  // Heartbeat every 20s
  heartbeatTimer = setInterval(() => {
    if (!currentUser) return;
    writeMyPresence({ online: true });
  }, HEARTBEAT_INTERVAL_MS);

  // Watch partner presence
  const partnerKey = getPartnerKey();
  if (partnerKey) {
    partnerUnsubscribe = onSnapshot(doc(db, 'presence', partnerKey), (snap) => {
      latestPartnerRaw = snap.data() || null;
      if (partnerPresenceCallback) {
        partnerPresenceCallback(computePartnerPresence(latestPartnerRaw));
      }
    });
  }

  // Re-evaluate partner staleness every 12s
  stalenessCheckTimer = setInterval(() => {
    if (partnerPresenceCallback && latestPartnerRaw) {
      partnerPresenceCallback(computePartnerPresence(latestPartnerRaw));
    }
  }, 12000);

  // Track tab visibility
  visibilityHandler = () => {
    if (!currentUser) return;
    if (document.hidden) {
      writeMyPresence({ status: 'away' });
    } else {
      writeMyPresence({ status: myPresenceState.manualAway ? 'away' : 'online' });
      markChatRead();
    }
  };
  document.addEventListener('visibilitychange', visibilityHandler);

  // Best-effort offline signal on tab close
  unloadHandler = () => {
    if (!currentUser) return;
    setDoc(doc(db, 'presence', currentUser.key), {
      online: false,
      status: 'offline',
      heartbeatVersion: PRESENCE_PROTOCOL_VERSION,
      lastSeen: serverTimestamp()
    }, { merge: true }).catch(() => {});
  };
  window.addEventListener('pagehide', unloadHandler);
}

export function stopPresenceEngine() {
  if (partnerUnsubscribe) { partnerUnsubscribe(); partnerUnsubscribe = null; }
  if (selfPresenceUnsubscribe) { selfPresenceUnsubscribe(); selfPresenceUnsubscribe = null; }
  if (heartbeatTimer) { clearInterval(heartbeatTimer); heartbeatTimer = null; }
  if (stalenessCheckTimer) { clearInterval(stalenessCheckTimer); stalenessCheckTimer = null; }
  if (visibilityHandler) { document.removeEventListener('visibilitychange', visibilityHandler); visibilityHandler = null; }
  if (unloadHandler) { window.removeEventListener('pagehide', unloadHandler); unloadHandler = null; }
  latestPartnerRaw = null;
  partnerPresenceCallback = null;
}

export function onAuthChange(callback) {
  return onAuthStateChanged(auth, (user) => {
    if (user) {
      currentUser = null;
      for (const [key, data] of Object.entries(USERS)) {
        if (data.email === user.email) {
          currentUser = {
            uid: user.uid,
            key,
            name: data.displayName,
            emoji: data.emoji,
            avatarUrl: data.avatarUrl,
            color: data.color
          };
          break;
        }
      }
    } else {
      currentUser = null;
    }
    callback(currentUser);
  });
}
