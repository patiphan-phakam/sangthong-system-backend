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
import { DriverLogService } from './driverLog.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';
import { AuthGuard } from 'src/auth/auth.guard';

@Controller('driver-log')
@UseGuards(AuthGuard)
export class DriverLogController {
  constructor(private readonly driverService: DriverLogService) {}

  @Post()
  create(@Body() createRoleDto: Prisma.DriverLogCreateInput, @Req() req: any) {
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

  @Get(':driverLogId')
  findByDriverLogId(@Param('driverLogId') driverLogId: string) {
    return this.driverService.findByDriverLogId(driverLogId);
  }

  @Patch(':driverLogId')
  update(
    @Param('driverLogId') driverLogId: string,
    @Body() updateRoleDto: Prisma.DriverLogUpdateInput,
  ) {
    return this.driverService.update(driverLogId, updateRoleDto);
  }

  @Delete(':driverLogId')
  remove(@Param('driverLogId') driverLogId: string) {
    return this.driverService.remove(driverLogId);
  }
}
