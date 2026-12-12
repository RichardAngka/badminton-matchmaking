import assert from 'node:assert/strict'
import { pickApp } from './route.ts'

const landing = { app: 'landing', base: '' }
const home = { app: 'home' }
assert.deepEqual(pickApp('pbsor.org', '/'), landing)
assert.deepEqual(pickApp('pbsor.org', '/blog/'), landing)
assert.deepEqual(pickApp('pbsor.org', '/blog/juara-2026'), landing)
assert.deepEqual(pickApp('pbsor.org', '/blog/a/b'), home)
assert.deepEqual(pickApp('pbsor.org', '/admin/posts/x'), { app: 'blogAdmin', base: '/admin' })
assert.deepEqual(pickApp('pbsor.org', '/match/internal/absen'), { app: 'match', base: '/match' })
assert.deepEqual(pickApp('pbsor.org', '/matchday'), home)            // whole segment only
assert.deepEqual(pickApp('match.pbsor.org', '/history'), { app: 'match', base: '' })
assert.deepEqual(pickApp('match.pbsor.org', '/blog'), { app: 'match', base: '' })
assert.deepEqual(pickApp('sparring.pbsor.org', '/match'), { app: 'sparring', base: '' })
assert.deepEqual(pickApp('pbsor.org', '/sparring'), { app: 'sparring', base: '/sparring' })
assert.deepEqual(pickApp('pbsor.org', '/waiting-player'), home)

console.log('ok')
