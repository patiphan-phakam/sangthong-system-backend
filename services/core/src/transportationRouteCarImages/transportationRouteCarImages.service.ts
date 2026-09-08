import { Injectable } from '@nestjs/common';
import { TransportationRouteCarImagesRepo } from './transportationRouteCarImages.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class TransportationRouteCarImagesService {
  constructor(
    private transportationRouteCarImagesRepo: TransportationRouteCarImagesRepo,
  ) {}

  create(createRoleDto: Prisma.TransportationRouteCarImagesCreateManyInput) {
    return this.transportationRouteCarImagesRepo.create({
      data: createRoleDto,
    });
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.transportationRouteCarImagesRepo.findMany({
      where: { ...query },
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
    });
    const result = await this.transportationRouteCarImagesRepo.findMany({
      where: { ...query },
    });
    const total = result.length ?? 0;
    return {
      data,
      total,
    };
  }

  update(
    frciId: string,
    updateRoleDto: Prisma.TransportationRouteCarImagesUpdateInput,
  ) {
    return this.transportationRouteCarImagesRepo.updateMany({
      where: { frciId },
      data: updateRoleDto,
    });
  }

  remove(frciId: string) {
    return this.transportationRouteCarImagesRepo.delete({ where: { frciId } });
  }
}
