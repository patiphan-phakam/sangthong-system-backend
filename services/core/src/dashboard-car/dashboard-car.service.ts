import { Injectable } from '@nestjs/common';
import { CreateDashboardCarDto } from './dto/create-dashboard-car.dto';
import { UpdateDashboardCarDto } from './dto/update-dashboard-car.dto';
import { CarRepo } from 'src/car/car.repo';
import { CarImageRepo } from 'src/carImage/carImage.repo';
import { CarActivityLogRepo } from 'src/carActivityLog/carActivityLog.repo';
import { CarActivityRepo } from 'src/carActivity/carActivity.repo';
import * as dayjs from 'dayjs';

@Injectable()
export class DashboardCarService {
  constructor(
    private carRepo: CarRepo,
    private readonly carImageRepo: CarImageRepo,
    private carActivityLogRepo: CarActivityLogRepo,
    private carActivityRepo: CarActivityRepo,
  ) {}
  create(createDashboardCarDto: CreateDashboardCarDto) {
    return 'This action adds a new dashboardCar';
  }

  async findAll() {
    const carStatus = await this.carRepo.findMany({
      where: {
        status: true,
      },
    });
    const carCount = await this.carRepo.count();
    const car = await this.carRepo.findAll();
    const caractivitylog = await this.carActivityLogRepo.findAll();
    const caractivity = await this.carActivityRepo.findAll();

    const activityMap = caractivity.reduce((acc, activity) => {
      acc[activity.acId] = {
        duration: Number(activity.numbersOrDays), // ป้องกัน string
        unit: activity.wayOfCalculator, // 'miles', 'month'
      };
      return acc;
    }, {} as Record<string, { duration: number; unit: string }>);

    const carsWithDueStatus = car.map((car) => {
      const logsForCar = caractivitylog.filter(
        (log) => String(log.carId) === String(car.carId),
      );
      let closestDueLog: {
        log: (typeof logsForCar)[0];
        nextDue: dayjs.Dayjs;
        daysLeft: number;
        nextCheck: number;
      } | null = null;

      for (const log of logsForCar) {
        const activityConfig = activityMap[log.acId];

        if (!activityConfig) continue;
        let nextDue;
        let nextCheck = 0;
        let daysLeft = 0;
        if (activityConfig.unit === 'month') {
          nextDue = dayjs(log.updatedAt).add(
            activityConfig.duration,
            activityConfig.unit,
          );
        } else {
          const sumMiles = Number(log.carMiles) - activityConfig.duration;
          nextCheck = sumMiles;
        }
        daysLeft = nextDue ? nextDue.diff(dayjs(), 'month') : null;
        if (!closestDueLog || daysLeft < closestDueLog.daysLeft) {
          closestDueLog = { log, nextDue, daysLeft, nextCheck };
        }
      }
      if (!closestDueLog) {
        return {
          ...car,
          nextDue: null,
          nextCheck: null,
          checkStatus: 'no-due',
        };
      }
      
      return {
        ...car,
        lastActivityId: closestDueLog.log.acId,
        lastCheckedAt: closestDueLog.log.updatedAt,
        nextDue: closestDueLog.nextDue
          ? closestDueLog.nextDue.format('YYYY-MM-DD')
          : null,
        daysLeft: closestDueLog.daysLeft,
        nextCheck: closestDueLog.nextCheck,
        // checkStatus,
      };
    });
    return { carsWithDueStatus, carCount, carStatus:carStatus.length };
  }

  findOne(id: number) {
    return `This action returns a #${id} dashboardCar`;
  }

  update(id: number, updateDashboardCarDto: UpdateDashboardCarDto) {
    return `This action updates a #${id} dashboardCar`;
  }

  remove(id: number) {
    return `This action removes a #${id} dashboardCar`;
  }
}
