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
import { FrameBillImagesService } from './frameBillImages.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';

@Controller('frame-bill-images')
export class FrameBillImagesController {
  constructor(private readonly frameService: FrameBillImagesService) {}

  @Post()
  create(@Body() createRoleDto: Prisma.FrameBillImagesCreateInput) {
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

  @Get(':fbiId')
  findByFrameBillImagesId(@Param('fbiId') fbiId: string) {
    return this.frameService.findByFrameBillImagesId(fbiId);
  }

  @Patch(':fbiId')
  update(
    @Param('fbiId') fbiId: string,
    @Body() updateRoleDto: Prisma.FrameBillImagesUpdateInput,
  ) {
    return this.frameService.update(fbiId, updateRoleDto);
  }

  @Delete(':fbiId')
  remove(@Param('fbiId') fbiId: string) {
    return this.frameService.remove(fbiId);
  }
}
