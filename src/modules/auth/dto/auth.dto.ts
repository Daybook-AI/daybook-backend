import { IsEmail, IsNotEmpty, IsString, Length, Matches, MinLength } from "class-validator";
import { ErrorMessagesEnum } from "src/core/enums/errors.enum";
import { IntersectionType } from '@nestjs/mapped-types';
import { AppConstants } from "src/core/common/constants";

export class EmailDto {
    @IsNotEmpty({ message: 'Email address is required.' })
    @IsEmail({}, { message: 'Please enter a valid email address.' })
    email!: string;
}

export class PasswordDto {
    @IsNotEmpty({ message: 'Password is required.' })
    @IsString({ message: 'Password must be a valid text value.' })
    @Matches(
        AppConstants.passwordRegex,
        {
            message: ErrorMessagesEnum.PasswordErrorMessage
        }
    )
    password!: string;
}

export class UsernameDto {
    @IsString({ message: 'Username must be a valid text value.' })
    @IsNotEmpty({ message: 'Username is required.' })
    @MinLength(4, { message: 'Username must be at least 4 characters.' })
    username!: string;
}

export class RegisterPayloadDto extends IntersectionType(
    IntersectionType(EmailDto, PasswordDto),
    UsernameDto
) { }

export class OtpVerifyPayloadDto extends EmailDto {
    @IsString({ message: ErrorMessagesEnum.OtpVerificationFailed })
    @IsNotEmpty({ message: ErrorMessagesEnum.OtpVerificationFailed })
    @MinLength(6, { message: ErrorMessagesEnum.OtpVerificationFailed })
    @Length(6, 6, { message: ErrorMessagesEnum.OtpVerificationFailed })
    otp!: string;
}

export class LoginPayloadDto extends IntersectionType(EmailDto, PasswordDto) { }

export class ChangePasswordDto extends PasswordDto {
    @IsString({ message: 'Reset token is invalid.' })
    @IsNotEmpty({ message: 'Reset token is required.' })
    token!: string;
}

export class DeleteAccountDto {
    @IsString()
    @IsNotEmpty()
    password!: string;
}
