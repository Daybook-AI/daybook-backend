import { NotFoundException } from '@nestjs/common';
import { InsightStatus } from 'generated/prisma/enums';
import { InsightQueryService } from './insight-query.service';

describe('InsightQueryService', () => {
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
