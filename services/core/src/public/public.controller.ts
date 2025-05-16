import { Controller, Get, Param, Res } from '@nestjs/common';
import config from '../config';
import { Response } from 'express';
import * as fs from 'fs';
import * as path from 'path';
import { UserRepo } from 'src/user/user.repo';
import { getImageType } from 'src/utils/convert-helper';

const pathMountDirUploadBill = config().pathMountDirUploadBill;
const pathMountDirUpload = config().pathMountDirUpload;

@Controller('public')
export class PublicController {
  constructor(private userRepo: UserRepo) {}

  @Get('bill/check/:imageId')
  billCheck(@Res() res: Response, @Param('imageId') imageId: string): void {
    const imagePath = path.join(`${pathMountDirUploadBill}/check`, imageId);
    if (fs.existsSync(imagePath)) {
      const fileStream = fs.createReadStream(imagePath);
      const ext = path.extname(imageId).toLowerCase();
      const contentType = getImageType(ext);
      res.setHeader('Content-Type', contentType);
      fileStream.pipe(res);
    } else {
      res.status(404).send('Image not found');
    }
  }

  @Get('bill/pack/:imageId')
  billPack(@Res() res: Response, @Param('imageId') imageId: string): void {
    const imagePath = path.join(`${pathMountDirUploadBill}/pack`, imageId);
    if (fs.existsSync(imagePath)) {
      const fileStream = fs.createReadStream(imagePath);
      const ext = path.extname(imageId).toLowerCase();
      const contentType = getImageType(ext);
      res.setHeader('Content-Type', contentType);
      fileStream.pipe(res);
    } else {
      res.status(404).send('Image not found');
    }
  }

  @Get('user/:userId')
  async uploadImage(@Res() res: Response, @Param('userId') userId: string) {
    const { image } = await this.userRepo.findFirst({ where: { userId } });
    if (!image) {
      return res.status(404).send('Image not found');
    }
    const imagePath = path.join(`${pathMountDirUpload}/users-image`, image);
    if (fs.existsSync(imagePath)) {
      const fileStream = fs.createReadStream(imagePath);
      const ext = path.extname(image).toLowerCase();
      const contentType = getImageType(ext);
      res.setHeader('Content-Type', contentType);
      fileStream.pipe(res);
    } else {
      return res.status(404).send('Image not found');
    }
  }
  @Get('frame/car/:imageId')
  frameCar(@Res() res: Response, @Param('imageId') imageId: string): void {
    const imagePath = path.join(
      `${pathMountDirUpload}/frame-car-images`,
      imageId,
    );
    if (fs.existsSync(imagePath)) {
      const fileStream = fs.createReadStream(imagePath);
      const ext = path.extname(imageId).toLowerCase();
      const contentType = getImageType(ext);
      res.setHeader('Content-Type', contentType);
      fileStream.pipe(res);
    } else {
      res.status(404).send('Image not found');
    }
  }
  @Get('frame/bill/:imageId')
  frameBill(@Res() res: Response, @Param('imageId') imageId: string): void {
    const imagePath = path.join(
      `${pathMountDirUpload}/frame-bill-images`,
      imageId,
    );
    if (fs.existsSync(imagePath)) {
      const fileStream = fs.createReadStream(imagePath);
      const ext = path.extname(imageId).toLowerCase();
      const contentType = getImageType(ext);
      res.setHeader('Content-Type', contentType);
      fileStream.pipe(res);
    } else {
      res.status(404).send('Image not found');
    }
  }
  @Get('driver-detaill/bill/:imageId')
  driverDetailBillImage(
    @Res() res: Response,
    @Param('imageId') imageId: string,
  ): void {
    const imagePath = path.join(
      `${pathMountDirUpload}/driver-detaill-bill`,
      imageId,
    );
    if (fs.existsSync(imagePath)) {
      const fileStream = fs.createReadStream(imagePath);
      const ext = path.extname(imageId).toLowerCase();
      const contentType = getImageType(ext);
      res.setHeader('Content-Type', contentType);
      fileStream.pipe(res);
    } else {
      res.status(404).send('Image not found');
    }
  }
  @Get('driver-detaill/payment/:imageId')
  driverDetailPaymentImage(
    @Res() res: Response,
    @Param('imageId') imageId: string,
  ): void {
    const imagePath = path.join(
      `${pathMountDirUpload}/driver-detaill-payment`,
      imageId,
    );
    if (fs.existsSync(imagePath)) {
      const fileStream = fs.createReadStream(imagePath);
      const ext = path.extname(imageId).toLowerCase();
      const contentType = getImageType(ext);
      res.setHeader('Content-Type', contentType);
      fileStream.pipe(res);
    } else {
      res.status(404).send('Image not found');
    }
  }
  @Get('driver-detaill/return/:imageId')
  driverDetailReturnImage(
    @Res() res: Response,
    @Param('imageId') imageId: string,
  ): void {
    const imagePath = path.join(
      `${pathMountDirUpload}/driver-detaill-return`,
      imageId,
    );
    if (fs.existsSync(imagePath)) {
      const fileStream = fs.createReadStream(imagePath);
      const ext = path.extname(imageId).toLowerCase();
      const contentType = getImageType(ext);
      res.setHeader('Content-Type', contentType);
      fileStream.pipe(res);
    } else {
      res.status(404).send('Image not found');
    }
  }
}
