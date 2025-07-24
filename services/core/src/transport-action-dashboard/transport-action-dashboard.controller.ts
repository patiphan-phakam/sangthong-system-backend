import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
} from '@nestjs/common';
import { TransportActionDashboardService } from './transport-action-dashboard.service';
import { CreateTransportActionDashboardDto } from './dto/create-transport-action-dashboard.dto';
import { UpdateTransportActionDashboardDto } from './dto/update-transport-action-dashboard.dto';

@Controller('transport-action-dashboard')
export class TransportActionDashboardController {
  constructor(
    private readonly transportActionDashboardService: TransportActionDashboardService,
  ) {}

  @Post()
  create(
    @Body()
    createTransportActionDashboardDto: CreateTransportActionDashboardDto,
  ) {
    return this.transportActionDashboardService.create(
      createTransportActionDashboardDto,
    );
  }

  @Get()
  findAll() {
    return this.transportActionDashboardService.findAll();
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.transportActionDashboardService.findOne(+id);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body()
    updateTransportActionDashboardDto: UpdateTransportActionDashboardDto,
  ) {
    return this.transportActionDashboardService.update(
      +id,
      updateTransportActionDashboardDto,
    );
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.transportActionDashboardService.remove(+id);
  }
}
