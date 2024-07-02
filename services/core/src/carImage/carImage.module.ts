import { Module } from '@nestjs/common';
import { CarImageService } from './carImage.service';
import { CarImageController } from './carImage.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { CarImageRepo } from './carImage.repo';

@Module({
  controllers: [CarImageController],
  providers: [CarImageService, CarImageRepo, PrismaService],
  exports: [CarImageService],
})
export class CarImageModule {}
