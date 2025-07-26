import { Injectable } from '@nestjs/common';
import * as dayjs from 'dayjs';
import { TransportDashboardRepo } from './transport-dashboard.repo';

@Injectable()
export class TransportDashboardService {
  constructor(private transportdashboardRepo: TransportDashboardRepo) {}
  async findAll(query: any, skip: number, take: number) {
    const Today = dayjs();
    const data = await this.transportdashboardRepo.findMany({
      where: {
        createdAt: {
          gte: Today.startOf('date').toDate(),
          lte: Today.endOf('date').toDate(),
        },
      },
      take,
      skip,
    });
    const count = await this.transportdashboardRepo.count({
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
    const count = await this.transportdashboardRepo.count({
      where: {
        createdAt: {
          gte: Today.startOf('date').toDate(),
          lte: Today.endOf('date').toDate(),
        },
      },
    });
    return count;
  }
  async countStore() {
    const Today = dayjs();
    const data = await this.transportdashboardRepo.findMany({
      where: {
        createdAt: {
          gte: Today.startOf('date').toDate(),
          lte: Today.endOf('date').toDate(),
        },
      },
    });
    const totalStores = data.reduce((sum, item) => sum + item.totalStores, 0);
    const completedStores = data.reduce(
      (sum, item) => sum + (item.totalStores - item.remainingStores),
      0,
    );

    return { totalStores, completedStores };
  }
}
