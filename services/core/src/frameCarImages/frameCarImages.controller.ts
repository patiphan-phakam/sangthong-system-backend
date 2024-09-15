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
import { FrameCarImagesService } from './frameCarImages.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';

@Controller('frame-car-images')
export class FrameCarImagesController {
  constructor(private readonly frameService: FrameCarImagesService) {}

  @Post()
  create(@Body() createRoleDto: Prisma.FrameCarImagesCreateInput) {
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

  @Get(':fciId')
  findByFrameCarImagesId(@Param('fciId') fciId: string) {
    return this.frameService.findByFrameCarImagesId(fciId);
  }

  @Patch(':fciId')
  update(
    @Param('fciId') fciId: string,
    @Body() updateRoleDto: Prisma.FrameCarImagesUpdateInput,
  ) {
    return this.frameService.update(fciId, updateRoleDto);
  }

  @Delete(':fciId')
  remove(@Param('fciId') fciId: string) {
    return this.frameService.remove(fciId);
  }
}
