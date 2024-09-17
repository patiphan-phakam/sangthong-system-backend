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
  UseGuards,
  UseInterceptors,
  Req,
  UploadedFiles,
  NotFoundException,
} from '@nestjs/common';
import { FrameCarImagesService } from './frameCarImages.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';
import { FilesInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { extname } from 'path';
import config from 'src/config';
import { v4 as uuidv4 } from 'uuid';
const pathMountDirUpload = config().pathMountDirUpload;
@Controller('frame-car-images')
export class FrameCarImagesController {
  constructor(private readonly frameCarImagesService: FrameCarImagesService) {}

  @Post()
  create(@Body() createRoleDto: Prisma.FrameCarImagesCreateInput) {
    return this.frameCarImagesService.create(createRoleDto);
  }

  @Get()
  findAll(
    @Query('query') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return this.frameCarImagesService.findAll(
      query,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
    );
  }

  @Get('/frame/:frameId')
  findByFrameId(@Param('frameId') frameId: string) {
    return this.frameCarImagesService.findByFrameId(frameId);
  }

  @Get(':fciId')
  findByFrameCarImagesId(@Param('fciId') fciId: string) {
    return this.frameCarImagesService.findByFrameCarImagesId(fciId);
  }

  @Patch(':fciId')
  update(
    @Param('fciId') fciId: string,
    @Body() updateRoleDto: Prisma.FrameCarImagesUpdateInput,
  ) {
    return this.frameCarImagesService.update(fciId, updateRoleDto);
  }

  @Delete(':fciId')
  remove(@Param('fciId') fciId: string) {
    return this.frameCarImagesService.remove(fciId);
  }

  @Post('/upload/:frameId')
  @UseInterceptors(
    FilesInterceptor('file', 1, {
      storage: diskStorage({
        destination: `${pathMountDirUpload}/frame-car-images`,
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
    @UploadedFiles() file: Express.Multer.File,
    @Body() body: any,
  ) {
    const { carId } = body;
    if (file[0]) {
      const image = file[0].filename;
      return this.frameCarImagesService.create({
        frame: { connect: { frameId } },
        carId,
        image,
      });
    } else {
      throw new NotFoundException('No files found');
    }
  }
}
