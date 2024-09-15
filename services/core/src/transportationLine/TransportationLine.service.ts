import { Injectable } from '@nestjs/common';
import { TransportationLineRepo } from './TransportationLine.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class TransportationLineService {
  constructor(private transportationLineRepo: TransportationLineRepo) {}
  create(createRoleDto: Prisma.TransportationLineCreateInput) {
    return this.transportationLineRepo.create({ data: createRoleDto });
  }
  findOptions() {
    return this.transportationLineRepo.findMany({
      select: { tptlId: true, name: true },
      orderBy: { level: 'asc' },
    });
  }
  async findAll(query: object, skip: number, take: number) {
    const data = await this.transportationLineRepo.findMany({
      where: { ...query },
      take: take,
      skip: skip,
      orderBy: { level: 'asc' },
    });
    const result = await this.transportationLineRepo.count({
      where: { ...query },
    });
    const total = result ?? 0;
    return {
      data,
      total,
    };
  }

  findByTransportationLineId(tptlId: string) {
    return this.transportationLineRepo.findFrist({ where: { tptlId } });
  }

  findByCarId(tptlId: string) {
    return this.transportationLineRepo.findFrist({ where: { tptlId } });
  }

  update(tptlId: string, updateRoleDto: Prisma.TransportationLineUpdateInput) {
    return this.transportationLineRepo.update({
      where: { tptlId },
      data: updateRoleDto,
    });
  }

  remove(tptlId: string) {
    return this.transportationLineRepo.delete({ where: { tptlId } });
  }
}
