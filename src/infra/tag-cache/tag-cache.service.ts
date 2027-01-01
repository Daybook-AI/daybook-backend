import { AppLogger } from 'src/core/logging/app-logger';
import { Injectable } from "@nestjs/common";
import { RedisService } from "src/core/config/redis/redis.service";
import { ITagCacheService } from "src/infra/tag-cache/tag-cache.interface";
import { normalizeForCache } from "src/infra/tag-cache/tag-cache.util";

@Injectable()
export class TagCacheService implements ITagCacheService {
    private readonly logger = new AppLogger(TagCacheService.name);
    private readonly localCache = new Map<string, { tags: string[]; expires: number }>();
    private readonly LOCAL_MAX = 10_000;
    private readonly LOCAL_TTL = 300_000;

    constructor(
        private readonly _redis: RedisService
    ) { }

    async get(key: string): Promise<string[] | null> {
        const normKey = normalizeForCache(key);
        const local = this.localCache.get(normKey);

        if (local && local.expires > Date.now()) {
            return local.tags;
        }

        if (local) {
            this.localCache.delete(normKey);
        }

        const redisData = await this._redis.get<string>(normKey);
        if (redisData) {
            const tags = JSON.parse(redisData);
            this.localCache.set(normKey, { tags, expires: Date.now() + this.LOCAL_TTL });
            return tags;
        }

        return null;
    }

    async set(key: string, tags: string[], ttlSeconds: number = this.LOCAL_TTL): Promise<void> {
        const normKey = normalizeForCache(key);

        this.setLocal(normKey, tags);
        this._redis.setEx(`tags:${normKey}`, ttlSeconds, JSON.stringify(tags))
            .catch(() => this.logger.warn('Redis set failed'));
    }

    private setLocal(key: string, tags: string[]): void {
        if (this.localCache.size >= this.LOCAL_MAX) {
            const firstKey = this.localCache.keys().next().value;
            if (firstKey) {
                this.localCache.delete(firstKey);
            }
        }

        this.localCache.set(key, {
            tags,
            expires: Date.now() + this.LOCAL_TTL
        });
    }
}
