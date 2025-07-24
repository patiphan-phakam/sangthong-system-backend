import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
} from '@nestjs/common';
import { TransportDashboardService } from './transport-dashboard.service';
import { CreateTransportDashboardDto } from './dto/create-transport-dashboard.dto';
import { UpdateTransportDashboardDto } from './dto/update-transport-dashboard.dto';

@Controller('transport-dashboard')
export class TransportDashboardController {
  constructor(
    private readonly transportDashboardService: TransportDashboardService,
  ) {}

  @Post()
  create(@Body() createTransportDashboardDto: CreateTransportDashboardDto) {
    return this.transportDashboardService.create(createTransportDashboardDto);
  }

  @Get()
  findAll() {
    return this.transportDashboardService.findAll();
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.transportDashboardService.findOne(+id);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() updateTransportDashboardDto: UpdateTransportDashboardDto,
  ) {
    return this.transportDashboardService.update(
      +id,
      updateTransportDashboardDto,
    );
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.transportDashboardService.remove(+id);
  }
}
