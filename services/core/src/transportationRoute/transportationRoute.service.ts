import { Injectable } from '@nestjs/common';
import { TransportationRouteRepo } from './transportationRoute.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class TransportationRouteService {
  constructor(private transportationRouteRepo: TransportationRouteRepo) {}

  create(createRoleDto: Prisma.TransportationRouteCreateManyInput) {
    return this.transportationRouteRepo.create({
      data: createRoleDto,
    });
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.transportationRouteRepo.findMany({
      where: { ...query },
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
    });
    const result = await this.transportationRouteRepo.findMany({
      where: { ...query },
    });
    const total = result.length ?? 0;
    return {
      data,
      total,
    };
  }

  update(trId: string, updateRoleDto: Prisma.TransportationRouteUpdateInput) {
    return this.transportationRouteRepo.updateMany({
      where: { trId },
      data: updateRoleDto,
    });
  }

  remove(trId: string) {
    return this.transportationRouteRepo.delete({ where: { trId } });
  }
}
