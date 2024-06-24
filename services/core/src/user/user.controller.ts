import {
  Body,
  Controller,
  Delete,
  Get,
  Logger,
  Param,
  Post,
  Put,
} from '@nestjs/common';
import { UserService } from './user.service';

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

  @Post()
  async create(@Body() data) {
    return await this.userService.create(data);
  }
  @Put()
  async update() {
    return await this.userService.findAll();
  }
  @Delete(':userId')
  async delete(@Param() params) {
    const userId = params.userId;
    return await this.userService.delete(userId);
  }
}
