import { Injectable, Logger } from '@nestjs/common';
import { FrameDetailRepo } from './frameDetail.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class FrameDetailService {
  constructor(private FrameDetailRepo: FrameDetailRepo) {}
  create(createData: Prisma.FrameDetailCreateInput) {
    return this.FrameDetailRepo.create({ data: createData });
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.FrameDetailRepo.findMany({
      where: { ...query },
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
    });
    const result = await this.FrameDetailRepo.findMany({
      where: { ...query },
    });
    const total = result.length ?? 0;
    return {
      data,
      total,
    };
  }

  findByFrameId(frameId: string) {
    return this.FrameDetailRepo.findFrist({ where: { frameId } });
  }

  findByFrameDetailId(fdId: string) {
    return this.FrameDetailRepo.findFrist({ where: { fdId } });
  }

  update(fdId: string, updateRoleDto: Prisma.FrameDetailUpdateInput) {
    return this.FrameDetailRepo.update({
      where: { fdId },
      data: updateRoleDto,
    });
  }

  remove(fdId: string) {
    return this.FrameDetailRepo.delete({ where: { fdId } });
  }
}
