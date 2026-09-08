import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
} from '@nestjs/common';
import { DashboardCarService } from './dashboard-car.service';
import { CreateDashboardCarDto } from './dto/create-dashboard-car.dto';
import { UpdateDashboardCarDto } from './dto/update-dashboard-car.dto';

@Controller('dashboard-car')
export class DashboardCarController {
  constructor(private readonly dashboardCarService: DashboardCarService) {}

  @Get()
  findAll() {
    return this.dashboardCarService.findAll();
  }
}
