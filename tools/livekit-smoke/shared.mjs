export const ROOM = "meetflow-smoke";
export const HTTP_URL = "http://localhost:7880";
export const WS_URL = "ws://localhost:7880";
export function loopbackUrl(value, protocols) {
  const u = new URL(value);
  if (
    !protocols.includes(u.protocol) ||
    !["localhost", "127.0.0.1", "[::1]"].includes(u.hostname) ||
    u.username ||
    u.password
  )
    throw new Error("Only loopback URLs without credentials are allowed.");
  return u;
}
export const grants = Object.freeze({
  roomJoin: true,
  room: ROOM,
  canPublish: true,
  canSubscribe: true,
  canPublishData: false,
  roomAdmin: false,
  roomCreate: false,
  roomList: false,
});
