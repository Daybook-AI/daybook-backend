export interface ITagCacheService {
    get(key: string): Promise<string[] | null>;
    set(key: string, tags: string[], ttlSeconds?: number): Promise<void>;
}