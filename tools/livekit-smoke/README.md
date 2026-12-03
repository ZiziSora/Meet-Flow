# LiveKit local smoke tool

Independent of MeetFlow auth/database. See
[LiveKitLocalSetup.md](../../docs/LiveKitLocalSetup.md) for the full Windows/WSL2 runbook.

    npm ci
    npm run token
    npm run dev

Open http://localhost:5174 in two tabs, paste the two different tokens, connect
and publish test audio/video in each. See participant lists, remote videos,
audio playback and increasing inbound media bytes. API success alone is not
media success. The token generator uses public local-only dev credentials.

Room Service commands:

    npm run check
    npm run create-room
    npm run rooms
    npm run participants
    npm run delete-room

Deletion only targets meetflow-smoke. Test invalid/expired/wrong-room tokens by
editing the browser input with dedicated test tokens; do not use real secrets.
For wrong-room tests, a token scoped to another room joins that other room;
it cannot subscribe to meetflow-smoke. The connection protocol derives the room
from the token, not from a room-name input on the page.

Use headphones when testing physical devices. No device permission is requested automatically. Before Connect, the optional
Allow microphone for local ICE button requests microphone permission and immediately
stops the capture without publishing. On Chromium this can expose local TCP ICE
candidates otherwise withheld by the browser. Enable real camera/mic publishes devices
only after connection. Synthetic tracks need no devices.
The Play remote audio button handles browser autoplay restrictions.

    npm test
    npm run build

These validate files, grants and the client build, not a running media service.

## Docker Desktop local connection troubleshooting

The default local.ps1 profile is now bridge/TCP. Host networking can accept
the TCP port probe yet fail ICE when Docker forwards connections as IPv6 loopback
while the server only has usable IPv4 candidates. The bridge fallback has been
tested with two local Chromium clients, remote synthetic video and inbound bytes.
It publishes only 127.0.0.1:7880 and 127.0.0.1:7881; no LAN/public endpoints.

Before Connect, click Allow microphone for local ICE and approve the request.
Capture stops immediately. This exposes TCP host candidates on the tested Chrome.
Use fresh tokens and different identities. Scroll remote videos into view so
adaptive stream does not pause them. For production/network testing use a
separate deployment plan; this localhost TCP setup does not test UDP or TURN.
