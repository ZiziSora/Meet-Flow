import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { MeetingsModule } from '../src/meetings/meetings.module.js';
import { MeetingsService } from '../src/meetings/meetings.service.js';
import { RoomsModule } from '../src/rooms/rooms.module.js';
import { AuthModule } from '../src/auth/auth.module.js';
import { AuthService } from '../src/auth/auth.service.js';
import { PrismaService } from '../src/database/prisma.service.js';

describe('Meetings with isolated PostgreSQL', () => {
  let db: PGlite;
  let server: PGLiteSocketServer;
  let prisma: PrismaService;
  let app: INestApplication;
  let auth: AuthService;
  let meetings: MeetingsService;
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
      imports: [AuthModule, RoomsModule, MeetingsModule],
    })
      .overrideProvider(ConfigService)
      .useValue(config)
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .compile();
    auth = module.get(AuthService);
    meetings = module.get(MeetingsService);
    app = module.createNestApplication();
    await app.init();
  }

  async function fixture() {
    const a = await auth.register(account()),
      b = await auth.register(account()),
      c = await auth.register(account());
    const room = await prisma.room.create({
      data: {
        name: 'Session room',
        code: randomUUID().replaceAll('-', ''),
        ownerId: a.user.id,
      },
    });
    return { a, b, c, room };
  }
  it('starts once, preserves one host, validates ownership and HTTP bodies', async () => {
    const { a, b, room } = await fixture();
    const client = request(app.getHttpServer());
    await client.post('/api/v1/rooms/' + room.id + '/sessions').expect(401);
    await client
      .post('/api/v1/rooms/' + room.id + '/sessions')
      .auth(b.accessToken, { type: 'bearer' })
      .expect(404);
    await client
      .post('/api/v1/rooms/' + room.id + '/sessions')
      .auth(a.accessToken, { type: 'bearer' })
      .send({ hostId: b.user.id })
      .expect(400);
    const created = await client
      .post('/api/v1/rooms/' + room.id + '/sessions')
      .auth(a.accessToken, { type: 'bearer' })
      .expect(201);
    const again = await client
      .post('/api/v1/rooms/' + room.id + '/sessions')
      .auth(a.accessToken, { type: 'bearer' })
      .send({})
      .expect(200);
    expect(again.body.id).toBe(created.body.id);
    expect(created.body).not.toHaveProperty('livekitRoomName');
    expect(created.body.participations).toHaveLength(1);
    expect(
      await prisma.meetingSession.count({ where: { roomId: room.id } }),
    ).toBe(1);
    await expect(
      meetings.get(created.body.id, b.user.id),
    ).rejects.toMatchObject({ status: 404 });
  });
  it('returns host control to the present owner and rejects stale versions', async () => {
    const { a, b, c, room } = await fixture();
    let s = (await meetings.start(room.id, a.user.id)).session;
    s = await meetings.join(room.code, b.user.id);
    s = await meetings.join(room.code, c.user.id);
    await expect(
      meetings.command(s.id, c.user.id, 'host', s.stateVersion, b.user.id),
    ).rejects.toMatchObject({ status: 403 });
    s = await meetings.command(
      s.id,
      a.user.id,
      'host',
      s.stateVersion,
      b.user.id,
    );
    await expect(
      meetings.command(s.id, b.user.id, 'leave', 0),
    ).rejects.toMatchObject({ status: 409 });
    s = await meetings.command(s.id, b.user.id, 'leave', s.stateVersion);
    expect(s.hostId).toBe(a.user.id);
    expect(s.status).toBe('ACTIVE');
    expect(s.participations.filter((p) => p.role === 'HOST')).toHaveLength(1);
    const repeat = await meetings.command(s.id, b.user.id, 'leave', 0);
    expect(repeat.stateVersion).toBe(s.stateVersion);
    s = await meetings.command(s.id, a.user.id, 'leave', s.stateVersion);
    expect(s.status).toBe('ENDED');
    expect(s.participations).toHaveLength(0);
    const ended = await meetings.command(s.id, a.user.id, 'end', 0);
    expect(ended.endedAt).toEqual(s.endedAt);
    expect((await meetings.start(room.id, a.user.id)).session.id).not.toBe(
      s.id,
    );
  });
  it('allows owner leave after delegation, closes when remaining host leaves', async () => {
    const { a, b, c, room } = await fixture();
    let s = (await meetings.start(room.id, a.user.id)).session;
    s = await meetings.join(room.code, b.user.id);
    s = await meetings.join(room.code, c.user.id);
    s = await meetings.command(
      s.id,
      a.user.id,
      'host',
      s.stateVersion,
      b.user.id,
    );
    s = await meetings.command(
      s.id,
      b.user.id,
      'host',
      s.stateVersion,
      c.user.id,
    );
    s = await meetings.command(s.id, a.user.id, 'leave', s.stateVersion);
    expect(s.status).toBe('ACTIVE');
    s = await meetings.command(s.id, c.user.id, 'leave', s.stateVersion);
    expect(s.status).toBe('ENDED');
    expect(await meetings.current(room.id, a.user.id)).toBeNull();
  });
  it('enforces capacity and lock, rejoin does not reclaim host', async () => {
    const { a, b, c, room } = await fixture();
    let s = (await meetings.start(room.id, a.user.id)).session;
    await prisma.room.update({
      where: { id: room.id },
      data: { isLocked: true },
    });
    await expect(meetings.join(room.code, b.user.id)).rejects.toMatchObject({
      status: 403,
    });
    await prisma.room.update({
      where: { id: room.id },
      data: { isLocked: false, waitingRoomEnabled: true },
    });
    await expect(meetings.join(room.code, b.user.id)).rejects.toMatchObject({
      status: 409,
    });
    await prisma.room.update({
      where: { id: room.id },
      data: { waitingRoomEnabled: false, maxParticipants: 2 },
    });
    s = await meetings.join(room.code, b.user.id);
    await expect(meetings.join(room.code, c.user.id)).rejects.toMatchObject({
      status: 409,
    });
    s = await meetings.command(
      s.id,
      a.user.id,
      'host',
      s.stateVersion,
      b.user.id,
    );
    s = await meetings.command(s.id, a.user.id, 'leave', s.stateVersion);
    s = await meetings.join(room.code, a.user.id);
    expect(s.hostId).toBe(b.user.id);
    await expect(
      meetings.command(s.id, a.user.id, 'leave', 0),
    ).rejects.toMatchObject({ status: 409 });
  });
  it('recovers STARTING and ENDING and rolls back a failure during finish', async () => {
    const { a, room } = await fixture();
    let s = (await meetings.start(room.id, a.user.id)).session;
    const before = s.stateVersion;
    const failure = vi
      .spyOn(
        meetings as unknown as {
          finish: (
            tx: import('../src/generated/prisma/client.js').Prisma.TransactionClient,
            id: string,
          ) => Promise<void>;
        },
        'finish',
      )
      .mockImplementationOnce(async (tx, id) => {
        await tx.meetingSession.update({
          where: { id },
          data: { status: 'ENDING' },
        });
        throw new Error('injected failure');
      });
    try {
      await expect(
        meetings.command(s.id, a.user.id, 'end', before),
      ).rejects.toThrow('injected failure');
    } finally {
      failure.mockRestore();
    }
    expect((await meetings.get(s.id, a.user.id)).status).toBe('ACTIVE');
    await prisma.meetingSession.update({
      where: { id: s.id },
      data: { status: 'ENDING' },
    });
    await expect(meetings.start(room.id, a.user.id)).rejects.toMatchObject({
      status: 409,
    });
    s = await meetings.command(s.id, a.user.id, 'end', before);
    expect(s.status).toBe('ENDED');
    const next = (await meetings.start(room.id, a.user.id)).session;
    await prisma.meetingSession.update({
      where: { id: next.id },
      data: { status: 'STARTING', startedAt: null },
    });
    const cancelled = await meetings.command(
      next.id,
      a.user.id,
      'end',
      next.stateVersion,
    );
    expect(cancelled.status).toBe('CANCELLED');
  });
});
