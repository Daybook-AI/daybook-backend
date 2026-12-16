export enum SuccessMessagesEnum {
    AccountCreation = 'Account created successfully',
    OtpSent = 'Otp has been sent to your email',
    OtpVerified = 'Your otp has been verified successfully',
    LoginSuccess = 'Login success',
    LogoutSuccess = 'Logged out successfully.',
    ResetLinkSuccess = 'We have sent a password reset link.',
    PasswordChangeSuccess = 'Your password has been changed successfully. You can now sign in with your new password.',

    NewAccessToken = 'New Access token created',

    FetchUserSuccess = 'User retrieved successfully',

    JournalCreationSuccess = 'Journal entry created successfully',
    JournalFetchSuccess = 'Journal entries fetched successfully',
    JournalUpdateSuccess = 'Journal entry updated successfully',
    JournalDeleteSuccess = 'Journal entry deleted successfully',

    ChatConversationsFetchSuccess = 'Chat conversations fetched successfully',
    ChatConversationFetchSuccess = 'Chat conversation fetched successfully',
    ChatConversationRenameSuccess = 'Chat conversation renamed successfully',
    ChatConversationDeleteSuccess = 'Chat conversation deleted successfully',
    ChatMessageSendSuccess = 'Chat message sent successfully',

    EntryAnalysisExisting = 'Existing analysis fetched',
    EntryAnalysisGenerated = 'Analysis generated successfully',
    AccessTokenRefreshSuccess = 'Access token refreshed successfully',
}