import {
  Controller,
  Get,
  Logger,
  NotFoundException,
  Param,
  Res,
} from '@nestjs/common';
import { Response } from 'express';
import * as path from 'path';
import { UserService } from 'src/user/user.service';

@Controller('image')
export class ImageController {
  // constructor(private readonly userService: UserService) {}

  private logger = new Logger('User Controller');

  @Get(':userId')
  async findByUserId(@Param('userId') userId: string, @Res() res: Response) {
    // const { image } = await this.userService.findByUserId(userId);
    // console.log('🚀 ~ ImageController ~ findByUserId ~ image:', image);
    // const filePath = path.resolve(__dirname, 'images');
    return userId;
  }
}
