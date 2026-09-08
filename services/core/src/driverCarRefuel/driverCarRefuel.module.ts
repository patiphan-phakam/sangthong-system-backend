import { Module } from '@nestjs/common';
import { DriverCarRefuelService } from './driverCarRefuel.service';
import { DriverCarRefuelController } from './driverCarRefuel.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { DriverCarRefuelRepo } from './driverCarRefuel.repo';
import { JwtService } from '@nestjs/jwt';

@Module({
  controllers: [DriverCarRefuelController],
  providers: [
    DriverCarRefuelService,
    JwtService,
    DriverCarRefuelRepo,
    PrismaService,
  ],
  exports: [DriverCarRefuelService],
})
export class DriverCarRefuelModule {}
