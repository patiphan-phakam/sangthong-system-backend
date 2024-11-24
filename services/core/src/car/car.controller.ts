import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
  UploadedFiles,
  UseInterceptors,
  Logger,
  Res,
} from '@nestjs/common';
import { CarService } from './car.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';
import config from 'src/config';
import { FilesInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { extname, join } from 'path';
import * as fs from 'fs';
import { v4 as uuidv4 } from 'uuid';
import { Response } from 'express';

const pathMountDirUpload = config().pathMountDirUpload;

@Controller('car')
export class CarController {
  constructor(private readonly carService: CarService) {}

  @Post()
  create(@Body() createCarDto: Prisma.CarCreateInput) {
    return this.carService.create(createCarDto);
  }
  @Get('options-select-car')
  findCarOptionsSlect() {
    return this.carService.findCarOptionsSlect();
  }

  @Get()
  findAll(
    @Query('params') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return this.carService.findAll(
      query,
      checkNumberHelper(skip, 0),
      checkNumberHelper(take, 0),
    );
  }

  @Get(`find-car-activity/:carId/:Id`)
  findCarActivityLogManageByCarId(
    @Param('carId') carId: string,
    @Param('Id') Id: string,
  ) {
    return this.carService.findCarActivityLogManageByCarId(carId, +Id);
  }
  @Get('options')
  findCarOptions() {
    return this.carService.findCarOptions();
  }

  @Get(':carId')
  findByCarId(@Param('carId') carId: string) {
    return this.carService.findByCarId(carId);
  }

  @Patch(':carId')
  update(@Param('carId') carId: string, @Body() update: Prisma.CarUpdateInput) {
    return this.carService.update(carId, update);
  }

  @Delete(':carId')
  remove(@Param('carId') carId: string) {
    return this.carService.remove(carId);
  }

  @Get('/upload-image/:carId')
  async findCarImage(@Param('carId') carId, @Res() res: Response) {
    // console.log(carId);

    const carImage = await this.carService.findImagesByCarId(carId);
    let imagePath;
    if (!carImage) {
      imagePath = join(`${pathMountDirUpload}/default`, `user-avatar.png`);
    } else {
      imagePath = join(
        `${pathMountDirUpload}/cars-image`,
        `${carImage.fileExtension}`,
      );
    }
    if (!fs.existsSync(imagePath)) {
      imagePath = join(`${pathMountDirUpload}/default`, `user-avatar.png`);
    }
    res.sendFile(`${imagePath}`, { root: './' });
  }

  @Get('/upload-image-any/:carId/:level')
  async findCarImageAny(
    @Param('carId') carId,
    @Res() res: Response,
    @Param('level') level,
  ) {
    const carImage = await this.carService.findImagesAnyByCarId(carId, +level);
    let imagePath;
    if (!carImage) {
      imagePath = join(`${pathMountDirUpload}/default`, `user-avatar.png`);
    } else {
      imagePath = join(
        `${pathMountDirUpload}/cars-image`,
        `${carImage.fileExtension}`,
      );
    }
    if (!fs.existsSync(imagePath)) {
      imagePath = join(`${pathMountDirUpload}/default`, `user-avatar.png`);
    }
    res.sendFile(`${imagePath}`, { root: './' });
  }

  @Post('/upload-image/:carId')
  @UseInterceptors(
    FilesInterceptor('files', 6, {
      storage: diskStorage({
        destination: `${pathMountDirUpload}/cars-image`,
        filename: (req, file, callback) => {
          const fileCode = `${uuidv4()}`;
          const fileType = extname(file.originalname);
          callback(null, `${fileCode}${fileType}`);
        },
      }),
    }),
  )
  async uploadImage(
    @Param('carId') carId: string,
    @UploadedFiles() files: Express.Multer.File[],
  ) {
    // const { image } = await this.userService.findByUserId(userId);
    // const imagePath = join(`${pathMountDirUpload}/cars-image`, `${image}`);
    // if (image !== null) {
    //   fs.unlink(imagePath, (err) => {
    //     return err;
    //   });
    //   await this.userService.update(userId, { image: null });
    // }
    // Logger.debug(files);
    return this.carService.uploadImage(carId, files);
  }
}
