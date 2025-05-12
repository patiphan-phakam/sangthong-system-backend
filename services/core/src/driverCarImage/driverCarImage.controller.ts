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
import { DriverCarImageService } from './driverCarImage.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';
import { AuthGuard } from 'src/auth/auth.guard';

@Controller('driver-car-image')
@UseGuards(AuthGuard)
export class DriverCarImageController {
  constructor(private readonly driverService: DriverCarImageService) {}

  @Post()
  create(
    @Body() createRoleDto: Prisma.DriverCarImageCreateInput,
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

  @Get(':driverCarImageId')
  findByDriverCarImageId(@Param('driverCarImageId') driverCarImageId: string) {
    return this.driverService.findByDriverCarImageId(driverCarImageId);
  }

  @Patch(':driverCarImageId')
  update(
    @Param('driverCarImageId') driverCarImageId: string,
    @Body() updateRoleDto: Prisma.DriverCarImageUpdateInput,
  ) {
    return this.driverService.update(driverCarImageId, updateRoleDto);
  }

  @Delete(':driverCarImageId')
  remove(@Param('driverCarImageId') driverCarImageId: string) {
    return this.driverService.remove(driverCarImageId);
  }
}
