import { Transform, Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, Max, Min } from 'class-validator';
import { InsightCategory, InsightStatus } from 'generated/prisma/enums';

export class InsightPaginationDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit = 20;
}

export class ActiveInsightQueryDto extends InsightPaginationDto {
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value : undefined))
  @IsEnum(InsightCategory)
  category?: InsightCategory;
}

export class InsightHistoryQueryDto extends InsightPaginationDto {
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value : undefined))
  @IsEnum(InsightCategory)
  category?: InsightCategory;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value : undefined))
  @IsEnum(InsightStatus)
  status: InsightStatus = InsightStatus.RESOLVED;
}
