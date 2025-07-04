import { Controller, Get, Post, Body, Patch, Param, Delete } from '@nestjs/common';
import { DashboardCarService } from './dashboard-car.service';
import { CreateDashboardCarDto } from './dto/create-dashboard-car.dto';
import { UpdateDashboardCarDto } from './dto/update-dashboard-car.dto';

@Controller('dashboard-car')
export class DashboardCarController {
  constructor(private readonly dashboardCarService: DashboardCarService) {}

  @Post()
  create(@Body() createDashboardCarDto: CreateDashboardCarDto) {
    return this.dashboardCarService.create(createDashboardCarDto);
  }

  @Get()
  findAll() {
    return this.dashboardCarService.findAll();
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.dashboardCarService.findOne(+id);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() updateDashboardCarDto: UpdateDashboardCarDto) {
    return this.dashboardCarService.update(+id, updateDashboardCarDto);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.dashboardCarService.remove(+id);
  }
}
