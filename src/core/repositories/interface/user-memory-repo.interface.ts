import { UserMemoryProfile } from "generated/prisma/client";

export interface IUserMemoryProfileRepository {
    getUserMemoryProfileById(userId: number): Promise<UserMemoryProfile | null>;
    updateFactsByUserId(userId: number, facts: string[]): Promise<UserMemoryProfile | null>;
}