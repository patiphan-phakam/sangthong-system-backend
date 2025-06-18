import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
  Logger,
  UploadedFiles,
  UseInterceptors,
  NotFoundException,
} from '@nestjs/common';
import { FrameBillImagesService } from './frameBillImages.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';
import { FilesInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { extname } from 'path';
import { v4 as uuidv4 } from 'uuid';
import config from 'src/config';
const pathMountDirUpload = config().pathMountDirUpload;
@Controller('frame-bill-images')
export class FrameBillImagesController {
  constructor(private readonly frameService: FrameBillImagesService) {}

  @Post()
  create(@Body() createRoleDto: Prisma.FrameBillImagesCreateInput) {
    return this.frameService.create(createRoleDto);
  }

  @Get()
  findAll(
    @Query('query') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return this.frameService.findAll(
      query,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
    );
  }

  @Get('/:frameId/:billId')
  findByFrameIdBillId(
    @Param('frameId') frameId: string,
    @Param('billId') billId: string,
  ) {
    return this.frameService.findByFrameIdBillId(frameId, billId);
  }

  @Get('/frame/:frameId')
  findByFrameId(@Param('frameId') frameId: string) {
    return this.frameService.findByFrameId(frameId);
  }

  @Get(':fbiId')
  findByFrameBillImagesId(@Param('fbiId') fbiId: string) {
    return this.frameService.findByFrameBillImagesId(fbiId);
  }

  @Patch(':fbiId')
  update(
    @Param('fbiId') fbiId: string,
    @Body() updateRoleDto: Prisma.FrameBillImagesUpdateInput,
  ) {
    return this.frameService.update(fbiId, updateRoleDto);
  }

  @Delete(':fbiId')
  remove(@Param('fbiId') fbiId: string) {
    return this.frameService.remove(fbiId);
  }
  @Post('/upload/:frameId/:billId')
  @UseInterceptors(
    FilesInterceptor('file', 1, {
      storage: diskStorage({
        destination: `${pathMountDirUpload}/frame-bill-images`,
        filename: (req, file, callback) => {
          const fileCode = `${uuidv4()}`;
          const fileType = extname(file.originalname);
          callback(null, `${fileCode}${fileType}`);
        },
      }),
    }),
  )
  async uploadImage(
    @Param('frameId') frameId: string,
    @Param('billId') billId: string,
    @UploadedFiles() file: Express.Multer.File,
    @Body() body: any,
  ) {
    if (file[0]) {
      const image = file[0].filename;
      return this.frameService.create({
        frame: { connect: { frameId } },
        billId,
        image,
        fdId: body.fdId ?? '',
      });
    } else {
      throw new NotFoundException('No files found');
    }
  }
}
