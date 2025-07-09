import { Injectable } from '@nestjs/common';
import { CreateWallboardBillDto } from './dto/create-wallboard-bill.dto';
import { UpdateWallboardBillDto } from './dto/update-wallboard-bill.dto';
import { WallBaordBillRepository } from './wallboardBill.repo';
import { Prisma } from '@prisma/client';
import { UserRepo } from 'src/user/user.repo';

@Injectable()
export class WallboardBillService {
  constructor(
    private wallbaordbillRepo: WallBaordBillRepository,
    private userRepo: UserRepo, // private carActivityLogRepo: CarActivityLogRepo, // private carActivityRepo: CarActivityRepo,
  ) {}
  create(createWallboardBillDto: CreateWallboardBillDto) {
    return 'This action adds a new wallboardBill';
  }

  async findAll() {
    const data = await this.wallbaordbillRepo.findMany({
      take: 20,
      skip: 0,
      orderBy: { itemCount: 'desc' },
    });
    const user = await this.userRepo.findAll();
    const userMap = new Map(
      user.map((u) => [u.userId, `${u.firstName} ${u.lastName}`]),
    );
    const enrichedData = data.map((d, index) => ({
      key: index + 1,
      ...d,
      fullName: userMap.get(d.userId) || null,
    }));

    return enrichedData;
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
