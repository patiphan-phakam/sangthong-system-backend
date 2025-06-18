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
  UploadedFiles,
  UseInterceptors,
  NotFoundException,
} from '@nestjs/common';
import { DriverCarImageService } from './driverCarImage.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';
import { AuthGuard } from 'src/auth/auth.guard';
import { FilesInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { v4 as uuidv4 } from 'uuid';
import { extname } from 'path';
import config from 'src/config';

const pathMountDirUpload = config().pathMountDirUpload;

@Controller('driver-car-image')
@UseGuards(AuthGuard)
export class DriverCarImageController {
  constructor(private readonly driverService: DriverCarImageService) {}

  @Post('/action/:driverId')
  @UseInterceptors(
    FilesInterceptor('file', 1, {
      storage: diskStorage({
        destination: `${pathMountDirUpload}/driver-car-images`,
        filename: (req, file, callback) => {
          const fileCode = `${uuidv4()}`;
          const fileType = extname(file.originalname);
          callback(null, `${fileCode}${fileType}`);
        },
      }),
    }),
  )
  async uploadImage(
    @Param('driverId') driverId: string,
    @UploadedFiles() file: Express.Multer.File,
    @Body() body: any,
  ) {
    if (file[0]) {
      console.log(body);
      const image = file[0].filename;
      return this.driverService.create({
        driver: { connect: { driverId: driverId } },
        image,
        carId: '',
        remark: body.remark,
      });
    } else {
      throw new NotFoundException('No files found');
    }
  }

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
  @Get('/driver/:driverId')
  findByDriverId(@Param('driverId') driverId: string) {
    return this.driverService.findByDriverId(driverId);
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
