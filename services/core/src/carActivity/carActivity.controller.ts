import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
} from '@nestjs/common';
import { CarActivityService } from './carActivity.service';
import { Prisma } from '@prisma/client';

@Controller('car-activity')
export class CarActivityController {
  constructor(private readonly carImageService: CarActivityService) {}

  @Post()
  create(@Body() createRoleDto: Prisma.CarActivityCreateInput) {
    return this.carImageService.create(createRoleDto);
  }

  @Get()
  findAll(
    @Query('query') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return this.carImageService.findAll(query, skip ?? 0, take ?? 10);
  }

  @Get(':acId')
  findByAcId(@Param('acId') acId: string) {
    return this.carImageService.findByAcId(acId);
  }

  @Patch(':acId')
  update(
    @Param('acId') acId: string,
    @Body() updateRoleDto: Prisma.CarActivityUpdateInput,
  ) {
    return this.carImageService.update(acId, updateRoleDto);
  }

  @Delete(':acId')
  remove(@Param('acId') acId: string) {
    return this.carImageService.remove(acId);
  }
}
