import { Injectable } from '@nestjs/common';
import { TransportLogRepo } from './TransportLog.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class TransportLogService {
  constructor(private TransportLogRepo: TransportLogRepo) {}
  create(
    createRoleDto: Prisma.TransportLogCreateManyInput,
    userId: string,
    username: string,
  ) {
    return this.TransportLogRepo.create({
      data: { ...createRoleDto, userId: userId, username: username },
    });
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.TransportLogRepo.findMany({
      where: { ...query },
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
    });
    const result = await this.TransportLogRepo.findMany({
      where: { ...query },
    });
    const total = result.length ?? 0;
    return {
      data,
      total,
    };
  }

  findByTransportLogId(transportLogId: string) {
    return this.TransportLogRepo.findFrist({ where: { transportLogId } });
  }

  findByTransportId(transportId: string) {
    return this.TransportLogRepo.findFrist({ where: { transportId } });
  }

  update(transportLogId: string, updateRoleDto: Prisma.TransportLogUpdateInput) {
    return this.TransportLogRepo.update({
      where: { transportLogId },
      data: updateRoleDto,
    });
  }

  remove(transportLogId: string) {
    return this.TransportLogRepo.delete({ where: { transportLogId } });
  }
}
