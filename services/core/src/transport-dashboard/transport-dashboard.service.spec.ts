import { Test, TestingModule } from '@nestjs/testing';
import { TransportDashboardService } from './transport-dashboard.service';

describe('TransportDashboardService', () => {
  let service: TransportDashboardService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [TransportDashboardService],
    }).compile();

    service = module.get<TransportDashboardService>(TransportDashboardService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
