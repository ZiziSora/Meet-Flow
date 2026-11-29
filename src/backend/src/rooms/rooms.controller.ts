import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Patch,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { AccessTokenGuard } from '../auth/auth.guard.js';
import type { AuthRequest } from '../auth/auth.guard.js';
import { RoomsService } from './rooms.service.js';
import { CreateRoomDto } from './dto/create-room.dto.js';
import { UpdateRoomDto } from './dto/update-room.dto.js';

@Controller('api/v1/rooms')
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }),
)
export class RoomsController {
  constructor(
    @Inject(RoomsService) private readonly roomsService: RoomsService,
  ) {}

  @Get('status')
  getStatus() {
    return this.roomsService.getStatus();
  }

  @Get(':id')
  @UseGuards(AccessTokenGuard)
  getRoom(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: AuthRequest,
  ) {
    return this.roomsService.getRoom(id, req.identity.userId);
  }

  @Get()
  @UseGuards(AccessTokenGuard)
  getRooms(@Req() req: AuthRequest) {
    return this.roomsService.getRooms(req.identity.userId);
  }

  @Post()
  @UseGuards(AccessTokenGuard)
  createRoom(@Body() body: CreateRoomDto, @Req() req: AuthRequest) {
    return this.roomsService.createRoom(body.name, req.identity.userId);
  }

  @Patch(':id')
  @UseGuards(AccessTokenGuard)
  updateRoom(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: UpdateRoomDto,
    @Req() req: AuthRequest,
  ) {
    return this.roomsService.updateRoom(id, body.name, req.identity.userId);
  }
}
