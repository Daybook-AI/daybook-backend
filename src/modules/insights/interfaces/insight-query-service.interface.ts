import { InsightCategory, InsightStatus } from 'generated/prisma/enums';
import {
  InsightDetailDto,
  InsightEvidenceDto,
  InsightListItemDto,
  PaginatedInsightResponseDto,
} from '../dtos/insight-response.dto';

export interface IInsightQueryService {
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
