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

  @Get(':tptlcId')
  findByTransportationLineCustomerId(@Param('tptlcId') tptlcId: string) {
    return this.transportationLineService.findByTransportationLineCustomerId(
      tptlcId,
    );
  }
  @Patch(':tptlcId')
  update(
    @Param('tptlcId') tptlcId: string,
    @Body() updateRoleDto: Prisma.TransportationLineCustomerUpdateInput,
  ) {
    return this.transportationLineService.update(tptlcId, updateRoleDto);
  }
  @Post('/set/:tptlcId')
  setTranspotLine(
    @Param('tptlcId') tptlcId: string,
    @Body() createDto: Prisma.TransportationLineCustomerCreateManyInput,
  ) {
    return this.transportationLineService.setTranspotLine(tptlcId, createDto);
  }

  @Delete(':tptlcId')
  remove(@Param('tptlcId') tptlcId: string) {
    return this.transportationLineService.remove(tptlcId);
  }
}
