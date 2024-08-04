import { Injectable } from '@nestjs/common';
import { CreateCustomersTypeDto } from './dto/create-customers-type.dto';
import { UpdateCustomersTypeDto } from './dto/update-customers-type.dto';

@Injectable()
export class CustomersTypeService {
  create(createCustomersTypeDto: CreateCustomersTypeDto) {
    return 'This action adds a new customersType';
  }

  findAll() {
    return `This action returns all customersType`;
  }

  findOne(id: number) {
    return `This action returns a #${id} customersType`;
  }

  update(id: number, updateCustomersTypeDto: UpdateCustomersTypeDto) {
    return `This action updates a #${id} customersType`;
  }

  remove(id: number) {
    return `This action removes a #${id} customersType`;
  }
}
