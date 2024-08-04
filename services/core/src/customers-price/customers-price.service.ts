import { Injectable } from '@nestjs/common';
import { CreateCustomersPriceDto } from './dto/create-customers-price.dto';
import { UpdateCustomersPriceDto } from './dto/update-customers-price.dto';

@Injectable()
export class CustomersPriceService {
  create(createCustomersPriceDto: CreateCustomersPriceDto) {
    return 'This action adds a new customersPrice';
  }

  findAll() {
    return `This action returns all customersPrice`;
  }

  findOne(id: number) {
    return `This action returns a #${id} customersPrice`;
  }

  update(id: number, updateCustomersPriceDto: UpdateCustomersPriceDto) {
    return `This action updates a #${id} customersPrice`;
  }

  remove(id: number) {
    return `This action removes a #${id} customersPrice`;
  }
}
