export interface DeepLinkPayload {
  readonly raw: string;
  readonly scheme: string;
  readonly host: string;
  readonly pathname: string;
  readonly segments: readonly string[];
  readonly search: string;
  readonly query: Readonly<Record<string, string>>;
}

export interface DeepLinkRouteMatch {
  readonly pattern: string;
  readonly route: string;
  readonly params: Readonly<Record<string, string>>;
}

export interface DeepLinkDispatchResult {
  readonly handled: boolean;
  readonly route?: string;
  readonly error?: string;
}

export function parseDeepLink(
  raw: string,
  options?: { schemes?: readonly string[] }
): DeepLinkPayload | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }

  const scheme = url.protocol.replace(/:$/, '').toLowerCase();
  if (options?.schemes) {
    const allowed = options.schemes.map((value) => value.trim().replace(/:$/, '').toLowerCase());
    if (!allowed.includes(scheme)) return null;
  }

  let segments: string[];
  try {
    segments = url.pathname
      .split('/')
      .filter((segment) => segment.length > 0)
      .map((segment) => decodeURIComponent(segment));
  } catch {
    return null;
  }

  const query: Record<string, string> = {};
  url.searchParams.forEach((value, key) => {
    query[key] = value;
  });

  return {
    raw: trimmed,
    scheme,
    host: url.hostname.toLowerCase(),
    pathname: url.pathname,
    segments,
    search: url.search,
    query
  };
}

export function deepLinkRouteText(payload: Pick<DeepLinkPayload, 'host' | 'segments'>): string {
  const parts = [payload.host.trim(), ...payload.segments.map((segment) => segment.trim())]
    .flatMap((part) => part.split('/'))
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  return parts.join('/');
}

export function matchRoutePattern(
  pattern: string,
  route: string
): Readonly<Record<string, string>> | null {
  const patternSegments = pattern
    .split('/')
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0);
  const routeSegments = route
    .split('/')
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0);

  const parameterNames = new Set<string>();
  patternSegments.forEach((segment, index) => {
    if (segment === '*') {
      if (index !== patternSegments.length - 1) {
        throw new Error('Wildcard must be the last route segment');
      }
      return;
    }
    if (!segment.startsWith(':')) return;
    const optional = segment.endsWith('?');
    const name = optional ? segment.slice(1, -1) : segment.slice(1);
    if (!name) throw new Error(`Invalid route parameter: ${segment}`);
    if (optional && index !== patternSegments.length - 1) {
      throw new Error(`Optional parameter must be the last route segment: ${segment}`);
    }
    if (parameterNames.has(name)) throw new Error(`Duplicate route parameter: ${name}`);
    parameterNames.add(name);
  });

  const match = (
    patternIndex: number,
    routeIndex: number,
    params: Record<string, string>
  ): Record<string, string> | null => {
    if (patternIndex === patternSegments.length) {
      return routeIndex === routeSegments.length ? params : null;
    }
    const segment = patternSegments[patternIndex];
    if (segment === '*') {
      return { ...params, '*': routeSegments.slice(routeIndex).join('/') };
    }
    if (segment.startsWith(':')) {
      const optional = segment.endsWith('?');
      const name = optional ? segment.slice(1, -1) : segment.slice(1);
      if (routeIndex < routeSegments.length) {
        const matched = match(patternIndex + 1, routeIndex + 1, {
          ...params,
          [name]: routeSegments[routeIndex]
        });
        if (matched) return matched;
      }
      if (optional) return match(patternIndex + 1, routeIndex, params);
      return null;
    }
    if (routeSegments[routeIndex] !== segment) return null;
    return match(patternIndex + 1, routeIndex + 1, params);
  };

  return match(0, 0, {});
}
