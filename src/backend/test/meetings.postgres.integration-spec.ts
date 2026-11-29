import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../src/database/prisma.service.js';
import { MeetingsService } from '../src/meetings/meetings.service.js';

// Explicit opt-in. Never falls back to DATABASE_URL or loads .env.
const url = process.env.TEST_DATABASE_URL;
describe.skipIf(!url)(
  'Meetings on isolated PostgreSQL with multiple connections',
  () => {
    let db: PrismaService, service: MeetingsService;
    const users: string[] = [],
      rooms: string[] = [];
    beforeAll(async () => {
      if (!new URL(url!).pathname.slice(1).startsWith('meetflow_test'))
        throw new Error(
          'TEST_DATABASE_URL must name a dedicated meetflow_test database with migrations applied',
        );
      db = new PrismaService(
        new ConfigService({ DATABASE_URL: url, DATABASE_POOL_MAX: '4' }),
      );
      await db.onModuleInit();
      service = new MeetingsService(db);
    });
    afterAll(async () => {
      if (!db) return;
      await db.participation.deleteMany({
        where: { session: { roomId: { in: rooms } } },
      });
      await db.meetingSession.deleteMany({ where: { roomId: { in: rooms } } });
      await db.room.deleteMany({ where: { id: { in: rooms } } });
      await db.user.deleteMany({ where: { id: { in: users } } });
      await db.$disconnect();
    });
    it('serializes two starts and competing joins for the last seat', async () => {
      for (let i = 0; i < 3; i++) {
        const u = await db.user.create({
          data: {
            email: randomUUID() + '@example.com',
            displayName: 'Test',
            passwordHash: 'test-only',
          },
        });
        users.push(u.id);
      }
      const room = await db.room.create({
        data: {
          name: 'Concurrency test',
          code: randomUUID().replaceAll('-', ''),
          ownerId: users[0],
          maxParticipants: 2,
        },
      });
      rooms.push(room.id);
      // Hold the common lock until both operations have been dispatched.
      let unlock!: () => void, locked!: () => void;
      const ready = new Promise<void>((r) => {
        locked = r;
      });
      const release = new Promise<void>((r) => {
        unlock = r;
      });
      const holder = db.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM rooms WHERE id=${room.id}::uuid FOR UPDATE`;
          locked();
          await release;
        },
        { timeout: 15000 },
      );
      await ready;
      const starts = [
        service.start(room.id, users[0]),
        service.start(room.id, users[0]),
      ];
      unlock();
      await holder;
      const results = await Promise.all(starts);
      expect(
        results.map((r) => r.created).sort((a, b) => Number(a) - Number(b)),
      ).toEqual([false, true]);
      expect(results[0].session.id).toBe(results[1].session.id);
      const joins = await Promise.allSettled([
        service.join(room.code, users[1]),
        service.join(room.code, users[2]),
      ]);
      expect(joins.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(
        await db.participation.count({
          where: { sessionId: results[0].session.id, status: 'JOINED' },
        }),
      ).toBe(2);
    });
  },
);
