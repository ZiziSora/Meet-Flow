import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { Transform } from 'class-transformer';
import {
  IsInt,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import type { Response } from 'express';
import { AccessTokenGuard } from '../auth/auth.guard.js';
import type { AuthRequest } from '../auth/auth.guard.js';
import { MeetingsService } from './meetings.service.js';
class EmptyDto {}
class JoinDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsString()
  @MinLength(1)
  @MaxLength(32)
  roomCode!: string;
}
class VersionDto {
  @IsInt() @Min(0) expectedStateVersion!: number;
}
class HostDto extends VersionDto {
  @IsUUID() targetUserId!: string;
}
@Controller('api/v1')
@UseGuards(AccessTokenGuard)
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
    forbidUnknownValues: false,
  }),
)
export class MeetingsController {
  constructor(
    @Inject(MeetingsService) private readonly meetings: MeetingsService,
  ) {}
  @Post('rooms/:roomId/sessions')
  async start(
    @Param('roomId', new ParseUUIDPipe()) id: string,
    @Req() req: AuthRequest,
    @Body() _body: EmptyDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.meetings.start(id, req.identity.userId);
    res.status(result.created ? 201 : 200);
    return result.session;
  }
  @Get('rooms/:roomId/sessions/current')
  current(
    @Param('roomId', new ParseUUIDPipe()) id: string,
    @Req() req: AuthRequest,
  ) {
    return this.meetings.current(id, req.identity.userId);
  }
  @Post('meeting-sessions/join')
  @HttpCode(200)
  join(@Body() body: JoinDto, @Req() req: AuthRequest) {
    return this.meetings.join(body.roomCode, req.identity.userId);
  }
  @Get('meeting-sessions/:id')
  get(@Param('id', new ParseUUIDPipe()) id: string, @Req() req: AuthRequest) {
    return this.meetings.get(id, req.identity.userId);
  }
  @Post('meeting-sessions/:id/host')
  @HttpCode(200)
  host(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: AuthRequest,
    @Body() body: HostDto,
  ) {
    return this.meetings.command(
      id,
      req.identity.userId,
      'host',
      body.expectedStateVersion,
      body.targetUserId,
    );
  }
  @Post('meeting-sessions/:id/leave')
  @HttpCode(200)
  leave(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: AuthRequest,
    @Body() body: VersionDto,
  ) {
    return this.meetings.command(
      id,
      req.identity.userId,
      'leave',
      body.expectedStateVersion,
    );
  }
  @Post('meeting-sessions/:id/end')
  @HttpCode(200)
  end(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: AuthRequest,
    @Body() body: VersionDto,
  ) {
    return this.meetings.command(
      id,
      req.identity.userId,
      'end',
      body.expectedStateVersion,
    );
  }
}
