import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { RoomsModule } from '../src/rooms/rooms.module.js';
import { AuthModule } from '../src/auth/auth.module.js';
import { AuthService } from '../src/auth/auth.service.js';
import { PrismaService } from '../src/database/prisma.service.js';

describe('Rooms with isolated PostgreSQL', () => {
  let db: PGlite;
  let server: PGLiteSocketServer;
  let prisma: PrismaService;
  let app: INestApplication;
  let auth: AuthService;
  const origin = 'http://localhost:5173';
  const password = 'a-secure-test-password';
  const account = () => ({
    email: `${randomUUID()}@example.com`,
    displayName: 'Tester',
    password,
  });
  let config: ConfigService;
  beforeAll(async () => {
    db = new PGlite();
    const root = new URL('../prisma/migrations/', import.meta.url);
    for (const entry of (await readdir(root, { withFileTypes: true }))
      .filter((item) => item.isDirectory())
      .sort((a, b) => a.name.localeCompare(b.name))) {
      await db.exec(
        await readFile(new URL(`${entry.name}/migration.sql`, root), 'utf8'),
      );
    }
    server = new PGLiteSocketServer({ db, port: 0, host: '127.0.0.1' });
    await server.start();
    // ConfigService receives explicit test values; no configuration file is loaded.
    config = new ConfigService({
      DATABASE_URL: `postgresql://postgres:postgres@${server.getServerConn()}/postgres`,
      DATABASE_POOL_MAX: '1',
      JWT_ACCESS_SECRET: 'test-only-secret-with-at-least-32-bytes',
      APP_ORIGIN: origin,
      NODE_ENV: 'test',
    });
    await startApp();
  }, 30_000);
  afterAll(async () => {
    await app?.close();
    await server?.stop();
    await db?.close();
  });

  async function startApp() {
    prisma = new PrismaService(config);
    const module = await Test.createTestingModule({
      imports: [AuthModule, RoomsModule],
    })
      .overrideProvider(ConfigService)
      .useValue(config)
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .compile();
    auth = module.get(AuthService);
    app = module.createNestApplication();
    await app.init();
  }

  it('persists rooms, isolates owners and survives application recreation', async () => {
    const a = await auth.register(account());
    const b = await auth.register(account());
    const client = () => request(app.getHttpServer());
    const created = await client()
      .post('/api/v1/rooms')
      .auth(a.accessToken, { type: 'bearer' })
      .send({ name: '  Team Meeting  ' })
      .expect(201);
    const room = created.body;
    expect(room).toMatchObject({
      name: 'Team Meeting',
      ownerId: a.user.id,
      maxParticipants: 50,
      waitingRoomEnabled: false,
      isLocked: false,
    });
    expect(room.code).toMatch(/^[a-f0-9]{24}$/);
    expect(room).not.toHaveProperty('owner');
    expect(
      await prisma.room.findUnique({ where: { id: room.id } }),
    ).toMatchObject({ name: room.name, ownerId: a.user.id });
    expect(
      await prisma.meetingSession.count({ where: { roomId: room.id } }),
    ).toBe(0);
    const second = await client()
      .post('/api/v1/rooms')
      .auth(a.accessToken, { type: 'bearer' })
      .send({ name: 'New room' })
      .expect(201);
    const list = await client()
      .get('/api/v1/rooms')
      .auth(a.accessToken, { type: 'bearer' })
      .expect(200);
    expect(list.body.map((item: { id: string }) => item.id)).toEqual([
      second.body.id,
      room.id,
    ]);
    const others = await client()
      .get('/api/v1/rooms')
      .auth(b.accessToken, { type: 'bearer' })
      .expect(200);
    expect(others.body).toEqual([]);
    await client()
      .get('/api/v1/rooms/' + room.id)
      .auth(b.accessToken, { type: 'bearer' })
      .expect(404);
    await client()
      .get('/api/v1/rooms/not-a-uuid')
      .auth(a.accessToken, { type: 'bearer' })
      .expect(400);
    await client()
      .get('/api/v1/rooms/' + randomUUID())
      .auth(a.accessToken, { type: 'bearer' })
      .expect(404);
    await app.close();
    // Keep database state, but restart the PGlite socket bridge after disconnect.
    await server.stop();
    server = new PGLiteSocketServer({ db, port: 0, host: '127.0.0.1' });
    await server.start();
    config.set(
      'DATABASE_URL',
      'postgresql://postgres:postgres@' + server.getServerConn() + '/postgres',
    );
    await startApp();
    const saved = await client()
      .get('/api/v1/rooms/' + room.id)
      .auth(a.accessToken, { type: 'bearer' })
      .expect(200);
    expect(saved.body).toEqual(room);
    await auth.logout(await auth.authenticate(a.accessToken));
    await client()
      .get('/api/v1/rooms')
      .auth(a.accessToken, { type: 'bearer' })
      .expect(401);
    await client()
      .post('/api/v1/rooms')
      .auth(a.accessToken, { type: 'bearer' })
      .send({ name: 'Denied' })
      .expect(401);
  });

  it('renames only owned rooms and persists the trimmed name', async () => {
    const a = await auth.register(account());
    const b = await auth.register(account());
    const client = request(app.getHttpServer());
    const created = await client
      .post('/api/v1/rooms')
      .auth(a.accessToken, { type: 'bearer' })
      .send({ name: 'Original' })
      .expect(201);
    const path = '/api/v1/rooms/' + created.body.id;
    const updated = await client
      .patch(path)
      .auth(a.accessToken, { type: 'bearer' })
      .send({ name: '  Updated  ' })
      .expect(200);
    expect(updated.body).toEqual({
      ...created.body,
      name: 'Updated',
      updatedAt: expect.any(String),
    });
    expect(Date.parse(updated.body.updatedAt)).toBeGreaterThan(
      Date.parse(created.body.updatedAt),
    );
    const saved = await prisma.room.findUniqueOrThrow({
      where: { id: created.body.id },
    });
    expect(saved.name).toBe('Updated');
    const viewed = await client
      .get(path)
      .auth(a.accessToken, { type: 'bearer' })
      .expect(200);
    expect(viewed.body).toEqual(updated.body);
    await client
      .patch(path)
      .auth(a.accessToken, { type: 'bearer' })
      .send({ name: 'Updated' })
      .expect(200);
    await client
      .patch(path)
      .auth(b.accessToken, { type: 'bearer' })
      .send({ name: 'Hijacked' })
      .expect(404);
    expect(
      (await prisma.room.findUniqueOrThrow({ where: { id: saved.id } })).name,
    ).toBe('Updated');
  });

  it('rejects invalid updates and unauthenticated callers without changing the room', async () => {
    const a = await auth.register(account());
    const client = request(app.getHttpServer());
    const created = await client
      .post('/api/v1/rooms')
      .auth(a.accessToken, { type: 'bearer' })
      .send({ name: 'Original' })
      .expect(201);
    const path = '/api/v1/rooms/' + created.body.id;
    const before = await prisma.room.findUniqueOrThrow({
      where: { id: created.body.id },
    });
    await client.patch(path).send({ name: 'Denied' }).expect(401);
    await client
      .patch(path)
      .auth('invalid', { type: 'bearer' })
      .send({ name: 'Denied' })
      .expect(401);
    for (const body of [
      {},
      { name: null },
      { name: '' },
      { name: '   ' },
      { name: 42 },
      { name: 'x'.repeat(101) },
      { name: 'Changed', ownerId: randomUUID() },
      { name: 'Changed', code: 'custom' },
      { name: 'Changed', maxParticipants: 1 },
    ]) {
      await client
        .patch(path)
        .auth(a.accessToken, { type: 'bearer' })
        .send(body)
        .expect(400);
    }
    await client
      .patch(path)
      .auth(a.accessToken, { type: 'bearer' })
      .set('Content-Type', 'application/json')
      .send('null')
      .expect(400);
    await client
      .patch('/api/v1/rooms/invalid')
      .auth(a.accessToken, { type: 'bearer' })
      .send({ name: 'Changed' })
      .expect(400);
    await client
      .patch('/api/v1/rooms/' + randomUUID())
      .auth(a.accessToken, { type: 'bearer' })
      .send({ name: 'Changed' })
      .expect(404);
    await auth.logout(await auth.authenticate(a.accessToken));
    await client
      .patch(path)
      .auth(a.accessToken, { type: 'bearer' })
      .send({ name: 'Denied' })
      .expect(401);
    expect(
      await prisma.room.findUniqueOrThrow({ where: { id: before.id } }),
    ).toEqual(before);
  });

  it('validates input, requires authentication and removes sample mutation routes', async () => {
    const a = await auth.register(account());
    const client = request(app.getHttpServer());
    await client.get('/api/v1/rooms/status').expect(200, { status: 'ok' });
    for (const path of ['/api/v1/rooms', '/api/v1/rooms/' + randomUUID()]) {
      await client.get(path).expect(401);
      await client.get(path).auth('invalid', { type: 'bearer' }).expect(401);
    }
    await client.post('/api/v1/rooms').send({ name: 'Denied' }).expect(401);
    await client
      .post('/api/v1/rooms')
      .auth('invalid', { type: 'bearer' })
      .send({ name: 'Denied' })
      .expect(401);
    for (const body of [
      {},
      { name: '' },
      { name: '  ' },
      { name: 42 },
      { name: 'x'.repeat(101) },
      { name: 'Room', ownerId: randomUUID() },
    ]) {
      await client
        .post('/api/v1/rooms')
        .auth(a.accessToken, { type: 'bearer' })
        .send(body)
        .expect(400);
    }
    expect(await prisma.room.count({ where: { ownerId: a.user.id } })).toBe(0);
    for (const path of ['/rooms', '/rooms/status', '/rooms/' + randomUUID()]) {
      await client.get(path).expect(404);
    }
    await client.post('/rooms').send({ name: 'Old' }).expect(404);
    for (const path of ['/rooms/123', '/api/v1/rooms/' + randomUUID()]) {
      await client
        .patch(path)
        .send({ name: 'Old' })
        .expect(path.startsWith('/api/v1/') ? 401 : 404);
      await client.delete(path).expect(404);
    }
  });
});
