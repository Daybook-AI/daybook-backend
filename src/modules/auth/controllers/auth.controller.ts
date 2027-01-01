import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Inject, InternalServerErrorException, Post, Req, Res, UnauthorizedException, UseGuards } from '@nestjs/common';
import { AUTH_SERVICE } from 'src/core/tokens/service.token';
import { ChangePasswordDto, DeleteAccountDto, EmailDto, LoginPayloadDto, OtpVerifyPayloadDto, RegisterPayloadDto } from 'src/modules/auth/dto/auth.dto';
import { AccessTokenGuard } from 'src/core/guards/access-token.guard';
import { CurrentUser } from 'src/core/decorators/current-user.decorator';
import { Public } from 'src/core/decorators/public.decorator';

import type { CookieOptions, Request, Response } from 'express';
import type { IResponse } from 'src/core/common/interface';
import type { IAuthService } from 'src/modules/auth/services/interface/auth-service.interface';
import type { IClientUserResponse } from 'src/core/interfaces/user.interface';
import { SuccessMessagesEnum } from 'src/core/enums/success.enum';
import { ErrorMessagesEnum } from 'src/core/enums/errors.enum';
import { AppConstants } from 'src/core/common/constants';
import { Throttle } from '@nestjs/throttler';
import { ResponseStatus } from 'src/core/enums/response-status.enum';
import { LoginRateLimitGuard, LoginRequest } from '../login-rate-limit.guard';
import { RedisService } from 'src/core/config/redis/redis.service';

@Controller('auth')
export class AuthController {
    @Delete('account')
    @Throttle({ default: { limit: 5, ttl: 15 * 60 * 1000 } })
    async deleteAccount(
        @CurrentUser('sub') userId: string,
        @Body() { password }: DeleteAccountDto,
        @Res({ passthrough: true }) res: Response,
    ): Promise<IResponse> {
        await this._authService.deleteAccount(Number(userId), password);
        res.clearCookie(AppConstants.accessTokenName, this._cookieOptions());
        res.clearCookie(AppConstants.refreshTokenName, this._cookieOptions());
        return { status: ResponseStatus.Success, message: 'Account deleted.', data: null };
    }

    constructor(
        @Inject(AUTH_SERVICE)
        private readonly _authService: IAuthService,
        private readonly redis: RedisService,
    ) { }

    private _cookieOptions(): CookieOptions {
        const isProduction = process.env.NODE_ENV === 'production';
        return {
            httpOnly: true,
            secure: isProduction,
            sameSite: isProduction ? 'none' : 'lax',
            path: '/',
        };
    }

    private async _setTokensToCookie(id: number, email: string, res: Response): Promise<void> {
        const options = this._cookieOptions();
        const { token: refresh, jti } = await this._authService.generateRefreshTokenWithJti(id, email);
        const access = this._authService.generateAccessToken(id, email, jti);

        res.cookie(AppConstants.accessTokenName, access, { ...options, maxAge: 15 * 60 * 1000 });
        res.cookie(AppConstants.refreshTokenName, refresh, { ...options, maxAge: 7 * 24 * 60 * 60 * 1000 });
    }

    @Public()
    @Post('register')
    async createAccount(
        @Body() registerPayload: RegisterPayloadDto,
        @Res({ passthrough: true }) res: Response):
        Promise<IResponse<IClientUserResponse>> {
        const response = await this._authService.registerAccount(registerPayload);

        const user = response?.data;

        if (!user) {
            throw new InternalServerErrorException('User was not returned after registration');
        }

        if (response.status === 'success') {
            await this._setTokensToCookie(Number(user.id), user.email, res);
        }

        return response;
    }

    @Public()
    @Post('send-otp')
    @Throttle({ default: { limit: 3, ttl: 10 * 60 * 1000 } })
    async sendOtp(@Body() { email }: EmailDto): Promise<IResponse> {
        return await this._authService.sendOtp(email);
    }

    @Public()
    @Post('verify-otp')
    async verifyOtp(@Body() otpVerifyPayload: OtpVerifyPayloadDto): Promise<IResponse> {
        return await this._authService.verifyOtp(otpVerifyPayload);
    }

    @Public()
    @Post('login')
    @Throttle({ default: { limit: 60, ttl: 15 * 60 * 1000 } })
    @UseGuards(LoginRateLimitGuard)
    async userLogin(
        @Body() loginPayload: LoginPayloadDto,
        @Res({ passthrough: true }) res: Response,
        @Req() req: LoginRequest):
        Promise<IResponse<IClientUserResponse>> {
        const response = await this._authService.validateLoginPayload(loginPayload);

        const user = response?.data;

        if (!user) {
            throw new InternalServerErrorException('User was not returned after registration');
        }

        if (response.status === 'success') {
            await this._setTokensToCookie(Number(user.id), user.email, res);
            if (req.loginRateLimitKey) {
                await this.redis.releaseRateLimitAttempt(req.loginRateLimitKey).catch(() => undefined);
            }
        }

        return response;
    }

    @Get('me')
    @UseGuards(AccessTokenGuard)
    async getCurrentUser(@CurrentUser('sub') userId: string): Promise<IResponse<IClientUserResponse>> {
        return this._authService.getCurrentUser(Number(userId));
    }

    @Public()
    @Post('logout')
    @HttpCode(HttpStatus.OK)
    async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<IResponse<null>> {

        const cookieOptions = this._cookieOptions();

        res.clearCookie(AppConstants.accessTokenName, cookieOptions);
        res.clearCookie(AppConstants.refreshTokenName, cookieOptions);

        await this._authService.logout(req.cookies?.[AppConstants.refreshTokenName]);

        return {
            status: ResponseStatus.Success,
            message: SuccessMessagesEnum.LogoutSuccess,
            data: null,
        };
    }

    @Public()
    @Post('refresh')
    @HttpCode(HttpStatus.OK)
    async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response,): Promise<IResponse> {
        const refreshToken = req.cookies?.[AppConstants.refreshTokenName];

        if (!refreshToken) {
            throw new UnauthorizedException(
                ErrorMessagesEnum.InvalidRefreshToken,
            );
        }

        const tokens = await this._authService.refreshAccessToken(refreshToken);
        const options = this._cookieOptions();

        res.cookie(AppConstants.accessTokenName, tokens.accessToken, { ...options, maxAge: 15 * 60 * 1000 });
        res.cookie(AppConstants.refreshTokenName, tokens.refreshToken, { ...options, maxAge: 7 * 24 * 60 * 60 * 1000 });

        return {
            status: ResponseStatus.Success,
            message: SuccessMessagesEnum.AccessTokenRefreshSuccess,
            data: null,
        };
    }

    @Public()
    @Post('forgot-password')
    @Throttle({ default: { limit: 3, ttl: 10 * 60 * 1000 } })
    @HttpCode(HttpStatus.OK)
    async forgotPassword(@Body() { email }: EmailDto): Promise<IResponse> {
        try {
            await this._authService.generatePasswordResetToken(email);
        } catch (err) {
            throw err instanceof Error ? err : new Error(String(err));
        }

        return {
            status: ResponseStatus.Success,
            message: 'If an account exists for this email, a password reset link has been sent.',
            data: null
        }
    }

    @Public()
    @Post('change-password')
    @HttpCode(HttpStatus.OK)
    async changePassword(@Body() { password, token }: ChangePasswordDto): Promise<IResponse> {
        await this._authService.changePassword(password, token);
        return {
            status: ResponseStatus.Success,
            message: SuccessMessagesEnum.PasswordChangeSuccess,
            data: null
        }
    }
}
