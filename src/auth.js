// Authentication & Rich Real-Time Presence module for Adam & Lina's Space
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
    color: 'adam',
    roleTag: 'Co-host'
  },
  lina: {
    email: 'linalina@gmail.com',
    displayName: 'Lina',
    emoji: '👩‍🎨',
    color: 'lina',
    roleTag: 'Co-host'
  }
};

export const MOOD_PRESETS = [
  { emoji: '🍿', label: 'Ready to watch' },
  { emoji: '💕', label: 'Missing you' },
  { emoji: '☕', label: 'Cozy mood' },
  { emoji: '🎧', label: 'Listening & vibing' },
  { emoji: '🎨', label: 'Feeling creative' },
  { emoji: '🌙', label: 'Late night chill' },
  { emoji: '✨', label: 'Happy to be here' },
  { emoji: '😴', label: 'Sleepy cozy' }
];

const HEARTBEAT_INTERVAL_MS = 20000;
const ONLINE_STALE_MS = 65000;

let currentUser = null;
let partnerUnsubscribe = null;
let selfPresenceUnsubscribe = null;
let heartbeatTimer = null;
let stalenessCheckTimer = null;
let visibilityHandler = null;
let unloadHandler = null;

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
      color: userData.color
    };

    await writeMyPresence({ online: true, status: 'online', joinedAt: Date.now() });
    return currentUser;
  } catch (err) {
    console.error('Login error:', err.code, err.message);
    if (err.code === 'auth/wrong-password' || err.code === 'auth/invalid-credential' || err.code === 'auth/invalid-password') {
      throw new Error('Wrong password! Try again ✨');
    }
    if (err.code === 'auth/user-not-found') {
      throw new Error('Account not found in Firebase Auth.');
    }
    if (err.code === 'auth/too-many-requests') {
      throw new Error('Too many attempts! Wait a minute and try again 🕐');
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
        lastSeen: serverTimestamp(),
        lastHeartbeat: 0
      }, { merge: true });
    } catch { /* ignore */ }
  }
  currentUser = null;
  await signOut(auth);
}

// Compute effective partner presence considering heartbeat freshness
function computeEffectivePresence(raw) {
  if (!raw) {
    return {
      isOnline: false,
      state: 'offline', // 'online' | 'away' | 'offline'
      mood: null,
      activity: '',
      lastSeen: null,
      lastReadAt: 0
    };
  }

  const now = Date.now();
  const hasFreshHeartbeat = raw.lastHeartbeat
    ? (now - raw.lastHeartbeat) < ONLINE_STALE_MS
    : Boolean(raw.online); // fallback for legacy docs without lastHeartbeat

  const isTrulyOnline = Boolean(raw.online) && hasFreshHeartbeat;

  let state = 'offline';
  if (isTrulyOnline) {
    state = raw.status === 'away' ? 'away' : 'online';
  }

  return {
    isOnline: isTrulyOnline,
    state,
    mood: raw.mood || null,
    activity: raw.activity || 'In the space',
    lastSeen: raw.lastSeen || (raw.lastHeartbeat ? raw.lastHeartbeat : null),
    lastReadAt: raw.lastReadAt || 0,
    joinedAt: raw.joinedAt || 0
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
      mood: myPresenceState.mood,
      activity: myPresenceState.activity,
      lastHeartbeat: Date.now(),
      lastSeen: serverTimestamp(),
      ...(overrides.joinedAt ? { joinedAt: overrides.joinedAt } : {}),
      ...(overrides.lastReadAt ? { lastReadAt: overrides.lastReadAt } : {})
    }, { merge: true });
  } catch (e) {
    // Non-critical presence update failure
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
  await writeMyPresence({ manualAway: myPresenceState.manualAway, status: myPresenceState.status });
}

export async function markChatRead() {
  if (!currentUser) return;
  try {
    await setDoc(doc(db, 'presence', currentUser.key), {
      lastReadAt: Date.now()
    }, { merge: true });
  } catch { /* ignore */ }
}

export function startPresenceEngine(onSelfUpdate, onPartnerUpdate) {
  stopPresenceEngine();
  if (!currentUser) return;

  partnerPresenceCallback = onPartnerUpdate;

  // Restore saved mood from localStorage if available
  try {
    const savedMood = JSON.parse(localStorage.getItem(`mood_${currentUser.key}`) || 'null');
    if (savedMood && savedMood.label) {
      myPresenceState.mood = savedMood;
    }
  } catch { /* ignore */ }

  // Immediately publish online status with fresh heartbeat
  writeMyPresence({ online: true, status: 'online', joinedAt: Date.now() });

  // Periodic heartbeat every 20s so partner knows we're truly active
  heartbeatTimer = setInterval(() => {
    if (!currentUser) return;
    writeMyPresence({ online: true });
  }, HEARTBEAT_INTERVAL_MS);

  // Watch own presence (keeps multiple tabs or status UI in sync)
  selfPresenceUnsubscribe = onSnapshot(doc(db, 'presence', currentUser.key), (snap) => {
    const data = snap.data();
    if (data && onSelfUpdate) {
      onSelfUpdate(computeEffectivePresence(data));
    }
  });

  // Watch partner presence
  const partnerKey = getPartnerKey();
  if (partnerKey) {
    partnerUnsubscribe = onSnapshot(doc(db, 'presence', partnerKey), (snap) => {
      latestPartnerRaw = snap.data() || null;
      if (partnerPresenceCallback) {
        partnerPresenceCallback(computeEffectivePresence(latestPartnerRaw));
      }
    });
  }

  // Re-evaluate partner staleness every 15s even if no new snapshot arrives
  stalenessCheckTimer = setInterval(() => {
    if (partnerPresenceCallback && latestPartnerRaw) {
      partnerPresenceCallback(computeEffectivePresence(latestPartnerRaw));
    }
  }, 15000);

  // Track tab visibility (Away when switched away, Online immediately on return)
  visibilityHandler = () => {
    if (!currentUser) return;
    if (document.hidden) {
      writeMyPresence({ status: 'away' });
    } else {
      writeMyPresence({ status: myPresenceState.manualAway ? 'away' : 'online', lastReadAt: Date.now() });
    }
  };
  document.addEventListener('visibilitychange', visibilityHandler);

  // Best-effort offline signal on tab close
  unloadHandler = () => {
    if (!currentUser) return;
    setDoc(doc(db, 'presence', currentUser.key), {
      online: false,
      status: 'offline',
      lastHeartbeat: 0,
      lastSeen: serverTimestamp()
    }, { merge: true }).catch(() => {});
  };
  window.addEventListener('pagehide', unloadHandler);
}

export function stopPresenceEngine() {
  if (partnerUnsubscribe) {
    partnerUnsubscribe();
    partnerUnsubscribe = null;
  }
  if (selfPresenceUnsubscribe) {
    selfPresenceUnsubscribe();
    selfPresenceUnsubscribe = null;
  }
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
  if (stalenessCheckTimer) {
    clearInterval(stalenessCheckTimer);
    stalenessCheckTimer = null;
  }
  if (visibilityHandler) {
    document.removeEventListener('visibilitychange', visibilityHandler);
    visibilityHandler = null;
  }
  if (unloadHandler) {
    window.removeEventListener('pagehide', unloadHandler);
    unloadHandler = null;
  }
  latestPartnerRaw = null;
  partnerPresenceCallback = null;
}

// Legacy compatibility wrapper
export function watchPartnerPresence(callback) {
  startPresenceEngine(null, (info) => callback(info.isOnline, info));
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
