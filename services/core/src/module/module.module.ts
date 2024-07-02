import { Module } from '@nestjs/common';
import { ModuleService } from './module.service';
import { ModuleController } from './module.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { ModuleRepo } from './module.repo';

@Module({
  controllers: [ModuleController],
  providers: [ModuleService, ModuleRepo, PrismaService],
  exports: [ModuleService],
})
export class ModuleModule {}
