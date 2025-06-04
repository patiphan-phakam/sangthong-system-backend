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
import { DriverService } from './driver.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';
import { AuthGuard } from 'src/auth/auth.guard';

@Controller('driver')
@UseGuards(AuthGuard)
export class DriverController {
  constructor(private readonly driverService: DriverService) {}

  @Post()
  create(@Body() createRoleDto: Prisma.DriverCreateInput, @Req() req: any) {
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

  @Get(':driverId')
  findByDriverId(@Param('driverId') driverId: string) {
    return this.driverService.findByDriverId(driverId);
  }

  @Get('trid/:Trid')
  findByTrid(@Param('Trid') Trid: string) {
    return this.driverService.findByTrid(Trid);
  }

  @Patch('status/:trId')
  updateStataus(
    @Param('trId') trId: string,
    @Body('data') updateRoleDto: string,
  ) {
    return this.driverService.updateBytrId(trId, updateRoleDto);
  }
  @Patch(':driverId')
  update(
    @Param('driverId') driverId: string,
    @Body('data') updateRoleDto: Prisma.DriverUpdateInput,
  ) {
    return this.driverService.update(driverId, updateRoleDto);
  }

  @Delete(':driverId')
  remove(@Param('driverId') driverId: string) {
    return this.driverService.remove(driverId);
  }
}
