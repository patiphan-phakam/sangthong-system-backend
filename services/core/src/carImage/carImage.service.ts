import { Injectable } from '@nestjs/common';
import { CarImageRepo } from './carImage.repo';
import { Prisma } from '@prisma/client';
import { debug } from 'console';
import { promises as fsPromis } from 'fs';
import config from 'src/config';
const pathMountDirUpload = config().pathMountDirUpload;
@Injectable()
export class CarImageService {
  constructor(private carImageRepo: CarImageRepo) {}
  create(createRoleDto: Prisma.CarImageCreateInput) {
    return this.carImageRepo.create({ data: createRoleDto });
  }

  findAll() {
    return this.carImageRepo.findAll();
  }

  findByCarImageId(carImageId: string) {
    return this.carImageRepo.findFrist({ where: { carImageId } });
  }

  findByCarId(carId: string) {
    return this.carImageRepo.findFrist({ where: { carId } });
  }

  update(carImageId: string, updateRoleDto: Prisma.CarImageUpdateInput) {
    return this.carImageRepo.update({
      where: { carImageId },
      data: updateRoleDto,
    });
  }

  async remove(carImageId: string) {
    const images = await this.carImageRepo.findFrist({
      where: { carImageId: carImageId },
    });
    if (images) {
     const responsedelfile = await this.deleteFileImage(images.fileExtension);
     debug(responsedelfile)
    }
    return await this.carImageRepo.delete({ where: { carImageId } });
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
