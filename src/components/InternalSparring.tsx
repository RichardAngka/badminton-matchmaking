import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { SparringFormat, SparringPartai, SparringState } from '../types'
import { COURTS, FORMATS, assign, freeCourts, isReady, seedSparring, setScore, tally, winner } from '../sparring'
import { SPARRING_ID, fetchSparring, supabase, upsertSparring } from '../supabase'
import { useIsAdmin } from '../RoleContext'

const load = async () => (await fetchSparring()) ?? seedSparring()
const label = (p: SparringPartai) => `${p.kind} ${p.no}`
const names = (p: SparringPartai) => `${p.a.join(' / ')}  vs  ${p.b.join(' / ')}`

export function InternalSparring() {
  const isAdmin = useIsAdmin()
  const qc = useQueryClient()
  const [pick, setPick] = useState<string | null>(null)      // ready partai waiting for a court
  const [scoring, setScoring] = useState<string | null>(null) // partai whose score is being typed
  const [draft, setDraft] = useState<string[][]>([])
  const [err, setErr] = useState('')

  const { data: state } = useQuery({ queryKey: ['sparring'], queryFn: load })
  // Taps are written one at a time in tap order, so a slow early write can't land last.
  const mut = useMutation({ mutationFn: upsertSparring, scope: { id: 'sparring' }, onError: e => setErr(String(e)) })

  useEffect(() => {
    if (!supabase) return
    const ch = supabase.channel('sparring')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tournaments', filter: `id=eq.${SPARRING_ID}` },
        () => { if (!qc.isMutating()) qc.invalidateQueries({ queryKey: ['sparring'] }) })
      .subscribe()
    return () => { supabase?.removeChannel(ch) }
  }, [qc])

  if (!state) return <div className="im-loading">Memuat sparring…</div>

  // ponytail: whole-blob write per tap — one operator, so last-write-wins is fine.
  const save = async (f: (s: SparringState) => SparringState) => {
    if (!isAdmin) return
    await qc.cancelQueries({ queryKey: ['sparring'] })
    const cur = qc.getQueryData<SparringState>(['sparring']) ?? state
    try {
      const next = f(cur)
      qc.setQueryData(['sparring'], next)
      mut.mutate(next)
      setErr('')
    } catch (e) { setErr((e as Error).message) }
  }

  const toggle = (id: string, i: number) => save(s => ({
    ...s, partai: s.partai.map(p => p.id !== id || p.status !== 'waiting' ? p
      : { ...p, present: p.present.map((v, j) => j === i ? !v : v) as SparringPartai['present'] }),
  }))
  const setFormat = (format: SparringFormat) => save(s => ({ ...s, format }))

  const need = FORMATS[state.format].sets
  const startScore = (p: SparringPartai) => {
    setScoring(p.id)
    setDraft(Array.from({ length: need }, (_, i) => (p.sets?.[i] ?? ['', '']).map(String)))
  }
  const saveScore = () => {
    const sets = draft.filter(([a, b]) => a !== '' && b !== '').map(([a, b]) => [Number(a), Number(b)] as [number, number])
    if (!sets.length) return setErr('Isi skor dulu')
    save(s => setScore(s, scoring!, sets))
    setScoring(null)
  }

  const free = freeCourts(state)
  const byStatus = (st: SparringPartai['status']) => state.partai.filter(p => p.status === st)
  const ready = state.partai.filter(isReady)
  const waiting = byStatus('waiting').filter(p => !isReady(p))
  const t = tally(state)
  const playing = (c: string) => state.partai.find(p => p.status === 'playing' && p.court === c)

  return (
    <section className="ws-section">
      <div className="ws-head">
        <div className="ws-head-l"><h2>Sparring</h2>
          <span className="ws-head-sub">Uncrown vs PB SOR · {isAdmin ? 'ketuk nama untuk absen' : 'lihat saja'}</span></div>
        <span className="ws-pill">Uncrown {t.a} – {t.b} SOR</span>
      </div>

      <div className="im-segmented im-tabs" role="group" aria-label="Format">
        {(Object.keys(FORMATS) as SparringFormat[]).map(f => (
          <button key={f} className={`im-seg${state.format === f ? ' on' : ''}`} aria-pressed={state.format === f}
            onClick={() => setFormat(f)}><span className="im-tab-label">{FORMATS[f].label}</span></button>
        ))}
      </div>
      {err && <div className="im-empty" role="alert">{err}</div>}

      <div className="im-group">
        <div className="im-group-head"><span>Lapangan</span><span className="im-group-count short">{free.length} kosong</span></div>
        <div className="im-rows">
          {COURTS.map(c => {
            const p = playing(c)
            return (
              <div key={c} className="im-row" style={{ flexWrap: 'wrap' }}>
                <strong style={{ width: 28 }}>{c}</strong>
                {p ? <>
                  <span className="im-row-name">{label(p)} · {names(p)}</span>
                  {isAdmin && <button className="im-mini" onClick={() => startScore(p)}>Skor</button>}
                </> : <>
                  <span className="im-row-name">kosong</span>
                  {isAdmin && pick && <button className="im-mini" onClick={() => { save(s => assign(s, pick, c)); setPick(null) }}>Pakai {c}</button>}
                </>}
                {p && scoring === p.id && (
                  <div style={{ flexBasis: '100%', display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                    {draft.map((s, i) => (
                      <span key={i}>
                        <input className="im-row-input" inputMode="numeric" style={{ width: 48 }} value={s[0]} aria-label={`Set ${i + 1} Uncrown`}
                          onChange={e => setDraft(d => d.map((x, j) => j === i ? [e.target.value, x[1]] : x))} />
                        {' – '}
                        <input className="im-row-input" inputMode="numeric" style={{ width: 48 }} value={s[1]} aria-label={`Set ${i + 1} SOR`}
                          onChange={e => setDraft(d => d.map((x, j) => j === i ? [x[0], e.target.value] : x))} />
                      </span>
                    ))}
                    <button className="im-mini" onClick={saveScore}>Simpan</button>
                    <button className="im-mini" onClick={() => setScoring(null)}>Batal</button>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>

      <div className="im-group">
        <div className="im-group-head"><span>Siap main</span><span className="im-group-count ok">{ready.length}</span></div>
        {!ready.length && <div className="im-empty sm">Belum ada partai dengan 4 pemain lengkap.</div>}
        <div className="im-rows">
          {ready.map(p => (
            <button key={p.id} className={`im-row${pick === p.id ? ' on' : ''}`} aria-pressed={pick === p.id}
              disabled={!isAdmin} onClick={() => setPick(pick === p.id ? null : p.id)}>
              <span className="im-row-name"><strong>{label(p)}</strong> · {names(p)}</span>
              {pick === p.id && <span className="im-w">{free.length ? 'pilih lapangan ↑' : 'lapangan penuh'}</span>}
            </button>
          ))}
        </div>
      </div>

      <div className="im-group">
        <div className="im-group-head"><span>Menunggu</span><span className="im-group-count short">{waiting.length}</span></div>
        <div className="im-rows">
          {waiting.map(p => (
            <div key={p.id} className="im-row" style={{ flexWrap: 'wrap' }}>
              <strong style={{ width: 52 }}>{label(p)}</strong>
              {([p.a[0], p.a[1], p.b[0], p.b[1]]).map((n, i) => (
                <button key={i} className={`im-mini${p.present[i] ? ' on' : ''}`} aria-pressed={p.present[i]} disabled={!isAdmin}
                  style={p.present[i] ? { background: 'var(--green)', color: '#10100A', borderColor: 'var(--green)' } : undefined}
                  onClick={() => toggle(p.id, i)}>{p.present[i] ? '✓ ' : ''}{n}{i === 1 ? ' |' : ''}</button>
              ))}
            </div>
          ))}
        </div>
      </div>

      <div className="im-group">
        <div className="im-group-head"><span>Selesai</span><span className="im-group-count ok">{byStatus('done').length}</span></div>
        <div className="im-rows">
          {byStatus('done').map(p => {
            const w = winner(p, state.format)
            return (
              <div key={p.id} className="im-row">
                <span className="im-row-name"><strong>{label(p)}</strong> · {names(p)}</span>
                <span className="im-w">{p.sets?.map(s => s.join('-')).join(', ')} · {w === 'a' ? 'Uncrown' : w === 'b' ? 'SOR' : '?'}</span>
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
}
