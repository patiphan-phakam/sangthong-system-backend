import { Module } from '@nestjs/common';
import { WallboardBillService } from './wallboardBill.service';
import { WallboardBillController } from './wallboardBill.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { WallBaordBillRepository } from './wallboardBill.repo';
import { UserRepo } from 'src/user/user.repo';

@Module({
  exports: [WallboardBillService],
  controllers: [WallboardBillController],
  providers: [
    WallboardBillService,
    PrismaService,
    WallBaordBillRepository,
    UserRepo,
  ],
})
export class WallboardBillModule {}
