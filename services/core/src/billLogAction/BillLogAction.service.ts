import { Injectable } from '@nestjs/common';
import { BillLogActionRepo } from './BillLogAction.repo';
import { Prisma } from '@prisma/client';
import { UserRepo } from 'src/user/user.repo';
import { getUserProfile } from 'src/utils/map-model/user-model';

@Injectable()
export class BillLogActionService {
  constructor(
    private billLogRepoRepo: BillLogActionRepo,
    private userRepo: UserRepo,
  ) {}
  create(createRoleDto: Prisma.BillLogActionCreateManyInput, userId: string) {
    return this.billLogRepoRepo.create({
      data: { ...createRoleDto, userId: userId },
    });
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.billLogRepoRepo.findMany({
      where: { ...query },
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
    });
    const result = await this.billLogRepoRepo.findMany({
      where: { ...query },
    });
    const userIds = data.map((x) => x.userId);
    const getUser = await this.userRepo.findMany({
      where: {
        userId: {
          in: userIds,
        },
      },
    });
    const total = result.length ?? 0;
    return {
      data: data.map((x) => ({
        ...x,
        user:
          getUserProfile(getUser.find((y) => y.userId === x.userId)) || null,
      })),
      total,
    };
  }

  findByBillLogActionId(blaId: string) {
    return this.billLogRepoRepo.findFrist({ where: { blaId } });
  }

  findByBillId(billId: string) {
    return this.billLogRepoRepo.findFrist({ where: { billId } });
  }

  update(blaId: string, updateRoleDto: Prisma.BillLogActionUpdateInput) {
    return this.billLogRepoRepo.update({
      where: { blaId },
      data: updateRoleDto,
    });
  }

  remove(blaId: string) {
    return this.billLogRepoRepo.delete({ where: { blaId } });
  }
}
