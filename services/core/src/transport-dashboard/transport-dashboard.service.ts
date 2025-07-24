import { Injectable } from '@nestjs/common';
import { CreateTransportDashboardDto } from './dto/create-transport-dashboard.dto';
import { UpdateTransportDashboardDto } from './dto/update-transport-dashboard.dto';

@Injectable()
export class TransportDashboardService {
  create(createTransportDashboardDto: CreateTransportDashboardDto) {
    return 'This action adds a new transportDashboard';
  }

  findAll() {
    return `This action returns all transportDashboard`;
  }

  findOne(id: number) {
    return `This action returns a #${id} transportDashboard`;
  }

  update(id: number, updateTransportDashboardDto: UpdateTransportDashboardDto) {
    return `This action updates a #${id} transportDashboard`;
  }

  remove(id: number) {
    return `This action removes a #${id} transportDashboard`;
  }
}
