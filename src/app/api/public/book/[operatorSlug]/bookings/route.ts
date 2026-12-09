import { NextResponse } from 'next/server';
import { apiErrorResponse } from '@/lib/http/api-response';
import { parseJsonBodyStrict } from '@/lib/http/gds-route';
import { confirmD2cPublicBooking, getPublicOperatorBySlug } from '@/lib/services';
import { d2cConfirmBookingRequestSchema } from '@/lib/validation';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ operatorSlug: string }> },
) {
  try {
    const { operatorSlug } = await params;
    const operator = await getPublicOperatorBySlug(operatorSlug);
    if (!operator) {
      return NextResponse.json(
        { error: 'Operator storefront not found', code: 'OPERATOR_NOT_FOUND' },
        { status: 404 },
      );
    }

    const body = await parseJsonBodyStrict(request);
    const parsed = d2cConfirmBookingRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message ?? 'Invalid booking checkout payload',
          code: 'VALIDATION_ERROR',
          issues: parsed.error.issues,
        },
        { status: 400 },
      );
    }

    const result = await confirmD2cPublicBooking({
      operatorId: operator.id,
      payload: parsed.data,
    });

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
