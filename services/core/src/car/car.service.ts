import { Injectable } from '@nestjs/common';
import { CarRepo } from './car.repo';
import { CarImageRepo } from 'src/carImage/carImage.repo';
import { CarActivityLogRepo } from 'src/carActivityLog/carActivityLog.repo';
import { Prisma } from '@prisma/client';
import config from 'src/config';
import { debug } from 'console';
import { promises as fsPromis } from 'fs';
import * as dayjs from 'dayjs';

const pathMountDirUpload = config().pathMountDirUpload;
@Injectable()
export class CarService {
  constructor(
    private carRepo: CarRepo,
    private readonly carImageRepo: CarImageRepo,
    private carActivityLogRepo: CarActivityLogRepo,
  ) {}
  create(createCarDto: Prisma.CarCreateInput) {
    return this.carRepo.create(createCarDto);
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.carRepo.findMany({
      where: query,
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
      include: {
        carActivityLog: {
          include: {
            user: true,
            carActivity: true,
          },
        },
        carImage: true,
      },
    });
    const result = await this.carRepo.findMany({
      where: { ...query },
    });
    const total = result.length ?? 0;
    return {
      data,
      total,
    };
  }

  async findCarOptionsSlect() {
    return await this.carRepo.findMany({
      select: {
        id: true,
        carId: true,
        carName: true,
        carRegistration: true,
        carBrand: true,
        carModel: true,
        carMileage: true,
        status: true,
        createAt: true,
        updateAt: true,
      },
    });
  }
  async findCarOptions() {
    return await this.carRepo.findMany({
      orderBy: { id: 'asc' },
    });
  }

  async findByCarId(carId: string) {
    return await this.carRepo.findOne({
      where: {
        carId: carId,
      },
      include: {
        carActivityLog: true,
        carImage: true,
      },
    });
  }

  async findCarActivityLogManageByCarId(carId: string, Id: number) {
    const res = await this.carRepo.findMany({
      where: {
        id: Id,
        carId: carId,
      },
      include: {
        carActivityLog: {
          include: { user: true, carActivity: true },
        },
      },
    });

    const resultCalculated = res.map((event: any) => {
      if (event.carActivityLog.length === 0) return event;

      const updatedActivityLog = event.carActivityLog.map((subevent: any) => {
        const { createdAt, wayOfCalculator, numbersOrDays } =
          subevent.carActivity;
        const startDate = dayjs(createdAt);
        let totalSum;
        if (wayOfCalculator === 'miles') {
          totalSum = event.carMileage - numbersOrDays;
        } else {
          let lastDate = startDate;
          for (let i = 0; i < 36; i++) {
            lastDate = lastDate.add(1, 'month');
          }
          totalSum = lastDate.endOf('month').format('YYYY-MM-DD');
        }
        return {
          ...subevent,
          carActivity: {
            ...subevent.carActivity,
            totalSum,
          },
        };
      });

      return { ...event, carActivityLog: updatedActivityLog };
    });
    return resultCalculated;
  }

  async findImagesByCarId(carId: string) {
    return await this.carImageRepo.findFrist({
      where: {
        carId: carId,
      },
    });
  }

  async findImagesAnyByCarId(carId: string, level: number) {
    return await this.carImageRepo.findFrist({
      where: {
        carId: carId,
        level: level,
      },
    });
  }

  async update(carId: string, update: Prisma.CarUpdateInput) {
    return await this.carRepo.update({
      where: {
        carId: carId,
      },
      data: update,
    });
  }

  async remove(carId: string) {
    const data = {
      where: { carId: carId },
    } as Prisma.CarDeleteArgs;

    const images = await this.carImageRepo.findMany({
      where: { carId: carId },
    });

    images.map((event: any) => {
      this.deleteFileImage(event.fileExtension);
    });

    return await this.carRepo.delete(data);
  }

  async uploadImage(carId: string, dataImage: any) {
    return await Promise.all(
      dataImage.map(async (element, index) => {
        const base = {
          carImageName: element.originalname,
          level: index + 1,
          fileExtension: element.filename,
        };
        return await this.carRepo.update({
          where: { carId: carId },
          data: {
            carImage: {
              create: base,
            },
          },
        });
      }),
    );
  }

  async deleteFileImage(path: string) {
    const filepath = `${pathMountDirUpload}/cars-image/${path}`;
    try {
      await fsPromis.unlink(filepath);
      debug(filepath);
    } catch {
      debug(`error`);
    }
  }
}
