import { NotFoundException } from '@nestjs/common';
import { InsightStatus } from 'generated/prisma/enums';
import { InsightQueryService } from './insight-query.service';

describe('InsightQueryService', () => {
  it('returns only safe generation state for the authenticated user', async () => {
    const state = { id: 4, status: 'RETRYING', attemptCount: 1, maxAttempts: 2, nextRetryAt: new Date() };
    const prisma = { insightGenerationRun: { findFirst: jest.fn().mockResolvedValue(state) } };
    const service = new InsightQueryService(prisma as any);
    await expect(service.findGenerationState(7)).resolves.toEqual(state);
    expect(prisma.insightGenerationRun.findFirst).toHaveBeenCalledWith({
      where: { userId: 7 }, orderBy: { id: 'desc' },
      select: { id: true, status: true, attemptCount: true, maxAttempts: true, nextRetryAt: true },
    });
  });
  const insightRecord = {
    id: 30,
    title: 'Improved sleep routine',
    content: 'Recent entries show a recurring improvement.',
    category: 'sleep',
    status: InsightStatus.ACTIVE,
    confidence: 0.84,
    resolvedAt: null,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-02-01T00:00:00Z'),
    _count: { evidence: 2 },
  };

  it('retrieves active insights scoped to the authenticated user', async () => {
    const prisma = {
      insight: {
        count: jest.fn().mockResolvedValue(1),
        findMany: jest.fn().mockResolvedValue([insightRecord]),
      },
    };
    const service = new InsightQueryService(prisma as any);

    const result = await service.findActive(7, 1, 20);

    expect(prisma.insight.count).toHaveBeenCalledWith({
      where: {
        userId: 7,
        status: InsightStatus.ACTIVE,
      },
    });
    expect(result.data[0].id).toBe(30);
    expect(result.meta).toEqual({
      page: 1,
      limit: 20,
      total: 1,
      totalPages: 1,
      hasNextPage: false,
      hasPreviousPage: false,
    });
  });

  it('returns 404 for an insight owned by another user', async () => {
    const prisma = {
      insight: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
    };
    const service = new InsightQueryService(prisma as any);

    await expect(service.findDetail(7, 30)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(prisma.insight.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 30, userId: 7 },
      }),
    );
  });

  it('retrieves evidence only through owned insight and journal relations', async () => {
    const prisma = {
      insight: {
        findFirst: jest.fn().mockResolvedValue({ id: 30 }),
      },
      insightEvidence: {
        count: jest.fn().mockResolvedValue(1),
        findMany: jest.fn().mockResolvedValue([
          {
            id: 100,
            journalId: 12,
            journal: {
              title: 'Sleep update',
              content: {
                type: 'doc',
                content: [
                  {
                    type: 'paragraph',
                    content: [
                      {
                        type: 'text',
                        text: 'I slept consistently.',
                      },
                    ],
                  },
                ],
              },
              createdAt: new Date('2026-02-01T00:00:00Z'),
            },
          },
        ]),
      },
    };
    const service = new InsightQueryService(prisma as any);

    const result = await service.findEvidence(7, 30, 1, 10);

    expect(prisma.insightEvidence.count).toHaveBeenCalledWith({
      where: {
        insightId: 30,
        insight: { userId: 7 },
        journal: { userId: 7, isDeleted: false },
      },
    });
    expect(result.meta.total).toBe(1);
    expect(prisma.insightEvidence.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          insightId: 30,
          insight: { userId: 7 },
          journal: {
            userId: 7,
            isDeleted: false,
          },
        },
      }),
    );
    expect(result.data[0]).toEqual(
      expect.objectContaining({
        evidenceId: 100,
        journalId: 12,
        title: 'Sleep update',
      }),
    );
  });

  describe('visible evidence counts', () => {
    const journals = [
      { userId: 7, isDeleted: false },
      { userId: 7, isDeleted: true },
      { userId: 8, isDeleted: false },
    ];

    function withJournals(entries: typeof journals) {
      // An unfiltered Prisma relation count includes every linked journal.
      const visible = (where) => entries.filter(journal =>
        !where?.journal ||
        (journal.userId === where.journal.userId && journal.isDeleted === where.journal.isDeleted),
      );
      const selectInsight = ({ select }) => {
        const count = visible(select._count.select.evidence.where).length;
        return { ...insightRecord, _count: { evidence: count } };
      };
      const prisma = {
        insight: {
          count: jest.fn().mockResolvedValue(1),
          findMany: jest.fn(async args => [selectInsight(args)]),
          findFirst: jest.fn(async args => args.select._count ? selectInsight(args) : { id: 30 }),
        },
        insightEvidence: {
          count: jest.fn(async ({ where }) => visible(where).length),
          findMany: jest.fn(async ({ where }) =>
            visible(where).map(journal => ({ journal: { ...journal, content: null } })),
          ),
        },
      };
      return new InsightQueryService(prisma as any);
    }

    it('excludes deleted and foreign journals from active insight counts', async () => {
      const result = await withJournals(journals).findActive(7, 1, 10);
      expect(result.data[0].evidenceCount).toBe(1);
    });

    it('excludes deleted and foreign journals from history counts', async () => {
      const result = await withJournals(journals).findHistory(7, 1, 10);
      expect(result.data[0].evidenceCount).toBe(1);
    });

    it('matches the detail count to the evidence total after a soft delete', async () => {
      const service = withJournals(journals);
      const detail = await service.findDetail(7, 30);
      const evidence = await service.findEvidence(7, 30, 1, 10);
      expect(detail.evidenceCount).toBe(1);
      expect(evidence.meta.total).toBe(detail.evidenceCount);
      expect(evidence.data).toHaveLength(1);
    });

    it('keeps the insight visible with zero evidence when all journals are deleted', async () => {
      const service = withJournals([{ userId: 7, isDeleted: true }]);
      const detail = await service.findDetail(7, 30);
      const evidence = await service.findEvidence(7, 30, 1, 10);
      expect(detail.evidenceCount).toBe(0);
      expect(evidence.meta.total).toBe(0);
      expect(evidence.data).toEqual([]);
    });
  });

  it('defaults history to resolved insights', async () => {
    const prisma = {
      insight: {
        count: jest.fn().mockResolvedValue(0),
        findMany: jest.fn().mockResolvedValue([]),
      },
    };
    const service = new InsightQueryService(prisma as any);

    await service.findHistory(7, 1, 20, undefined, InsightStatus.RESOLVED);

    expect(prisma.insight.count).toHaveBeenCalledWith({
      where: {
        userId: 7,
        status: InsightStatus.RESOLVED,
      },
    });
  });
});
