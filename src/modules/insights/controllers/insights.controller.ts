import {
  Controller,
  Get,
  Inject,
  Param,
  ParseIntPipe,
  Query,
} from '@nestjs/common';
import { CurrentUser } from 'src/core/decorators/current-user.decorator';
import { INSIGHT_QUERY_SERVICE } from 'src/core/tokens/service.token';
import {
  ActiveInsightQueryDto,
  InsightHistoryQueryDto,
  InsightPaginationDto,
} from '../dtos/insight-query.dto';
import { IInsightQueryService } from '../interfaces/insight-query-service.interface';

@Controller('insights')
export class InsightsController {
  constructor(
    @Inject(INSIGHT_QUERY_SERVICE)
    private readonly queryService: IInsightQueryService,
  ) {}

  @Get('generation-status')
  findGenerationState(@CurrentUser('sub') userId: number) {
    return this.queryService.findGenerationState(Number(userId));
  }

  @Get('history')
  findHistory(
    @CurrentUser('sub') userId: number,
    @Query() query: InsightHistoryQueryDto,
  ) {
    return this.queryService.findHistory(
      Number(userId),
      query.page,
      query.limit,
      query.category,
      query.status,
    );
  }

  @Get('')
  findActive(
    @CurrentUser('sub') userId: number,
    @Query() query: ActiveInsightQueryDto,
  ) {
    return this.queryService.findActive(
      Number(userId),
      query.page,
      query.limit,
      query.category,
    );
  }

  @Get(':insightId')
  findDetail(
    @Param('insightId', ParseIntPipe)
    insightId: number,
    @CurrentUser('sub') userId: number,
  ) {
    return this.queryService.findDetail(Number(userId), insightId);
  }

  @Get(':insightId/evidence')
  findEvidence(
    @Param('insightId', ParseIntPipe)
    insightId: number,
    @CurrentUser('sub') userId: number,
    @Query() query: InsightPaginationDto,
  ) {
    return this.queryService.findEvidence(
      Number(userId),
      insightId,
      query.page,
      query.limit,
    );
  }
}
