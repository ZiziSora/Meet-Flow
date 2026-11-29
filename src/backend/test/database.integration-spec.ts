import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { ConfigService } from '@nestjs/config';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { PrismaService } from '../src/database/prisma.service.js';

describe('PostgreSQL migrations and Prisma integration', () => {
  let db: PGlite;

  beforeAll(async () => {
    // Isolated in-memory PostgreSQL: never reads the developer's DATABASE_URL.
    db = new PGlite();
    const migrations = new URL('../prisma/migrations/', import.meta.url);
    const directories = (await readdir(migrations, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    for (const directory of directories) {
      await db.exec(
        await readFile(
          new URL(`${directory}/migration.sql`, migrations),
          'utf8',
        ),
      );
    }
  });

  afterAll(async () => {
    await db?.close();
  });

  async function createUser() {
    const user = { id: randomUUID(), email: `${randomUUID()}@example.com` };
    await db.query(
      `INSERT INTO users (id, email, display_name, password_hash, updated_at)
       VALUES ($1, $2, 'Database test user', 'test-fixture', now())`,
      [user.id, user.email],
    );
    return user;
  }

  async function createRoom() {
    const owner = await createUser();
    const room = { id: randomUUID(), code: randomUUID().slice(0, 12) };
    await db.query(
      `INSERT INTO rooms (id, name, code, owner_id, updated_at)
       VALUES ($1, 'Test room', $2, $3, now())`,
      [room.id, room.code, owner.id],
    );
    return { room, owner };
  }

  async function createSession(
    roomId: string,
    hostId: string,
    status = 'SCHEDULED',
  ) {
    const id = randomUUID();
    await db.query(
      `INSERT INTO meeting_sessions (id, room_id, host_id, livekit_room_name, status, updated_at)
       VALUES ($1, $2, $3, $4, $5::"MeetingStatus", now())`,
      [id, roomId, hostId, randomUUID(), status],
    );
    return id;
  }

  it('connects through PrismaPg, generates UUIDs, and reads/writes relations', async () => {
    // Use the socket bridge only for successful queries. Expected constraint
    // failures below run directly on PostgreSQL, avoiding bridge error handling.
    const server = new PGLiteSocketServer({ db, host: '127.0.0.1', port: 0 });
    await server.start();
    const prisma = new PrismaService(
      new ConfigService({
        DATABASE_URL: `postgresql://postgres:postgres@${server.getServerConn()}/postgres`,
        DATABASE_POOL_MAX: '1',
      }),
    );
    try {
      await prisma.onModuleInit();
      const user = await prisma.user.create({
        data: {
          email: `${randomUUID()}@example.com`,
          displayName: 'Prisma test user',
          passwordHash: 'test-fixture-not-a-real-password-hash',
        },
      });
      const room = await prisma.room.create({
        data: {
          name: 'Prisma room',
          code: randomUUID().slice(0, 12),
          ownerId: user.id,
        },
        include: { owner: true },
      });
      expect(room.owner.id).toBe(user.id);
      expect(room.id).toMatch(/^[0-9a-f-]{36}$/);
      expect(room.maxParticipants).toBe(50);
      expect(room.createdAt).toBeInstanceOf(Date);
      expect(room.updatedAt).toBeInstanceOf(Date);
      const updated = await prisma.room.update({
        where: { id: room.id },
        data: { name: 'Updated room' },
      });
      expect(updated.name).toBe('Updated room');
    } finally {
      await prisma.onModuleDestroy();
      await server.stop();
    }
  });

  it('requires normalized email and prevents duplicate accounts', async () => {
    const user = await createUser();
    for (const email of [user.email.toUpperCase(), ` ${user.email}`]) {
      await expect(
        db.query('UPDATE users SET email = $1 WHERE id = $2', [email, user.id]),
      ).rejects.toMatchObject({ code: '23514' });
    }
    await expect(
      db.query(
        `INSERT INTO users (id, email, display_name, password_hash, updated_at)
       VALUES ($1, $2, 'Duplicate', 'test-fixture', now())`,
        [randomUUID(), user.email],
      ),
    ).rejects.toMatchObject({ code: '23505' });
  });

  it.each([0, 51])(
    'rejects room capacity %i at the database',
    async (capacity) => {
      const { room } = await createRoom();
      await expect(
        db.query('UPDATE rooms SET max_participants = $1 WHERE id = $2', [
          capacity,
          room.id,
        ]),
      ).rejects.toMatchObject({ code: '23514' });
      expect(
        (
          await db.query<{ max_participants: number }>(
            'SELECT max_participants FROM rooms WHERE id = $1',
            [room.id],
          )
        ).rows[0].max_participants,
      ).toBe(50);
    },
  );

  it('allows capacity endpoints 1 and 50 and enforces room-code uniqueness', async () => {
    const { room, owner } = await createRoom();
    for (const capacity of [1, 50]) {
      await db.query('UPDATE rooms SET max_participants = $1 WHERE id = $2', [
        capacity,
        room.id,
      ]);
    }
    await expect(
      db.query(
        `INSERT INTO rooms (id, name, code, owner_id, updated_at)
       VALUES ($1, 'Duplicate', $2, $3, now())`,
        [randomUUID(), room.code, owner.id],
      ),
    ).rejects.toMatchObject({ code: '23505' });
  });

  it('permits multiple scheduled sessions but only one live session per room', async () => {
    const { room, owner } = await createRoom();
    await createSession(room.id, owner.id);
    await createSession(room.id, owner.id);
    const live = await createSession(room.id, owner.id, 'STARTING');
    for (const status of ['STARTING', 'ACTIVE', 'ENDING']) {
      await expect(
        createSession(room.id, owner.id, status),
      ).rejects.toMatchObject({ code: '23505' });
    }
    await db.query(
      "UPDATE meeting_sessions SET status = 'ENDED' WHERE id = $1",
      [live],
    );
    await createSession(room.id, owner.id, 'ACTIVE');
  });

  it('prevents duplicate membership and overlapping visits while preserving rejoin history', async () => {
    const { room, owner } = await createRoom();
    const sessionId = await createSession(room.id, owner.id);
    const participationId = randomUUID();
    const insertMembership = (id: string) =>
      db.query(
        `INSERT INTO participations (id, session_id, user_id, updated_at)
       VALUES ($1, $2, $3, now())`,
        [id, sessionId, owner.id],
      );
    await insertMembership(participationId);
    await expect(insertMembership(randomUUID())).rejects.toMatchObject({
      code: '23505',
    });

    const first = randomUUID();
    const insertVisit = (id: string) =>
      db.query(
        `INSERT INTO participation_visits (id, participation_id, livekit_participant_sid)
       VALUES ($1, $2, $3)`,
        [id, participationId, randomUUID()],
      );
    await insertVisit(first);
    await expect(insertVisit(randomUUID())).rejects.toMatchObject({
      code: '23505',
    });
    await expect(
      db.query(
        "UPDATE participation_visits SET left_at = joined_at - interval '1 second' WHERE id = $1",
        [first],
      ),
    ).rejects.toMatchObject({ code: '23514' });
    await db.query(
      'UPDATE participation_visits SET left_at = now() WHERE id = $1',
      [first],
    );
    await insertVisit(randomUUID());
    expect(
      (
        await db.query<{ total: number }>(
          'SELECT count(*)::int AS total FROM participation_visits WHERE participation_id = $1',
          [participationId],
        )
      ).rows[0].total,
    ).toBe(2);
  });

  it('rolls back a webhook marker with failed business work and allows retry', async () => {
    const eventId = randomUUID();
    const sql = `INSERT INTO webhook_events (id, event_type, source_created_at)
                 VALUES ($1, 'participant_joined', now())`;
    await expect(
      db.transaction(async (tx) => {
        await tx.query(sql, [eventId]);
        throw new Error('simulated business failure');
      }),
    ).rejects.toThrow('simulated business failure');
    expect(
      (await db.query('SELECT id FROM webhook_events WHERE id = $1', [eventId]))
        .rows,
    ).toHaveLength(0);
    await db.query(sql, [eventId]);
    await expect(db.query(sql, [eventId])).rejects.toMatchObject({
      code: '23505',
    });
  });

  it('enforces token relations and removes refresh tokens with their auth session', async () => {
    const user = await createUser();
    const authId = randomUUID();
    const tokenId = randomUUID();
    await db.query(
      "INSERT INTO auth_sessions (id, user_id, expires_at, updated_at) VALUES ($1, $2, now() + interval '1 day', now())",
      [authId, user.id],
    );
    const sql = `INSERT INTO refresh_tokens (id, auth_session_id, token_hash, expires_at)
                 VALUES ($1, $2, $3, now() + interval '1 day')`;
    await db.query(sql, [tokenId, authId, 'a'.repeat(64)]);
    await expect(
      db.query(sql, [randomUUID(), randomUUID(), 'b'.repeat(64)]),
    ).rejects.toMatchObject({ code: '23503' });
    await db.query('DELETE FROM auth_sessions WHERE id = $1', [authId]);
    expect(
      (await db.query('SELECT id FROM refresh_tokens WHERE id = $1', [tokenId]))
        .rows,
    ).toHaveLength(0);
  });
});
