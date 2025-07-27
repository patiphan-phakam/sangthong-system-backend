import { Test, TestingModule } from '@nestjs/testing';
import { TransportActionDashboardService } from './transport-action-dashboard.service';

describe('TransportActionDashboardService', () => {
  let service: TransportActionDashboardService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [TransportActionDashboardService],
    }).compile();

    service = module.get<TransportActionDashboardService>(TransportActionDashboardService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
