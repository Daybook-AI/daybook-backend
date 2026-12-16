import { InsightCategory, InsightStatus } from 'generated/prisma/enums';

export interface InsightListItemDto {
  id: number;
  title: string;
  description: string;
  category: InsightCategory;
  status: InsightStatus;
  confidence: number | null;
  evidenceCount: number;
  createdAt: Date;
  updatedAt: Date;
  resolvedAt: Date | null;
}

export interface InsightDetailDto extends InsightListItemDto {
  startCheckpoint: number;
  endCheckpoint: number | null;
  firstObservedAt: Date;
  lastObservedAt: Date;
  periodStart: Date | null;
  periodEnd: Date | null;
}

export interface InsightEvidenceDto {
  evidenceId: number;
  journalId: number;
  title: string;
  excerpt: string;
  journalCreatedAt: Date;
}

export interface PaginationMetaDto {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

export interface PaginatedInsightResponseDto<T> {
  data: T[];
  meta: PaginationMetaDto;
}
