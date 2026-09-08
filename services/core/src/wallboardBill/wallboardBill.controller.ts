import { Controller, Get, Post, Body, Patch, Param, Delete } from '@nestjs/common';
import { WallboardBillService } from './wallboardBill.service';
import { CreateWallboardBillDto } from './dto/create-wallboard-bill.dto';
import { UpdateWallboardBillDto } from './dto/update-wallboard-bill.dto';

@Controller('wallboard-bill')
export class WallboardBillController {
  constructor(private readonly wallboardBillService: WallboardBillService) {}

  @Post()
  create(@Body() createWallboardBillDto: CreateWallboardBillDto) {
    return this.wallboardBillService.create(createWallboardBillDto);
  }

  @Get()
  findAll() {
    return this.wallboardBillService.findAll();
  }

  @Get(':wlbId')
  findOne(@Param('wlbId') wlbId: string) {
    return this.wallboardBillService.findOne(wlbId);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() updateWallboardBillDto: UpdateWallboardBillDto) {
    return this.wallboardBillService.update(+id, updateWallboardBillDto);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.wallboardBillService.remove(+id);
  }
}
