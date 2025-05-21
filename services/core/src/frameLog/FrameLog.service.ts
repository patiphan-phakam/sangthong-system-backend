import { Injectable } from '@nestjs/common';
import { FrameLogRepo } from './FrameLog.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class FrameLogService {
  constructor(private FrameLogRepo: FrameLogRepo) {}
  create(
    createRoleDto: Prisma.FrameLogCreateManyInput,
    userId: string,
    username: string,
  ) {
    return this.FrameLogRepo.create({
      data: { ...createRoleDto, userId: userId, username: username },
    });
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.FrameLogRepo.findMany({
      where: { ...query },
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
    });
    const result = await this.FrameLogRepo.findMany({
      where: { ...query },
    });
    const total = result.length ?? 0;
    return {
      data,
      total,
    };
  }

  findByFrameLogId(frameLogId: string) {
    return this.FrameLogRepo.findFrist({ where: { frameLogId } });
  }

  findByFrameId(frameId: string) {
    return this.FrameLogRepo.findFrist({ where: { frameId } });
  }

  update(frameLogId: string, updateRoleDto: Prisma.FrameLogUpdateInput) {
    return this.FrameLogRepo.update({
      where: { frameLogId },
      data: updateRoleDto,
    });
  }

  remove(frameLogId: string) {
    return this.FrameLogRepo.delete({ where: { frameLogId } });
  }
}
