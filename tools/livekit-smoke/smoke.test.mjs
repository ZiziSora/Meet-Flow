import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { parse } from "yaml";
import { AccessToken } from "livekit-server-sdk";
import { ROOM, grants, loopbackUrl } from "./shared.mjs";
test("rejects external endpoints and credentials", () => {
  for (const url of [
    "ws://example.com:7880",
    "ws://localhost.evil.test",
    "ws://a:b@localhost",
    "wss://localhost:7880",
  ])
    assert.throws(() => loopbackUrl(url, ["ws:"]));
  assert.equal(
    loopbackUrl("ws://localhost:7880", ["ws:"]).hostname,
    "localhost",
  );
});
test("short-lived tokens have distinct identities and room-limited grants", async () => {
  for (const identity of ["smoke-a", "smoke-b"]) {
    const token = new AccessToken("devkey", "secret", { identity, ttl: "10m" });
    token.addGrant({ ...grants });
    const jwt = await token.toJwt();
    const claims = JSON.parse(
      Buffer.from(jwt.split(".")[1], "base64url").toString(),
    );
    assert.equal(claims.sub, identity);
    assert.equal(claims.video.room, ROOM);
    assert.equal(claims.video.roomJoin, true);
    assert.equal(claims.video.roomAdmin, false);
    assert.equal(claims.video.roomCreate, false);
    assert.equal(claims.video.canPublishData, false);
    assert.equal(claims.exp - claims.nbf, 600);
  }
});
test("compose has a pinned single service, host network, readonly config, bounded logs", async () => {
  const compose = parse(
    await readFile(
      new URL("../../infra/livekit/compose.yaml", import.meta.url),
      "utf8",
    ),
  );
  assert.equal(Object.keys(compose.services).length, 1);
  const service = compose.services.livekit;
  assert.equal(service.image, "livekit/livekit-server:v1.13.11");
  assert.equal(service.network_mode, "host");
  assert.equal(service.ports, undefined);
  assert.equal(service.restart, "no");
  assert.ok(service.volumes[0].endsWith(":ro"));
  assert.equal(service.logging.options["max-size"], "10m");
});
test("local config selects loopback and UDP mux without a port range", async () => {
  const config = parse(
    await readFile(
      new URL("../../infra/livekit/livekit.local.yaml", import.meta.url),
      "utf8",
    ),
  );
  assert.deepEqual(config.bind_addresses, ["127.0.0.1"]);
  assert.equal(config.rtc.node_ip, "127.0.0.1");
  assert.equal(config.rtc.udp_port, 7882);
  assert.equal(config.rtc.tcp_port, 7881);
  assert.equal(config.rtc.use_external_ip, false);
  assert.equal(config.rtc.port_range_start, undefined);
  assert.equal(config.rtc.port_range_end, undefined);
  assert.deepEqual(config.rtc.ips.includes, ["127.0.0.1/32"]);
  assert.equal(config.redis, undefined);
  assert.equal(config.turn, undefined);
});
test("browser code has no embedded signing secret or durable token storage", async () => {
  const source = await readFile(new URL("./main.js", import.meta.url), "utf8");
  assert.doesNotMatch(
    source,
    /localStorage|sessionStorage|devkey|api.secret|AccessToken/,
  );
  assert.match(source, /bytesReceived/);
  assert.match(source, /framesDecoded/);
});

test("bridge fallback publishes only loopback TCP ports and advertises localhost", async () => {
  const base=new URL("../../infra/livekit/",import.meta.url);
  const compose=parse(await readFile(new URL("compose.bridge.yaml",base),"utf8"));
  const cfg=parse(await readFile(new URL("livekit.bridge.yaml",base),"utf8"));
  const service=compose.services.livekit;
  assert.equal(service.network_mode,undefined);
  assert.deepEqual(service.ports,["127.0.0.1:7880:7880/tcp","127.0.0.1:7881:7881/tcp"]);
  assert.equal(service.image,"livekit/livekit-server:v1.13.11");
  assert.ok(service.volumes[0].endsWith(":ro"));
  assert.equal(cfg.rtc.force_tcp,true);
  assert.equal(cfg.rtc.node_ip,"127.0.0.1");
  assert.equal(cfg.rtc.use_external_ip,false);
  assert.equal(cfg.turn,undefined);
});
