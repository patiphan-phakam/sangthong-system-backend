import { Injectable } from '@nestjs/common';
import { TransportActionDashboardRepo } from './transport-action-dashboard.repo';
import * as dayjs from 'dayjs';
import { UserRepo } from 'src/user/user.repo';

@Injectable()
export class TransportActionDashboardService {
  constructor(
    private transportactiondashboardRepo: TransportActionDashboardRepo,
    private userRepo: UserRepo,
  ) {}
  async findAll(query: any, skip: number, take: number) {
    const Today = dayjs();
    const user = await this.userRepo.findAll();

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
    const userMap = new Map(
      user.map((u) => [u.userId, `${u.firstName} ${u.lastName}`]),
    );
    const convertData = data.map((d, index) => ({
      ...d,
      createdBy: userMap.get(d.createdBy) || null,
    }));
    const count = await this.transportactiondashboardRepo.count({
      where: {
        createdAt: {
          gte: Today.startOf('date').toDate(),
          lte: Today.endOf('date').toDate(),
        },
      },
    });
    return { data: convertData, count };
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
