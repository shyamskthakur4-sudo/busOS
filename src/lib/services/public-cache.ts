import { cache } from 'react';
import {
  getPublicOperatorBySlug,
  type PublicOperatorProfile,
} from '@/lib/services/operators';
import { getD2cStorefrontCatalog } from '@/lib/services/public-booking';

const OPERATOR_CACHE_TTL_MS = 30_000;
const globalForPublicOpCache = globalThis as typeof globalThis & {
  __busosPublicOperatorCache?: Map<
    string,
    { operator: PublicOperatorProfile; expiresAt: number }
  >;
};

function getPublicOperatorMemoryCache() {
  if (!globalForPublicOpCache.__busosPublicOperatorCache) {
    globalForPublicOpCache.__busosPublicOperatorCache = new Map();
  }
  return globalForPublicOpCache.__busosPublicOperatorCache;
}

export const getCachedPublicOperatorBySlug = cache(async (slug: string) => {
  const key = slug.trim().toLowerCase();
  if (process.env.NODE_ENV !== 'test') {
    const hit = getPublicOperatorMemoryCache().get(key);
    if (hit && hit.expiresAt > Date.now()) {
      return hit.operator;
    }
  }
  const op = await getPublicOperatorBySlug(slug);
  if (op && process.env.NODE_ENV !== 'test') {
    getPublicOperatorMemoryCache().set(key, {
      operator: op,
      expiresAt: Date.now() + OPERATOR_CACHE_TTL_MS,
    });
  }
  return op;
});

export const getCachedD2cStorefrontCatalog = cache(async (slug: string) => {
  const operator = await getCachedPublicOperatorBySlug(slug);
  if (!operator) return null;
  return getD2cStorefrontCatalog(operator);
});
