import { HttpException } from '@nestjs/common';

// รูปแบบ error ของ REST API v1: { error: { code, message, details? } }
export class V1Error extends HttpException {
  constructor(status: number, readonly code: string, message: string, readonly details?: unknown) {
    super(message, status);
  }
}

const CODES: Record<number, string> = {
  400: 'bad_request',
  401: 'unauthorized',
  403: 'forbidden',
  404: 'not_found',
  413: 'payload_too_large',
  422: 'validation_failed',
};

export function v1ErrorBody(status: number, message: string, code?: string, details?: unknown) {
  return { error: { code: code || CODES[status] || 'server_error', message, ...(details ? { details } : {}) } };
}
