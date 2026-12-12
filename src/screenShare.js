// WebRTC screen sharing module for Adam & Lina's Space
import { db } from './firebase.js';
import {
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  collection,
  addDoc,
  getDocs
} from 'firebase/firestore';
import { getCurrentUser } from './auth.js';

let peerConnection = null;
let localStream = null;
let callDocRef = null;
let unsubscribeCall = null;
let unsubscribeSenderCandidates = null;
let unsubscribeReceiverCandidates = null;

const servers = {
  iceServers: [
    {
      urls: [
        'stun:stun.l.google.com:19302',
        'stun:stun1.l.google.com:19302',
        'stun:stun2.l.google.com:19302'
      ]
    }
  ],
  iceCandidatePoolSize: 10
};

export async function startScreenSharing(onLocalStream, onEnded, onStateChange) {
  const user = getCurrentUser();
  if (!user) return;

  try {
    // 1. Get media stream
    localStream = await navigator.mediaDevices.getDisplayMedia({
      video: {
        cursor: 'always'
      },
      audio: true
    });
    if (onLocalStream) onLocalStream(localStream);

    // 2. Setup Peer Connection
    peerConnection = new RTCPeerConnection(servers);
    const pendingRemoteCandidates = [];

    localStream.getTracks().forEach(track => {
      peerConnection.addTrack(track, localStream);
    });

    peerConnection.onconnectionstatechange = () => {
      if (onStateChange && peerConnection) {
        onStateChange(peerConnection.connectionState);
      }
    };

    // Listen for browser native "Stop sharing" bar click
    const videoTrack = localStream.getVideoTracks()[0];
    if (videoTrack) {
      videoTrack.addEventListener('ended', async () => {
        await stopScreenSharing();
        if (onEnded) onEnded();
      });
    }

    // 3. Signaling setup
    callDocRef = doc(db, 'calls', 'screen-share');
    const senderCandidatesRef = collection(db, 'calls', 'screen-share', 'senderCandidates');
    const receiverCandidatesRef = collection(db, 'calls', 'screen-share', 'receiverCandidates');

    await deleteCollectionDocs('calls/screen-share/senderCandidates');
    await deleteCollectionDocs('calls/screen-share/receiverCandidates');

    peerConnection.onicecandidate = (event) => {
      if (event.candidate) {
        addDoc(senderCandidatesRef, event.candidate.toJSON()).catch(() => {});
      }
    };

    const offerDescription = await peerConnection.createOffer();
    await peerConnection.setLocalDescription(offerDescription);

    const offer = {
      sdp: offerDescription.sdp,
      type: offerDescription.type
    };

    await setDoc(callDocRef, {
      offer,
      sender: user.key,
      senderName: user.name,
      active: true,
      createdAt: Date.now()
    });

    // Listen for Remote Answer
    unsubscribeCall = onSnapshot(callDocRef, async (snapshot) => {
      const data = snapshot.data();
      if (peerConnection && !peerConnection.currentRemoteDescription && data?.answer) {
        try {
          const answerDescription = new RTCSessionDescription(data.answer);
          await peerConnection.setRemoteDescription(answerDescription);
          while (pendingRemoteCandidates.length > 0) {
            const c = pendingRemoteCandidates.shift();
            await peerConnection.addIceCandidate(c).catch(() => {});
          }
        } catch (err) {
          console.error('Error setting remote answer:', err);
        }
      }
    });

    // Listen for Receiver ICE Candidates
    unsubscribeReceiverCandidates = onSnapshot(receiverCandidatesRef, (snapshot) => {
      snapshot.docChanges().forEach((change) => {
        if (change.type === 'added' && peerConnection) {
          const candidate = new RTCIceCandidate(change.doc.data());
          if (peerConnection.currentRemoteDescription) {
            peerConnection.addIceCandidate(candidate).catch(() => {});
          } else {
            pendingRemoteCandidates.push(candidate);
          }
        }
      });
    });

  } catch (err) {
    console.error('Error starting screen share:', err);
    await stopScreenSharing();
    throw err;
  }
}

export function listenForIncomingShare(onStream, onEnd) {
  const user = getCurrentUser();
  if (!user) return () => {};

  const docRef = doc(db, 'calls', 'screen-share');
  const senderCandidatesRef = collection(db, 'calls', 'screen-share', 'senderCandidates');
  const receiverCandidatesRef = collection(db, 'calls', 'screen-share', 'receiverCandidates');

  let receiverConnection = null;

  const unsubscribe = onSnapshot(docRef, async (snapshot) => {
    const data = snapshot.data();

    if (data?.active && data.sender !== user.key && data.offer) {
      if (!receiverConnection) {
        receiverConnection = new RTCPeerConnection(servers);
        peerConnection = receiverConnection;
        const pendingCandidates = [];

        receiverConnection.ontrack = (event) => {
          if (event.streams[0]) {
            onStream(event.streams[0], data.senderName);
          }
        };

        receiverConnection.onconnectionstatechange = () => {
          if (!receiverConnection) return;
          if (receiverConnection.connectionState === 'disconnected' || receiverConnection.connectionState === 'failed') {
            stopIncomingShare(onEnd);
            receiverConnection = null;
          }
        };

        receiverConnection.onicecandidate = (event) => {
          if (event.candidate) {
            addDoc(receiverCandidatesRef, event.candidate.toJSON()).catch(() => {});
          }
        };

        try {
          const offerDescription = new RTCSessionDescription(data.offer);
          await receiverConnection.setRemoteDescription(offerDescription);

          const answerDescription = await receiverConnection.createAnswer();
          await receiverConnection.setLocalDescription(answerDescription);

          await updateDoc(docRef, {
            answer: {
              sdp: answerDescription.sdp,
              type: answerDescription.type
            }
          });

          while (pendingCandidates.length > 0) {
            const c = pendingCandidates.shift();
            await receiverConnection.addIceCandidate(c).catch(() => {});
          }

          unsubscribeSenderCandidates = onSnapshot(senderCandidatesRef, (snap) => {
            snap.docChanges().forEach((change) => {
              if (change.type === 'added' && receiverConnection) {
                const candidate = new RTCIceCandidate(change.doc.data());
                if (receiverConnection.currentRemoteDescription) {
                  receiverConnection.addIceCandidate(candidate).catch(() => {});
                } else {
                  pendingCandidates.push(candidate);
                }
              }
            });
          });
        } catch (err) {
          console.error('Error handling incoming screen share:', err);
          stopIncomingShare(onEnd);
          receiverConnection = null;
        }
      }
    } else {
      if (receiverConnection) {
        stopIncomingShare(onEnd);
        receiverConnection = null;
      }
    }
  });

  return () => {
    unsubscribe();
    if (receiverConnection) {
      stopIncomingShare(onEnd);
      receiverConnection = null;
    }
  };
}

function stopIncomingShare(onEnd) {
  if (unsubscribeSenderCandidates) {
    unsubscribeSenderCandidates();
    unsubscribeSenderCandidates = null;
  }
  if (peerConnection) {
    try { peerConnection.close(); } catch { /* ignore */ }
    peerConnection = null;
  }
  if (onEnd) onEnd();
}

export async function stopScreenSharing() {
  if (unsubscribeCall) {
    unsubscribeCall();
    unsubscribeCall = null;
  }
  if (unsubscribeReceiverCandidates) {
    unsubscribeReceiverCandidates();
    unsubscribeReceiverCandidates = null;
  }
  if (unsubscribeSenderCandidates) {
    unsubscribeSenderCandidates();
    unsubscribeSenderCandidates = null;
  }

  if (callDocRef) {
    try {
      await deleteDoc(callDocRef);
      await deleteCollectionDocs('calls/screen-share/senderCandidates');
      await deleteCollectionDocs('calls/screen-share/receiverCandidates');
    } catch (err) {
      console.error('Error cleaning up firestore signaling:', err);
    }
    callDocRef = null;
  }

  if (localStream) {
    localStream.getTracks().forEach(track => track.stop());
    localStream = null;
  }

  if (peerConnection) {
    try { peerConnection.close(); } catch { /* ignore */ }
    peerConnection = null;
  }
}

async function deleteCollectionDocs(path) {
  try {
    const querySnapshot = await getDocs(collection(db, path));
    const promises = querySnapshot.docs.map(d => deleteDoc(d.ref));
    await Promise.all(promises);
  } catch (err) {
    console.error(`Error deleting collection docs for ${path}:`, err);
  }
}
