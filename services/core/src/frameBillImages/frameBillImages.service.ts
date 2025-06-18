import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { FrameBillImagesRepo } from './frameBillImages.repo';
import { Prisma } from '@prisma/client';
import config from 'src/config';
import { promises as fsPromis } from 'fs';
const pathMountDirUpload = config().pathMountDirUpload;
@Injectable()
export class FrameBillImagesService {
  constructor(private FrameBillImagesRepo: FrameBillImagesRepo) {}
  create(createData: Prisma.FrameBillImagesCreateInput) {
    return this.FrameBillImagesRepo.create({ data: createData });
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.FrameBillImagesRepo.findMany({
      where: { ...query },
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
    });
    const result = await this.FrameBillImagesRepo.findMany({
      where: { ...query },
    });
    const total = result.length ?? 0;
    return {
      data,
      total,
    };
  }

  findByFrameId(frameId: string) {
    return this.FrameBillImagesRepo.findFrist({ where: { frameId } });
  }
  findByFrameIdBillId(frameId: string, billId: string) {
    return this.FrameBillImagesRepo.findMany({ where: { frameId, billId } });
  }

  findByFrameBillImagesId(fbiId: string) {
    return this.FrameBillImagesRepo.findFrist({ where: { fbiId } });
  }

  update(fbiId: string, updateRoleDto: Prisma.FrameBillImagesUpdateInput) {
    return this.FrameBillImagesRepo.update({
      where: { fbiId },
      data: updateRoleDto,
    });
  }

  async remove(fbiId: string) {
    const findImage = await this.FrameBillImagesRepo.findFrist({
      where: { fbiId },
    });
    if (!findImage) {
      throw new NotFoundException('Not found FrameBillImage');
    }
    const deleted = await this.deleteFileImage(findImage.image);

    const deleteImages = await this.FrameBillImagesRepo.delete({
      where: { fbiId },
    });
    return deleteImages;
  }
  async deleteFileImage(path: string) {
    const filepath = `${pathMountDirUpload}/frame-bill-images/${path}`;
    try {
      await fsPromis.unlink(filepath);
    } catch {
      throw new NotFoundException('Not found FrameBillImage');
    }
  }
}
