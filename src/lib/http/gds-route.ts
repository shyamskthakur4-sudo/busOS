import { NextResponse } from 'next/server';
import { ValidationError } from '@/lib/engine/errors';

export async function parseJsonBodyStrict(
  request: Request,
  options: { allowEmpty?: boolean } = {},
): Promise<unknown> {
  const rawText = await request.text();
  if (!rawText.trim()) {
    if (options.allowEmpty) {
      return {};
    }
    throw new ValidationError('Request body must be a valid JSON object');
  }
  try {
    return JSON.parse(rawText) as unknown;
  } catch {
    throw new ValidationError('Malformed JSON in request body');
  }
}

export function parseStrictIntegerParam(
  raw: string | null,
  paramName: string,
): number {
  if (raw === null || raw.trim() === '') {
    throw new ValidationError(`Query parameter "${paramName}" is required`);
  }
  if (!/^\d+$/.test(raw.trim())) {
    throw new ValidationError(`Query parameter "${paramName}" must be a non-negative integer`);
  }
  return Number(raw.trim());
}

export function gdsJsonResponse<T>(
  body: T,
  status: number,
  replayed?: boolean,
) {
  const headers: Record<string, string> = {};
  if (typeof replayed === 'boolean') {
    headers['X-Idempotency-Replayed'] = replayed ? 'true' : 'false';
  }
  return NextResponse.json(body, { status, headers });
}
