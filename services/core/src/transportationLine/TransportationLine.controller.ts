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
import { TransportationLineService } from './TransportationLine.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';

@Controller('transportation-line')
export class TransportationLineController {
  constructor(
    private readonly transportationLineService: TransportationLineService,
  ) {}

  @Post()
  create(@Body() createRoleDto: Prisma.TransportationLineCreateInput) {
    return this.transportationLineService.create(createRoleDto);
  }
  @Get('options')
  findOptions() {
    return this.transportationLineService.findOptions();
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
  findByTransportationLineId(@Param('tptlId') tptlId: string) {
    return this.transportationLineService.findByTransportationLineId(tptlId);
  }

  @Patch(':tptlId')
  update(
    @Param('tptlId') tptlId: string,
    @Body() updateRoleDto: Prisma.TransportationLineUpdateInput,
  ) {
    return this.transportationLineService.update(tptlId, updateRoleDto);
  }

  @Delete(':tptlId')
  remove(@Param('tptlId') tptlId: string) {
    return this.transportationLineService.remove(tptlId);
  }
}
