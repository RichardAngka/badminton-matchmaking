import assert from 'node:assert/strict'
import { assign, COURTS, freeCourts, isReady, seedSparring, setScore, tally, unassign, winner } from './sparring.ts'

const s = seedSparring()
assert.equal(s.partai.filter(p => p.kind === 'MD').length, 30)
assert.equal(s.partai.filter(p => p.kind === 'WD').length, 5)
assert.equal(s.partai.find(p => p.id === 'MD6')!.a[1], 'Kevin Wilsen')
assert.deepEqual(COURTS, ['i1', 'i2', 'i3', 'j1', 'j2', 'j3'])

const ready = (id: string, n = 4) => ({
  ...s, partai: s.partai.map(p => p.id === id ? { ...p, present: [0, 1, 2, 3].map(i => i < n) as typeof p.present } : p),
})
assert.equal(isReady(ready('MD1', 3).partai[0]), false)
assert.equal(isReady(ready('MD1').partai[0]), true)

let t = assign(ready('MD1'), 'MD1', 'i1')
assert.equal(freeCourts(t).includes('i1'), false)
t = { ...t, partai: t.partai.map(p => p.id === 'MD2' ? { ...p, present: [true, true, true, true] } : p) }
assert.throws(() => assign(t, 'MD2', 'i1'))          // busy court
assert.throws(() => assign(t, 'MD3', 'i2'))          // not ready
assert.throws(() => assign(t, 'MD1', 'i2'))          // already playing

const w = (sets: [number, number][], f: Parameters<typeof winner>[1]) =>
  winner({ ...s.partai[0], sets }, f)
assert.equal(w([[21, 10], [18, 21]], '2x21'), null)
assert.equal(w([[21, 10], [21, 15]], '2x21'), 'a')
assert.equal(w([[21, 10], [18, 21], [15, 21]], 'rubber'), 'b')
assert.equal(w([[42, 30]], 'single42'), 'a')
// same stored sets, other format → other verdict, nothing mutated
assert.equal(w([[21, 10], [18, 21]], 'single42'), 'a')

t = setScore(t, 'MD1', [[21, 10], [21, 15]])
assert.equal(freeCourts(t).includes('i1'), true)     // score frees the court
assert.deepEqual(tally(t), { a: 1, b: 0 })
const u = unassign(assign(ready('MD1'), 'MD1', 'i2'), 'MD1')
assert.equal(freeCourts(u).includes('i2'), true)       // unassign frees the court
assert.equal(isReady(u.partai[0]), true)              // and puts it back in the ready list
console.log('ok')
