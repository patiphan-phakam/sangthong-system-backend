import { Injectable } from '@nestjs/common';
import { TransportActionDashboardRepo } from './transport-action-dashboard.repo';
import * as dayjs from 'dayjs';

@Injectable()
export class TransportActionDashboardService {
  constructor(
    private transportactiondashboardRepo: TransportActionDashboardRepo,
  ) {}
  async findAll(query: any, skip: number, take: number) {
    const Today = dayjs();
    const data = await this.transportactiondashboardRepo.findMany({
      where: {
        createdAt: {
          gte: Today.startOf('date').toDate(),
          lte: Today.endOf('date').toDate(),
        },
      },
      take,
      skip,
    });
    const count = await this.transportactiondashboardRepo.count({
      where: {
        createdAt: {
          gte: Today.startOf('date').toDate(),
          lte: Today.endOf('date').toDate(),
        },
      },
    });
    return { data, count };
  }
  async count() {
    const Today = dayjs();
    const count = await this.transportactiondashboardRepo.count({
      where: {
        createdAt: {
          gte: Today.startOf('date').toDate(),
          lte: Today.endOf('date').toDate(),
        },
      },
    });
    return count;
  }
}
