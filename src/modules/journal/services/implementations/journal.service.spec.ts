import { JournalService } from './journal.service';

describe('JournalService ownership and invalidation', () => {
    const journal = {
        id: 42,
        content: { type: 'doc', content: [] },
        title: 'Updated',
        mood: 'calm',
        tags: [],
        createdAt: new Date(),
        updatedAt: new Date(),
    };

    const journalRepository = {
        updateOneByJournalId: jest.fn(),
        deleteOneByJournalId: jest.fn(),
        toPrismaJson: jest.fn((value) => value),
    };
    const memoryService = {
        extractAndStoreFacts: jest.fn(),
    };
    const aggregationService = {
        invalidateJournalContext: jest.fn(),
    };

    beforeEach(() => {
        jest.clearAllMocks();
        journalRepository.updateOneByJournalId.mockResolvedValue(journal);
        journalRepository.deleteOneByJournalId.mockResolvedValue(journal);
    });

    it('passes the authenticated userId on journal update', async () => {
        const service = new JournalService(
            journalRepository as any,
            memoryService as any,
            aggregationService as any,
        );

        await service.updateJournalEntry(
            7,
            '42',
            {
                title: 'Updated',
                content: { type: 'doc', content: [] },
            },
        );

        expect(journalRepository.updateOneByJournalId).toHaveBeenCalledWith(
            7,
            42,
            expect.any(Object),
        );
        expect(aggregationService.invalidateJournalContext).toHaveBeenCalledWith(
            7,
            42,
        );
    });

    it('passes the authenticated userId on journal delete', async () => {
        const service = new JournalService(
            journalRepository as any,
            memoryService as any,
            aggregationService as any,
        );

        await service.removeJournalEntry(9, '42');

        expect(journalRepository.deleteOneByJournalId).toHaveBeenCalledWith(
            9,
            42,
        );
        expect(aggregationService.invalidateJournalContext).toHaveBeenCalledWith(
            9,
            42,
        );
    });
});
