export function safeReturnTo(value: unknown, origin: string): string {
  if (typeof value !== 'string' || value.length > 2048 || !value.startsWith('/') || value.startsWith('//')) {
    return '/';
  }

  try {
    const target = new URL(value, origin);
    const pathname = decodeURIComponent(target.pathname);
    const invalid = [...value, ...pathname].some(char => char === '\\' || char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127);
    if (invalid || target.origin !== origin || pathname.startsWith('//') || pathname === '/api' || pathname.startsWith('/api/')) {
      return '/';
    }
    return target.pathname + target.search + target.hash;
  } catch {
    return '/';
  }
}
