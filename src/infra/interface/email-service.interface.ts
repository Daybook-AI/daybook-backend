export interface IEmailService {
    sendOtp(email: string, otp: string): Promise<void>;
    sendPasswordResetEmail(email: string, resetUrl: string): Promise<void>;
}