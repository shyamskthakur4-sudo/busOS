import Link from 'next/link';
import { Suspense } from 'react';
import { TenantSetupCard } from '@/components/dashboard/tenant-guard';
import { FareMatrixEditor } from '@/components/fares/fare-matrix-editor';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { RouteNotFoundError } from '@/lib/services/errors';
import { getRouteFareMatrix } from '@/lib/services/fare-matrix';
import { resolveTenantSession } from '@/lib/tenant/session';
import { uuidSchema } from '@/lib/validation';

async function FareMatrixContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await resolveTenantSession();
  if (session.status !== 'ready') {
    return <TenantSetupCard session={session} />;
  }

  const { id } = await params;
  const parsedId = uuidSchema.safeParse(id);
  if (!parsedId.success) {
    return (
      <Card className="mx-auto max-w-lg border-slate-200 bg-white">
        <CardHeader>
          <CardTitle>Invalid Route Identifier</CardTitle>
          <CardDescription>The requested route ID is not a valid UUID.</CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild variant="outline" size="sm">
            <Link href="/dashboard/routes">← Back to Routes</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  let matrix = null;
  let routeNotFound = false;

  try {
    matrix = await getRouteFareMatrix({
      operatorId: session.operatorId,
      routeId: parsedId.data,
      userId: session.userId,
      userRole: session.userRole,
    });
  } catch (err) {
    if (err instanceof RouteNotFoundError) {
      routeNotFound = true;
    } else {
      throw err;
    }
  }

  if (routeNotFound || !matrix) {
    return (
      <Card className="mx-auto max-w-lg border-slate-200 bg-white">
        <CardHeader>
          <CardTitle>Route Not Found</CardTitle>
          <CardDescription>
            This route does not exist under active operator{' '}
            <strong>{session.operator.name}</strong> (or belongs to another tenant).
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild variant="outline" size="sm">
            <Link href="/dashboard/routes">← Back to Routes</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  const versionKey = `${session.operatorId}:${matrix.route.id}:${matrix.stops.map((s) => `${s.stopIndex}:${s.cityName}`).join('|')}`;
  return (
    <FareMatrixEditor
      key={versionKey}
      operatorName={session.operator.name}
      initialData={matrix}
    />
  );
}

export default function RouteFareMatrixPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-[1440px] space-y-4">
          <div className="h-10 w-80 animate-pulse rounded bg-slate-200" />
          <div className="h-32 animate-pulse rounded-lg border border-slate-200 bg-white" />
          <div className="h-96 animate-pulse rounded-lg border border-slate-200 bg-white" />
        </div>
      }
    >
      <FareMatrixContent params={params} />
    </Suspense>
  );
}
