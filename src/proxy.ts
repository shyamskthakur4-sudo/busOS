import { NextResponse, type NextRequest } from 'next/server';
import { resolveSubdomainBookRewrite } from '@/lib/routing/subdomain';

export function proxy(request: NextRequest) {
  const host =
    request.headers.get('x-forwarded-host') ?? request.headers.get('host');

  const decision = resolveSubdomainBookRewrite({
    host,
    pathname: request.nextUrl.pathname,
    search: request.nextUrl.search,
    rootDomain: process.env.NEXT_PUBLIC_ROOT_DOMAIN ?? null,
  });

  if (!decision) {
    return NextResponse.next();
  }

  const rewriteUrl = new URL(decision.rewritePath, request.url);
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-busos-subdomain-slug', decision.operatorSlug);

  return NextResponse.rewrite(rewriteUrl, {
    request: {
      headers: requestHeaders,
    },
  });
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
