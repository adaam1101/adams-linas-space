// Spotify Music Room (Shared Synced Player & Queue) + Optional OAuth 2.0 PKCE Live "Now Playing"
import { db } from './firebase.js';
import { doc, onSnapshot, setDoc, serverTimestamp } from 'firebase/firestore';
import { getCurrentUser } from './auth.js';

const SPOTIFY_SCOPES = 'user-read-currently-playing user-read-playback-state';
const TOKEN_STORAGE_KEY = 'adam_lina_spotify_token';
const VERIFIER_STORAGE_KEY = 'adam_lina_spotify_pkce_verifier';
const CLIENT_ID_STORAGE_KEY = 'adam_lina_spotify_client_id';

let roomUnsub = null;
let nowPlayingPollTimer = null;

// ─── URL Parsing & Embed Helpers ───
export function parseSpotifyInput(raw) {
  if (!raw) return null;
  const trimmed = raw.trim();

  // Match open.spotify.com URLs (with optional /intl-xx/ prefix)
  const urlMatch = trimmed.match(/open\.spotify\.com\/(?:intl-[a-z-]+\/)?(track|album|playlist|episode|show)\/([a-zA-Z0-9]+)/);
  if (urlMatch) {
    return {
      type: urlMatch[1],
      id: urlMatch[2],
      url: `https://open.spotify.com/${urlMatch[1]}/${urlMatch[2]}`
    };
  }

  // Match spotify:track:ID URI format
  const uriMatch = trimmed.match(/^spotify:(track|album|playlist|episode|show):([a-zA-Z0-9]+)$/);
  if (uriMatch) {
    return {
      type: uriMatch[1],
      id: uriMatch[2],
      url: `https://open.spotify.com/${uriMatch[1]}/${uriMatch[2]}`
    };
  }

  return null;
}

export function getSpotifyEmbedUrl(type, id) {
  return `https://open.spotify.com/embed/${type}/${id}?utm_source=generator&theme=0`;
}

// Fetch track/playlist title & artwork via Spotify's public oEmbed endpoint (no API key needed)
export async function fetchSpotifyMeta(spotifyUrl, fallbackType = 'track') {
  try {
    const res = await fetch(`https://open.spotify.com/oembed?url=${encodeURIComponent(spotifyUrl)}`);
    if (!res.ok) throw new Error('oEmbed failed');
    const data = await res.json();
    return {
      title: data.title || `Spotify ${fallbackType}`,
      thumbnail: data.thumbnail_url || ''
    };
  } catch {
    return {
      title: `Spotify ${fallbackType.charAt(0).toUpperCase() + fallbackType.slice(1)}`,
      thumbnail: ''
    };
  }
}

// ─── Shared Firestore Spotify Music Room (room/spotify) ───
export function watchSpotifyRoom(callback) {
  if (roomUnsub) {
    roomUnsub();
    roomUnsub = null;
  }

  roomUnsub = onSnapshot(doc(db, 'room', 'spotify'), (snap) => {
    const data = snap.data() || {};
    if (data.clientId) {
      localStorage.setItem(CLIENT_ID_STORAGE_KEY, data.clientId);
    }
    callback({
      current: data.current || null,
      queue: Array.isArray(data.queue) ? data.queue : [],
      clientId: data.clientId || localStorage.getItem(CLIENT_ID_STORAGE_KEY) || ''
    });
  });

  return () => {
    if (roomUnsub) {
      roomUnsub();
      roomUnsub = null;
    }
  };
}

export async function playSpotifyInRoom(parsed, meta = {}) {
  const user = getCurrentUser();
  if (!user || !parsed) return;

  await setDoc(doc(db, 'room', 'spotify'), {
    current: {
      type: parsed.type,
      id: parsed.id,
      url: parsed.url,
      title: meta.title || `Spotify ${parsed.type}`,
      thumbnail: meta.thumbnail || '',
      startedBy: user.key,
      startedByName: user.name,
      startedAt: Date.now()
    },
    updatedAt: serverTimestamp()
  }, { merge: true });
}

export async function addToSpotifyQueue(currentQueue, parsed, meta = {}) {
  const user = getCurrentUser();
  if (!user || !parsed) return;

  const item = {
    uid: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    type: parsed.type,
    id: parsed.id,
    url: parsed.url,
    title: meta.title || `Spotify ${parsed.type}`,
    thumbnail: meta.thumbnail || '',
    addedBy: user.key,
    addedByName: user.name,
    addedAt: Date.now()
  };

  const nextQueue = [...(currentQueue || []), item].slice(-30);
  await setDoc(doc(db, 'room', 'spotify'), {
    queue: nextQueue,
    updatedAt: serverTimestamp()
  }, { merge: true });
}

export async function removeFromSpotifyQueue(currentQueue, uid) {
  const nextQueue = (currentQueue || []).filter(item => item.uid !== uid);
  await setDoc(doc(db, 'room', 'spotify'), {
    queue: nextQueue,
    updatedAt: serverTimestamp()
  }, { merge: true });
}

export async function saveSpotifyClientId(clientId) {
  const clean = (clientId || '').trim();
  localStorage.setItem(CLIENT_ID_STORAGE_KEY, clean);
  await setDoc(doc(db, 'room', 'spotify'), {
    clientId: clean,
    updatedAt: serverTimestamp()
  }, { merge: true });
}

export function getSavedSpotifyClientId() {
  return localStorage.getItem(CLIENT_ID_STORAGE_KEY) || '';
}

// ─── Optional OAuth 2.0 PKCE Flow for Live "Now Playing" ───
function generateRandomString(length = 64) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
  const array = new Uint8Array(length);
  crypto.getRandomValues(array);
  return Array.from(array, x => chars[x % chars.length]).join('');
}

async function generateCodeChallenge(verifier) {
  const data = new TextEncoder().encode(verifier);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function getRedirectUri() {
  return `${window.location.origin}/`;
}

export async function startSpotifyPKCELogin(clientId) {
  const cleanId = (clientId || getSavedSpotifyClientId()).trim();
  if (!cleanId) throw new Error('Enter your Spotify Client ID first.');

  localStorage.setItem(CLIENT_ID_STORAGE_KEY, cleanId);
  const verifier = generateRandomString(64);
  localStorage.setItem(VERIFIER_STORAGE_KEY, verifier);
  const challenge = await generateCodeChallenge(verifier);

  const params = new URLSearchParams({
    client_id: cleanId,
    response_type: 'code',
    redirect_uri: getRedirectUri(),
    scope: SPOTIFY_SCOPES,
    code_challenge_method: 'S256',
    code_challenge: challenge,
    state: 'adam_lina_spotify'
  });

  window.location.href = `https://accounts.spotify.com/authorize?${params.toString()}`;
}

// Call on page bootstrap to complete OAuth redirect if ?code=... is present
export async function handleSpotifyRedirectIfPresent() {
  const params = new URLSearchParams(window.location.search);
  const code = params.get('code');
  const state = params.get('state');
  const error = params.get('error');

  if (state !== 'adam_lina_spotify') return { handled: false };

  // Clean URL query immediately
  window.history.replaceState({}, document.title, window.location.pathname);

  if (error || !code) {
    return { handled: true, error: error || 'Authorization cancelled' };
  }

  const clientId = getSavedSpotifyClientId();
  const verifier = localStorage.getItem(VERIFIER_STORAGE_KEY);
  if (!clientId || !verifier) {
    return { handled: true, error: 'Missing PKCE verifier or Client ID' };
  }

  try {
    const res = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        grant_type: 'authorization_code',
        code,
        redirect_uri: getRedirectUri(),
        code_verifier: verifier
      })
    });
    const data = await res.json();
    if (!res.ok || !data.access_token) {
      throw new Error(data.error_description || 'Token exchange failed');
    }

    saveTokenBundle(data);
    localStorage.removeItem(VERIFIER_STORAGE_KEY);
    return { handled: true, success: true };
  } catch (err) {
    return { handled: true, error: err.message };
  }
}

function saveTokenBundle(data) {
  const existing = getStoredToken();
  const bundle = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token || existing?.refreshToken || '',
    expiresAt: Date.now() + ((data.expires_in || 3600) - 60) * 1000
  };
  localStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify(bundle));
  return bundle;
}

function getStoredToken() {
  try {
    return JSON.parse(localStorage.getItem(TOKEN_STORAGE_KEY) || 'null');
  } catch {
    return null;
  }
}

export function isSpotifyLinked() {
  const t = getStoredToken();
  return Boolean(t && (t.accessToken || t.refreshToken));
}

export async function disconnectSpotifyAccount() {
  stopSpotifyNowPlayingSync();
  localStorage.removeItem(TOKEN_STORAGE_KEY);
  const user = getCurrentUser();
  if (user) {
    try {
      await setDoc(doc(db, 'presence', user.key), {
        spotifyNowPlaying: null
      }, { merge: true });
    } catch { /* ignore */ }
  }
}

async function getValidAccessToken() {
  const token = getStoredToken();
  if (!token) return null;
  if (token.accessToken && Date.now() < token.expiresAt) {
    return token.accessToken;
  }
  const clientId = getSavedSpotifyClientId();
  if (!token.refreshToken || !clientId) return null;

  try {
    const res = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        grant_type: 'refresh_token',
        refresh_token: token.refreshToken
      })
    });
    const data = await res.json();
    if (!res.ok || !data.access_token) return null;
    const updated = saveTokenBundle(data);
    return updated.accessToken;
  } catch {
    return null;
  }
}

async function pollNowPlayingOnce(onUpdate) {
  const user = getCurrentUser();
  if (!user) return;
  const accessToken = await getValidAccessToken();
  if (!accessToken) return;

  try {
    const res = await fetch('https://api.spotify.com/v1/me/player/currently-playing', {
      headers: { Authorization: `Bearer ${accessToken}` }
    });

    let payload = null;
    if (res.status === 200) {
      const data = await res.json();
      if (data?.item && data.is_playing) {
        payload = {
          isPlaying: true,
          id: data.item.id,
          type: 'track',
          title: data.item.name,
          artist: (data.item.artists || []).map(a => a.name).join(', '),
          albumArt: data.item.album?.images?.[1]?.url || data.item.album?.images?.[0]?.url || '',
          url: data.item.external_urls?.spotify || `https://open.spotify.com/track/${data.item.id}`,
          updatedAt: Date.now()
        };
      }
    }

    await setDoc(doc(db, 'presence', user.key), {
      spotifyNowPlaying: payload
    }, { merge: true });

    if (onUpdate) onUpdate(payload);
  } catch {
    // Non-critical polling error
  }
}

export function startSpotifyNowPlayingSync(onUpdate) {
  stopSpotifyNowPlayingSync();
  if (!isSpotifyLinked()) return;
  pollNowPlayingOnce(onUpdate);
  nowPlayingPollTimer = setInterval(() => pollNowPlayingOnce(onUpdate), 15000);
}

export function stopSpotifyNowPlayingSync() {
  if (nowPlayingPollTimer) {
    clearInterval(nowPlayingPollTimer);
    nowPlayingPollTimer = null;
  }
}
