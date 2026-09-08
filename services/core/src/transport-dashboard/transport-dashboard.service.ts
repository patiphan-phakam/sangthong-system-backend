import { Injectable } from '@nestjs/common';
import * as dayjs from 'dayjs';
import { TransportDashboardRepo } from './transport-dashboard.repo';
import { UserRepo } from 'src/user/user.repo';

@Injectable()
export class TransportDashboardService {
  constructor(
    private transportdashboardRepo: TransportDashboardRepo,
    private userRepo: UserRepo,
  ) {}
  async findAll(query: any, skip: number, take: number) {
    const Today = dayjs();
    const user = await this.userRepo.findAll();
    const userMap = new Map(
      user.map((u) => [u.userId, `${u.firstName} ${u.lastName}`]),
    );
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
      const convertData = data.map((d, index) => ({
      ...d,
      userId: userMap.get(d.userId) || null,
    }));
    const count = await this.transportdashboardRepo.count({
      where: {
        createdAt: {
          gte: Today.startOf('date').toDate(),
          lte: Today.endOf('date').toDate(),
        },
      },
    });
    return { data:convertData, count };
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
