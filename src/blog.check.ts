import assert from 'node:assert/strict'
import { fitWithin, slugFor } from './blog.ts'
import { injectMeta } from '../api/post-meta.ts'

assert.equal(slugFor('PB SOR Juara Sirnas Medan 2026', 0), 'pb-sor-juara-sirnas-medan-2026')
assert.equal(slugFor('Résultats: Ganda Putra!!', 0), 'resultats-ganda-putra')
assert.equal(slugFor('🏆 ', 36), 'post-10')                 // nothing left → time fallback
assert.equal(slugFor('a'.repeat(100), 0).length, 80)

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

console.log('ok')
