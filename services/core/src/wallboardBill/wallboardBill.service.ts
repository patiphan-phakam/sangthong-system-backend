import { Injectable } from '@nestjs/common';
import { CreateWallboardBillDto } from './dto/create-wallboard-bill.dto';
import { UpdateWallboardBillDto } from './dto/update-wallboard-bill.dto';
import { WallBaordBillRepository } from './wallboardBill.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class WallboardBillService {
  constructor(
    private wallbaordbillRepo: WallBaordBillRepository,
  ) // private carActivityLogRepo: CarActivityLogRepo,
  // private carActivityRepo: CarActivityRepo,
  {}
  create(createWallboardBillDto: CreateWallboardBillDto) {
    return 'This action adds a new wallboardBill';
  }

  findAll() {
    return this.wallbaordbillRepo.findAll();
  }

  findOne(wlbId: string) {
    const condition = {
      where: { wlbId: wlbId },
    } as Prisma.WallboardBillFindFirstArgs;
    return this.wallbaordbillRepo.findFrist(condition);
  }

  update(id: number, updateWallboardBillDto: UpdateWallboardBillDto) {
    return `This action updates a #${id} wallboardBill`;
  }

  remove(id: number) {
    return `This action removes a #${id} wallboardBill`;
  }
}
