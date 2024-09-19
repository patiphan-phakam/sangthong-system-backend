import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { FrameCarImagesRepo } from './frameCarImages.repo';
import { Prisma } from '@prisma/client';
import { promises as fsPromis } from 'fs';
import config from 'src/config';
const pathMountDirUpload = config().pathMountDirUpload;
@Injectable()
export class FrameCarImagesService {
  constructor(private FrameCarImagesRepo: FrameCarImagesRepo) {}
  create(createData: Prisma.FrameCarImagesCreateInput) {
    return this.FrameCarImagesRepo.create({ data: createData });
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.FrameCarImagesRepo.findMany({
      where: { ...query },
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
    });
    const result = await this.FrameCarImagesRepo.findMany({
      where: { ...query },
    });
    const total = result.length ?? 0;
    return {
      data,
      total,
    };
  }

  findByFrameId(frameId: string) {
    return this.FrameCarImagesRepo.findMany({ where: { frameId } });
  }

  findByFrameCarImagesId(fciId: string) {
    return this.FrameCarImagesRepo.findFrist({ where: { fciId } });
  }

  update(fciId: string, updateRoleDto: Prisma.FrameCarImagesUpdateInput) {
    return this.FrameCarImagesRepo.update({
      where: { fciId },
      data: updateRoleDto,
    });
  }

  async remove(fciId: string) {
    const findImage = await this.FrameCarImagesRepo.findFrist({
      where: { fciId },
    });
    if (!findImage) {
      throw new NotFoundException('Not found FrameBillImage');
    }
    const deleted = await this.deleteFileImage(findImage.image);

    const deleteImages = await this.FrameCarImagesRepo.delete({
      where: { fciId },
    });
    return deleteImages;
  }
  async deleteFileImage(path: string) {
    const filepath = `${pathMountDirUpload}/frame-car-images/${path}`;
    try {
      await fsPromis.unlink(filepath);
    } catch {
      throw new NotFoundException('Not found FrameBillImage');
    }
  }
}
