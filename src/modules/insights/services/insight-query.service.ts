import { Injectable, NotFoundException } from '@nestjs/common';
import { InsightCategory, InsightStatus } from 'generated/prisma/enums';
import { PrismaService } from 'src/core/config/prisma/prisma.service';
import { extractTextFromJournal } from 'src/core/utility/implementation/journal-text-extractor';
import {
  InsightDetailDto,
  InsightEvidenceDto,
  InsightListItemDto,
  PaginatedInsightResponseDto,
} from '../dtos/insight-response.dto';
import { IInsightQueryService, InsightGenerationState } from '../interfaces/insight-query-service.interface';

@Injectable()
export class InsightQueryService implements IInsightQueryService {
  constructor(private readonly prisma: PrismaService) {}

  findGenerationState(userId: number): Promise<InsightGenerationState | null> {
    return this.prisma.insightGenerationRun.findFirst({
      where: { userId },
      orderBy: { id: 'desc' },
      select: { id: true, status: true, attemptCount: true, maxAttempts: true, nextRetryAt: true },
    });
  }

  async findActive(
    userId: number,
    page: number,
    limit: number,
    category?: InsightCategory,
  ): Promise<PaginatedInsightResponseDto<InsightListItemDto>> {
    const where = {
      userId,
      status: InsightStatus.ACTIVE,
      ...(category ? { category } : {}),
    };
    const [total, insights] = await Promise.all([
      this.prisma.insight.count({ where }),
      this.prisma.insight.findMany({
        where,
        select: this.listSelect(userId),
        orderBy: [
          { lastObservedAt: 'desc' },
          { createdAt: 'desc' },
          { id: 'desc' },
        ],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    return this.paginated(
      page,
      limit,
      total,
      insights.map((insight) => this.toListItem(insight)),
    );
  }

  async findDetail(
    userId: number,
    insightId: number,
  ): Promise<InsightDetailDto> {
    const insight = await this.prisma.insight.findFirst({
      where: {
        id: insightId,
        userId,
      },
      select: {
        ...this.listSelect(userId),
        startCheckpoint: true,
        endCheckpoint: true,
        firstObservedAt: true,
        lastObservedAt: true,
        periodStart: true,
        periodEnd: true,
      },
    });

    if (!insight) {
      throw new NotFoundException('Insight not found');
    }

    return {
      ...this.toListItem(insight),
      startCheckpoint: insight.startCheckpoint,
      endCheckpoint: insight.endCheckpoint,
      firstObservedAt: insight.firstObservedAt,
      lastObservedAt: insight.lastObservedAt,
      periodStart: insight.periodStart,
      periodEnd: insight.periodEnd,
    };
  }

  async findEvidence(
    userId: number,
    insightId: number,
    page: number,
    limit: number,
  ): Promise<PaginatedInsightResponseDto<InsightEvidenceDto>> {
    const insight = await this.prisma.insight.findFirst({
      where: {
        id: insightId,
        userId,
      },
      select: { id: true },
    });
    if (!insight) {
      throw new NotFoundException('Insight not found');
    }

    const where = {
      insightId,
      insight: { userId },
      ...this.visibleEvidence(userId),
    };
    const [total, evidence] = await Promise.all([
      this.prisma.insightEvidence.count({ where }),
      this.prisma.insightEvidence.findMany({
        where,
        select: {
          id: true,
          journalId: true,
          journal: {
            select: {
              title: true,
              content: true,
              createdAt: true,
            },
          },
        },
        orderBy: [{ journal: { createdAt: 'desc' } }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    const data = evidence.map((item) => ({
      evidenceId: item.id,
      journalId: item.journalId,
      title: item.journal.title,
      excerpt: this.createExcerpt(extractTextFromJournal(item.journal.content)),
      journalCreatedAt: item.journal.createdAt,
    }));

    return this.paginated(page, limit, total, data);
  }

  async findHistory(
    userId: number,
    page: number,
    limit: number,
    category?: InsightCategory,
    status: InsightStatus = InsightStatus.RESOLVED,
  ): Promise<PaginatedInsightResponseDto<InsightListItemDto>> {
    const where = {
      userId,
      status,
      ...(category ? { category } : {}),
    };
    const [total, insights] = await Promise.all([
      this.prisma.insight.count({ where }),
      this.prisma.insight.findMany({
        where,
        select: this.listSelect(userId),
        orderBy: [
          { resolvedAt: 'desc' },
          { lastObservedAt: 'desc' },
          { createdAt: 'desc' },
          { id: 'desc' },
        ],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    return this.paginated(
      page,
      limit,
      total,
      insights.map((insight) => this.toListItem(insight)),
    );
  }

  private visibleEvidence(userId: number) {
    return { journal: { userId, isDeleted: false } };
  }

  private listSelect(userId: number) {
    return {
      id: true,
      title: true,
      content: true,
      category: true,
      status: true,
      confidence: true,
      resolvedAt: true,
      createdAt: true,
      updatedAt: true,
      _count: {
        select: { evidence: { where: this.visibleEvidence(userId) } },
      },
    };
  }

  private toListItem(insight: {
    id: number;
    title: string;
    content: string;
    category: InsightCategory;
    status: InsightStatus;
    confidence: number | null;
    resolvedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
    _count: { evidence: number };
  }): InsightListItemDto {
    return {
      id: insight.id,
      title: insight.title,
      description: insight.content,
      category: insight.category,
      status: insight.status,
      confidence: insight.confidence,
      evidenceCount: insight._count.evidence,
      createdAt: insight.createdAt,
      updatedAt: insight.updatedAt,
      resolvedAt: insight.resolvedAt,
    };
  }

  private createExcerpt(text: string): string {
    const compact = text.replace(/\s+/g, ' ').trim();
    if (compact.length <= 500) {
      return compact;
    }
    return `${compact.slice(0, 497).trim()}...`;
  }

  private paginated<T>(
    page: number,
    limit: number,
    total: number,
    data: T[],
  ): PaginatedInsightResponseDto<T> {
    const totalPages = total === 0 ? 0 : Math.ceil(total / limit);
    return {
      data,
      meta: {
        page,
        limit,
        total,
        totalPages,
        hasNextPage: page < totalPages,
        hasPreviousPage: page > 1,
      },
    };
  }
}
