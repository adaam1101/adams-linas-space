// Subtle Web Audio synthesizer for cozy, non-intrusive sound effects
// Zero external asset dependencies; respects user mute preference.

const MUTE_KEY = 'adam_lina_sound_muted';
let audioCtx = null;
let isMuted = localStorage.getItem(MUTE_KEY) === 'true';

function getContext() {
  if (isMuted) return null;
  if (!audioCtx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    audioCtx = new AudioCtx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function isSoundMuted() {
  return isMuted;
}

export function toggleSoundMute() {
  isMuted = !isMuted;
  localStorage.setItem(MUTE_KEY, String(isMuted));
  if (!isMuted) playSoftTap();
  return isMuted;
}

function playTone(freq, duration, type = 'sine', volume = 0.06, delay = 0) {
  const ctx = getContext();
  if (!ctx) return;
  try {
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  } catch {
    // Ignore audio context autoplay errors
  }
}

export function playSoftTap() {
  playTone(540, 0.07, 'sine', 0.035);
}

export function playMessageChime() {
  playTone(587.33, 0.14, 'sine', 0.045, 0);     // D5
  playTone(880.0, 0.2, 'sine', 0.04, 0.08);     // A5
}

export function playPartnerOnlineChime() {
  playTone(523.25, 0.16, 'triangle', 0.045, 0);    // C5
  playTone(659.25, 0.18, 'triangle', 0.045, 0.1);  // E5
  playTone(783.99, 0.28, 'sine', 0.05, 0.2);       // G5
}

export function playHeartChime() {
  playTone(659.25, 0.14, 'sine', 0.04, 0);
  playTone(783.99, 0.16, 'sine', 0.04, 0.07);
  playTone(1046.5, 0.28, 'sine', 0.045, 0.14);
}

export function playCountdownTick(isGo = false) {
  if (isGo) {
    playTone(880, 0.35, 'triangle', 0.07, 0);
    playTone(1174.66, 0.4, 'sine', 0.06, 0.08);
  } else {
    playTone(520, 0.12, 'sine', 0.055, 0);
  }
}

export function playCelebrationChime() {
  const notes = [523.25, 659.25, 783.99, 1046.5];
  notes.forEach((n, i) => playTone(n, 0.22, 'triangle', 0.05, i * 0.09));
}

export function playNudgeChime() {
  playTone(740, 0.12, 'sine', 0.055, 0);
  playTone(987.77, 0.18, 'sine', 0.055, 0.11);
}
