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
import { FrameLogService } from './FrameLog.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';
import { AuthGuard } from 'src/auth/auth.guard';

@Controller('frame-log')
@UseGuards(AuthGuard)
export class FrameLogController {
  constructor(private readonly FrameLogService: FrameLogService) {}

  @Post()
  create(
    @Body() createRoleDto: Prisma.FrameLogCreateManyInput,
    @Req() req: any,
  ) {
    const userId = req.user.userId;
    const username = req.user.username;
    return this.FrameLogService.create(createRoleDto, userId, username);
  }

  @Get()
  findAll(
    @Query('query') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return this.FrameLogService.findAll(
      query,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
    );
  }

  @Get(':FrameLogId')
  findByFrameLogId(@Param('FrameLogId') FrameLogId: string) {
    return this.FrameLogService.findByFrameLogId(FrameLogId);
  }

  @Get('/frame/:frameId')
  findByFrameId(@Param('frameId') frameId: string) {
    return this.FrameLogService.findByFrameId(frameId);
  }

  @Patch(':FrameLogId')
  update(
    @Param('FrameLogId') FrameLogId: string,
    @Body() updateRoleDto: Prisma.FrameLogUpdateInput,
  ) {
    return this.FrameLogService.update(FrameLogId, updateRoleDto);
  }

  @Delete(':FrameLogId')
  remove(@Param('FrameLogId') FrameLogId: string) {
    return this.FrameLogService.remove(FrameLogId);
  }
}
