import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
  UseGuards,
  Req,
} from '@nestjs/common';
import { TransportLogService } from './TransportLog.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';
import { AuthGuard } from 'src/auth/auth.guard';

@Controller('transport-log')
@UseGuards(AuthGuard)
export class TransportLogController {
  constructor(private readonly TransportLogService: TransportLogService) {}

  @Post()
  create(
    @Body() createRoleDto: Prisma.TransportLogCreateManyInput,
    @Req() req: any,
  ) {
    const userId = req.user.userId;
    const username = req.user.username;
    return this.TransportLogService.create(createRoleDto, userId, username);
  }

  @Get()
  findAll(
    @Query('query') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return this.TransportLogService.findAll(
      query,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
    );
  }

  @Get(':TransportLogId')
  findByTransportLogId(@Param('TransportLogId') TransportLogId: string) {
    return this.TransportLogService.findByTransportLogId(TransportLogId);
  }

  @Get('/transport/:transportId')
  findByTransportId(@Param('transportId') transportId: string) {
    return this.TransportLogService.findByTransportId(transportId);
  }

  @Patch(':TransportLogId')
  update(
    @Param('TransportLogId') TransportLogId: string,
    @Body() updateRoleDto: Prisma.TransportLogUpdateInput,
  ) {
    return this.TransportLogService.update(TransportLogId, updateRoleDto);
  }

  @Delete(':TransportLogId')
  remove(@Param('TransportLogId') TransportLogId: string) {
    return this.TransportLogService.remove(TransportLogId);
  }
}
