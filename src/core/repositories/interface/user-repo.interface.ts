import { User } from "generated/prisma/client";
import { ICreateUserData } from "src/core/interfaces/user.interface";

export interface IUserRepository {
    create(data: ICreateUserData): Promise<User>;
    findById(id: number): Promise<User | null>;
    findByEmail(email: string): Promise<User | null>;
    updatePasswordById(userId: number, passwordHash: string): Promise<User | null>;
    deleteById(userId: number): Promise<void>;
}
