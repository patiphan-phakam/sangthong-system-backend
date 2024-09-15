import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
  Logger,
} from '@nestjs/common';
import { FrameService } from './frame.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';

@Controller('frame')
export class FrameController {
  constructor(private readonly frameService: FrameService) {}

  @Post()
  create(@Body() createRoleDto: Prisma.FrameCreateInput) {
    return this.frameService.create(createRoleDto);
  }

  @Get()
  findAll(
    @Query('query') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return this.frameService.findAll(
      query,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
    );
  }

  @Get(':frameId')
  findByFrameId(@Param('frameId') frameId: string) {
    return this.frameService.findByFrameId(frameId);
  }

  @Patch(':frameId')
  update(
    @Param('frameId') frameId: string,
    @Body() updateRoleDto: Prisma.FrameUpdateInput,
  ) {
    return this.frameService.update(frameId, updateRoleDto);
  }

  @Delete(':frameId')
  remove(@Param('frameId') frameId: string) {
    return this.frameService.remove(frameId);
  }
}
