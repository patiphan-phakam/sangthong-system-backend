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
import { TransportationLineCustomerService } from './TransportationLineCustomer.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';

@Controller('transportation-line-customer')
export class TransportationLineCustomerController {
  constructor(
    private readonly transportationLineService: TransportationLineCustomerService,
  ) {}

  @Post()
  create(@Body() createRoleDto: Prisma.TransportationLineCustomerCreateInput) {
    return this.transportationLineService.create(createRoleDto);
  }

  @Get()
  findAll(
    @Query('query') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return this.transportationLineService.findAll(
      query,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
    );
  }

  @Get(':tptlId')
  findByTransportationLineCustomerId(@Param('tptlId') tptlId: string) {
    return this.transportationLineService.findByTransportationLineCustomerId(
      tptlId,
    );
  }
  @Patch(':tptlId')
  update(
    @Param('tptlId') tptlId: string,
    @Body() updateRoleDto: Prisma.TransportationLineCustomerUpdateInput,
  ) {
    return this.transportationLineService.update(+tptlId, updateRoleDto);
  }
  @Post('/set/:id')
  setTranspotLine(
    @Param('id') tptlId: string,
    @Body() createDto: Prisma.TransportationLineCustomerCreateManyInput,
  ) {
    return this.transportationLineService.setTranspotLine(tptlId, createDto);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.transportationLineService.remove(+id);
  }
}
