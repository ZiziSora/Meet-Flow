import {
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../database/prisma.service.js';

@Injectable()
export class RoomsService {
  private readonly logger = new Logger(RoomsService.name);

  constructor(@Inject(PrismaService) private readonly db: PrismaService) {}

  getStatus() {
    return { status: 'ok' };
  }

  async getRoom(id: string, ownerId: string) {
    const room = await this.db.room.findFirst({ where: { id, ownerId } });
    if (!room) throw new NotFoundException('Room not found');
    return room;
  }

  getRooms(ownerId: string) {
    return this.db.room.findMany({
      where: { ownerId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
  }

  async createRoom(name: string, ownerId: string) {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await this.db.room.create({
          data: { name, ownerId, code: randomBytes(12).toString('hex') },
        });
      } catch (error) {
        // Only retry unique conflicts on the generated code, not other DB errors.
        if (
          !error ||
          typeof error !== 'object' ||
          !('code' in error) ||
          error.code !== 'P2002' ||
          !('meta' in error) ||
          !error.meta ||
          typeof error.meta !== 'object' ||
          !('target' in error.meta) ||
          !Array.isArray(error.meta.target) ||
          !error.meta.target.includes('code')
        )
          throw error;
      }
    }
    this.logger.error('Room creation failed after 3 generated code collisions');
    throw new ServiceUnavailableException(
      'Tạm thời chưa thể tạo phòng. Vui lòng thử lại.',
    );
  }

  async updateRoom(id: string, name: string, ownerId: string) {
    try {
      // Enforce ownership in the write itself to avoid a check/write race.
      return await this.db.room.update({
        where: { id, ownerId },
        data: { name },
      });
    } catch (error) {
      if (
        error &&
        typeof error === 'object' &&
        'code' in error &&
        error.code === 'P2025'
      ) {
        throw new NotFoundException('Room not found');
      }
      throw error;
    }
  }
}
