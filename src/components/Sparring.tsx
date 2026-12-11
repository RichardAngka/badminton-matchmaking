import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { SparringFormat, SparringPartai, SparringState } from '../types'
import { COURTS, FORMATS, assign, freeCourts, isReady, seedSparring, setScore, tally, unassign, winner } from '../sparring'
import { SPARRING_ID, fetchSparring, supabase, upsertSparring } from '../supabase'
import { useIsAdmin } from '../RoleContext'
import { shareStory } from '../sparringStory'
import '../sparring.css'

/** On sparring.<domain> the board owns the root; elsewhere it lives under /sparring. */
export const onSparringHost = window.location.hostname.startsWith('sparring.')
export const SPARRING_BASE = onSparringHost ? '' : '/sparring'

const load = async () => (await fetchSparring()) ?? seedSparring()
const label = (p: SparringPartai) => `${p.kind} ${p.no}`
const ROWS = [COURTS.slice(0, 3), COURTS.slice(3)]

export function Sparring() {
  const isAdmin = useIsAdmin()
  const qc = useQueryClient()
  const [open, setOpen] = useState<string | null>(null)     // partai in the score dialog
  const [draft, setDraft] = useState<string[][]>([])
  const [search, setSearch] = useState('')
  const [err, setErr] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)

  const { data: state } = useQuery({ queryKey: ['sparring'], queryFn: load })
  // Taps are written one at a time in tap order, so a slow early write can't land last.
  const mut = useMutation({
    mutationFn: upsertSparring, scope: { id: 'sparring' },
    onError: e => setErr(`Gagal menyimpan: ${(e as Error).message}. Cek koneksi lalu ketuk lagi.`),
  })

  useEffect(() => {
    if (!supabase) return
    const ch = supabase.channel('sparring')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tournaments', filter: `id=eq.${SPARRING_ID}` },
        () => { if (!qc.isMutating()) qc.invalidateQueries({ queryKey: ['sparring'] }) })
      .subscribe()
    return () => { supabase?.removeChannel(ch) }
  }, [qc])

  useEffect(() => {
    const d = dialog.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])

  if (!state) return <div className="sp sp-loading">Memuat papan sparring…</div>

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

  // Marks the given slots; if all of them are already in, unmarks them instead.
  const toggle = (id: string, slots: number[]) => save(s => ({
    ...s, partai: s.partai.map(p => {
      if (p.id !== id || p.status !== 'waiting') return p
      const on = !slots.every(i => p.present[i])
      return { ...p, present: p.present.map((v, j) => slots.includes(j) ? on : v) as SparringPartai['present'] }
    }),
  }))

  const need = FORMATS[state.format].sets
  const byId = (id: string | null) => state.partai.find(p => p.id === id)
  const openScore = (p: SparringPartai) => {
    if (!isAdmin) return
    setDraft(Array.from({ length: need }, (_, i) => (p.sets?.[i] ?? ['', '']).map(String)))
    setOpen(p.id)
  }
  const saveScore = (e: React.FormEvent) => {
    e.preventDefault()
    const sets = draft.filter(([a, b]) => a !== '' && b !== '').map(([a, b]) => [Number(a), Number(b)] as [number, number])
    if (!sets.length) return setErr('Isi minimal satu set sebelum menyimpan skor.')
    save(s => setScore(s, open!, sets))
    setOpen(null)
  }

  const free = freeCourts(state)
  const t = tally(state)
  const ready = state.partai.filter(isReady)
  const q = search.trim().toLowerCase()
  const waiting = state.partai.filter(p => p.status === 'waiting' && !isReady(p)
    && (!q || [...p.a, ...p.b].some(n => n.toLowerCase().includes(q))))
  const done = state.partai.filter(p => p.status === 'done')
  const live = (c: string) => state.partai.find(p => p.status === 'playing' && p.court === c)
  const scoring = byId(open)

  return (
    <div className="sp">
      <header className="sp-head">
        <h1 className="sp-board" aria-label={`Uncrown ${t.a}, PB SOR ${t.b}`}>
          <span className="sp-team">Uncrown</span>
          <span className="sp-tally"><b>{t.a}</b><i aria-hidden>–</i><b>{t.b}</b></span>
          <span className="sp-team">PB SOR</span>
        </h1>
        <p className="sp-meta">
          Friendly match di GOR Anugrah. {done.length} dari {state.partai.length} partai selesai, {6 - free.length} sedang main.
        </p>
        <div className="sp-format" role="group" aria-label="Format skor">
          {(Object.keys(FORMATS) as SparringFormat[]).map(f => (
            <button key={f} className={state.format === f ? 'on' : ''} aria-pressed={state.format === f}
              disabled={!isAdmin} onClick={() => save(s => ({ ...s, format: f }))}>{FORMATS[f].label}</button>
          ))}
        </div>
        <button className="sp-story" onClick={() => shareStory(state).catch(e => setErr((e as Error).message))}>
          Bagikan ke Story
        </button>
        {!isAdmin && <a className="sp-login" href={`${SPARRING_BASE}/login`}>Masuk sebagai admin untuk mengisi</a>}
      </header>

      {err && <p className="sp-err" role="alert">{err}</p>}

      <section className="sp-sec" aria-labelledby="sp-courts">
        <div className="sp-sec-head">
          <h2 id="sp-courts">Lapangan</h2>
          <span>{free.length} kosong</span>
        </div>
        <div className="sp-hall">
          {ROWS.map(row => (
            <div key={row[0]} className="sp-courtrow">
              {row.map(c => {
                const p = live(c)
                return (
                  <button key={c} className={`sp-court${p ? ' live' : ''}`} disabled={!isAdmin || !p}
                    aria-label={p ? `${c}: ${label(p)}, ketuk untuk isi skor` : `${c} kosong`}
                    onClick={() => p && openScore(p)}>
                    <span className="sp-court-id">{c}</span>
                    {p ? <>
                      <span className="sp-court-partai">{label(p)}</span>
                      <span className="sp-half">{p.a.join(' / ')}</span>
                      <span className="sp-net" aria-hidden />
                      <span className="sp-half">{p.b.join(' / ')}</span>
                    </> : <span className="sp-court-free">Kosong</span>}
                  </button>
                )
              })}
            </div>
          ))}
        </div>
      </section>

      <section className="sp-sec" aria-labelledby="sp-ready">
        <div className="sp-sec-head">
          <h2 id="sp-ready">Siap main</h2>
          <span>{ready.length}</span>
        </div>
        {!ready.length && <p className="sp-empty">Partai muncul di sini begitu keempat pemainnya hadir.</p>}
        <ul className="sp-ready">
          {ready.map(p => (
            <li key={p.id}>
              <span className="sp-no">{label(p)}</span>
              {isAdmin ? (
                /* Names stay tappable here: unmarking one sends the partai back to Absen. */
                <span className="sp-pairline sp-chips">
                  {[...p.a, ...p.b].map((n, i) => (
                    <span key={i} className="sp-chipwrap">
                      {i === 2 && <em>vs</em>}
                      <button className="sp-chip" aria-pressed="true" aria-label={`${n} hadir, ketuk untuk batalkan`}
                        onClick={() => toggle(p.id, [i])}>{n}</button>
                    </span>
                  ))}
                </span>
              ) : <span className="sp-pairline">{p.a.join(' / ')} <em>vs</em> {p.b.join(' / ')}</span>}
              {isAdmin && (
                <span className="sp-put" role="group" aria-label={`Taruh ${label(p)} di lapangan`}>
                  {free.length ? free.map(c => (
                    <button key={c} aria-label={`Taruh ${label(p)} di ${c}`} onClick={() => save(s => assign(s, p.id, c))}>{c}</button>
                  )) : <span className="sp-full">Lapangan penuh</span>}
                </span>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section className="sp-sec" aria-labelledby="sp-absen">
        <div className="sp-sec-head">
          <h2 id="sp-absen">Absen</h2>
          <span>{waiting.length} partai belum lengkap</span>
        </div>
        <input className="sp-search" type="search" placeholder="Cari nama pemain" aria-label="Cari nama pemain"
          value={search} onChange={e => setSearch(e.target.value)} />
        {!waiting.length && <p className="sp-empty">{q ? 'Tidak ada pemain dengan nama itu.' : 'Semua partai sudah lengkap.'}</p>}
        <ul className="sp-absen">
          {waiting.map(p => (
            <li key={p.id}>
              <span className="sp-no">{label(p)}</span>
              {([[0, 1], [2, 3]] as const).map((side, k) => (
                <div key={k} className="sp-pair" aria-label={k ? 'PB SOR' : 'Uncrown'}>
                  {side.map(i => {
                    const n = [...p.a, ...p.b][i]
                    return (
                      <button key={i} className={p.present[i] ? 'here' : ''} aria-pressed={p.present[i]}
                        disabled={!isAdmin} onClick={() => { toggle(p.id, [i]); if (q) setSearch('') }}>{n}</button>
                    )
                  })}
                  {isAdmin && (
                    <button className={`sp-both${side.every(i => p.present[i]) ? ' here' : ''}`}
                      aria-label={`${side.every(i => p.present[i]) ? 'Batalkan' : 'Tandai'} keduanya hadir: ${side.map(i => [...p.a, ...p.b][i]).join(' dan ')}`}
                      onClick={() => { toggle(p.id, [...side]); if (q) setSearch('') }}>✓✓</button>
                  )}
                </div>
              ))}
              <span className="sp-count">{p.present.filter(Boolean).length}/4</span>
            </li>
          ))}
        </ul>
      </section>

      {!!done.length && (
        <section className="sp-sec" aria-labelledby="sp-done">
          <div className="sp-sec-head">
            <h2 id="sp-done">Selesai</h2>
            <span>{done.length}</span>
          </div>
          <ul className="sp-done">
            {done.map(p => {
              const w = winner(p, state.format)
              return (
                <li key={p.id}>
                  <button disabled={!isAdmin} onClick={() => openScore(p)} aria-label={`${label(p)}, ubah skor`}>
                    <span className="sp-no">{label(p)}</span>
                    <span className={`sp-side${w === 'a' ? ' won' : ''}`}>{p.a.join(' / ')}</span>
                    <span className="sp-sets">{p.sets?.map(s => s.join('–')).join('  ')}</span>
                    <span className={`sp-side${w === 'b' ? ' won' : ''}`}>{p.b.join(' / ')}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        </section>
      )}

      <dialog ref={dialog} className="sp-dialog" onClose={() => setOpen(null)}>
        {scoring && (
          <form onSubmit={saveScore}>
            <h3>{label(scoring)}{scoring.court && scoring.status === 'playing' ? ` di ${scoring.court}` : ''}</h3>
            <div className="sp-scoregrid">
              <span />
              <span className="sp-scorehead">{scoring.a.join(' / ')}</span>
              <span className="sp-scorehead">{scoring.b.join(' / ')}</span>
              {draft.map((s, i) => (
                <div key={i} className="sp-setrow">
                  <span>{need === 1 ? 'Poin' : `Set ${i + 1}`}</span>
                  {[0, 1].map(k => (
                    <input key={k} inputMode="numeric" pattern="[0-9]*" value={s[k]} autoFocus={i === 0 && k === 0}
                      aria-label={`${need === 1 ? 'Poin' : `Set ${i + 1}`} ${k ? 'PB SOR' : 'Uncrown'}`}
                      onChange={e => setDraft(d => d.map((x, j) => j === i ? (k ? [x[0], e.target.value] : [e.target.value, x[1]]) : x))} />
                  ))}
                </div>
              ))}
            </div>
            <div className="sp-actions">
              <button type="submit" className="primary">Simpan skor</button>
              {scoring.status === 'playing' && (
                <button type="button" onClick={() => { save(s => unassign(s, scoring.id)); setOpen(null) }}>
                  Kembalikan ke siap main
                </button>
              )}
              <button type="button" onClick={() => setOpen(null)}>Tutup</button>
            </div>
          </form>
        )}
      </dialog>
    </div>
  )
}
