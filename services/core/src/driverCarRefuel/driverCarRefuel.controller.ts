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
  UseInterceptors,
  Req,
  UploadedFiles,
} from '@nestjs/common';
import { DriverCarRefuelService } from './driverCarRefuel.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';
import { AuthGuard } from 'src/auth/auth.guard';
import { diskStorage } from 'multer';
import { v4 as uuidv4 } from 'uuid';
import { extname } from 'path';
import config from 'src/config';
import { FilesInterceptor } from '@nestjs/platform-express';
const pathMountDirUpload = config().pathMountDirUpload;
@Controller('driver-car-refuel')
@UseGuards(AuthGuard)
export class DriverCarRefuelController {
  constructor(private readonly driverService: DriverCarRefuelService) {}

  @Post()
  @UseInterceptors(
    FilesInterceptor('file', 1, {
      storage: diskStorage({
        destination: `${pathMountDirUpload}/driver-car-refuel`,
        filename: (req, file, callback) => {
          const fileCode = `${uuidv4()}`;
          const fileType = extname(file.originalname);
          callback(null, `${fileCode}${fileType}`);
        },
      }),
    }),
  )
  create(
    @Body() createRoleDto: Prisma.DriverCarRefuelCreateInput,
    @UploadedFiles() file: Express.Multer.File,
    @Req() req: any,
  ) {
    console.log(createRoleDto);
    return this.driverService.create({
      ...createRoleDto,
      lastMiles: +createRoleDto.lastMiles,
      price: +createRoleDto.price,
      image: file[0] ? file[0].filename : undefined,
    });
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
