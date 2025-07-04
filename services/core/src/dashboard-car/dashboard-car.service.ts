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
      acc[activity.id] = {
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
      } | null = null;

      for (const log of logsForCar) {
        const activityConfig = activityMap[log.acId];
        if (!activityConfig) continue;
        let nextDue;
        if (activityConfig.unit === 'day') {
          nextDue = dayjs(log.updatedAt).add(
            activityConfig.duration,
            activityConfig.unit,
          );
        }

        const daysLeft = nextDue.diff(dayjs(), 'day');
        if (!closestDueLog || daysLeft < closestDueLog.daysLeft) {
          closestDueLog = { log, nextDue, daysLeft };
        }
      }

      if (!closestDueLog) {
        return {
          ...car,
          nextDue: null,
          checkStatus: 'no-due',
        };
      }

      let checkStatus = 'normal';
      if (closestDueLog.daysLeft < 0) checkStatus = 'overdue';
      else if (closestDueLog.daysLeft === 0) checkStatus = 'due';
      else if (closestDueLog.daysLeft <= 7) checkStatus = 'soon';

      return {
        ...car,
        lastActivityId: closestDueLog.log.acId,
        lastCheckedAt: closestDueLog.log.updatedAt,
        nextDue: closestDueLog.nextDue.format('YYYY-MM-DD'),
        daysLeft: closestDueLog.daysLeft,
        checkStatus,
      };
    });
    console.log(carsWithDueStatus);

    // const logsMap = caractivitylog.reduce((acc, log) => {
    //   if (!acc[log.carId]) {
    //     acc[log.carId] = [];
    //   }
    //   acc[log.carId].push(log);
    //   return acc;
    // }, {} as Record<string, typeof caractivitylog>);

    // const carsWithLogs = car.map((car) => ({
    //   ...car,
    //   activityLogs: logsMap[car.carId] || [],
    // }));

    // const carsWithStatus = carsWithLogs.map((car) => {
    //   const logsForCar = caractivitylog
    //     .filter((log) => String(log.carId) === String(car.carId))
    //     .sort(
    //       (a, b) =>
    //         new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
    //     );
    //   const lastLog = logsForCar[0];

    //   if (!lastLog) return { ...car, nextDue: null, checkStatus: 'no-data' };
    //   const activityConfig = activityMap[lastLog.acId];
    //   let status = 'normal';
    //   let daysLeft;
    //   let nextDue;
    //   if (!activityConfig)
    //     return { ...car, nextDue: null, checkStatus: 'unknown-activity' };
    //   console.log(activityConfig.unit);
    //   if (activityConfig.unit === 'year') {
    //     nextDue = dayjs(lastLog.updatedAt).add(
    //       activityConfig.duration,
    //       activityConfig.unit,
    //     );
    //     daysLeft = nextDue.diff(dayjs(), 'day');
    //     if (daysLeft < 0) status = 'overdue';
    //     else if (daysLeft <= 7) status = 'soon';
    //     else if (daysLeft === 0) status = 'due';
    //   } else {
    //     // nextDue = lastLog.
    //   }

    //   return {
    //     ...car,
    //     checkStatus: status,
    //     nextCheckDate: nextDue,
    //     daysLeft,
    //   };
    // });
    // console.log('carsWithStatus', carsWithStatus);

    // console.log(carStatus.length, 'รถที่พร้อมใช้งาน');
    // console.log(carCount, 'รถทั้งหมด');
    // console.log(carsWithLogs, 'ข้อมูลรถพร้อม log การตรวจสภาพ');

    return this.carRepo.findAll();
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
