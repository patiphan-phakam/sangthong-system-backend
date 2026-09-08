import { Test, TestingModule } from '@nestjs/testing';
import { WallboardBillService } from './wallboardBill.service';

describe('WallboardBillService', () => {
  let service: WallboardBillService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [WallboardBillService],
    }).compile();

    service = module.get<WallboardBillService>(WallboardBillService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
