import { Test, TestingModule } from '@nestjs/testing';
import { CustomersPriceService } from './customers-price.service';

describe('CustomersPriceService', () => {
  let service: CustomersPriceService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [CustomersPriceService],
    }).compile();

    service = module.get<CustomersPriceService>(CustomersPriceService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
