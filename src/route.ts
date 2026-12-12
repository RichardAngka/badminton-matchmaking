// Which app a host + path gets. No imports, so route.check.ts runs under node.

export type AppPick =
  | { app: 'match' | 'sparring' | 'blogAdmin' | 'landing'; base: string }
  | { app: 'home' }

const under = (path: string, base: string) => path === base || path.startsWith(base + '/')

export function pickApp(host: string, path: string): AppPick {
  // A subdomain owns its whole host, so these win over any path.
  if (host.startsWith('sparring.')) return { app: 'sparring', base: '' }
  if (host.startsWith('match.')) return { app: 'match', base: '' }
  if (under(path, '/sparring')) return { app: 'sparring', base: '/sparring' }
  if (under(path, '/match')) return { app: 'match', base: '/match' }
  if (under(path, '/admin')) return { app: 'blogAdmin', base: '/admin' }
  const p = path.replace(/\/+$/, '') || '/'
  if (p === '/' || p === '/rank' || p === '/blog' || /^\/blog\/[^/]+$/.test(p)) return { app: 'landing', base: '' }
  return { app: 'home' }
}
