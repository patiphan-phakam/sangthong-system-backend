import { UserService } from '../user/user.service';
import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { comparePassoword } from '../utils/auth-helper';
import { JwtService } from '@nestjs/jwt';
import { AuthGuard } from 'src/auth/auth.guard';
import { getUserProfile } from 'src/utils/map-model/user-model';
import { jwtConfig } from 'src/auth/config';

@Controller('api/auth')
export class AuthController {
  constructor(
    private readonly userService: UserService,
    private jwtService: JwtService,
  ) {}

  @UseGuards(AuthGuard)
  @Get('/profile')
  async getProfile(@Req() req) {
    const { user } = req;
    const getUser = await this.userService.findByUserId(user.userId);
    return getUserProfile(getUser);
  }

  @Post('/login')
  async logIn(@Body() body) {
    const { username, password } = body;
    const user = await this.userService.findByUsername(username);
    if (!user) {
      throw new NotFoundException();
    }
    const comparePassowrd = await comparePassoword(password, user.password);

    if (!comparePassowrd) {
      throw new UnauthorizedException();
    }
    const { userId, firstName, lastName, email } = user;

    const payload = {
      userId,
      username,
      fullName: `${firstName} ${lastName}`,
    };
    const accessToken = this.jwtService.sign(payload, {
      secret: jwtConfig.secret,
      expiresIn: jwtConfig.expires,
    });

    const refreshToken = this.jwtService.sign(payload, {
      secret: jwtConfig.secret,
      expiresIn: jwtConfig.refreshExpires,
    });
    await this.userService.update(user.userId, {
      refreshToken,
    });
    return { ...payload, accessToken, refreshToken };
  }

  @UseGuards(AuthGuard)
  @Post('/logout')
  async logOut(@Req() req) {
    const { user } = req;
    await this.userService.update(user.userId, {
      refreshToken: null,
    });
    return { message: 'Logged Out' };
  }

  @Post('/refresh')
  async refresh(@Body() body) {
    const { refreshToken } = body;
    if (!refreshToken) {
      throw new UnauthorizedException('refreshToken invalid');
    }

    try {
      const payload = await this.jwtService.verifyAsync(refreshToken, {
        secret: jwtConfig.secret,
      });
      const user = await this.userService.findByUserId(payload.userId);
      if (!user) {
        throw new UnauthorizedException('refreshToken invalid!');
      }
      if (user.refreshToken !== refreshToken) {
        throw new UnauthorizedException('user refreshToken invalid!');
      }
      const { userId, username, fullName, email, levelId } = payload;
      const newPayload = {
        userId,
        username,
        fullName,
        email,
        levelId,
      };
      const accessToken = this.jwtService.sign(newPayload, {
        secret: jwtConfig.secret,
        expiresIn: jwtConfig.expires,
      });
      return { ...newPayload, accessToken, refreshToken };
    } catch {
      throw new UnauthorizedException('refreshToken invalid!');
    }
  }
}
