import { BadRequestException, Body, Controller, Inject, Post } from '@nestjs/common';
import { IResponse } from 'src/core/common/interface';
import { CurrentUser } from 'src/core/decorators/current-user.decorator';
import { AiRateLimit } from 'src/core/security/ai-rate-limit.guard';
import { ErrorMessagesEnum } from 'src/core/enums/errors.enum';
import { IEntryAnalysis } from 'src/core/interfaces/entry-analysis.interface';
import { ENTRY_ANALYSIS_SERVICE } from 'src/core/tokens/service.token';
import { IEntryAnalysisService } from 'src/modules/entry-analysis/services/interfaces/entry-analysis-service.interface';

@Controller('analyse')
export class EntryAnalysisController {
    constructor(
        @Inject(ENTRY_ANALYSIS_SERVICE)
        private readonly _entryAnalysisService: IEntryAnalysisService,
    ) { }

    @Post('')
    @AiRateLimit('analysis')
    async generateAnalysis(
        @Body() body: { journalId?: unknown },
        @CurrentUser('sub') userId: number):
        Promise<IResponse<IEntryAnalysis>> {
        if (body?.journalId === undefined || body?.journalId === null || body?.journalId === '') {
            throw new BadRequestException(ErrorMessagesEnum.JournalIdRequired);
        }

        return this._entryAnalysisService.generateAnalysis(Number(body.journalId), Number(userId));
    }

}
