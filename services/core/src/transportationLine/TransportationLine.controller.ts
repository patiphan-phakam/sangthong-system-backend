import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
} from '@nestjs/common';
import { TransportationLineService } from './TransportationLine.service';
import { Prisma } from '@prisma/client';

@Controller('shelf')
export class TransportationLineController {
  constructor(
    private readonly transportationLineService: TransportationLineService,
  ) {}

  @Post()
  create(@Body() createRoleDto: Prisma.TransportationLineCreateInput) {
    return this.transportationLineService.create(createRoleDto);
  }

  @Get()
  findAll() {
    return this.transportationLineService.findAll();
  }

  @Get(':id')
  findByTransportationLineId(@Param('id') id: string) {
    return this.transportationLineService.findByTransportationLineId(+id);
  }

  @Get('/car/:id')
  findByCarId(@Param('id') id: string) {
    return this.transportationLineService.findByCarId(+id);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() updateRoleDto: Prisma.TransportationLineUpdateInput,
  ) {
    return this.transportationLineService.update(+id, updateRoleDto);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.transportationLineService.remove(+id);
  }
}
