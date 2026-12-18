export class ApiError extends Error {
  constructor(
    message: string,
    readonly statusCode: number,
    readonly code = statusCode,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export const invalid = (message: string): ApiError => new ApiError(message, 422);
export const notFound = (message: string): ApiError => new ApiError(message, 404);
export const conflict = (message: string): ApiError => new ApiError(message, 409);

export class ProjectManifestMissingError extends ApiError {
  constructor() {
    super('项目配置文件 origamix.project.json 缺失，请恢复后重新打开', 422);
  }
}
