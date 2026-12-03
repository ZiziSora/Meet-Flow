import {
  Room,
  RoomEvent,
  Track,
  LocalAudioTrack,
  LocalVideoTrack,
} from "livekit-client";
import { loopbackUrl } from "./shared.mjs";
const $ = (id) => document.getElementById(id);
let room,
  canvasTimer,
  context,
  oscillator,
  statsTimer,
  busy = false,
  cleaning = false,
  mode = "";
const localTracks = new Set();
function error(e) {
  $("error").textContent = e?.message || String(e);
}
function participants() {
  $("participants").replaceChildren();
  for (const p of [
    room?.localParticipant,
    ...(room?.remoteParticipants.values() || []),
  ].filter(Boolean)) {
    const li = document.createElement("li");
    li.textContent = p.identity + (p.isLocal ? " (you)" : "");
    $("participants").append(li);
  }
}
function media(track, participant, local = false) {
  const element = track.attach();
  element.dataset.sid = track.sid || track.mediaStreamTrack.id;
  if (local) {
    element.muted = true;
    localTracks.add(track);
  }
  element.autoplay = true;
  if (element.tagName === "VIDEO") element.playsInline = true;
  const wrap = document.createElement("section");
  const title = document.createElement("p");
  title.textContent =
    participant.identity +
    " / " +
    track.kind +
    (local ? " (local)" : " (remote)");
  wrap.append(title, element);
  $("tracks").append(wrap);
  element.play().catch(() => {
    $("error").textContent = "Autoplay blocked. Click Play remote audio.";
  });
}
function detach(track) {
  for (const element of track.detach()) element.parentElement?.remove();
}
function controls(connected) {
  for (const id of ["synthetic", "devices", "disconnect"])
    $(id).disabled = !connected;
  $("connect").disabled = connected || busy;
  $("prepare-ice").disabled = connected || busy;
}
async function stopPublishing() {
  for (const publication of room?.localParticipant.trackPublications.values() ||
    []) {
    if (publication.track) localTracks.add(publication.track);
  }
  if (canvasTimer) clearInterval(canvasTimer);
  canvasTimer = undefined;
  oscillator?.stop();
  oscillator = undefined;
  for (const track of localTracks) {
    try {
      if (room?.state === "connected")
        await room.localParticipant.unpublishTrack(track);
    } finally {
      track.stop();
      detach(track);
    }
  }
  localTracks.clear();
  await context?.close();
  context = undefined;
  mode = "";
}
async function cleanup() {
  if (cleaning) return;
  cleaning = true;
  try {
    clearInterval(statsTimer);
    statsTimer = undefined;
    await stopPublishing();
    room?.disconnect();
    room = undefined;
    $("tracks").replaceChildren();
    $("participants").replaceChildren();
    $("identity").textContent = "";
    controls(false);
    $("status").textContent = "Disconnected";
  } finally {
    cleaning = false;
  }
}
async function stats() {
  if (!room) return;
  const lines = [];
  for (const p of room.remoteParticipants.values())
    for (const publication of p.trackPublications.values()) {
      const track = publication.track;
      if (!track) continue;
      try {
        const report = await track.getRTCStatsReport();
        report?.forEach((item) => {
          if (item.type === "inbound-rtp")
            lines.push(
              p.identity +
                " / " +
                track.kind +
                " bytesReceived=" +
                item.bytesReceived +
                " packetsReceived=" +
                item.packetsReceived +
                " framesDecoded=" +
                (item.framesDecoded ?? "n/a"),
            );
        });
      } catch {
        lines.push("Stats unavailable for " + p.identity);
      }
    }
  $("stats").textContent =
    lines.join("\n") ||
    "No inbound media yet. Have the other client publish tracks.";
}
// Opt-in: Chrome can withhold local TCP ICE candidates until media permission.
// This probe immediately stops capture and never publishes a microphone track.
$("prepare-ice").onclick = async () => {
  if (busy || room) return;
  busy = true;
  controls(false);
  $("error").textContent = "";
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    stream.getTracks().forEach((track) => track.stop());
    $("status").textContent = "Microphone permission granted; capture stopped. Click Connect.";
  } catch (e) {
    error(e);
  } finally {
    busy = false;
    controls(false);
  }
};
$("connect-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (busy || room) return;
  try {
    busy = true;
    controls(false);
    $("error").textContent = "";
    const url = $("url").value.trim();
    loopbackUrl(url, ["ws:"]);
    const token = $("token").value.trim();
    room = new Room({ adaptiveStream: true, dynacast: true });
    room.on(RoomEvent.ConnectionStateChanged, (state) => {
      $("status").textContent = state;
    });
    room
      .on(RoomEvent.ParticipantConnected, participants)
      .on(RoomEvent.ParticipantDisconnected, participants);
    room.on(RoomEvent.TrackSubscribed, (t, pub, p) => media(t, p));
    room.on(RoomEvent.TrackUnsubscribed, detach);
    room.on(RoomEvent.Disconnected, () => {
      void cleanup().catch(error);
    });
    await room.connect(url, token);
    $("token").value = "";
    $("identity").textContent = room.localParticipant.identity;
    participants();
    controls(true);
    statsTimer = setInterval(() => void stats(), 1000);
  } catch (e) {
    error(e);
    await cleanup();
  } finally {
    busy = false;
    controls(room?.state === "connected");
  }
});
async function publishing(fn) {
  if (busy || !room) return;
  busy = true;
  controls(false);
  try {
    await stopPublishing();
    await fn();
  } catch (e) {
    error(e);
    await stopPublishing();
  } finally {
    busy = false;
    controls(room?.state === "connected");
  }
}
$("synthetic").onclick = () =>
  void publishing(async () => {
    mode = "synthetic";
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 360;
    const ctx = canvas.getContext("2d");
    let n = 0;
    const draw = () => {
      ctx.fillStyle = "#173c31";
      ctx.fillRect(0, 0, 640, 360);
      ctx.fillStyle = "white";
      ctx.font = "28px sans-serif";
      ctx.fillText(room.localParticipant.identity, 30, 80);
      ctx.fillText("Frame " + n++, 30, 160);
      ctx.fillText(new Date().toISOString(), 30, 240);
    };
    draw();
    canvasTimer = setInterval(draw, 100);
    const video = new LocalVideoTrack(
      canvas.captureStream(10).getVideoTracks()[0],
    );
    localTracks.add(video);
    context = new AudioContext();
    await context.resume();
    oscillator = context.createOscillator();
    const gain = context.createGain();
    gain.gain.value = 0.015;
    const dest = context.createMediaStreamDestination();
    oscillator.connect(gain).connect(dest);
    oscillator.frequency.value =
      room.localParticipant.identity === "smoke-a" ? 440 : 660;
    oscillator.start();
    const audio = new LocalAudioTrack(dest.stream.getAudioTracks()[0]);
    localTracks.add(audio);
    await room.localParticipant.publishTrack(video, {
      source: Track.Source.Camera,
    });
    await room.localParticipant.publishTrack(audio, {
      source: Track.Source.Microphone,
    });
    media(video, room.localParticipant, true);
    $("status").textContent = "Connected / publishing " + mode;
  });
$("devices").onclick = () =>
  void publishing(async () => {
    await room.localParticipant.setCameraEnabled(true);
    await room.localParticipant.setMicrophoneEnabled(true);
    for (const publication of room.localParticipant.trackPublications.values()) {
      if (publication.track) {
        localTracks.add(publication.track);
        media(publication.track, room.localParticipant, true);
      }
    }
  });
$("disconnect").onclick = () => void cleanup().catch(error);
$("play").onclick = () => {
  for (const el of document.querySelectorAll("audio,video"))
    void el.play().catch(error);
};
window.addEventListener("pagehide", () => {
  for (const t of localTracks) t.stop();
  void room?.disconnect();
  void context?.close();
});
controls(false);
