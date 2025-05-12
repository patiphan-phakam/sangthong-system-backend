import { Module } from '@nestjs/common';
import { DriverCarImageService } from './driverCarImage.service';
import { DriverCarImageController } from './driverCarImage.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { DriverCarImageRepo } from './driverCarImage.repo';
import { JwtService } from '@nestjs/jwt';

@Module({
  controllers: [DriverCarImageController],
  providers: [
    DriverCarImageService,
    JwtService,
    DriverCarImageRepo,
    PrismaService,
  ],
  exports: [DriverCarImageService],
})
export class DriverCarImageModule {}
