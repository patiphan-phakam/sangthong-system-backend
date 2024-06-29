import {
  Body,
  Controller,
  Delete,
  Get,
  Logger,
  Param,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { UserService } from './user.service';
import { Prisma } from '@prisma/client';

@Controller('api/user')
export class UserController {
  constructor(private readonly userService: UserService) {}

  private logger = new Logger('User Controller');

  @Get()
  async findAll() {
    return await this.userService.findAll();
  }

  @Get(':userId')
  async findByUserId(@Param() params) {
    const userId = params.userId;
    return await this.userService.findByUserId(userId);
  }
  @Get('/detail/:userId')
  async findDetailByUserId(@Param() params) {
    const userId = params.userId;
    return await this.userService.findDetailByUserId(userId);
  }

  @Post()
  async create(@Body() data) {
    await this.userService.create(data);
  }
  @Patch(':userId')
  async update(
    @Param('userId') userId: string,
    @Body() form: Prisma.UserUpdateInput,
  ) {
    return await this.userService.update(userId, form);
  }
  @Delete(':userId')
  async delete(@Param() params) {
    const userId = params.userId;
    return await this.userService.delete(userId);
  }
}
