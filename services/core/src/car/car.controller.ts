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
import { checkNumberHelper, getImageType } from 'src/utils/convert-helper';
import config from 'src/config';
import { FilesInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { Response } from 'express';
import * as fs from 'fs';
import * as path from 'path';
import { v4 as uuidv4 } from 'uuid';
import { CarImageService } from 'src/carImage/carImage.service';

const pathMountDirUpload = config().pathMountDirUpload;

@Controller('car')
export class CarController {
  constructor(
    private readonly carService: CarService,
    private readonly carImageService: CarImageService,
  ) {}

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

  @Get('/upload-image/:carId')
  async findCarImage(@Param('carId') carId) {
    return await this.carImageService.findByCarId(carId);
  }

  @Get('/get-image/:carId')
  async getImage(@Res() res: Response, @Param('carId') carId) {
    const carImage = await this.carImageService.findByCarImageId(carId);
    const imagePath = path.join(
      `${pathMountDirUpload}/cars-image`,
      `${carImage.fileExtension}`,
    );
    if (fs.existsSync(imagePath)) {
      const fileStream = fs.createReadStream(imagePath);
      const ext = path.extname(carImage.fileExtension).toLowerCase();
      const contentType = getImageType(ext);
      res.setHeader('Content-Type', contentType);
      fileStream.pipe(res);
    } else {
      res.status(404).send('Image not found');
    }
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

  @Post('/upload-image/:carId')
  @UseInterceptors(
    FilesInterceptor('files', 6, {
      storage: diskStorage({
        destination: `${pathMountDirUpload}/cars-image`,
        filename: (req, file, callback) => {
          const fileCode = `${uuidv4()}`;
          const fileType = path.extname(file.originalname);
          callback(null, `${fileCode}${fileType}`);
        },
      }),
    }),
  )
  async uploadImage(
    @Param('carId') carId: string,
    @UploadedFiles() files: Express.Multer.File[],
  ) {
    return this.carService.uploadImage(carId, files);
  }
}
