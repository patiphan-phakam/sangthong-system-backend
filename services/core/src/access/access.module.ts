import { Module } from '@nestjs/common';
import { AccessService } from './access.service';
import { UserService } from 'src/user/user.service';
import { UserRepo } from 'src/user/user.repo';
import { PrismaService } from 'src/prisma/prisma.service';
import { UserMapRole } from 'src/role/user-map-role.repo';

@Module({
  controllers: [],
  providers: [AccessService, UserService, UserMapRole, UserRepo, PrismaService],
})
export class AccessModule {}
