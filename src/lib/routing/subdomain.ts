const RESERVED_SUBDOMAINS = new Set([
  'www',
  'app',
  'api',
  'admin',
  'dashboard',
  'agent',
  'crew',
  'gds',
  'static',
  'assets',
]);

const PLATFORM_SUFFIXES = [
  '.vercel.app',
  '.netlify.app',
  '.pages.dev',
  '.onrender.com',
  '.fly.dev',
];

const SLUG_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const IPV4_REGEX = /^\d{1,3}(?:\.\d{1,3}){3}$/;

const BYPASS_PREFIXES = [
  '/api/',
  '/_next/',
  '/dashboard',
  '/agent',
  '/crew',
  '/book/',
];

const BYPASS_EXACT = new Set([
  '/api',
  '/book',
  '/favicon.ico',
  '/robots.txt',
  '/sitemap.xml',
]);

function stripPortAndNormalizeHost(rawHost: string): string {
  const first = rawHost.split(',')[0]?.trim().toLowerCase() ?? '';
  if (!first) return '';
  if (first.startsWith('[')) {
    const closingIdx = first.indexOf(']');
    return closingIdx === -1 ? first : first.slice(0, closingIdx + 1);
  }
  const colonIdx = first.indexOf(':');
  return colonIdx === -1 ? first : first.slice(0, colonIdx);
}

/**
 * Extracts `<operatorSlug>` from `<operatorSlug>.<domain>` or `<operatorSlug>.localhost`.
 * Returns `null` for root hosts (`localhost`, `127.0.0.1`, `<rootDomain>`, `www.<rootDomain>`, etc.).
 */
export function extractOperatorSlugFromHost(
  rawHost: string | null | undefined,
  configuredRootDomain?: string | null,
): string | null {
  if (!rawHost) return null;
  const hostname = stripPortAndNormalizeHost(rawHost);
  if (!hostname) return null;

  if (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '[::1]' ||
    hostname.startsWith('[') ||
    IPV4_REGEX.test(hostname)
  ) {
    return null;
  }

  let candidateSlug: string | null = null;
  const normalizedRoot = configuredRootDomain
    ? stripPortAndNormalizeHost(configuredRootDomain)
    : '';

  if (normalizedRoot) {
    if (hostname === normalizedRoot || hostname === `www.${normalizedRoot}`) {
      return null;
    }
    const suffix = `.${normalizedRoot}`;
    if (hostname.endsWith(suffix)) {
      const prefix = hostname.slice(0, -suffix.length);
      if (!prefix.includes('.')) {
        candidateSlug = prefix;
      }
    }
  } else if (hostname.endsWith('.localhost')) {
    const prefix = hostname.slice(0, -'.localhost'.length);
    if (!prefix.includes('.')) {
      candidateSlug = prefix;
    }
  } else {
    if (PLATFORM_SUFFIXES.some((suffix) => hostname.endsWith(suffix))) {
      return null;
    }
    const labels = hostname.split('.');
    if (labels.length >= 3) {
      candidateSlug = labels[0] ?? null;
    }
  }

  if (!candidateSlug || RESERVED_SUBDOMAINS.has(candidateSlug)) {
    return null;
  }
  if (!SLUG_REGEX.test(candidateSlug)) {
    return null;
  }
  return candidateSlug;
}

export interface SubdomainRewriteDecision {
  operatorSlug: string;
  rewritePath: string;
}

/**
 * Resolves an internal rewrite target (`/book/<operatorSlug>...`) when a request arrives
 * via `<operatorSlug>.<domain>` or `<operatorSlug>.localhost`, keeping `/book/[operatorSlug]`
 * directly accessible on localhost and skipping API/dashboard/static routes.
 */
export function resolveSubdomainBookRewrite(params: {
  host: string | null | undefined;
  pathname: string;
  search?: string;
  rootDomain?: string | null;
}): SubdomainRewriteDecision | null {
  const operatorSlug = extractOperatorSlugFromHost(params.host, params.rootDomain);
  if (!operatorSlug) return null;

  const { pathname, search = '' } = params;
  if (
    BYPASS_EXACT.has(pathname) ||
    BYPASS_PREFIXES.some((prefix) => pathname.startsWith(prefix))
  ) {
    return null;
  }
  if (/\.[a-z0-9]+$/i.test(pathname)) {
    return null;
  }

  const normalizedPath = pathname === '/' ? '' : pathname;
  return {
    operatorSlug,
    rewritePath: `/book/${operatorSlug}${normalizedPath}${search}`,
  };
}
