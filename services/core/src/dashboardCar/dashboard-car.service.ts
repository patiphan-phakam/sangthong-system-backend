import { Injectable } from '@nestjs/common';
import { CarRepo } from 'src/car/car.repo';
import { CarActivityLogRepo } from 'src/carActivityLog/carActivityLog.repo';
import { CarActivityRepo } from 'src/carActivity/carActivity.repo';
import * as dayjs from 'dayjs';

@Injectable()
export class DashboardCarService {
  constructor(
    private carRepo: CarRepo,
    private carActivityLogRepo: CarActivityLogRepo,
    private carActivityRepo: CarActivityRepo,
  ) {}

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
        duration: Number(activity.numbersOrDays),
        unit: activity.wayOfCalculator, // 'miles', 'month'
      };
      return acc;
    }, {} as Record<string, { duration: number; unit: string }>);
    // console.log(activityMap);
    const carsWithDueStatus = car.map((car) => {
      const carActivityLogs = caractivitylog.filter(
        (log) => String(log.carId) === String(car.carId),
      );
      let closestDueLog: {
        activityLogs: (typeof carActivityLogs)[0];
        nextDue: dayjs.Dayjs;
        daysLeft: number;
        nextCheck: number;
        type: string;
      } | null = null;

      for (const activityLogs of carActivityLogs) {
        const activityConfig = activityMap[activityLogs.acId];
        if (!activityConfig) continue;
        let nextDue;
        let nextCheck = 0;
        let daysLeft = 0;

        if (activityConfig.unit === 'month') {
          // console.log('activityConfig unit have month');
          nextDue = dayjs(activityLogs.updatedAt).add(
            activityConfig.duration,
            activityConfig.unit,
          );
        } else {
          // console.log('activityConfig unit no month');
          const sumMiles =
            Number(activityLogs.carMiles) - activityConfig.duration;
          nextCheck = sumMiles;
        }

        daysLeft = nextDue ? nextDue.diff(dayjs(), 'month') : null;
        closestDueLog = {
          activityLogs,
          nextDue,
          daysLeft,
          nextCheck,
          type: activityConfig.unit,
        };
      }
      if (!closestDueLog) {
        return {
          ...car,
          nextDue: null,
          nextCheck: null,
        };
      }

      return {
        ...car,
        lastActivityId: closestDueLog.activityLogs.acId,
        lastCheckedAt: closestDueLog.activityLogs.updatedAt,
        nextDue: closestDueLog.nextDue
          ? closestDueLog.nextDue.format('YYYY-MM-DD')
          : null,
        daysLeft: closestDueLog.daysLeft,
        nextCheck: closestDueLog.nextCheck,
        type: closestDueLog.type,
      };
    });
    return { carsWithDueStatus, carCount, carStatus: carStatus.length };
  }
}
