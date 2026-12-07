import { Module } from "@nestjs/common";
import { TagCacheService } from "src/infra/tag-cache/tag-cache.service";
import { TAG_CACHE_SERVICE } from "src/infra/tag-cache/tokens";

@Module({
    providers: [
        TagCacheService,

        {
            provide: TAG_CACHE_SERVICE,
            useExisting: TagCacheService
        }
    ],
    exports: [TAG_CACHE_SERVICE]
})
export class TagCacheModule { }