import { Injectable } from '@nestjs/common';
import { TransportationRouteDetailRepo } from './transportationRouteDetail.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class TransportationRouteDetailService {
  constructor(
    private transportationRouteDetailRepo: TransportationRouteDetailRepo,
  ) {}

  create(createRoleDto: Prisma.TransportationRouteDetailCreateManyInput) {
    return this.transportationRouteDetailRepo.create({
      data: createRoleDto,
    });
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.transportationRouteDetailRepo.findMany({
      where: { ...query },
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
    });
    const result = await this.transportationRouteDetailRepo.findMany({
      where: { ...query },
    });
    const total = result.length ?? 0;
    return {
      data,
      total,
    };
  }

  update(
    trdId: string,
    updateRoleDto: Prisma.TransportationRouteDetailUpdateInput,
  ) {
    return this.transportationRouteDetailRepo.updateMany({
      where: { trdId },
      data: updateRoleDto,
    });
  }

  remove(trdId: string) {
    return this.transportationRouteDetailRepo.delete({ where: { trdId } });
  }
}
