import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { TransportationRouteService } from './transportationRoute.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';
import { AuthGuard } from 'src/auth/auth.guard';

@Controller('transportation-route')
@UseGuards(AuthGuard)
export class TransportationRouteController {
  constructor(
    private readonly transportationRouteService: TransportationRouteService,
  ) {}

  @Post()
  create(
    @Body('data') createRoleDto: Prisma.TransportationRouteCreateManyInput,
    @Req() req: any,
  ) {
    // const userId = req.user.userId;
    return this.transportationRouteService.create(createRoleDto);
  }

  @Get()
  findAll(
    @Query('query') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return this.transportationRouteService.findAll(
      query,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
    );
  }

  @Get('findlistcheck')
  findListCheck(
    @Query('query') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return this.transportationRouteService.findListCheck(
      query,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
    );
  }

  @Get('find-options')
  findOptions(
    @Query('query') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return this.transportationRouteService.findOptions();
  }
  @Get('find-list-from-driver')
  findListFromDriver(
    @Query('query') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return this.transportationRouteService.findListFromDriver(
      query,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
    );
  }
  @Get(':trId')
  findFirst(@Param('trId') trId: string) {
    return this.transportationRouteService.findFirst(trId);
  }

  @Patch(':trId')
  update(
    @Param('trId') trId: string,
    @Body() updateRoleDto: Prisma.TransportationRouteUpdateInput,
  ) {
    return this.transportationRouteService.update(trId, updateRoleDto);
  }

  @Patch('/many/:trId')
  updateMany(
    @Param('trId') trId: string,
    @Body() updateRoleDto: Prisma.TransportationRouteUpdateInput,
  ) {
    return this.transportationRouteService.updateMany(trId, updateRoleDto);
  }

  @Delete(':trId')
  remove(@Param('trId') trId: string) {
    return this.transportationRouteService.remove(trId);
  }
}
