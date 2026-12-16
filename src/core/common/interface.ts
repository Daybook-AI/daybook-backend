import { ResponseStatus } from '../enums/response-status.enum';

export interface IResponse<T = null> {
    status: ResponseStatus.Success | ResponseStatus.Failed;
    message: string;
    data?: T
}

export interface IApiResponse<T = null> {
    status: ResponseStatus.Success | ResponseStatus.Error;
    message: string;
    data: T;
}

export interface IBaseEntity {
    id: number;
    createdAt?: Date;
    updatedAt?: Date;
}