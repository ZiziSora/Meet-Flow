import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Inject,
  Post,
  Req,
  Res,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { AuthService } from './auth.service.js';
import { LoginDto, RegisterDto } from './auth.dto.js';
import { AccessTokenGuard } from './auth.guard.js';
import type { AuthRequest } from './auth.guard.js';

@Controller('api/v1/auth')
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }),
)
export class AuthController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(ConfigService) private readonly config: ConfigService,
  ) {}

  private checkOrigin(req: Request) {
    // Cookie-bearing writes must come from the configured frontend origin.
    if (
      !req.headers.origin ||
      req.headers.origin !== this.config.get<string>('APP_ORIGIN')
    )
      throw new ForbiddenException('Untrusted request origin');
  }
  private cookieOptions() {
    return {
      httpOnly: true,
      secure: this.config.get<string>('NODE_ENV') !== 'development',
      sameSite: 'lax' as const,
      path: '/api/v1/auth',
    };
  }
  private respond<T extends { refreshToken: string; expiresAt: Date }>(
    result: T,
    res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    res.cookie('refresh_token', result.refreshToken, {
      ...this.cookieOptions(),
      expires: result.expiresAt,
    });
    const { refreshToken: _secret, expiresAt: _expiry, ...body } = result;
    return body;
  }
  @Post('register')
  async register(
    @Body() body: RegisterDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    this.checkOrigin(req);
    return this.respond(await this.auth.register(body), res);
  }
  @Post('login')
  @HttpCode(200)
  async login(
    @Body() body: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    this.checkOrigin(req);
    return this.respond(await this.auth.login(body), res);
  }
  @Post('refresh')
  @HttpCode(200)
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    this.checkOrigin(req);
    const raw = req.headers.cookie
      ?.split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith('refresh_token='))
      ?.slice('refresh_token='.length);
    try {
      return this.respond(await this.auth.refresh(raw), res);
    } catch (error) {
      res.clearCookie('refresh_token', this.cookieOptions());
      throw error;
    }
  }
  @Post('logout')
  @HttpCode(200)
  @UseGuards(AccessTokenGuard)
  async logout(
    @Req() req: AuthRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    this.checkOrigin(req);
    const result = await this.auth.logout(req.identity);
    res.clearCookie('refresh_token', this.cookieOptions());
    res.setHeader('Cache-Control', 'no-store');
    return result;
  }
  @Get('me')
  @UseGuards(AccessTokenGuard)
  me(@Req() req: AuthRequest) {
    return this.auth.me(req.identity);
  }
}
