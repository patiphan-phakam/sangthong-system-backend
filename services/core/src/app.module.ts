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
import { ProductBarcodeModule } from './productBarcode/ProductBarcode.module';
import { ProductPriceModule } from './productPrice/ProductPrice.module';
import { ProductTypeModule } from './productType/ProductType.module';
import { ProductUnitModule } from './productUnit/ProductUnit.module';
import { ShelfModule } from './shelf/Shelf.module';
import { ShelfProductModule } from './shelfProduct/ShelfProduct.module';
import { TransportationLineModule } from './transportationLine/TransportationLine.module';
import { OrderDetailModule } from './orderDetail/OrderDetail.module';
import { OrderModule } from './order/order.module';
import { ImageModule } from './image/image.module';
import { BillModule } from './bill/Bill.module';
import { BillDetailModule } from './billDetail/BillDetail.module';
import { BillWithdrawModule } from './billWithdraw/BillWithdraw.module';
import { BillWithdrawDetailModule } from './billWithdrawDetail/BillWithdrawDetail.module';
import { BillCheckModule } from './billCheck/BillCheck.module';
import { BillCheckDetailModule } from './billCheckDetail/BillCheckDetail.module';
import { BillPackModule } from './billPack/BillPack.module';
import { BillPackDetailModule } from './billPackDetail/BillPackDetail.module';
import { ScheduleModule } from '@nestjs/schedule';
import { BillLogModule } from './billLog/BillLog.module';
import { CustomersPriceModule } from './customersPrice/customersPrice.module';
import { CustomersTypeModule } from './customersType/customersType.module';
import { BillCheckImagesModule } from './billCheckImages/BillCheckImage.module';
import { BillPackImagesModule } from './billPackImages/BillPackImage.module';
import { TransportationLineCustomerModule } from './TransportationLineCustomer/TransportationLineCustomer.module';
import { PublicModule } from './public/public.module';
import { FrameModule } from './frame/frame.module';
import { FrameBillImagesModule } from './frameBillImages/frameBillImages.module';
import { FrameCarImagesModule } from './frameCarImages/frameCarImages.module';
import { FrameDetailModule } from './frameDetail/frameDetail.module';
import { VoiceFileModule } from './voice-file/voice-file.module';
import { VenderModule } from './venders/Venders.module';
import { BillUnitDetailModule } from './billUnitDetail/BillUnitDetail.module';
import { TransportationRouteModule } from './transportationRoute/transportationRoute.module';
import { TransportationRouteDetailModule } from './transportationRouteDetail/transportationRouteDetail.module';
import { TransportationRouteCarImagesModule } from './transportationRouteCarImages/transportationRouteCarImages.module';
import { DriverModule } from './driver/driver.module';
import { DriverDetailModule } from './driverDetail/driverDetail.module';
import { DriverCalendarModule } from './driverCalendar/driverCalendar.module';
import { DriverCarImageModule } from './driverCarImage/driverCarImage.module';
import { DriverDetailBillImageModule } from './driverDetailBillImage/driverDetailBillImage.module';
import { DriverDetailPaymentImageModule } from './driverDetailPaymentImage/driverDetailPaymentImage.module';
import { DriverDetailReturnImageModule } from './driverDetailReturnImage/driverDetailReturnImage.module';
import { DriverLogModule } from './driverLog/driverLog.module';
import { FrameLogModule } from './frameLog/FrameLog.module';
import { TransportLogModule } from './TransportLog/TransportLog.module';
import { CalendarUserModule } from './calendarUser/calendarUser.module';
import { CalendarUserMapModule } from './calendarUserMap/calendarUserMap.module';
import { ReportBillSummaryDailyModule } from './report/billSummaryDaily/BillSummaryDaily.module';
import { ReportBillModule } from './report/bill/reportBill.module';
import { ReportBillSummaryModule } from './report/summary/BillSummary.module';
import { ReportSalesMonthlyModule } from './report/salesMonthly/SalesMonthly.module';
import { ReportFleetFeedModule } from './report/fleet/FleetFeed';
import { ProductSyncModule } from './productSync/ProductSync';
import { CustomerSyncModule } from './customerSync/CustomerSync';
import { DashboardCarModule } from './dashboardCar/dashboard-car.module';
import { BillSummaryPriceDailyModule } from './billSummaryPriceDaily/billSummaryPriceDaily.module';
import { BillSummaryModule } from './billSummary/billSummary.module';
import { WallboardBillModule } from './wallboardBill/wallboardBill.module';
import { DriverCarRefuelModule } from './driverCarRefuel/driverCarRefuel.module';
import { BillLogActionModule } from './billLogAction/BillLogAction.module';
import { TransportDashboardModule } from './transport-dashboard/transport-dashboard.module';
import { TransportActionDashboardModule } from './transport-action-dashboard/transport-action-dashboard.module';
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    JwtModule.register({
      secret: jwtConfig.secret,
      signOptions: { expiresIn: jwtConfig.expires },
    }),
    ScheduleModule.forRoot(),
    PublicModule,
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
    ProductBarcodeModule,
    ProductPriceModule,
    ProductTypeModule,
    ProductUnitModule,
    ShelfModule,
    ShelfProductModule,
    TransportationLineModule,
    TransportationLineCustomerModule,
    OrderModule,
    OrderDetailModule,
    ImageModule,
    BillModule,
    BillDetailModule,
    BillWithdrawModule,
    BillWithdrawDetailModule,
    BillCheckModule,
    BillCheckDetailModule,
    BillPackModule,
    BillPackDetailModule,
    BillLogModule,
    CustomersPriceModule,
    CustomersTypeModule,
    BillCheckImagesModule,
    BillPackImagesModule,
    FrameModule,
    FrameBillImagesModule,
    FrameCarImagesModule,
    FrameDetailModule,
    VoiceFileModule,
    VenderModule,
    BillUnitDetailModule,
    TransportationRouteModule,
    TransportationRouteDetailModule,
    TransportationRouteCarImagesModule,
    DriverModule,
    DriverLogModule,
    DriverDetailModule,
    DriverCalendarModule,
    DriverCarImageModule,
    DriverCarRefuelModule,
    DriverDetailBillImageModule,
    DriverDetailPaymentImageModule,
    DriverDetailReturnImageModule,
    FrameLogModule,
    TransportLogModule,
    CalendarUserModule,
    CalendarUserMapModule,
    ReportBillModule,
    ReportBillSummaryDailyModule,
    ReportBillSummaryModule,
    ReportSalesMonthlyModule,
    ReportFleetFeedModule,
    ProductSyncModule,
    CustomerSyncModule,
    DashboardCarModule,
    BillSummaryModule,
    BillSummaryPriceDailyModule,
    WallboardBillModule,
    BillLogActionModule,
    TransportDashboardModule,
    TransportActionDashboardModule,
  ],
  controllers: [AuthController],
  providers: [PrismaService],
})
export class AppModule {}
