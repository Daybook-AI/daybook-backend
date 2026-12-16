export enum ErrorMessagesEnum {
    PasswordErrorMessage = 'Password must be 6-25 characters and contain one uppercase letter, one lowercase letter, one number, and one of these special characters: @$!%*?&',
    BadRequest = 'Your request is invalid',

    EmailConflictErrorMessage = 'Email already exists.',
    EmailSentFailed = 'Failed to send email',
    OtpVerificationFailed = 'Invalid or expired OTP',
    EmailNotExist = 'Email does not exist.',
    ResetLinkFailed = 'Failed to generate reset link',
    ResentLinkExpired = 'This password reset link has expired. Please request a new one to reset your password.',
    ResetPasswordMatch = 'Your new password must be different from your current password. Please choose another password.',

    LoginInvalidPayload = 'Invalid email or password',
    SessionExpired = 'Your session has expired',
    Unauthenticated = 'User is not authenticated',

    AccessTokenMissing = 'Access token is missing',
    InvalidAccessToken = 'Invalid access token payload',
    ExpiredAccessToken = 'Invalid or expired access token',

    RefreshTokenMissing = 'Refresh token is missing',
    InvalidRefreshToken = 'Invalid refresh token payload',
    ExpiredRefreshtoken = 'Invalid or expired refresh token',

    JournalIdRequired = 'Journal ID is required.',
    InvalidJournalId = 'Invalid journal ID.',
    InvalidUserId = 'Invalid user ID.',
    JournalNotFound = 'Journal entry not found.',
    FailedDbOp = 'Failed to do the requested task',

    EmptySearchQuery = 'Search field is empty',

    ConversationNotFound = 'Conversation not found',

    InternalServerErrorException = 'Something went wrong!',
    EntryAnalysisParseFailed = 'Failed to parse AI analysis response',
}
