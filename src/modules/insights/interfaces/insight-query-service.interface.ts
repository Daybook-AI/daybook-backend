import { InsightCategory, InsightStatus } from 'generated/prisma/enums';
import {
  InsightDetailDto,
  InsightEvidenceDto,
  InsightListItemDto,
  PaginatedInsightResponseDto,
} from '../dtos/insight-response.dto';
import type { GenerationStatus } from 'generated/prisma/enums';

export interface InsightGenerationState {
  id: number;
  status: GenerationStatus;
  attemptCount: number;
  maxAttempts: number;
  nextRetryAt: Date | null;
}

export interface IInsightQueryService {
  findGenerationState(userId: number): Promise<InsightGenerationState | null>;
  findActive(
    userId: number,
    page: number,
    limit: number,
    category?: InsightCategory,
  ): Promise<PaginatedInsightResponseDto<InsightListItemDto>>;

  findDetail(userId: number, insightId: number): Promise<InsightDetailDto>;

  findEvidence(
    userId: number,
    insightId: number,
    page: number,
    limit: number,
  ): Promise<PaginatedInsightResponseDto<InsightEvidenceDto>>;

  findHistory(
    userId: number,
    page: number,
    limit: number,
    category?: InsightCategory,
    status?: InsightStatus,
  ): Promise<PaginatedInsightResponseDto<InsightListItemDto>>;
}
