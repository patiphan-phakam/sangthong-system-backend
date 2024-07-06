import { Module } from '@nestjs/common';
import { RoleService } from './role.service';
import { RoleController } from './role.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { RoleRepo } from './role.repo';

@Module({
  controllers: [RoleController],
  providers: [RoleService, RoleRepo, PrismaService],
  exports: [RoleService],
})
export class RoleModule {}
