import { Test, TestingModule } from '@nestjs/testing';
import { DashboardCarService } from './dashboard-car.service';

describe('DashboardCarService', () => {
  let service: DashboardCarService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [DashboardCarService],
    }).compile();

    service = module.get<DashboardCarService>(DashboardCarService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
