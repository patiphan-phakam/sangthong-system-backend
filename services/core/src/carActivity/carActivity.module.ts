import { Module } from '@nestjs/common';
import { CarActivityService } from './carActivity.service';
import { CarActivityController } from './carActivity.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { CarActivityRepo } from './carActivity.repo';

@Module({
  controllers: [CarActivityController],
  providers: [CarActivityService, CarActivityRepo, PrismaService],
  exports: [CarActivityService],
})
export class CarActivityModule {}
