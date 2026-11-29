import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes } from 'node:crypto';
import { compare, hash } from 'bcryptjs';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { LoginDto, RegisterDto } from './auth.dto.js';

const publicUser = {
  id: true,
  email: true,
  displayName: true,
  avatarUrl: true,
} as const;
const digest = (token: string) =>
  createHash('sha256').update(token).digest('hex');
const lifetime = 7 * 24 * 60 * 60 * 1000;
export interface Identity {
  userId: string;
  sessionId: string;
}

@Injectable()
export class AuthService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(JwtService) private readonly jwt: JwtService,
    @Inject(ConfigService) private readonly config: ConfigService,
  ) {}

  private secret() {
    const secret = this.config.get<string>('JWT_ACCESS_SECRET');
    if (!secret || Buffer.byteLength(secret) < 32)
      throw new Error('JWT_ACCESS_SECRET must contain at least 32 bytes');
    return secret;
  }

  private password(value: string) {
    if (
      typeof value !== 'string' ||
      value.length < 8 ||
      Buffer.byteLength(value, 'utf8') > 72
    ) {
      throw new BadRequestException(
        'Password must contain at least 8 characters and at most 72 UTF-8 bytes',
      );
    }
  }

  private access(userId: string, sessionId: string) {
    return this.jwt.signAsync(
      { sid: sessionId },
      {
        secret: this.secret(),
        subject: userId,
        algorithm: 'HS256',
        expiresIn: 900,
        issuer: 'meetflow',
        audience: 'meetflow-api',
      },
    );
  }

  private async issue(tx: Prisma.TransactionClient, userId: string) {
    const expiresAt = new Date(Date.now() + lifetime);
    const session = await tx.authSession.create({
      data: { userId, expiresAt },
    });
    const refreshToken = randomBytes(32).toString('hex');
    await tx.refreshToken.create({
      data: {
        authSessionId: session.id,
        tokenHash: digest(refreshToken),
        expiresAt,
      },
    });
    return {
      accessToken: await this.access(userId, session.id),
      refreshToken,
      expiresAt,
      expiresIn: 900,
      tokenType: 'Bearer',
    };
  }

  async register(input: RegisterDto) {
    this.password(input.password);
    const passwordHash = await hash(input.password, 12);
    try {
      return await this.db.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            email: input.email.trim().toLowerCase(),
            displayName: input.displayName.trim(),
            passwordHash,
          },
          select: publicUser,
        });
        return { user, ...(await this.issue(tx, user.id)) };
      });
    } catch (error) {
      if (
        error &&
        typeof error === 'object' &&
        'code' in error &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Email is already registered');
      }
      throw error;
    }
  }

  async login(input: LoginDto) {
    this.password(input.password);
    const user = await this.db.user.findUnique({
      where: { email: input.email.trim().toLowerCase() },
    });
    // Spend bcrypt work for absent accounts too; use the same public error.
    const valid = user
      ? await compare(input.password, user.passwordHash)
      : (await hash(input.password, 12), false);
    if (!user || !valid)
      throw new UnauthorizedException('Invalid email or password');
    const tokens = await this.db.$transaction((tx) => this.issue(tx, user.id));
    return {
      user: {
        id: user.id,
        email: user.email,
        displayName: user.displayName,
        avatarUrl: user.avatarUrl,
      },
      ...tokens,
    };
  }

  async refresh(raw: string | undefined) {
    if (!raw || !/^[a-f0-9]{64}$/.test(raw))
      throw new UnauthorizedException('Invalid refresh token');
    const result = await this.db.$transaction(async (tx) => {
      const token = await tx.refreshToken.findUnique({
        where: { tokenHash: digest(raw) },
      });
      if (!token) return null;
      // Serialize rotation and logout for this session, including concurrent reuse.
      await tx.$queryRaw`SELECT id FROM auth_sessions WHERE id = ${token.authSessionId}::uuid FOR UPDATE`;
      const current = await tx.refreshToken.findUniqueOrThrow({
        where: { id: token.id },
        include: { authSession: true },
      });
      const session = current.authSession;
      const now = new Date();
      if (session.revokedAt || session.expiresAt <= now) return null;
      if (current.consumedAt || current.revokedAt) {
        await tx.authSession.update({
          where: { id: session.id },
          data: { revokedAt: now },
        });
        // Return instead of throwing so replay revocation is committed.
        return null;
      }
      if (current.expiresAt <= now) return null;
      await tx.refreshToken.update({
        where: { id: current.id },
        data: { consumedAt: now },
      });
      const refreshToken = randomBytes(32).toString('hex');
      await tx.refreshToken.create({
        data: {
          authSessionId: session.id,
          tokenHash: digest(refreshToken),
          expiresAt: session.expiresAt,
        },
      });
      return {
        accessToken: await this.access(session.userId, session.id),
        refreshToken,
        expiresAt: session.expiresAt,
        expiresIn: 900,
        tokenType: 'Bearer',
      };
    });
    if (!result) throw new UnauthorizedException('Invalid refresh token');
    return result;
  }

  async authenticate(token: string): Promise<Identity> {
    let payload: { sub?: string; sid?: string };
    try {
      payload = await this.jwt.verifyAsync(token, {
        secret: this.secret(),
        algorithms: ['HS256'],
        issuer: 'meetflow',
        audience: 'meetflow-api',
      });
    } catch {
      throw new UnauthorizedException('Invalid access token');
    }
    if (typeof payload.sub !== 'string' || typeof payload.sid !== 'string')
      throw new UnauthorizedException();
    const session = await this.db.authSession.findFirst({
      where: {
        id: payload.sid,
        userId: payload.sub,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
    });
    if (!session)
      throw new UnauthorizedException('Session has expired or been revoked');
    return { userId: session.userId, sessionId: session.id };
  }

  async logout(identity: Identity) {
    await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM auth_sessions WHERE id = ${identity.sessionId}::uuid FOR UPDATE`;
      await tx.authSession.updateMany({
        where: {
          id: identity.sessionId,
          userId: identity.userId,
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      });
    });
    return { message: 'Logged out successfully' };
  }

  me(identity: Identity) {
    return this.db.user.findUniqueOrThrow({
      where: { id: identity.userId },
      select: publicUser,
    });
  }
}
