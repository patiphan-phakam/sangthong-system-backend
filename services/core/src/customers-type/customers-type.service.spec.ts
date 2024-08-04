import { Test, TestingModule } from '@nestjs/testing';
import { CustomersTypeService } from './customers-type.service';

describe('CustomersTypeService', () => {
  let service: CustomersTypeService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [CustomersTypeService],
    }).compile();

    service = module.get<CustomersTypeService>(CustomersTypeService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
