---
title: Calls
summary: Calls are a full mesh of up to 4 people over WebRTC.
---

# Calls

Calls are a full mesh of up to 4 people over WebRTC (the browser's `RTCPeerConnection`, or `react-native-webrtc` in the apps; same API).

- Signalling: `packages/net/signal.ts` (`SignalMsg`: offer, answer, ice, bye; room, from, to). It travels inside the end-to-end encrypted relay frame, so the relay sees only ciphertext.
- Mesh: `packages/net/rtc.ts` `createMesh({ self, room, rtc, send, ice })`. `join(peers)` starts links (the lower id offers), `onSignal(msg)` takes relay frames, `broadcast(text)` / `send(to, text)` use the data channel, `leave()` says bye.
- Cap: 4 people; a fifth `join` throws, extra incoming signals are ignored.
- Capability: `packages/capabilities/rtc` (permission `rtc`, native `rtcJoin` needs the screen). Without WebRTC the call button shows a one-line note.
- Limits: without `ice` servers only peers on one network connect; TURN is not bundled. Media tracks (mic, camera) are added by the app on top of the mesh; real calls are checked by a person.
