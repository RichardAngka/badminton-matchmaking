import assert from 'node:assert/strict'
import { cleanSlug, fitWithin, slugFor } from './blog.ts'
import { GET, injectMeta } from '../api/post-meta.mts'
import { readFileSync } from 'node:fs'

assert.equal(slugFor('PB SOR Juara Sirnas Medan 2026', 0), 'pb-sor-juara-sirnas-medan-2026')
assert.equal(slugFor('Résultats: Ganda Putra!!', 0), 'resultats-ganda-putra')
assert.equal(slugFor('🏆 ', 36), 'post-10')                 // nothing left → time fallback
assert.equal(slugFor('a'.repeat(100), 0).length, 80)
// Hand-typed slugs: anything that would break /blog/<slug> is flattened; nothing usable → ''.
assert.equal(cleanSlug('Juara 2026/Medan?x#y'), 'juara-2026-medan-x-y')
assert.equal(cleanSlug('juara-sirnas'), 'juara-sirnas')
assert.equal(cleanSlug(' /?# '), '')

assert.deepEqual(fitWithin(4000, 3000, 1600), { w: 1600, h: 1200 })
assert.deepEqual(fitWithin(3000, 4000, 1600), { w: 1200, h: 1600 })
assert.deepEqual(fitWithin(800, 600, 1600), { w: 800, h: 600 })  // never upscaled

const page = '<html><head><title>PB SOR</title></head><body></body></html>'
const out = injectMeta(page, { title: 'Juara "A" & <B>', summary: null, cover_url: 'https://x/c.jpg' }, 'https://pbsor.org/blog/a')
assert.ok(out.includes('<title>Juara &quot;A&quot; &amp; &lt;B&gt; — PB SOR</title>'))
assert.ok(out.includes('property="og:image" content="https://x/c.jpg"'))
assert.ok(!out.includes('og:description'))
assert.ok(!out.includes('<B>'))
assert.ok(!injectMeta(page, { title: 'T', summary: 'S', cover_url: null }, 'u').includes('og:image'))

// GET: needs a built dist/index.html (npm run build). Supabase is stubbed.
const plain = readFileSync('dist/index.html', 'utf8')
process.env.VITE_SUPABASE_URL = 'https://db.example'
process.env.VITE_SUPABASE_PUBLISHABLE_KEY = 'k'
const realFetch = globalThis.fetch
const stub = (impl: () => Promise<Response>) => { globalThis.fetch = impl as typeof fetch }
const get = (slug: string) => GET(new Request(`https://pbsor.org/api/post-meta?slug=${encodeURIComponent(slug)}`))

stub(async () => Response.json([{ title: 'Juara Sirnas', summary: 'Dua gelar', cover_url: 'https://x/c.jpg' }]))
let res = await get('juara-sirnas')
assert.equal(res.status, 200)
let body = await res.text()
assert.ok(body.includes('content="Juara Sirnas"'))
assert.ok(body.includes('content="https://pbsor.org/blog/juara-sirnas"'))
assert.match(res.headers.get('content-type') ?? '', /text\/html/)

stub(async () => Response.json([]))                      // unknown or unpublished
res = await get('nope')
assert.equal(res.status, 200)
assert.equal(await res.text(), plain)

stub(async () => { throw new Error('down') })            // Supabase unreachable
res = await get('juara-sirnas')
assert.equal(res.status, 200)
assert.equal(await res.text(), plain)
// No dist/index.html next to the function (as on Vercel when includeFiles misses):
// fetch the shell from the site itself instead of crashing.
const here = process.cwd()
process.chdir('/tmp')
stub((async (u: string) => String(u).endsWith('/index.html') ? new Response(plain) : Response.json([])) as never)
res = await get('nope')
assert.equal(res.status, 200)
assert.equal(await res.text(), plain)
assert.equal(res.headers.get('x-shell'), 'fetch')
process.chdir(here)
globalThis.fetch = realFetch

console.log('ok')
