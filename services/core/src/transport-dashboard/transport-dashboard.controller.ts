import { Controller, Get, Query } from '@nestjs/common';
import { TransportDashboardService } from './transport-dashboard.service';
import { checkNumberHelper } from 'src/utils/convert-helper';

@Controller('transport-dashboard')
export class TransportDashboardController {
  constructor(
    private readonly transportDashboardService: TransportDashboardService,
  ) {}

  @Get('count')
  count() {
    return this.transportDashboardService.count();
  }
  @Get('count-store')
  countStore() {
    return this.transportDashboardService.countStore();
  }

  @Get()
  findAll(
    @Query('query') query: any,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return this.transportDashboardService.findAll(
      query,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
    );
  }
}
