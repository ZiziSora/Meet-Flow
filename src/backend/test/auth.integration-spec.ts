import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { compare } from 'bcryptjs';
import { AuthModule } from '../src/auth/auth.module.js';
import { AuthService } from '../src/auth/auth.service.js';
import { PrismaService } from '../src/database/prisma.service.js';

describe('Authentication with isolated PostgreSQL', () => {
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
    const config = new ConfigService({
      DATABASE_URL: `postgresql://postgres:postgres@${server.getServerConn()}/postgres`,
      DATABASE_POOL_MAX: '1',
      JWT_ACCESS_SECRET: 'test-only-secret-with-at-least-32-bytes',
      APP_ORIGIN: origin,
      NODE_ENV: 'test',
    });
    prisma = new PrismaService(config);
    const module = await Test.createTestingModule({ imports: [AuthModule] })
      .overrideProvider(ConfigService)
      .useValue(config)
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .compile();
    auth = module.get(AuthService);
    app = module.createNestApplication();
    await app.init();
  }, 30_000);
  afterAll(async () => {
    await app?.close();
    await server?.stop();
    await db?.close();
  });

  it('registers with bcrypt and stores only a hash of the refresh token', async () => {
    const input = account();
    const result = await auth.register({
      ...input,
      email: input.email.toUpperCase(),
    });
    expect(result.user.email).toBe(input.email);
    expect(result.user).not.toHaveProperty('passwordHash');
    const user = await prisma.user.findUniqueOrThrow({
      where: { id: result.user.id },
    });
    expect(user.passwordHash).toMatch(/^\$2[aby]\$12\$/);
    expect(await compare(password, user.passwordHash)).toBe(true);
    const token = await prisma.refreshToken.findFirstOrThrow();
    expect(token.tokenHash).not.toBe(result.refreshToken);
    expect((await auth.authenticate(result.accessToken)).userId).toBe(user.id);
  });

  it('rejects wrong credentials, rotates refresh tokens and commits replay revocation', async () => {
    const input = account();
    await auth.register(input);
    await expect(
      auth.login({ ...input, password: 'incorrect-password' }),
    ).rejects.toMatchObject({ status: 401 });
    const initial = await auth.login(input);
    const next = await auth.refresh(initial.refreshToken);
    expect(next.refreshToken).not.toBe(initial.refreshToken);
    await auth.authenticate(next.accessToken);
    await expect(auth.refresh(initial.refreshToken)).rejects.toMatchObject({
      status: 401,
    });
    await expect(auth.authenticate(next.accessToken)).rejects.toMatchObject({
      status: 401,
    });
    await expect(auth.refresh(next.refreshToken)).rejects.toMatchObject({
      status: 401,
    });
  });

  it('revokes access and refresh tokens on logout', async () => {
    const result = await auth.register(account());
    await auth.logout(await auth.authenticate(result.accessToken));
    await expect(auth.authenticate(result.accessToken)).rejects.toMatchObject({
      status: 401,
    });
    await expect(auth.refresh(result.refreshToken)).rejects.toMatchObject({
      status: 401,
    });
  });

  it('rejects forged or expired JWTs and passwords beyond bcrypt byte limits', async () => {
    await expect(auth.authenticate('not-a-jwt')).rejects.toMatchObject({
      status: 401,
    });
    const expired = await new JwtService().signAsync(
      { sid: randomUUID() },
      {
        secret: 'test-only-secret-with-at-least-32-bytes',
        subject: randomUUID(),
        issuer: 'meetflow',
        audience: 'meetflow-api',
        algorithm: 'HS256',
        expiresIn: -10,
      },
    );
    await expect(auth.authenticate(expired)).rejects.toMatchObject({
      status: 401,
    });
    await expect(
      auth.register({ ...account(), password: 'ế'.repeat(25) }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(auth.refresh(undefined)).rejects.toMatchObject({
      status: 401,
    });
  });

  it('enforces Origin, issues HttpOnly cookies, and guards the profile endpoint', async () => {
    const client = request(app.getHttpServer());
    await client
      .post('/api/v1/auth/login')
      .send({ email: 'test@example.com', password })
      .expect(403);
    await client
      .post('/api/v1/auth/register')
      .set('Origin', origin)
      .send({ ...account(), password: 'ế'.repeat(25) })
      .expect(400);
    const result = await client
      .post('/api/v1/auth/register')
      .set('Origin', origin)
      .send(account())
      .expect(201);
    expect(result.body).not.toHaveProperty('refreshToken');
    expect(String(result.headers['set-cookie'])).toContain('HttpOnly');
    expect(String(result.headers['set-cookie'])).toContain('Secure');
    expect(result.headers['cache-control']).toBe('no-store');
    await client.get('/api/v1/auth/me').expect(401);
    const profile = await client
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${result.body.accessToken}`)
      .expect(200);
    expect(profile.body).not.toHaveProperty('passwordHash');
    await client
      .post('/api/v1/auth/refresh')
      .set('Origin', origin)
      .set('Cookie', result.headers['set-cookie'])
      .expect(200);
  });
});
