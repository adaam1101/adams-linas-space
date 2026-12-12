// Hi-Fi Stereo WebRTC Live Music Audio Streamer (Adam's PC -> Lina's PC & Phone)
// Uses Firestore signaling under calls/music-stream (already permitted by firestore.rules).
// Streams ONLY stereo 48kHz Opus audio (zero video bandwidth) with late-joiner / reconnect support!
import { db } from './firebase.js';
import {
  doc,
  setDoc,
  updateDoc,
  onSnapshot,
  collection,
  addDoc,
  getDocs,
  deleteDoc
} from 'firebase/firestore';
import { getCurrentUser } from './auth.js';

const MUSIC_CALL_DOC = 'music-stream';

const RTC_CONFIG = {
  iceServers: [
    {
      urls: [
        'stun:stun.l.google.com:19302',
        'stun:stun1.l.google.com:19302',
        'stun:stun2.l.google.com:19302',
        'stun:stun3.l.google.com:19302'
      ]
    }
  ],
  iceCandidatePoolSize: 10
};

let hostCaptureStream = null;
let hostAudioTrack = null;
let hostPeer = null;
let hostDocUnsub = null;
let hostRecvCandUnsub = null;
let hostSessionId = '';
let lastHandledReconnectReq = 0;
let hostStateCb = null;
let hostEndedCb = null;

let listenerPeer = null;
let listenerDocUnsub = null;
let listenerSenderCandUnsub = null;
let listenerActiveSessionId = '';

// Upgrade Opus SDP to hi-fi stereo music (128kbps, DTX off so quiet intros stay smooth)
function tuneOpusForMusic(sdp) {
  if (!sdp) return sdp;
  const opusMatch = sdp.match(/a=rtpmap:(\d+) opus\/48000\/2/);
  if (!opusMatch) return sdp;
  const pt = opusMatch[1];
  const fmtpRegex = new RegExp(`a=fmtp:${pt} ([^\\r\\n]+)`);
  if (fmtpRegex.test(sdp)) {
    return sdp.replace(fmtpRegex, (_, params) => {
      let next = params;
      if (!next.includes('stereo=')) next += ';stereo=1';
      if (!next.includes('sprop-stereo=')) next += ';sprop-stereo=1';
      if (!next.includes('maxaveragebitrate=')) next += ';maxaveragebitrate=128000';
      if (!next.includes('usedtx=')) next += ';usedtx=0';
      return `a=fmtp:${pt} ${next}`;
    });
  }
  return sdp.replace(
    `a=rtpmap:${pt} opus/48000/2`,
    `a=rtpmap:${pt} opus/48000/2\r\na=fmtp:${pt} minptime=10;useinbandfec=1;stereo=1;sprop-stereo=1;maxaveragebitrate=128000;usedtx=0`
  );
}

async function clearSubcollection(path) {
  try {
    const snap = await getDocs(collection(db, path));
    await Promise.all(snap.docs.map(d => deleteDoc(d.ref).catch(() => {})));
  } catch { /* ignore */ }
}

export function canHostMusicAudioStream() {
  return Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getDisplayMedia === 'function');
}

export function isHostingMusicStream() {
  return Boolean(hostCaptureStream && hostAudioTrack && hostAudioTrack.readyState === 'live');
}

// ─── HOST SIDE (Adam's PC streaming tab/system audio to Lina) ───
async function createAndPublishHostOffer(user) {
  if (!hostAudioTrack || hostAudioTrack.readyState !== 'live') return;

  // Tear down previous peer connection cleanly if renegotiating for a late joiner
  if (hostRecvCandUnsub) { hostRecvCandUnsub(); hostRecvCandUnsub = null; }
  if (hostPeer) {
    try { hostPeer.close(); } catch { /* ignore */ }
    hostPeer = null;
  }

  hostSessionId = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const callRef = doc(db, 'calls', MUSIC_CALL_DOC);
  const senderCandRef = collection(db, 'calls', MUSIC_CALL_DOC, 'senderCandidates');
  const receiverCandRef = collection(db, 'calls', MUSIC_CALL_DOC, 'receiverCandidates');

  await clearSubcollection(`calls/${MUSIC_CALL_DOC}/senderCandidates`);
  await clearSubcollection(`calls/${MUSIC_CALL_DOC}/receiverCandidates`);

  hostPeer = new RTCPeerConnection(RTC_CONFIG);
  const pendingCandidates = [];

  // Send ONLY the stereo audio track (zero video bytes!)
  const audioOnlyStream = new MediaStream([hostAudioTrack]);
  hostPeer.addTrack(hostAudioTrack, audioOnlyStream);

  hostPeer.onconnectionstatechange = () => {
    if (hostStateCb && hostPeer) {
      hostStateCb(hostPeer.connectionState);
    }
  };

  hostPeer.onicecandidate = (ev) => {
    if (ev.candidate) {
      addDoc(senderCandRef, { ...ev.candidate.toJSON(), sessionId: hostSessionId }).catch(() => {});
    }
  };

  const offer = await hostPeer.createOffer({ offerToReceiveAudio: false, offerToReceiveVideo: false });
  const tunedOffer = { type: offer.type, sdp: tuneOpusForMusic(offer.sdp) };
  await hostPeer.setLocalDescription(tunedOffer);

  await setDoc(callRef, {
    active: true,
    sessionId: hostSessionId,
    sender: user.key,
    senderName: user.name,
    offer: tunedOffer,
    answer: null,
    answerSessionId: null,
    createdAt: Date.now()
  });

  // Listen for receiver ICE candidates for this session
  const thisSession = hostSessionId;
  hostRecvCandUnsub = onSnapshot(receiverCandRef, (snap) => {
    snap.docChanges().forEach((change) => {
      if (change.type !== 'added' || !hostPeer || hostSessionId !== thisSession) return;
      const d = change.doc.data();
      if (d.sessionId && d.sessionId !== thisSession) return;
      const cand = new RTCIceCandidate(d);
      if (hostPeer.currentRemoteDescription) {
        hostPeer.addIceCandidate(cand).catch(() => {});
      } else {
        pendingCandidates.push(cand);
      }
    });
  });

  // Attach helper on hostPeer for flushing remote answer
  hostPeer._applyAnswer = async (answer) => {
    if (!hostPeer || hostPeer.currentRemoteDescription) return;
    await hostPeer.setRemoteDescription(new RTCSessionDescription(answer));
    while (pendingCandidates.length > 0) {
      const c = pendingCandidates.shift();
      await hostPeer.addIceCandidate(c).catch(() => {});
    }
  };
}

export async function startHostingMusicStream({ onStateChange, onEnded } = {}) {
  const user = getCurrentUser();
  if (!user) throw new Error('Not signed in.');
  if (!canHostMusicAudioStream()) {
    throw new Error('Tab audio streaming is available on desktop Chrome, Brave, or Edge.');
  }

  await stopHostingMusicStream();
  hostStateCb = onStateChange || null;
  hostEndedCb = onEnded || null;

  try {
    hostCaptureStream = await navigator.mediaDevices.getDisplayMedia({
      video: true,
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        channelCount: 2,
        sampleRate: 48000
      },
      preferCurrentTab: true,
      selfBrowserSurface: 'include',
      systemAudio: 'include'
    });
  } catch (err) {
    await stopHostingMusicStream();
    throw err;
  }

  const audioTracks = hostCaptureStream.getAudioTracks();
  if (!audioTracks || audioTracks.length === 0) {
    await stopHostingMusicStream();
    throw new Error('No audio captured — make sure "Share tab audio" (or "Share system audio") is checked in the popup.');
  }

  hostAudioTrack = audioTracks[0];
  // Hint browser encoder for high-quality music
  try { hostAudioTrack.contentHint = 'music'; } catch { /* ignore */ }

  // End cleanly if user clicks Chrome's native "Stop sharing" button
  const handleTrackEnd = async () => {
    await stopHostingMusicStream();
    if (hostEndedCb) hostEndedCb();
  };
  hostAudioTrack.addEventListener('ended', handleTrackEnd);
  const videoTrack = hostCaptureStream.getVideoTracks()[0];
  if (videoTrack) videoTrack.addEventListener('ended', handleTrackEnd);

  await createAndPublishHostOffer(user);

  // Watch for answer & late-joiner reconnect requests from Lina
  const callRef = doc(db, 'calls', MUSIC_CALL_DOC);
  hostDocUnsub = onSnapshot(callRef, async (snap) => {
    const data = snap.data();
    if (!data?.active || data.sender !== user.key) return;

    // 1. Apply remote answer matching current offer session
    if (data.answer && data.answerSessionId === hostSessionId && hostPeer && !hostPeer.currentRemoteDescription) {
      try {
        await hostPeer._applyAnswer(data.answer);
      } catch { /* ignore */ }
    }

    // 2. If Lina joins late or refreshes her phone/PC, republish a fresh WebRTC offer!
    if (data.reconnectRequest && data.reconnectRequest > lastHandledReconnectReq) {
      lastHandledReconnectReq = data.reconnectRequest;
      await createAndPublishHostOffer(user);
    }
  });
}

export async function stopHostingMusicStream() {
  if (hostDocUnsub) { hostDocUnsub(); hostDocUnsub = null; }
  if (hostRecvCandUnsub) { hostRecvCandUnsub(); hostRecvCandUnsub = null; }
  if (hostPeer) {
    try { hostPeer.close(); } catch { /* ignore */ }
    hostPeer = null;
  }
  if (hostCaptureStream) {
    hostCaptureStream.getTracks().forEach(t => {
      try { t.stop(); } catch { /* ignore */ }
    });
    hostCaptureStream = null;
  }
  hostAudioTrack = null;
  hostSessionId = '';

  const user = getCurrentUser();
  if (user) {
    try {
      await setDoc(doc(db, 'calls', MUSIC_CALL_DOC), {
        active: false,
        offer: null,
        answer: null,
        endedAt: Date.now()
      }, { merge: true });
    } catch { /* ignore */ }
  }
}

// ─── LISTENER SIDE (Lina's PC & Phone receiving Adam's live stereo Spotify audio) ───
function closeListenerPeer() {
  if (listenerSenderCandUnsub) { listenerSenderCandUnsub(); listenerSenderCandUnsub = null; }
  if (listenerPeer) {
    try { listenerPeer.close(); } catch { /* ignore */ }
    listenerPeer = null;
  }
  listenerActiveSessionId = '';
}

export function listenForIncomingMusicStream({ onStream, onStatus, onEnded } = {}) {
  const user = getCurrentUser();
  if (!user) return () => {};

  const callRef = doc(db, 'calls', MUSIC_CALL_DOC);
  const senderCandRef = collection(db, 'calls', MUSIC_CALL_DOC, 'senderCandidates');
  const receiverCandRef = collection(db, 'calls', MUSIC_CALL_DOC, 'receiverCandidates');

  let requestedSessionId = '';

  listenerDocUnsub = onSnapshot(callRef, async (snap) => {
    const data = snap.data();

    if (!data?.active || data.sender === user.key) {
      if (listenerPeer || listenerActiveSessionId) {
        closeListenerPeer();
        if (onEnded) onEnded();
      }
      requestedSessionId = '';
      return;
    }

    const sessionId = data.sessionId || '';
    if (!sessionId || !data.offer) return;

    // If this offer was already answered by an older tab/device, ask Adam's PC for a fresh offer!
    if (data.answer && data.answerSessionId === sessionId && listenerActiveSessionId !== sessionId) {
      if (requestedSessionId !== sessionId) {
        requestedSessionId = sessionId;
        if (onStatus) onStatus('connecting', data.senderName);
        updateDoc(callRef, { reconnectRequest: Date.now() }).catch(() => {});
      }
      return;
    }

    // Already connected/connecting to this session
    if (listenerActiveSessionId === sessionId) return;

    closeListenerPeer();
    listenerActiveSessionId = sessionId;
    if (onStatus) onStatus('connecting', data.senderName);

    const pc = new RTCPeerConnection(RTC_CONFIG);
    listenerPeer = pc;
    const pendingCandidates = [];

    pc.ontrack = (ev) => {
      const stream = ev.streams?.[0] || new MediaStream([ev.track]);
      if (onStream) onStream(stream, data.senderName);
    };

    pc.onconnectionstatechange = () => {
      if (listenerPeer !== pc) return;
      if (pc.connectionState === 'connected') {
        if (onStatus) onStatus('connected', data.senderName);
      } else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
        if (onStatus) onStatus('reconnecting', data.senderName);
      }
    };

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        addDoc(receiverCandRef, { ...ev.candidate.toJSON(), sessionId }).catch(() => {});
      }
    };

    try {
      await pc.setRemoteDescription(new RTCSessionDescription(data.offer));
      const answer = await pc.createAnswer();
      const tunedAnswer = { type: answer.type, sdp: tuneOpusForMusic(answer.sdp) };
      await pc.setLocalDescription(tunedAnswer);

      await updateDoc(callRef, {
        answer: tunedAnswer,
        answerSessionId: sessionId
      });

      while (pendingCandidates.length > 0) {
        const c = pendingCandidates.shift();
        await pc.addIceCandidate(c).catch(() => {});
      }

      listenerSenderCandUnsub = onSnapshot(senderCandRef, (candSnap) => {
        candSnap.docChanges().forEach((change) => {
          if (change.type !== 'added' || listenerPeer !== pc) return;
          const d = change.doc.data();
          if (d.sessionId && d.sessionId !== sessionId) return;
          const cand = new RTCIceCandidate(d);
          if (pc.currentRemoteDescription) {
            pc.addIceCandidate(cand).catch(() => {});
          } else {
            pendingCandidates.push(cand);
          }
        });
      });
    } catch (err) {
      console.error('Music stream answer error:', err);
      closeListenerPeer();
      if (onEnded) onEnded();
    }
  });

  return () => {
    if (listenerDocUnsub) { listenerDocUnsub(); listenerDocUnsub = null; }
    closeListenerPeer();
  };
}
