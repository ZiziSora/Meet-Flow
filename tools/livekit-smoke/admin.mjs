import { AccessToken, RoomServiceClient } from "livekit-server-sdk";
import { ROOM, HTTP_URL, loopbackUrl, grants } from "./shared.mjs";
const command = process.argv[2] || "check";
// Known public development credentials only. No .env is loaded.
const key = "devkey",
  secret = "secret";
loopbackUrl(HTTP_URL, ["http:"]);
const client = new RoomServiceClient(HTTP_URL, key, secret);
async function run() {
  switch (command) {
    case "tokens":
      for (const identity of ["smoke-a", "smoke-b"]) {
        const token = new AccessToken(key, secret, { identity, ttl: "10m" });
        token.addGrant({ ...grants });
        console.log(identity + ":\n" + (await token.toJwt()) + "\n");
      }
      break;
    case "check": {
      const rooms = await client.listRooms();
      console.log(
        "Authenticated API OK. Rooms: " +
          rooms.length +
          ". Media is NOT verified.",
      );
      const wrong = new RoomServiceClient(
        HTTP_URL,
        key,
        "intentionally-wrong-secret",
      );
      let rejected = false;
      try {
        await wrong.listRooms();
      } catch (e) {
        if (
          e.status === 401 ||
          e.status === 403 ||
          e.code === "unauthenticated"
        )
          rejected = true;
        else throw e;
      }
      if (!rejected) throw new Error("Wrong credentials were not rejected.");
      console.log("Wrong credentials rejected.");
      break;
    }
    case "rooms":
      console.log(JSON.stringify(await client.listRooms(), null, 2));
      break;
    case "participants":
      console.log(JSON.stringify(await client.listParticipants(ROOM), null, 2));
      break;
    case "create":
      console.log(
        JSON.stringify(
          await client.createRoom({
            name: ROOM,
            maxParticipants: 2,
            emptyTimeout: 300,
            departureTimeout: 30,
          }),
          null,
          2,
        ),
      );
      break;
    case "delete":
      await client.deleteRoom(ROOM);
      console.log("Deleted only " + ROOM);
      break;
    default:
      throw new Error("Unknown command");
  }
}
run().catch((e) => {
  console.error("Smoke admin failed:", e.message);
  process.exitCode = 1;
});
