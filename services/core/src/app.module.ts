import { Module } from '@nestjs/common';
import { PrismaService } from './prisma/prisma.service';
import { ConfigModule } from '@nestjs/config';
import { UserModule } from './user/user.module';
import { AuthController } from './auth/auth.controller';
import { JwtModule } from '@nestjs/jwt';
import { jwtConfig } from './auth/config';
import { ModuleModule } from './module/module.module';
import { RoleModule } from './role/role.module';
import { CarModule } from './car/car.module';
import { CustomerModule } from './customer/customer.module';
import { CarImageModule } from './carImage/carImage.module';
import { CarActivityLogModule } from './carActivityLog/carActivityLog.module';
import { CarActivityModule } from './carActivity/carActivity.module';
import { ProductModule } from './product/product.module';
import { AccessModule } from './access/access.module';

@Module({
  imports: [
    ConfigModule.forRoot(),
    JwtModule.register({
      secret: jwtConfig.secret,
      signOptions: { expiresIn: jwtConfig.expires },
    }),
    UserModule,
    ModuleModule,
    RoleModule,
    CarModule,
    CustomerModule,
    CarImageModule,
    CarActivityLogModule,
    CarActivityModule,
    ProductModule,
    AccessModule,
  ],
  controllers: [AuthController],
  providers: [PrismaService],
})
export class AppModule {}
