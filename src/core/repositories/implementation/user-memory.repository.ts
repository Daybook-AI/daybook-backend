import { Injectable } from "@nestjs/common";
import { UserMemoryProfile } from "generated/prisma/client";
import { PrismaService } from "src/core/config/prisma/prisma.service";
import { IUserMemoryProfileRepository } from "src/core/repositories/interface/user-memory-repo.interface";

@Injectable()
export class UserMemoryProfileRepository implements IUserMemoryProfileRepository {
    constructor(
        private readonly _prismaService: PrismaService
    ) { }

    getUserMemoryProfileById(userId: number): Promise<UserMemoryProfile | null> {
        return this._prismaService.userMemoryProfile.findFirst({
            where: { userId }
        });
    }

    async updateFactsByUserId(userId: number, facts: string[]): Promise<UserMemoryProfile | null> {
        return this._prismaService.userMemoryProfile.upsert({
            where: { userId },
            update: {
                facts
            },
            create: {
                userId,
                facts
            }
        });
    }
}