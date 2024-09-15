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
import { FrameDetailService } from './frameDetail.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';

@Controller('frame-detail')
export class FrameDetailController {
  constructor(private readonly frameService: FrameDetailService) {}

  @Post()
  create(@Body() createRoleDto: Prisma.FrameDetailCreateInput) {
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

  @Get('/frame/:frameId')
  findByFrameId(@Param('frameId') frameId: string) {
    return this.frameService.findByFrameId(frameId);
  }

  @Get(':fdId')
  findByFrameDetailId(@Param('fdId') fdId: string) {
    return this.frameService.findByFrameDetailId(fdId);
  }

  @Patch(':fdId')
  update(
    @Param('fdId') fdId: string,
    @Body() updateRoleDto: Prisma.FrameDetailUpdateInput,
  ) {
    return this.frameService.update(fdId, updateRoleDto);
  }

  @Delete(':fdId')
  remove(@Param('fdId') fdId: string) {
    return this.frameService.remove(fdId);
  }
}
