import { Injectable } from '@nestjs/common';
import { CreateTransportActionDashboardDto } from './dto/create-transport-action-dashboard.dto';
import { UpdateTransportActionDashboardDto } from './dto/update-transport-action-dashboard.dto';

@Injectable()
export class TransportActionDashboardService {
  create(createTransportActionDashboardDto: CreateTransportActionDashboardDto) {
    return 'This action adds a new transportActionDashboard';
  }

  findAll() {
    return `This action returns all transportActionDashboard`;
  }

  findOne(id: number) {
    return `This action returns a #${id} transportActionDashboard`;
  }

  update(
    id: number,
    updateTransportActionDashboardDto: UpdateTransportActionDashboardDto,
  ) {
    return `This action updates a #${id} transportActionDashboard`;
  }

  remove(id: number) {
    return `This action removes a #${id} transportActionDashboard`;
  }
}
