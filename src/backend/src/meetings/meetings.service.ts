import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
const live = ['STARTING', 'ACTIVE', 'ENDING'] as const;
const final = ['ENDED', 'CANCELLED', 'FAILED'];
const conflict = (code: string) =>
  new ConflictException({
    code,
    message:
      code === 'STATE_CHANGED'
        ? 'Session changed. Refresh and confirm again.'
        : code.replaceAll('_', ' ').toLowerCase(),
  });
const memberSelect = { id: true, displayName: true, avatarUrl: true };
@Injectable()
export class MeetingsService {
  private readonly logger = new Logger(MeetingsService.name);
  constructor(@Inject(PrismaService) private readonly db: PrismaService) {}
  private async transaction<T>(
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    for (let i = 0; i < 3; i++)
      try {
        return await this.db.$transaction(fn, {
          isolationLevel: 'ReadCommitted',
        });
      } catch (e) {
        const code = e && typeof e === 'object' && 'code' in e ? e.code : '';
        const target =
          e && typeof e === 'object' && 'meta' in e
            ? JSON.stringify(e.meta)
            : '';
        if (
          code !== 'P2034' &&
          !(code === 'P2002' && /one_live_per_room|room_id/.test(target))
        )
          throw e;
        if (i === 2) {
          this.logger.error('Meeting transaction retry exhausted');
          throw new ServiceUnavailableException(
            'Session is busy. Please try again.',
          );
        }
      }
    throw new ServiceUnavailableException();
  }
  private async lockRoom(tx: Prisma.TransactionClient, id: string) {
    const rows = await tx.$queryRaw<
      { id: string }[]
    >`SELECT id FROM rooms WHERE id=${id}::uuid FOR UPDATE`;
    if (!rows.length) throw new NotFoundException('Room not found');
    return tx.room.findUniqueOrThrow({ where: { id } });
  }
  private async lockSession(tx: Prisma.TransactionClient, id: string) {
    const lookup = await tx.meetingSession.findUnique({ where: { id } });
    if (!lookup) throw new NotFoundException();
    const room = await this.lockRoom(tx, lookup.roomId);
    await tx.$queryRaw`SELECT id FROM meeting_sessions WHERE id=${id}::uuid FOR UPDATE`;
    const session = await tx.meetingSession.findUniqueOrThrow({
      where: { id },
    });
    return { room, session };
  }
  private async view(tx: Prisma.TransactionClient, id: string, userId: string) {
    const s = await tx.meetingSession.findUniqueOrThrow({
      where: { id },
      include: {
        room: { select: { id: true, name: true, code: true, ownerId: true } },
        host: { select: memberSelect },
        participations: {
          where: { status: 'JOINED' },
          select: {
            userId: true,
            role: true,
            joinedAt: true,
            user: { select: memberSelect },
          },
        },
      },
    });
    const joined = s.participations.some((p) => p.userId === userId);
    const controls =
      joined && (s.hostId === userId || s.room.ownerId === userId);
    const { livekitRoomName: _private, ...result } = s;
    return {
      ...result,
      permissions: {
        canJoin: s.status === 'ACTIVE' && !joined,
        canLeave: s.status === 'ACTIVE' && joined,
        leaveEffect:
          s.hostId !== userId
            ? 'CONTINUE'
            : s.room.ownerId === userId ||
                !s.participations.some((p) => p.userId === s.room.ownerId)
              ? 'END'
              : 'RETURN_HOST',
        canTransferHost: s.status === 'ACTIVE' && controls,
        canEnd:
          !final.includes(s.status) &&
          s.status !== 'SCHEDULED' &&
          (s.room.ownerId === userId ||
            (s.hostId === userId && (joined || s.status === 'ENDING'))),
      },
    };
  }
  private version(actual: number, expected: number) {
    if (actual !== expected) throw conflict('STATE_CHANGED');
  }
  private async finish(
    tx: Prisma.TransactionClient,
    id: string,
    status: 'ENDED' | 'CANCELLED',
  ) {
    const now = new Date();
    await tx.meetingSession.update({
      where: { id },
      data: { status: 'ENDING' },
    });
    await tx.participation.updateMany({
      where: {
        sessionId: id,
        status: {
          in: ['JOINED', 'WAITING', 'APPROVED', 'RESERVED', 'DISCONNECTED'],
        },
      },
      data: {
        status: 'LEFT',
        leftAt: now,
        reservedUntil: null,
        reconnectUntil: null,
      },
    });
    await tx.meetingSession.update({
      where: { id },
      data: { status, endedAt: now, stateVersion: { increment: 1 } },
    });
  }
  async start(roomId: string, userId: string) {
    return this.transaction(async (tx) => {
      const room = await this.lockRoom(tx, roomId);
      if (room.ownerId !== userId)
        throw new NotFoundException('Room not found');
      const existing = await tx.meetingSession.findFirst({
        where: { roomId, status: { in: [...live] } },
      });
      if (existing) {
        if (existing.status !== 'ACTIVE')
          throw conflict('SESSION_' + existing.status);
        return {
          created: false,
          session: await this.view(tx, existing.id, userId),
        };
      }
      const id = randomUUID(),
        now = new Date();
      await tx.meetingSession.create({
        data: {
          id,
          roomId,
          hostId: userId,
          status: 'ACTIVE',
          startedAt: now,
          livekitRoomName: 'meetflow-' + id,
          participations: {
            create: { userId, role: 'HOST', status: 'JOINED', joinedAt: now },
          },
        },
      });
      return { created: true, session: await this.view(tx, id, userId) };
    });
  }
  async current(roomId: string, userId: string) {
    return this.transaction(async (tx) => {
      const room = await this.lockRoom(tx, roomId);
      if (room.ownerId !== userId)
        throw new NotFoundException('Room not found');
      const s = await tx.meetingSession.findFirst({
        where: { roomId, status: { in: [...live] } },
      });
      return s ? this.view(tx, s.id, userId) : null;
    });
  }
  async get(id: string, userId: string) {
    return this.transaction(async (tx) => {
      const { room, session } = await this.lockSession(tx, id);
      const p = await tx.participation.findUnique({
        where: { sessionId_userId: { sessionId: id, userId } },
      });
      if (
        room.ownerId !== userId &&
        !(p && (p.status === 'JOINED' || final.includes(session.status)))
      )
        throw new NotFoundException();
      return this.view(tx, id, userId);
    });
  }
  async join(code: string, userId: string) {
    return this.transaction(async (tx) => {
      const found = await tx.room.findUnique({ where: { code } });
      if (!found) throw new NotFoundException('Room not found');
      const room = await this.lockRoom(tx, found.id);
      const s = await tx.meetingSession.findFirst({
        where: { roomId: room.id, status: { in: [...live] } },
      });
      if (!s) throw new NotFoundException('No active session');
      if (s.status !== 'ACTIVE') throw conflict('SESSION_' + s.status);
      const where = { sessionId_userId: { sessionId: s.id, userId } };
      const p = await tx.participation.findUnique({ where });
      if (p?.status === 'JOINED') return this.view(tx, s.id, userId);
      if (p?.status === 'KICKED' || p?.status === 'REJECTED')
        throw new ForbiddenException('Not allowed to join');
      if (room.ownerId !== userId) {
        if (room.isLocked) throw new ForbiddenException('Room is locked');
        if (room.waitingRoomEnabled)
          throw conflict('WAITING_ROOM_NOT_AVAILABLE');
      }
      const count = await tx.participation.count({
        where: { sessionId: s.id, status: 'JOINED' },
      });
      if (count >= room.maxParticipants) throw conflict('ROOM_FULL');
      const data = {
        status: 'JOINED' as const,
        role: 'PARTICIPANT' as const,
        joinedAt: new Date(),
        leftAt: null,
      };
      await tx.participation.upsert({
        where,
        create: { sessionId: s.id, userId, ...data },
        update: data,
      });
      await tx.meetingSession.update({
        where: { id: s.id },
        data: { stateVersion: { increment: 1 } },
      });
      return this.view(tx, s.id, userId);
    });
  }
  async command(
    id: string,
    userId: string,
    action: 'host' | 'leave' | 'end',
    expected: number,
    target?: string,
  ) {
    return this.transaction(async (tx) => {
      const { room, session: s } = await this.lockSession(tx, id);
      const p = await tx.participation.findUnique({
        where: { sessionId_userId: { sessionId: id, userId } },
      });
      if (room.ownerId !== userId && !p) throw new NotFoundException();
      if (final.includes(s.status)) {
        if (action === 'end' || (action === 'leave' && p?.status === 'LEFT'))
          return this.view(tx, id, userId);
        throw conflict('SESSION_FINISHED');
      }
      if (action === 'leave' && p?.status === 'LEFT')
        return this.view(tx, id, userId);
      this.version(s.stateVersion, expected);
      if (action === 'end') {
        if (
          room.ownerId !== userId &&
          !(
            s.hostId === userId &&
            (p?.status === 'JOINED' || s.status === 'ENDING')
          )
        )
          throw new ForbiddenException();
        if (s.status === 'SCHEDULED') throw conflict('SESSION_SCHEDULED');
        if (s.status === 'STARTING' && room.ownerId !== userId)
          throw new ForbiddenException();
        await this.finish(
          tx,
          id,
          s.status === 'STARTING' ? 'CANCELLED' : 'ENDED',
        );
      } else {
        if (s.status !== 'ACTIVE') throw conflict('SESSION_' + s.status);
        if (p?.status !== 'JOINED')
          throw new ForbiddenException('Join the session first');
        if (action === 'host') {
          if (room.ownerId !== userId && s.hostId !== userId)
            throw new ForbiddenException();
          if (!target) throw new BadRequestException();
          const recipient = await tx.participation.findUnique({
            where: { sessionId_userId: { sessionId: id, userId: target } },
          });
          if (recipient?.status !== 'JOINED')
            throw conflict('TARGET_NOT_JOINED');
          if (s.hostId === target) return this.view(tx, id, userId);
          await tx.participation.updateMany({
            where: { sessionId: id, role: 'HOST' },
            data: { role: 'PARTICIPANT' },
          });
          await tx.participation.update({
            where: { id: recipient.id },
            data: { role: 'HOST' },
          });
          await tx.meetingSession.update({
            where: { id },
            data: { hostId: target, stateVersion: { increment: 1 } },
          });
        } else {
          if (s.hostId === userId) {
            const owner = await tx.participation.findUnique({
              where: {
                sessionId_userId: { sessionId: id, userId: room.ownerId },
              },
            });
            if (userId === room.ownerId || owner?.status !== 'JOINED') {
              await this.finish(tx, id, 'ENDED');
              return this.view(tx, id, userId);
            }
            await tx.participation.update({
              where: { id: owner.id },
              data: { role: 'HOST' },
            });
            await tx.meetingSession.update({
              where: { id },
              data: { hostId: room.ownerId },
            });
          }
          await tx.participation.update({
            where: { id: p.id },
            data: { status: 'LEFT', role: 'PARTICIPANT', leftAt: new Date() },
          });
          await tx.meetingSession.update({
            where: { id },
            data: { stateVersion: { increment: 1 } },
          });
        }
      }
      return this.view(tx, id, userId);
    });
  }
}
