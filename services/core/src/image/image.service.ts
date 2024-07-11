import { Injectable, Logger } from '@nestjs/common';
import { hashPassword } from '../utils/auth-helper';
import { Prisma, User } from '@prisma/client';
import { AccessService } from 'src/access/access.service';

@Injectable()
export class ImageService {
  constructor() {}

  private logger = new Logger('Image Service');

  async getUserImage(userId: string) {
    return userId;
  }
}
