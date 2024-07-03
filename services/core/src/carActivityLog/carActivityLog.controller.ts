import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
} from '@nestjs/common';
import { CarActivityLogService } from './carActivityLog.service';
import { Prisma } from '@prisma/client';

@Controller('car-activity-log')
export class CarActivityLogController {
  constructor(private readonly carImageService: CarActivityLogService) {}

  @Post()
  create(@Body() createRoleDto: Prisma.CarActivityLogCreateInput) {
    return this.carImageService.create(createRoleDto);
  }

  @Get()
  findAll() {
    return this.carImageService.findAll();
  }

  @Get(':id')
  findByAcId(@Param('id') id: string) {
    return this.carImageService.findByAcId(id);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() updateRoleDto: Prisma.CarActivityLogUpdateInput,
  ) {
    return this.carImageService.update(+id, updateRoleDto);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.carImageService.remove(+id);
  }
}
