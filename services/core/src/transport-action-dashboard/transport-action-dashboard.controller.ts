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
import { TransportActionDashboardService } from './transport-action-dashboard.service';
import { checkNumberHelper } from 'src/utils/convert-helper';

@Controller('transport-action-dashboard')
export class TransportActionDashboardController {
  constructor(
    private readonly transportActionDashboardService: TransportActionDashboardService,
  ) {}

  @Get('count')
  count() {
    return this.transportActionDashboardService.count();
  }

  @Get()
  findAll(
    @Query('query') query: any,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return this.transportActionDashboardService.findAll(
      query,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
    );
  }
}
