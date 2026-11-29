import { Logger } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import { RoomsService } from './rooms.service.js';

describe('Room update errors', () => {
  it('maps an unmatched owner-scoped write to 404', async () => {
    const update = vi.fn().mockRejectedValue({ code: 'P2025' });
    const service = new RoomsService({
      room: { update },
    } as unknown as PrismaService);
    await expect(
      service.updateRoom('room', 'New name', 'owner'),
    ).rejects.toMatchObject({
      status: 404,
      message: 'Room not found',
    });
    expect(update).toHaveBeenCalledWith({
      where: { id: 'room', ownerId: 'owner' },
      data: { name: 'New name' },
    });
  });

  it('preserves unrelated database errors', async () => {
    const error = new Error('connection failed');
    const update = vi.fn().mockRejectedValue(error);
    const service = new RoomsService({
      room: { update },
    } as unknown as PrismaService);
    await expect(service.updateRoom('room', 'New name', 'owner')).rejects.toBe(
      error,
    );
  });
});

describe('Room code generation failures', () => {
  const collision = { code: 'P2002', meta: { target: ['code'] } };
  it('retries a code collision with a fresh code', async () => {
    const create = vi
      .fn()
      .mockRejectedValueOnce(collision)
      .mockResolvedValueOnce({ id: 'room' });
    const service = new RoomsService({
      room: { create },
    } as unknown as PrismaService);
    await expect(service.createRoom('Room', 'owner')).resolves.toEqual({
      id: 'room',
    });
    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls[0][0].data.code).not.toBe(
      create.mock.calls[1][0].data.code,
    );
  });
  it('bounds retries, logs the cause and returns a useful 503 message', async () => {
    const create = vi.fn().mockRejectedValue(collision);
    const log = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => {});
    try {
      const service = new RoomsService({
        room: { create },
      } as unknown as PrismaService);
      await expect(service.createRoom('Room', 'owner')).rejects.toMatchObject({
        status: 503,
        message: 'Tạm thời chưa thể tạo phòng. Vui lòng thử lại.',
      });
      expect(create).toHaveBeenCalledTimes(3);
      expect(log).toHaveBeenCalledWith(
        expect.stringContaining('3 generated code collisions'),
      );
    } finally {
      log.mockRestore();
    }
  });
  it.each([
    { code: 'P2002', meta: { target: ['id'] } },
    { code: 'P1001' },
    new Error('connection failed'),
  ])('does not retry unrelated database errors', async (error) => {
    const create = vi.fn().mockRejectedValue(error);
    const service = new RoomsService({
      room: { create },
    } as unknown as PrismaService);
    await expect(service.createRoom('Room', 'owner')).rejects.toBe(error);
    expect(create).toHaveBeenCalledTimes(1);
  });
});
