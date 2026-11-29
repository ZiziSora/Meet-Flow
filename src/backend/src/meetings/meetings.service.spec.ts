import { Logger } from '@nestjs/common';
import { MeetingsService } from './meetings.service.js';
import { PrismaService } from '../database/prisma.service.js';
describe('meeting transaction retries', () => {
  it('retries write conflicts, but bounds attempts', async () => {
    const transaction = vi.fn().mockRejectedValue({ code: 'P2034' });
    const log = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => {});
    try {
      const service = new MeetingsService({
        $transaction: transaction,
      } as unknown as PrismaService);
      await expect(service.start('room', 'user')).rejects.toMatchObject({
        status: 503,
      });
      expect(transaction).toHaveBeenCalledTimes(3);
    } finally {
      log.mockRestore();
    }
  });
  it('does not hide unexpected database errors', async () => {
    const failure = new Error('broken');
    const transaction = vi.fn().mockRejectedValue(failure);
    const service = new MeetingsService({
      $transaction: transaction,
    } as unknown as PrismaService);
    await expect(service.start('room', 'user')).rejects.toBe(failure);
    expect(transaction).toHaveBeenCalledTimes(1);
  });
});
