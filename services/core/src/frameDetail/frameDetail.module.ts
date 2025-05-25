import { Module } from '@nestjs/common';
import { FrameDetailService } from './frameDetail.service';
import { FrameDetailController } from './frameDetail.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { FrameDetailRepo } from './frameDetail.repo';
import { AccessService } from 'src/access/access.service';
import { JwtService } from '@nestjs/jwt';
import { UserMapRole } from 'src/role/user-map-role.repo';
import { UserRepo } from 'src/user/user.repo';
import { BillRepo } from 'src/bill/Bill.repo';

@Module({
  controllers: [FrameDetailController],
  providers: [
    FrameDetailService,
    UserRepo,
    AccessService,
    FrameDetailRepo,
    BillRepo,
    PrismaService,
    JwtService,
    UserMapRole,
  ],
  exports: [FrameDetailService],
})
export class FrameDetailModule {}
