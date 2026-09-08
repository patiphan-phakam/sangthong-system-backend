import { Test, TestingModule } from '@nestjs/testing';
import { WallboardBillController } from './wallboard-bill.controller';
import { WallboardBillService } from './wallboardBill.service';

describe('WallboardBillController', () => {
  let controller: WallboardBillController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [WallboardBillController],
      providers: [WallboardBillService],
    }).compile();

    controller = module.get<WallboardBillController>(WallboardBillController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
