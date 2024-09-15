import { Injectable, Logger } from '@nestjs/common';
import { FrameCarImagesRepo } from './frameCarImages.repo';
import { Prisma } from '@prisma/client';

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
    return this.FrameCarImagesRepo.findFrist({ where: { frameId } });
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

  remove(fciId: string) {
    return this.FrameCarImagesRepo.delete({ where: { fciId } });
  }
}
