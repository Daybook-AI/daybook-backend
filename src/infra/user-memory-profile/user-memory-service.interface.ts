import { Journal } from "generated/prisma/browser";

export interface IUserMemoryService {
    extractAndStoreFacts(userId: number, journal: Journal): Promise<void>;
    getAllFacts(userId: number): Promise<string[]>;
}