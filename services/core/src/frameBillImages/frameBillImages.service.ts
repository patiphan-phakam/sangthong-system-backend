import { Injectable, Logger } from '@nestjs/common';
import { FrameBillImagesRepo } from './frameBillImages.repo';
import { Prisma } from '@prisma/client';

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

  findByFrameBillImagesId(fbiId: string) {
    return this.FrameBillImagesRepo.findFrist({ where: { fbiId } });
  }

  update(fbiId: string, updateRoleDto: Prisma.FrameBillImagesUpdateInput) {
    return this.FrameBillImagesRepo.update({
      where: { fbiId },
      data: updateRoleDto,
    });
  }

  remove(fbiId: string) {
    return this.FrameBillImagesRepo.delete({ where: { fbiId } });
  }
}
