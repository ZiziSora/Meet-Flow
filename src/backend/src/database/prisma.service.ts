import { Inject, Injectable } from '@nestjs/common';
import type { OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import {
  databaseConnectionString,
  databasePoolMax,
} from './database.config.js';

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  constructor(@Inject(ConfigService) config: ConfigService) {
    const connectionString = databaseConnectionString(
      config.get<string>('DATABASE_URL'),
    );
    const adapter = new PrismaPg(
      {
        connectionString,
        max: databasePoolMax(config.get<string>('DATABASE_POOL_MAX')),
        connectionTimeoutMillis: 10_000,
        idleTimeoutMillis: 30_000,
      },
      {
        schema:
          new URL(connectionString).searchParams.get('schema') ?? 'public',
      },
    );
    super({ adapter });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
    // The pg pool opens connections lazily: verify connectivity before listening.
    await this.$queryRaw`SELECT 1`;
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
