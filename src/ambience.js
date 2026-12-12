// Cozy Ambient Sound Mixer — 100% Web Audio API procedural soundscapes
// Channels: Rain on Window, Crackling Fireplace, Soft Ocean Waves, Night Breeze

export const AMBIENT_CHANNELS = [
  { id: 'rain', name: 'Rain on Window', desc: 'Gentle evening rainfall', color: '#38bdf8' },
  { id: 'fireplace', name: 'Crackling Fireplace', desc: 'Warm hearth & soft embers', color: '#fb923c' },
  { id: 'ocean', name: 'Soft Ocean Waves', desc: 'Slow breathing night surf', color: '#2dd4bf' },
  { id: 'breeze', name: 'Midnight Breeze', desc: 'Quiet airy wind shimmer', color: '#c084fc' }
];

export const AMBIENT_PRESETS = [
  { id: 'rainy', name: 'Rainy Night', levels: { rain: 55, fireplace: 30, ocean: 0, breeze: 15 } },
  { id: 'fireside', name: 'Fireside', levels: { rain: 15, fireplace: 65, ocean: 0, breeze: 0 } },
  { id: 'beach', name: 'Midnight Coast', levels: { rain: 0, fireplace: 0, ocean: 62, breeze: 25 } },
  { id: 'off', name: 'Silence', levels: { rain: 0, fireplace: 0, ocean: 0, breeze: 0 } }
];

let ctx = null;
let masterGain = null;
let isMasterMuted = false;
const activeNodes = {};
const levels = { rain: 0, fireplace: 0, ocean: 0, breeze: 0 };

function ensureContext() {
  if (!ctx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    ctx = new AudioCtx();
    masterGain = ctx.createGain();
    masterGain.gain.value = isMasterMuted ? 0 : 1;
    masterGain.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
  return ctx;
}

// Generate looping stereo pink/brown noise buffer
function createNoiseBuffer(audioCtx, type = 'pink', seconds = 4) {
  const length = audioCtx.sampleRate * seconds;
  const buffer = audioCtx.createBuffer(2, length, audioCtx.sampleRate);

  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    if (type === 'brown') {
      let lastOut = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        lastOut = (lastOut + 0.02 * white) / 1.02;
        data[i] = lastOut * 3.2;
      }
    } else {
      // Paul Kellet's warm pink noise filter
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.05;
        b6 = white * 0.115926;
      }
    }
  }
  return buffer;
}

function buildRainChannel(audioCtx, dest) {
  const outGain = audioCtx.createGain();
  outGain.gain.value = 0.0001;
  outGain.connect(dest);

  // Warm steady rainfall bed
  const src = audioCtx.createBufferSource();
  src.buffer = createNoiseBuffer(audioCtx, 'pink', 5);
  src.loop = true;

  const lp = audioCtx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 1850;

  const hp = audioCtx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 260;

  src.connect(hp);
  hp.connect(lp);
  lp.connect(outGain);
  src.start();

  // Gentle soft raindrop taps on glass
  const dropTimer = setInterval(() => {
    if (!ctx || levels.rain <= 0 || isMasterMuted) return;
    if (Math.random() > 0.45) return;
    try {
      const now = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      osc.type = 'sine';
      const freq = 900 + Math.random() * 1400;
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.6, now + 0.035);
      const dropVol = (levels.rain / 100) * (0.008 + Math.random() * 0.012);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(dropVol, now + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);
      osc.connect(g);
      g.connect(dest);
      osc.start(now);
      osc.stop(now + 0.05);
    } catch { /* ignore */ }
  }, 190);

  return {
    gainNode: outGain,
    maxGain: 0.42,
    cleanup: () => {
      clearInterval(dropTimer);
      try { src.stop(); } catch { /* ignore */ }
      outGain.disconnect();
    }
  };
}

function buildFireplaceChannel(audioCtx, dest) {
  const outGain = audioCtx.createGain();
  outGain.gain.value = 0.0001;
  outGain.connect(dest);

  // Warm low hearth rumble
  const src = audioCtx.createBufferSource();
  src.buffer = createNoiseBuffer(audioCtx, 'brown', 5);
  src.loop = true;

  const lp = audioCtx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 210;

  // Subtle flame flicker modulation
  const lfo = audioCtx.createOscillator();
  lfo.frequency.value = 0.65;
  const lfoGain = audioCtx.createGain();
  lfoGain.gain.value = 45;
  lfo.connect(lfoGain);
  lfoGain.connect(lp.frequency);
  lfo.start();

  src.connect(lp);
  lp.connect(outGain);
  src.start();

  // Realistic soft wood crackle micro-pops
  const crackleBuf = audioCtx.createBuffer(1, Math.floor(audioCtx.sampleRate * 0.025), audioCtx.sampleRate);
  const cData = crackleBuf.getChannelData(0);
  for (let i = 0; i < cData.length; i++) {
    cData[i] = (Math.random() * 2 - 1) * Math.exp(-i / (cData.length * 0.2));
  }

  const crackleTimer = setInterval(() => {
    if (!ctx || levels.fireplace <= 0 || isMasterMuted) return;
    if (Math.random() > 0.38) return;
    try {
      const pop = audioCtx.createBufferSource();
      pop.buffer = crackleBuf;
      const bp = audioCtx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1800 + Math.random() * 2800;
      bp.Q.value = 1.4;
      const g = audioCtx.createGain();
      g.gain.value = (levels.fireplace / 100) * (0.04 + Math.random() * 0.09);
      pop.connect(bp);
      bp.connect(g);
      g.connect(dest);
      pop.start();
    } catch { /* ignore */ }
  }, 150);

  return {
    gainNode: outGain,
    maxGain: 0.65,
    cleanup: () => {
      clearInterval(crackleTimer);
      try { src.stop(); lfo.stop(); } catch { /* ignore */ }
      outGain.disconnect();
    }
  };
}

function buildOceanChannel(audioCtx, dest) {
  const outGain = audioCtx.createGain();
  outGain.gain.value = 0.0001;
  outGain.connect(dest);

  const src = audioCtx.createBufferSource();
  src.buffer = createNoiseBuffer(audioCtx, 'pink', 6);
  src.loop = true;

  const lp = audioCtx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 480;

  const waveGain = audioCtx.createGain();
  waveGain.gain.value = 0.55;

  // Slow ~8.5-second breathing ocean surf cycle
  const lfo = audioCtx.createOscillator();
  lfo.type = 'sine';
  lfo.frequency.value = 0.115;

  const lfoDepthGain = audioCtx.createGain();
  lfoDepthGain.gain.value = 0.35;
  lfo.connect(lfoDepthGain);
  lfoDepthGain.connect(waveGain.gain);

  const lfoFreqGain = audioCtx.createGain();
  lfoFreqGain.gain.value = 340;
  lfo.connect(lfoFreqGain);
  lfoFreqGain.connect(lp.frequency);
  lfo.start();

  src.connect(lp);
  lp.connect(waveGain);
  waveGain.connect(outGain);
  src.start();

  return {
    gainNode: outGain,
    maxGain: 0.48,
    cleanup: () => {
      try { src.stop(); lfo.stop(); } catch { /* ignore */ }
      outGain.disconnect();
    }
  };
}

function buildBreezeChannel(audioCtx, dest) {
  const outGain = audioCtx.createGain();
  outGain.gain.value = 0.0001;
  outGain.connect(dest);

  const src = audioCtx.createBufferSource();
  src.buffer = createNoiseBuffer(audioCtx, 'pink', 6);
  src.loop = true;

  const bp = audioCtx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 420;
  bp.Q.value = 2.6;

  const lfo = audioCtx.createOscillator();
  lfo.type = 'sine';
  lfo.frequency.value = 0.09;
  const lfoGain = audioCtx.createGain();
  lfoGain.gain.value = 180;
  lfo.connect(lfoGain);
  lfoGain.connect(bp.frequency);
  lfo.start();

  src.connect(bp);
  bp.connect(outGain);
  src.start();

  return {
    gainNode: outGain,
    maxGain: 0.32,
    cleanup: () => {
      try { src.stop(); lfo.stop(); } catch { /* ignore */ }
      outGain.disconnect();
    }
  };
}

const BUILDERS = {
  rain: buildRainChannel,
  fireplace: buildFireplaceChannel,
  ocean: buildOceanChannel,
  breeze: buildBreezeChannel
};

export function setAmbientLevel(channelId, percent) {
  const clamped = Math.max(0, Math.min(100, Number(percent) || 0));
  levels[channelId] = clamped;

  if (clamped === 0) {
    if (activeNodes[channelId]) {
      const node = activeNodes[channelId];
      if (ctx) {
        node.gainNode.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.12);
      }
      setTimeout(() => {
        if (levels[channelId] === 0 && activeNodes[channelId] === node) {
          node.cleanup();
          delete activeNodes[channelId];
        }
      }, 400);
    }
    return;
  }

  const audioCtx = ensureContext();
  if (!audioCtx || !masterGain) return;

  if (!activeNodes[channelId] && BUILDERS[channelId]) {
    activeNodes[channelId] = BUILDERS[channelId](audioCtx, masterGain);
  }

  const node = activeNodes[channelId];
  if (node) {
    const target = Math.max(0.0001, (clamped / 100) * node.maxGain);
    node.gainNode.gain.setTargetAtTime(target, audioCtx.currentTime, 0.14);
  }
}

export function applyAmbientPreset(presetLevels) {
  Object.entries(presetLevels).forEach(([id, val]) => setAmbientLevel(id, val));
}

export function getAmbientLevels() {
  return { ...levels };
}

export function isAnyAmbientActive() {
  if (isMasterMuted) return false;
  return Object.values(levels).some(v => v > 0);
}

export function toggleAmbientMasterMute() {
  isMasterMuted = !isMasterMuted;
  if (ctx && masterGain) {
    masterGain.gain.setTargetAtTime(isMasterMuted ? 0.0001 : 1, ctx.currentTime, 0.1);
  }
  return isMasterMuted;
}

export function isAmbientMasterMuted() {
  return isMasterMuted;
}

export function stopAllAmbient() {
  Object.keys(levels).forEach(k => setAmbientLevel(k, 0));
}
