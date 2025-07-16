import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
  UseGuards,
  Req,
} from '@nestjs/common';
import { DriverCarRefuelService } from './driverCarRefuel.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';
import { AuthGuard } from 'src/auth/auth.guard';

@Controller('driver-car-refuel')
@UseGuards(AuthGuard)
export class DriverCarRefuelController {
  constructor(private readonly driverService: DriverCarRefuelService) {}

  @Post()
  create(
    @Body() createRoleDto: Prisma.DriverCarRefuelCreateInput,
    @Req() req: any,
  ) {
    return this.driverService.create(createRoleDto);
  }

  @Get()
  findAll(
    @Query('query') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return this.driverService.findAll(
      query,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
    );
  }

  @Get(':driverCarRefuelId')
  findByDriverCarRefuelId(
    @Param('driverCarRefuelId') driverCarRefuelId: string,
  ) {
    return this.driverService.findByDriverCarRefuelId(+driverCarRefuelId);
  }
  @Get('driver/:driverId')
  findByDriverId(@Param('driverId') driverId: string) {
    return this.driverService.findByDriverId(driverId);
  }
  @Patch(':driverCarRefuelId')
  update(
    @Param('driverCarRefuelId') driverCarRefuelId: string,
    @Body() updateRoleDto: Prisma.DriverCarRefuelUpdateInput,
  ) {
    return this.driverService.update(+driverCarRefuelId, updateRoleDto);
  }

  @Delete(':driverCarRefuelId')
  remove(@Param('driverCarRefuelId') driverCarRefuelId: string) {
    return this.driverService.remove(+driverCarRefuelId);
  }
}
