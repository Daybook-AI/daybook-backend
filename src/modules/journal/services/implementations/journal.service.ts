import { AppLogger } from 'src/core/logging/app-logger';
import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { IResponse } from 'src/core/common/interface';
import { ErrorMessagesEnum } from 'src/core/enums/errors.enum';
import { SuccessMessagesEnum } from 'src/core/enums/success.enum';
import { ICreateJournalData, IJournalClientResponse, IJournalDocument, IJournalFilters } from 'src/core/interfaces/journal.interface';
import { IJournalRepository } from 'src/core/repositories/interface/journal-repo.interface';
import { JOURNAL_REPOSITORY } from 'src/core/tokens/repository.token';
import { USER_MEMORY_SERVICE } from 'src/infra/user-memory-profile/tokens';
import { IUserMemoryService } from 'src/infra/user-memory-profile/user-memory-service.interface';
import { JournalPayloadDto, JournalQueryDto } from 'src/modules/journal/dto/journal.dto';
import { IJournalService } from 'src/modules/journal/services/interfaces/journal-service.interface';
import { IInsightAggregationService } from 'src/infra/insight-aggregation/insight-aggregation-service.interface';
import { INSIGHT_AGGREGATION_SERVICE } from 'src/infra/insight-aggregation/tokens';
import { ResponseStatus } from 'src/core/enums/response-status.enum';

@Injectable()
export class JournalService implements IJournalService {
    private readonly logger = new AppLogger(JournalService.name);
    constructor(
        @Inject(JOURNAL_REPOSITORY)
        private readonly _journalRepository: IJournalRepository,
        @Inject(USER_MEMORY_SERVICE)
        private readonly _userMemoryService: IUserMemoryService,
        @Inject(INSIGHT_AGGREGATION_SERVICE)
        private readonly _insightAggregationService: IInsightAggregationService,
    ) { }

    async createJournalEntry(
        userId: number,
        journalPayload: JournalPayloadDto):
        Promise<IResponse<IJournalClientResponse>> {

        const journalData: ICreateJournalData = {
            userId,
            title: journalPayload.title,
            content: journalPayload.content as IJournalDocument,
            mood: journalPayload.mood,
            tags: journalPayload.tags,
        };

        const journal = await this._journalRepository.create(journalData);

        void this._userMemoryService.extractAndStoreFacts(userId, journal)
            .catch(() => this.logger.warn('Journal memory extraction failed'));

        return {
            status: ResponseStatus.Success,
            message: SuccessMessagesEnum.JournalCreationSuccess,
            data: {
                id: journal.id,
                content: journal.content,
                title: journal.title,
                mood: journal.mood,
                tags: journal.tags,
                createdAt: journal.createdAt,
                updatedAt: journal.updatedAt
            }
        }
    }

    async getAllJournalEntries(
        userId: number,
        journalFilters?: JournalQueryDto,
    ): Promise<IResponse<IJournalClientResponse[]>> {

        const filters: IJournalFilters = {
            page: journalFilters?.page ?? 1,
            limit: journalFilters?.limit ?? 20,
            search: journalFilters?.search || undefined,
            mood:
                journalFilters?.mood && journalFilters.mood !== 'All'
                    ? journalFilters.mood
                    : undefined,
            tag:
                journalFilters?.tag && journalFilters.tag !== 'All'
                    ? journalFilters.tag
                    : undefined,
            from: journalFilters?.from || undefined,
            to: journalFilters?.to || undefined,
            sort: journalFilters?.sort ?? 'desc',
        };

        const journals = await this._journalRepository.findAllByUserId(
            userId,
            filters,
        );

        return {
            status: ResponseStatus.Success,
            message: SuccessMessagesEnum.JournalFetchSuccess,
            data: journals.map((journal) => ({
                id: journal.id,
                content: journal.content,
                title: journal.title,
                mood: journal.mood,
                tags: journal.tags,
                createdAt: journal.createdAt,
                updatedAt: journal.updatedAt,
            })),
        };
    }

    private _parseJournalId(journalId: string): number {
        if (!journalId) {
            throw new BadRequestException(ErrorMessagesEnum.JournalIdRequired);
        }

        const id = Number(journalId);
        if (!Number.isInteger(id) || id <= 0) {
            throw new BadRequestException(ErrorMessagesEnum.InvalidJournalId);
        }

        return id;
    }

    async getJournalById(userId: number, journalId: string): Promise<IResponse<IJournalClientResponse>> {
        const id = this._parseJournalId(journalId);
        const journal = await this._journalRepository.findOneByJournalId(id, userId);

        if (!journal) {
            throw new NotFoundException(ErrorMessagesEnum.JournalNotFound);
        }

        return {
            status: ResponseStatus.Success,
            message: SuccessMessagesEnum.JournalFetchSuccess,
            data: {
                id: journal.id,
                content: journal.content,
                title: journal.title,
                mood: journal.mood,
                tags: journal.tags,
                createdAt: journal.createdAt,
                updatedAt: journal.updatedAt
            }
        }
    }

    async updateJournalEntry(userId: number, journalId: string, journalPayload: JournalPayloadDto): Promise<IResponse<IJournalClientResponse>> {
        const id = this._parseJournalId(journalId);

        const journal = await this._journalRepository.updateOneByJournalId(userId, id, {
            ...journalPayload,
            content: this._journalRepository.toPrismaJson(journalPayload.content),
        });

        if (!journal) {
            throw new NotFoundException(ErrorMessagesEnum.JournalNotFound);
        }

        await this._insightAggregationService.invalidateJournalContext(userId, id);

        return {
            status: ResponseStatus.Success,
            message: SuccessMessagesEnum.JournalUpdateSuccess,
            data: journal,
        };
    }

    async removeJournalEntry(userId: number, journalId: string): Promise<IResponse<string>> {
        const id = this._parseJournalId(journalId);

        const journal = await this._journalRepository.deleteOneByJournalId(userId, id);

        if (!journal) {
            throw new NotFoundException(ErrorMessagesEnum.JournalNotFound);
        }

        await this._insightAggregationService.invalidateJournalContext(userId, id);

        return {
            status: ResponseStatus.Success,
            message: SuccessMessagesEnum.JournalDeleteSuccess,
            data: journal.id.toString(),
        };
    }
}
