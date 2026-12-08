import { BusOSError } from '@/lib/engine/errors';

export class CoachLayoutNotFoundError extends BusOSError {
  constructor(layoutId: string) {
    super(
      `Coach layout ${layoutId} was not found for this operator`,
      'COACH_LAYOUT_NOT_FOUND',
      404,
      { layoutId },
    );
  }
}

export class CoachLayoutInUseError extends BusOSError {
  constructor(layoutId: string) {
    super(
      'Cannot delete this coach layout because one or more routes or trips currently reference it',
      'COACH_LAYOUT_IN_USE',
      409,
      { layoutId },
    );
  }
}

export class RouteNotFoundError extends BusOSError {
  constructor(routeId: string) {
    super(
      `Route ${routeId} was not found for this operator`,
      'ROUTE_NOT_FOUND',
      404,
      { routeId },
    );
  }
}

export class RouteInUseError extends BusOSError {
  constructor(routeId: string) {
    super(
      'Cannot delete this route because one or more trips currently reference it',
      'ROUTE_IN_USE',
      409,
      { routeId },
    );
  }
}

export class DuplicateOperatorSlugError extends BusOSError {
  constructor(slug: string) {
    super(
      `Operator slug "${slug}" is already registered`,
      'DUPLICATE_OPERATOR_SLUG',
      409,
      { slug },
    );
  }
}

export class RouteInactiveError extends BusOSError {
  constructor(routeId: string) {
    super(
      'Cannot schedule trips for an inactive route. Activate the route first.',
      'ROUTE_INACTIVE',
      409,
      { routeId },
    );
  }
}
