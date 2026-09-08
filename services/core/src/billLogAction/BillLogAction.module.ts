import { Module } from '@nestjs/common';
import { BillLogActionService } from './BillLogAction.service';
import { BillLogActionController } from './BillLogAction.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { BillLogActionRepo } from './BillLogAction.repo';
import { JwtService } from '@nestjs/jwt';
import { UserRepo } from 'src/user/user.repo';

@Module({
  controllers: [BillLogActionController],
  providers: [
    BillLogActionService,
    JwtService,
    BillLogActionRepo,
    PrismaService,
    UserRepo,
  ],
  exports: [BillLogActionService],
})
export class BillLogActionModule {}
