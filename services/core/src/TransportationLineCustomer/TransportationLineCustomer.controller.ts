import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
} from '@nestjs/common';
import { TransportationLineCustomerService } from './TransportationLineCustomer.service';
import { Prisma } from '@prisma/client';

@Controller('shelf')
export class TransportationLineCustomerController {
  constructor(
    private readonly transportationLineService: TransportationLineCustomerService,
  ) {}

  @Post()
  create(@Body() createRoleDto: Prisma.TransportationLineCustomerCreateInput) {
    return this.transportationLineService.create(createRoleDto);
  }

  @Get()
  findAll() {
    return this.transportationLineService.findAll();
  }

  @Get(':id')
  findByTransportationLineCustomerId(@Param('id') id: string) {
    return this.transportationLineService.findByTransportationLineCustomerId(
      +id,
    );
  }

  @Get('/car/:id')
  findByCarId(@Param('id') id: string) {
    return this.transportationLineService.findByCarId(+id);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() updateRoleDto: Prisma.TransportationLineCustomerUpdateInput,
  ) {
    return this.transportationLineService.update(+id, updateRoleDto);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.transportationLineService.remove(+id);
  }
}
