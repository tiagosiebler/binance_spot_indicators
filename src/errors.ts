export interface ErrorSummary {
  message: string;
  status?: number;
  code?: string | number;
  data?: unknown;
  rateLimitLike: boolean;
}

export function summarizeError(error: unknown): ErrorSummary {
  if (typeof error !== 'object' || error === null) {
    return {
      message: String(error),
      rateLimitLike: false,
    };
  }

  const record = error as {
    message?: unknown;
    code?: unknown;
    response?: { status?: unknown; data?: unknown };
  };

  const status = typeof record.response?.status === 'number' ? record.response.status : undefined;
  const data = record.response?.data;
  const code = typeof record.code === 'string' || typeof record.code === 'number' ? record.code : undefined;
  const message = typeof record.message === 'string' ? record.message : JSON.stringify(error);

  return {
    message,
    ...(status !== undefined ? { status } : {}),
    ...(code !== undefined ? { code } : {}),
    ...(data !== undefined ? { data } : {}),
    rateLimitLike: status === 418 || status === 429 || code === -1003 || code === 'ECONNRESET',
  };
}
