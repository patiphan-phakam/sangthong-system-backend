import { Injectable, Logger } from '@nestjs/common';
import { FrameRepo } from './frame.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class FrameService {
  constructor(private FrameRepo: FrameRepo) {}
  create(createData: Prisma.FrameCreateInput) {
    return this.FrameRepo.create({ data: createData });
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.FrameRepo.findMany({
      where: { ...query },
      include: { frameDetail: true },
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
    });
    const result = await this.FrameRepo.findMany({
      where: { ...query },
    });
    const total = result.length ?? 0;
    return {
      data,
      total,
    };
  }

  findByFrameId(frameId: string) {
    return this.FrameRepo.findFrist({ where: { frameId } });
  }

  update(frameId: string, updateRoleDto: Prisma.FrameUpdateInput) {
    return this.FrameRepo.update({
      where: { frameId },
      data: updateRoleDto,
    });
  }

  remove(frameId: string) {
    return this.FrameRepo.delete({ where: { frameId } });
  }
}
