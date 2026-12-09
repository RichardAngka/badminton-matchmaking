import { useState, useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  loadStateForDate, persistState, getActiveCourts, getActiveMatchMap, DEFAULT_STATE,
} from './store'
import { listRemoteSessions, supabase } from './supabase'
import { bestPairing, findTopFour, type Rec } from './matchmaker'
import { useStats, winProb, type Met, type Power } from './ratings'
import type { AppState, Match, Player, PlayerStatus, TimeSlot } from './types'
import { CourtCard } from './components/CourtCard'
import { LedgerPanel } from './components/LedgerPanel'
import { PlayerPanel, TYPE_COLOR, teamType } from './components/PlayerPanel'
import { CalendarPicker } from './components/CalendarPicker'
import { InternalMatch } from './components/InternalMatch'
import { InternalPlayers } from './components/InternalPlayers'
import { InternalBracket } from './components/InternalBracket'
import { InternalLineup } from './components/InternalLineup'
import { InternalAbsen } from './components/InternalAbsen'
import { InternalRundown } from './components/InternalRundown'
import { InternalSparring } from './components/InternalSparring'
import { matchCostByPlayer, playerTotal } from './ledgerMath'
import { useCaptainTeam, useIsAdmin } from './RoleContext'
import { clickable, useDialog } from './ui'

const INTERNAL_TABS: [string, string][] = [
  ['/internal', 'Tim'],
  ['/internal/player', 'Roster'],
  ['/internal/tournament', 'Bagan'],
  ['/internal/lineup', 'Line-up'],
  ['/internal/jadwal', 'Jadwal'],
  ['/internal/absen', 'Absen'],  // admin + captains, filtered at render
  ['/internal/sparring', 'Sparring'],
]

const TODAY = new Date().toLocaleDateString('en-CA')  // YYYY-MM-DD, valid for date column

export function App() {
  const qc = useQueryClient()
  const [selectedDate, setSelectedDate] = useState(TODAY)
  const [pickingDate, setPickingDate] = useState(false)
  const [configOpen, setConfigOpen] = useState(false)
  const [queueOpen, setQueueOpen] = useState(false)
  const [editingQueueIdx, setEditingQueueIdx] = useState<number | null>(null)
  const [logoError, setLogoError] = useState(false)
  const [editingMatch, setEditingMatch] = useState<{ id: string; bola: number; scoreL: string; scoreR: string } | null>(null)
  const [ledgerOpen, setLedgerOpen] = useState(false)
  const [assignQueueIdx, setAssignQueueIdx] = useState<number | null>(null)
  // Snapshot taken on open: re-ranking on every realtime save would shuffle the cards under a finger.
  const [recs, setRecs] = useState<Rec[] | null>(null)
  const [waitingTab, setWaitingTab] = useState<'menunggu' | 'antrian'>('menunggu')
  const { pathname } = useLocation()
  const navigate = useNavigate()
  type Tab = 'lapangan' | 'menunggu' | 'antrian' | 'riwayat' | 'pemain' | 'internal'
  const ROUTE_TAB: Record<string, Tab> = {
    '/': 'lapangan',
    '/waiting-player': 'menunggu',
    '/waiting-list': 'antrian',
    '/history': 'riwayat',
    '/player': 'pemain',
    '/internal': 'internal',
    '/internal-match': 'internal',  // old link, same page as /internal
    '/internal/player': 'internal',
    '/internal/tournament': 'internal',
    '/internal/lineup': 'internal',
    '/internal/jadwal': 'internal',
    '/internal/absen': 'internal',
    '/internal/sparring': 'internal',
  }
  const TAB_ROUTE: Record<Tab, string> = {
    lapangan: '/',
    menunggu: '/waiting-player',
    antrian: '/waiting-list',
    riwayat: '/history',
    pemain: '/player',
    internal: '/internal',
  }
  const mainTab: Tab = ROUTE_TAB[pathname] ?? 'lapangan'
  const tabPath = pathname === '/internal-match' ? '/internal' : pathname
  // An unknown path inside the tool falls back to the courts; the URL is
  // corrected to match rather than left pointing at a page that is not there.
  const known = pathname in ROUTE_TAB
  useEffect(() => { if (!known) navigate('/', { replace: true }) }, [known, navigate])
  const setMainTab = (tab: Tab) => navigate(TAB_ROUTE[tab])

  const anyModalOpen = queueOpen || recs !== null || editingQueueIdx !== null || assignQueueIdx !== null || configOpen || editingMatch !== null || ledgerOpen
  useEffect(() => {
    document.body.style.overflow = anyModalOpen ? 'hidden' : ''
  }, [anyModalOpen])

  const isAdmin = useIsAdmin()
  const captainTeam = useCaptainTeam()
  // ponytail: "signed in" = has a role; a role-less account sees "Masuk", which
  // still signs it out first, so the button is never a dead end.
  const signedIn = isAdmin || captainTeam !== null
  const signOutToLogin = () => (supabase?.auth.signOut() ?? Promise.resolve()).then(() => navigate('/login'))
  const isHistorical = selectedDate !== TODAY

  // Main state query — keyed by date so switching sessions re-fetches cleanly
  const { data: state = DEFAULT_STATE } = useQuery({
    queryKey: ['state', selectedDate],
    queryFn: () => loadStateForDate(selectedDate),
    staleTime: isHistorical ? Infinity : 30_000,
    // Fallback poll every 60s in case Realtime WebSocket drops
    refetchInterval: isHistorical ? false : 60_000,
  })

  // Supabase Realtime: invalidate cache the moment any other client saves changes
  useEffect(() => {
    if (!supabase || isHistorical) return
    const channel = supabase
      .channel(`session-${selectedDate}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'sessions', filter: `session_date=eq.${selectedDate}` },
        () => { qc.invalidateQueries({ queryKey: ['state', selectedDate] }) },
      )
      .subscribe()
    return () => { supabase?.removeChannel(channel) }
  }, [selectedDate, isHistorical, qc])

  // Session list from Supabase for the history picker
  const { data: sessions = [], status: dbStatus } = useQuery({
    queryKey: ['sessions'],
    queryFn: listRemoteSessions,
    staleTime: 60_000,
    enabled: !!supabase,
  })

  const mut = useMutation({
    mutationFn: (s: AppState) => persistState(selectedDate, s),
    onSuccess: s => qc.setQueryData(['state', selectedDate], s),
  })

  const { power, met } = useStats(state, selectedDate, isAdmin)

  const activeCourts   = getActiveCourts(state)
  const activeMatchMap = getActiveMatchMap(state)
  const allCourtIds    = Array.from({ length: activeCourts }, (_, i) => i + 1)
  const freeCourts     = allCourtIds.filter(id => !activeMatchMap.has(id))
  const queuedIds      = new Set((state.pregenerated ?? []).flat())
  const waitingPlayers = state.players.filter(p => p.status === 'Waiting')
  const waitingQueued  = [...waitingPlayers].filter(p => queuedIds.has(p.id))
  const waitingInQueue = [...waitingPlayers].filter(p => p.gamesPlayed > 0 && !queuedIds.has(p.id)).sort((a, b) => (a.restingSince ?? 0) - (b.restingSince ?? 0))
  const waitingNotYet  = waitingPlayers.filter(p => p.gamesPlayed === 0 && !queuedIds.has(p.id))
  // ponytail: include Playing players so machine can pre-queue full rotation; auto-start skips them until they're Waiting
  const availableForQueue = state.players.filter(p => p.status !== 'Left' && !queuedIds.has(p.id))
  const activePlayers  = state.players.filter(p => p.status !== 'Left').length

  const now    = new Date()
  const hhmm   = `${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}`
  const slot   = state.timeSlots.find(s => hhmm >= s.start && hhmm < s.end)

  function addToQueue(four: [string, string, string, string]) {
    if (!isAdmin) return
    mut.mutate({ ...state, pregenerated: [...(state.pregenerated ?? []), four] })
  }

  function removeFromQueue(idx: number) {
    if (!isAdmin) return
    mut.mutate({ ...state, pregenerated: (state.pregenerated ?? []).filter((_, i) => i !== idx) })
  }

  function replaceInQueue(idx: number, four: [string, string, string, string]) {
    if (!isAdmin) return
    mut.mutate({ ...state, pregenerated: (state.pregenerated ?? []).map((item, i) => i === idx ? four : item) })
  }

  function openRecs() {
    if (!isAdmin) return
    setRecs(findTopFour(availableForQueue, met, power))
  }

  function startFromQueue(queueIdx: number, courtId: number) {
    if (!isAdmin) return
    const queue = state.pregenerated ?? []
    const four = queue[queueIdx]
      ?.map(id => state.players.find(p => p.id === id && p.status === 'Waiting'))
      .filter((p): p is Player => !!p)
    if (!four || four.length !== 4) return
    const matchNum = state.matchCounter + 1
    mut.mutate({
      ...state,
      matchCounter: matchNum,
      pregenerated: queue.filter((_, i) => i !== queueIdx),
      matches: [...state.matches, {
        id: crypto.randomUUID(),
        matchNumber: matchNum,
        courtId,
        team1: [four[0].id, four[1].id],
        team2: [four[2].id, four[3].id],
        startTime: Date.now(),
      }],
      players: state.players.map(p =>
        four!.find(f => f.id === p.id) ? { ...p, status: 'Playing' as PlayerStatus } : p
      ),
    })
  }

  function editMatch(matchId: string, shuttlesUsed: number, score: string) {
    if (!isAdmin) return
    const match = state.matches.find(m => m.id === matchId)!
    const oldCost = Math.round(((match.shuttlesUsed ?? 0) * state.shuttlePrice) / 4)
    const newCost = Math.round((shuttlesUsed * state.shuttlePrice) / 4)
    const delta = newCost - oldCost
    const playerIds = new Set([...match.team1, ...match.team2])
    mut.mutate({
      ...state,
      matches: state.matches.map(m =>
        m.id === matchId ? { ...m, shuttlesUsed, score } : m
      ),
      players: delta === 0 ? state.players : state.players.map(p =>
        playerIds.has(p.id) ? { ...p, totalCost: p.totalCost + delta } : p
      ),
    })
    setEditingMatch(null)
  }

  function deleteMatch(matchId: string) {
    if (!isAdmin) return
    if (!confirm('Hapus match ini? Biaya bola dikembalikan ke keempat pemain dan jumlah main mereka turun satu.')) return
    const match = state.matches.find(m => m.id === matchId)!
    const cost = Math.round(((match.shuttlesUsed ?? 0) * state.shuttlePrice) / 4)
    const playerIds = new Set([...match.team1, ...match.team2])
    mut.mutate({
      ...state,
      matchCounter: state.matchCounter - 1,
      matches: closeMatchNumberGap(state.matches.filter(m => m.id !== matchId), match.matchNumber),
      players: state.players.map(p =>
        playerIds.has(p.id) ? { ...p, totalCost: p.totalCost - cost, gamesPlayed: p.gamesPlayed - 1 } : p
      ),
    })
    setEditingMatch(null)
  }

  function cancelMatch(matchId: string) {
    if (isHistorical || !isAdmin) return
    if (!confirm('Batalkan match ini? Keempat pemain kembali menunggu dan tidak dihitung main.')) return
    const match = state.matches.find(m => m.id === matchId)!
    const playerIds = new Set([...match.team1, ...match.team2])
    mut.mutate({
      ...state,
      matchCounter: state.matchCounter - 1,
      matches: closeMatchNumberGap(state.matches.filter(m => m.id !== matchId), match.matchNumber),
      players: state.players.map(p =>
        playerIds.has(p.id) ? { ...p, status: 'Waiting' as PlayerStatus } : p
      ),
    })
  }

  function editMatchPlayers(matchId: string, team1: [string, string], team2: [string, string]) {
    if (!isAdmin) return
    const match = state.matches.find(m => m.id === matchId)!
    const oldIds = new Set([...match.team1, ...match.team2])
    const newIds = new Set([...team1, ...team2])
    mut.mutate({
      ...state,
      matches: state.matches.map(m => m.id === matchId ? { ...m, team1, team2 } : m),
      players: state.players.map(p => {
        if (oldIds.has(p.id) && !newIds.has(p.id)) return { ...p, status: 'Waiting' as PlayerStatus }
        if (!oldIds.has(p.id) && newIds.has(p.id)) return { ...p, status: 'Playing' as PlayerStatus }
        return p
      }),
    })
  }

  function endMatch(matchId: string, shuttlesUsed: number, score: string) {
    if (!isAdmin) return
    const match = state.matches.find(m => m.id === matchId)!
    const costPerPlayer = Math.round((shuttlesUsed * state.shuttlePrice) / 4)
    const playerIds = new Set([...match.team1, ...match.team2])
    mut.mutate({
      ...state,
      matches: state.matches.map(m =>
        m.id === matchId ? { ...m, endTime: Date.now(), shuttlesUsed, score } : m
      ),
      players: state.players.map(p =>
        playerIds.has(p.id)
          ? { ...p, status: 'Waiting' as PlayerStatus, restingSince: Date.now(), totalCost: p.totalCost + costPerPlayer, gamesPlayed: p.gamesPlayed + 1 }
          : p
      ),
    })
  }

  // Sessions for picker: always show today first, then past (from Supabase)

  const finished = state.matches.filter(m => m.endTime)
  const fmtDate = `${selectedDate.slice(8)}/${selectedDate.slice(5,7)}/${selectedDate.slice(2,4)}`
  const TAB_META: Record<typeof mainTab, { title: string; sub: string }> = {
    lapangan: { title: 'Papan Main', sub: 'Lapangan yang jalan dan match yang baru selesai' },
    menunggu: { title: 'Menunggu', sub: 'Pemain yang siap masuk antrian' },
    antrian:  { title: 'Antrian', sub: 'Match yang sudah disusun, belum jalan' },
    riwayat:  { title: 'Riwayat', sub: 'Match yang selesai hari ini' },
    pemain:   { title: 'Pemain', sub: 'Check-in, check-out, dan data pemain' },
    internal: { title: 'Internal', sub: 'Turnamen internal — 80 pemain, 4 tim' },
  }
  const meta = TAB_META[mainTab]
  const nm = (id: string) => state.players.find(p => p.id === id)?.name ?? '?'
  const fmtDur = (ms: number) => { const s = Math.floor(ms / 1000); return `${String(Math.floor(s / 60)).padStart(2,'0')}:${String(s % 60).padStart(2,'0')}` }

  return (
    <>
    <div className="app-shell">
      {/* ── Sidebar ── */}
      <aside className="sidebar">
        <div className="sidebar-brand">
          {logoError
            ? <div className="brand-logo-fallback">SOR</div>
            : <img className="brand-logo" src="/Logo PB SOR.png" alt="PB. SOR" onError={() => setLogoError(true)} />}
          <div className="brand-text">
            <span className="brand-name">PB SOR</span>
            <span className="brand-sub">Matchmaking</span>
          </div>
        </div>
        <nav className="sidebar-nav">
          <button className={`nav-item${mainTab === 'lapangan' ? ' active' : ''}`} onClick={() => setMainTab('lapangan')}>
            <Icon name="grid" /><span>Papan Main</span>
            {activeMatchMap.size > 0 && <span className="nav-count">{activeMatchMap.size}</span>}
          </button>
          <button className={`nav-item${mainTab === 'menunggu' ? ' active' : ''}`} onClick={() => setMainTab('menunggu')}>
            <Icon name="clock" /><span>Menunggu</span>
            {waitingPlayers.length > 0 && <span className="nav-count">{waitingPlayers.length}</span>}
          </button>
          <button className={`nav-item${mainTab === 'antrian' ? ' active' : ''}`} onClick={() => setMainTab('antrian')}>
            <Icon name="bolt" /><span>Antrian</span>
            {(state.pregenerated ?? []).length > 0 && <span className="nav-count">{(state.pregenerated ?? []).length}</span>}
          </button>
          <button className={`nav-item${mainTab === 'riwayat' ? ' active' : ''}`} onClick={() => setMainTab('riwayat')}>
            <Icon name="history" /><span>Riwayat</span>
            {finished.length > 0 && <span className="nav-count">{finished.length}</span>}
          </button>
          <button className={`nav-item${mainTab === 'pemain' ? ' active' : ''}`} onClick={() => setMainTab('pemain')}>
            <Icon name="users" /><span>Pemain</span>
            {state.players.filter(p => p.status !== 'Left').length > 0 && <span className="nav-count">{state.players.filter(p => p.status !== 'Left').length}</span>}
          </button>
          {/* The roster behind /rank — photos, numbers, names. Admin-only: the
              rest of the internal tool stays behind the hidden entry below. */}
          {isAdmin && (
            <button className={`nav-item nav-desk${pathname === '/internal/player' ? ' active' : ''}`}
              onClick={() => navigate('/internal/player')}>
              <Icon name="flag" /><span>Ranking</span>
            </button>
          )}
          {/* ponytail: hidden entry — only shows once you've typed /admin/internal */}
          {mainTab === 'internal' && (
            <button className={`nav-item nav-desk${pathname !== '/internal/player' ? ' active' : ''}`}
              onClick={() => setMainTab('internal')}>
              <Icon name="trophy" /><span>Internal</span>
            </button>
          )}
        </nav>
        <div className="sidebar-foot">
          <button className="nav-item" style={{ color: 'var(--muted)' }}
            onClick={signOutToLogin} title={signedIn ? 'Keluar' : 'Masuk'}>
            <Icon name="logout" /><span>{signedIn ? 'Keluar' : 'Masuk'}</span>
          </button>
        </div>
      </aside>

      {/* ── Workspace ── */}
      <div className="workspace">
        <header className="topbar">
          <div className="topbar-title">
            <h1>{meta.title}</h1>
            <span className="topbar-sub">{meta.sub}</span>
          </div>
          <div className="topbar-actions">
            <div style={{ position: 'relative' }}>
              <button className="chip-btn" onClick={() => setPickingDate(true)}
                aria-label="Pilih tanggal sesi" aria-expanded={pickingDate}>
                <Icon name="calendar" />
                <span className="full-date">{selectedDate === TODAY ? 'Hari ini' : fmtDate}</span>
              </button>
              {pickingDate && (
                <CalendarPicker value={selectedDate} onSelect={setSelectedDate} onClose={() => setPickingDate(false)} />
              )}
            </div>
            <div className="player-count-badge" title="Lihat daftar pemain"
              aria-label={`${activePlayers} dari ${state.targetPlayers} pemain hadir. Lihat daftar pemain.`}
              {...clickable(() => setMainTab('pemain'))}>
              <strong>{activePlayers}</strong> / {state.targetPlayers}
            </div>
            <SaveStatus
              failed={mut.isError}
              saving={mut.isPending}
              onRetry={() => mut.variables && mut.mutate(mut.variables)}
              connected={!supabase ? 'local' : dbStatus === 'error' ? 'off' : dbStatus === 'success' ? 'on' : 'pending'}
            />
            <button className="icon-btn" onClick={() => setLedgerOpen(true)}
              aria-label="Buka kas hari ini" title="Kas hari ini"><Icon name="wallet" /></button>
            {isAdmin && <button className="icon-btn" onClick={() => setConfigOpen(true)}
              aria-label="Buka konfigurasi sesi" title="Konfigurasi sesi"><Icon name="gear" /></button>}
            {/* The bottom bar keeps the five court tabs; Ranking moves up here
                on phones, and Internal needs no slot — its own sub-tabs show. */}
            {isAdmin && (
              <button className="icon-btn sidebar-foot-mobile" onClick={() => navigate('/internal/player')}
                aria-label="Ranking" title="Ranking"
                aria-current={pathname === '/internal/player' ? 'page' : undefined}>
                <Icon name="flag" />
              </button>
            )}
            <button className="icon-btn sidebar-foot-mobile" aria-label={signedIn ? 'Keluar' : 'Masuk'}
              title={signedIn ? 'Keluar' : 'Masuk'} onClick={signOutToLogin}>
              <Icon name="logout" />
            </button>
            {/* A button that can never be enabled is noise, so captains and
                viewers simply do not see it. */}
            {isAdmin && (
              <button className="btn btn-ghost new-match-btn" onClick={() => setQueueOpen(true)}>
                <Icon name="plus" /> Match baru
              </button>
            )}
          </div>
        </header>

        <div className="workspace-body">
          {/* Looking at a past date changes what every button does, so say so
              once at the top and put the way back right next to it. */}
          {isHistorical && (
            <div className="notice">
              <span>
                Ini sesi {fmtDate}.{' '}
                {isAdmin ? 'Yang Anda ubah tersimpan ke tanggal itu, bukan ke hari ini.' : 'Hanya bisa dilihat.'}
              </span>
              <button className="btn btn-ghost btn-sm" onClick={() => setSelectedDate(TODAY)}>
                Kembali ke hari ini
              </button>
            </div>
          )}

          {isAdmin && (mainTab === 'lapangan' || mainTab === 'antrian') && (
            <div className="controls-bar">
              <button
                className="btn btn-ghost btn-sm"
                onClick={openRecs}
                disabled={availableForQueue.length < 4}
                title={availableForQueue.length < 4
                  ? `Perlu 4 pemain yang belum diantrikan — baru ada ${availableForQueue.length}.`
                  : 'Lihat 4 susunan match, dari yang paling seimbang'}
              >
                <Icon name="bolt" /> Susun otomatis
              </button>
              {slot && (
                <div className="slot-tag">
                  <strong>{slot.start}–{slot.end}</strong>
                  {slot.courts} lapangan
                </div>
              )}
            </div>
          )}

          {mainTab === 'lapangan' && (
            <>
            <section className="ws-section">
              <div className="ws-head">
                <div className="ws-head-l">
                  <h2>Lapangan</h2>
                  <span className="ws-head-sub">Yang sedang jalan</span>
                </div>
                <span className="ws-pill"><strong>{activeMatchMap.size}</strong> dari {activeCourts} terpakai</span>
              </div>
              <div className="courts-grid">
                {(() => {
                  const queue = state.pregenerated ?? []
                  let qi = 0
                  return Array.from({ length: activeCourts }, (_, i) => i + 1).map(courtId => {
                    const matchId = activeMatchMap.get(courtId)
                    const match   = matchId ? state.matches.find(m => m.id === matchId) : undefined
                    let upcoming: Player[] | undefined
                    let upcomingIdx: number | undefined
                    if (!match && qi < queue.length) {
                      const four = queue[qi]
                      const players = four.map(id => state.players.find(p => p.id === id)).filter((p): p is Player => !!p)
                      if (players.length === 4) { upcoming = players; upcomingIdx = qi }
                      qi++
                    }
                    const capturedIdx = upcomingIdx
                    return (
                      <CourtCard
                        key={courtId}
                        courtId={courtId}
                        match={match}
                        players={state.players}
                        upcoming={upcoming}
                        onEndMatch={isAdmin ? endMatch : undefined}
                        onEditPlayers={isAdmin ? editMatchPlayers : undefined}
                        onCancelMatch={(isAdmin && !isHistorical) ? cancelMatch : undefined}
                        onStart={(isAdmin && capturedIdx !== undefined) ? () => startFromQueue(capturedIdx, courtId) : undefined}
                      />
                    )
                  })
                })()}
              </div>
            </section>

            <section className="ws-section">
              <div className="ws-head">
                <div className="ws-head-l">
                  <h2>Baru Selesai</h2>
                  <span className="ws-head-sub">Lima match terakhir</span>
                </div>
              </div>
              {finished.length === 0 ? (
                <div className="activity-empty">Belum ada match yang selesai hari ini.<br />Mulai satu dari Lapangan, lalu isi bola dan skor untuk menutupnya.</div>
              ) : (
                <div className="activity-list">
                  {[...finished].sort((a, b) => b.matchNumber - a.matchNumber).slice(0, 5).map(m => (
                    <div key={m.id} className="activity-row"
                      title={isAdmin ? `Ubah bola dan skor match #${m.matchNumber}` : undefined}
                      {...clickable(isAdmin && (() => setEditingMatch({ id: m.id, bola: m.shuttlesUsed ?? 0, scoreL: (m.score ?? '').split('-')[0] ?? '', scoreR: (m.score ?? '').split('-')[1] ?? '' })))}>
                      <div className="activity-icon"><Icon name="flag" /></div>
                      <div className="activity-main">
                        <div className="activity-title">Match #{m.matchNumber}<span style={{ color: 'var(--dim)', fontWeight: 400 }}>Lapangan {m.courtId}</span>{m.endTime && <span className="match-timer">{fmtDur(m.endTime - m.startTime)}</span>}</div>
                        <div className="activity-meta">{nm(m.team1[0])}/{nm(m.team1[1])} <span style={{ color: 'var(--dim)' }}>vs</span> {nm(m.team2[0])}/{nm(m.team2[1])}</div>
                      </div>
                      {m.score
                        ? <div className="activity-score">{m.score.replace('-', '–')}</div>
                        : <div className="activity-score" style={{ color: 'var(--dim)', fontSize: 13 }}>{m.shuttlesUsed ?? 0} bola</div>}
                    </div>
                  ))}
                </div>
              )}
            </section>
            </>
          )}

          {mainTab === 'menunggu' && waitingPlayers.length === 0 && (
            <div className="activity-empty">Belum ada pemain yang menunggu.<br />Tambah pemain lewat menu Pemain.</div>
          )}

          {mainTab === 'menunggu' && waitingPlayers.length > 0 && (
            <div className="waiting-section">
              <div className="section-title">
                <span>Antrian menunggu</span>
                <span>{waitingPlayers.length} pemain</span>
              </div>
              {(waitingInQueue.length > 0 || waitingQueued.length > 0) && (
                <>
                  <div style={{ display: 'flex', gap: 4, marginBottom: 8 }}>
                    <button
                      className={`btn btn-sm${waitingTab === 'menunggu' ? ' btn-primary' : ' btn-ghost'}`}
                      onClick={() => setWaitingTab('menunggu')}
                    >Siap main ({waitingInQueue.length})</button>
                    <button
                      className={`btn btn-sm${waitingTab === 'antrian' ? ' btn-primary' : ' btn-ghost'}`}
                      onClick={() => setWaitingTab('antrian')}
                    >Sudah diantrikan ({waitingQueued.length})</button>
                  </div>
                  {(waitingTab === 'menunggu' ? waitingInQueue : waitingQueued).length === 0 && (
                    <div className="activity-empty">
                      {waitingTab === 'menunggu'
                        ? 'Semua pemain yang sudah main sedang diantrikan.'
                        : 'Belum ada pemain yang diantrikan.'}
                    </div>
                  )}
                  <div className="waiting-grid">
                    {(waitingTab === 'menunggu' ? waitingInQueue : waitingQueued).map(p => (
                      <div key={p.id} className="waiting-chip">
                        <div className="status-dot waiting" />
                        <span className={`skill-badge skill-${p.skill}${p.gender === 'F' ? ' w' : ''}`}>{p.skill}</span>
                        <span className="waiting-chip-name">{p.name}</span>
                        {isAdmin && <span className="power-num" title="Power">{power(p)}</span>}
                        <span className="waiting-chip-meta">{p.gamesPlayed}x main</span>
                      </div>
                    ))}
                  </div>
                </>
              )}
              {waitingNotYet.length > 0 && (
                <>
                  <div className="waiting-sub-label">Belum main</div>
                  <div className="waiting-grid">
                    {waitingNotYet.map(p => (
                      <div key={p.id} className="waiting-chip">
                        <div className="status-dot waiting" />
                        <span className={`skill-badge skill-${p.skill}${p.gender === 'F' ? ' w' : ''}`}>{p.skill}</span>
                        <span className="waiting-chip-name">{p.name}</span>
                        {isAdmin && <span className="power-num" title="Power">{power(p)}</span>}
                        <span className="waiting-chip-meta">Belum main</span>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}

          {mainTab === 'antrian' && (state.pregenerated ?? []).length === 0 && (
            <div className="activity-empty">
              Antrian masih kosong.<br />
              {isAdmin
                ? 'Susun satu match otomatis, atau pilih pemainnya sendiri.'
                : 'Admin belum menyusun match berikutnya.'}
              {isAdmin && (
                <div className="empty-actions">
                  <button className="btn btn-primary btn-sm" onClick={() => setQueueOpen(true)}>
                    Pilih pemain sendiri
                  </button>
                  <button className="btn btn-ghost btn-sm" onClick={openRecs}
                    disabled={availableForQueue.length < 4}>
                    Susun otomatis
                  </button>
                </div>
              )}
            </div>
          )}

          {mainTab === 'antrian' && (state.pregenerated ?? []).length > 0 && (
            <div className="waiting-section" style={{ marginTop: 12 }}>
              <div className="section-title">
                <span>Antrian match</span>
                <span>{(state.pregenerated ?? []).length} antrian</span>
              </div>
              <div className="match-history-grid">
                {(state.pregenerated ?? []).map((four, idx) => {
                  const n = (id: string) => state.players.find(p => p.id === id)?.name ?? '?'
                  const allReady = four.every(id => state.players.find(p => p.id === id)?.status === 'Waiting')
                  return (
                    <div key={idx} className="mh-card" style={{ borderLeft: '3px solid var(--gold)' }}
                      title={isAdmin ? `Ganti pemain di antrian #${idx + 1}` : undefined}
                      {...clickable(isAdmin && (() => setEditingQueueIdx(idx)))}>
                      <div className="mh-card-header">
                        <span className="mh-num">#{idx + 1}</span>
                        {isAdmin && (
                          <button className="mh-remove" aria-label={`Buang antrian #${idx + 1}`}
                            title="Buang dari antrian"
                            onClick={e => { e.stopPropagation(); removeFromQueue(idx) }}>✕</button>
                        )}
                      </div>
                      <div className="mh-team">{n(four[0])} / {n(four[1])}</div>
                      <div className="mh-vs">vs</div>
                      <div className="mh-team">{n(four[2])} / {n(four[3])}</div>
                      {isAdmin && (() => {
                        const ps = four.map(id => state.players.find(p => p.id === id))
                        return ps.every(p => p) && <WinBar compact p1={teamP1(ps as Player[], power)} />
                      })()}
                      {isAdmin && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 6 }} onClick={e => e.stopPropagation()}>
                          <button
                            className="btn btn-primary btn-sm"
                            style={{ flex: 1 }}
                            disabled={!allReady || freeCourts.length === 0}
                            title={!allReady ? 'Ada pemain di antrian ini yang masih main.'
                              : freeCourts.length === 0 ? 'Semua lapangan sedang terpakai.'
                              : 'Mulai match ini'}
                            onClick={() => freeCourts.length === 1 ? startFromQueue(idx, freeCourts[0]) : setAssignQueueIdx(idx)}
                          >
                            Mulai match
                          </button>
                          {(!allReady || freeCourts.length === 0) && (
                            <p className="mh-blocked">
                              {!allReady ? 'Pemain masih main' : 'Lapangan penuh'}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {mainTab === 'riwayat' && !state.matches.some(m => m.endTime) && (
            <div className="activity-empty">
              {isHistorical
                ? `Tidak ada match yang selesai pada ${fmtDate}.`
                : 'Belum ada match yang selesai hari ini.'}<br />
              Match pindah ke sini begitu bola dan skornya diisi di Papan Main.
            </div>
          )}

          {mainTab === 'riwayat' && state.matches.some(m => m.endTime) && (
            <div className="waiting-section" style={{ marginTop: 12 }}>
              <div className="section-title">
                <span>Riwayat match</span>
                <span>{state.matches.filter(m => m.endTime).length} match</span>
              </div>
              <div className="match-history-grid">
                {[...state.matches]
                  .filter(m => m.endTime)
                  .sort((a, b) => b.matchNumber - a.matchNumber)
                  .map(m => {
                    const t1t = teamType(m.team1, state.players)
                    const pl = (id: string) => state.players.find(p => p.id === id)
                    const [s1, s2] = (m.score ?? '').split('-')
                    const n1 = parseInt(s1 ?? '0'), n2 = parseInt(s2 ?? '0')
                    return (
                      <div key={m.id} className="mh-card"
                        style={{ borderLeft: `3px solid ${TYPE_COLOR[t1t]}` }}
                        title={isAdmin ? `Ubah bola dan skor match #${m.matchNumber}` : undefined}
                        {...clickable(isAdmin && (() => setEditingMatch({ id: m.id, bola: m.shuttlesUsed ?? 0, scoreL: s1 ?? '', scoreR: s2 ?? '' })))}
                      >
                        <div className="mh-card-header">
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <span className="mh-num">#{m.matchNumber}</span>
                            <span style={{ fontSize: 10, fontWeight: 700, color: TYPE_COLOR[t1t], background: 'var(--bg)', padding: '1px 6px', borderRadius: 3 }}>{t1t}</span>
                          </div>
                          <span className="mh-status">{m.shuttlesUsed ?? 0} bola{m.endTime && <span className="match-timer" style={{ marginLeft: 6 }}>{fmtDur(m.endTime - m.startTime)}</span>}</span>
                        </div>
                        <div className="mh-body">
                          <div className="mh-team-col">
                            {m.team1.map(id => { const p = pl(id); return <div key={id} className="mh-player"><span>{p?.name ?? '?'}</span><span className={`skill-badge skill-${p?.skill ?? 'B1'}${p?.gender === 'F' ? ' w' : ''}`}>{p?.skill ?? '?'}</span></div> })}
                          </div>
                          <div className="mh-score-box">
                            <div className="mh-score-vs">vs</div>
                            {m.score ? (
                              <div className="mh-score-line">
                                <div className="mh-score-num" style={{ color: n1 >= n2 ? 'var(--text)' : 'var(--dim)' }}>{s1}</div>
                                <div className="mh-score-dash">—</div>
                                <div className="mh-score-num" style={{ color: n2 >= n1 ? 'var(--text)' : 'var(--dim)' }}>{s2}</div>
                              </div>
                            ) : <div style={{ color: 'var(--dim)', fontSize: 13 }}>—</div>}
                          </div>
                          <div className="mh-team-col right">
                            {m.team2.map(id => { const p = pl(id); return <div key={id} className="mh-player right"><span>{p?.name ?? '?'}</span><span className={`skill-badge skill-${p?.skill ?? 'B1'}${p?.gender === 'F' ? ' w' : ''}`}>{p?.skill ?? '?'}</span></div> })}
                          </div>
                        </div>
                      </div>
                    )
                  })}
              </div>
            </div>
          )}

          {mainTab === 'internal' && (
            <>
              {/* Internal views under one nav item. /internal-match is the old
                  URL of the team builder, kept so existing links survive. */}
              <div className="im-segmented im-tabs" role="group" aria-label="Halaman internal">
                {INTERNAL_TABS
                  .filter(([path]) => isAdmin || captainTeam || path !== '/internal/absen')
                  .map(([path, label]) => (
                  <button
                    key={path}
                    className={`im-seg${tabPath === path ? ' on' : ''}`}
                    aria-pressed={tabPath === path}
                    onClick={() => navigate(path)}
                  >
                    <span className="im-tab-label">{label}</span>
                  </button>
                ))}
              </div>
              {pathname === '/internal/player' ? <InternalPlayers />
                : pathname === '/internal/tournament' ? <InternalBracket />
                : pathname === '/internal/lineup' ? <InternalLineup />
                : pathname === '/internal/jadwal' ? <InternalRundown />
                : pathname === '/internal/absen' ? <InternalAbsen />
                : pathname === '/internal/sparring' ? <InternalSparring />
                : <InternalMatch />}
            </>
          )}

          {mainTab === 'pemain' && (
            <PlayerPanel
              inline
              open={false}
              onClose={() => setMainTab('lapangan')}
              state={state}
              onUpdate={s => { if (!isHistorical || isAdmin) mut.mutate(s) }}
              canWrite={!isHistorical || isAdmin}
            />
          )}
        </div>
      </div>

      {/* ── Right rail: Master Pool + Live Ledger ── */}
      <aside className="rail">
        <MasterPool players={state.players} onAdd={() => setMainTab('pemain')} />
        <LedgerCard state={state} onViewAll={() => setLedgerOpen(true)} />
      </aside>
    </div>

    {/* ── Drawers ── */}
    {ledgerOpen && <div className="drawer-backdrop" onClick={() => setLedgerOpen(false)} />}
    <LedgerPanel state={state} open={ledgerOpen} onClose={() => setLedgerOpen(false)} />

      {editingMatch && (
        <EditMatchModal
          editingMatch={editingMatch}
          setEditingMatch={setEditingMatch}
          onSave={editMatch}
          onDelete={deleteMatch}
        />
      )}

      {queueOpen && (
        <AddToQueueModal
          state={state}
          power={power}
          met={met}
          onSubmit={four => { addToQueue(four); setQueueOpen(false) }}
          onClose={() => setQueueOpen(false)}
        />
      )}

      {recs !== null && (
        <RecommendModal
          recs={recs}
          power={power}
          onPick={r => { addToQueue(r.four.map(p => p.id) as [string, string, string, string]); setRecs(null) }}
          onClose={() => setRecs(null)}
        />
      )}

      {assignQueueIdx !== null && (
        <AssignCourtModal
          allCourts={allCourtIds}
          freeCourts={freeCourts}
          onAssign={courtId => { startFromQueue(assignQueueIdx, courtId); setAssignQueueIdx(null) }}
          onClose={() => setAssignQueueIdx(null)}
        />
      )}

      {editingQueueIdx !== null && (
        <AddToQueueModal
          state={state}
          power={power}
          met={met}
          initialSelected={(state.pregenerated ?? [])[editingQueueIdx] ?? []}
          submitLabel="Simpan antrian"
          onSubmit={four => { replaceInQueue(editingQueueIdx, four); setEditingQueueIdx(null) }}
          onClose={() => setEditingQueueIdx(null)}
        />
      )}

      {configOpen && (
        <ConfigModal
          state={state}
          onSave={s => { mut.mutate(s); setConfigOpen(false) }}
          onClose={() => setConfigOpen(false)}
          onHardReset={async () => {
            if (!confirm(`HARD RESET: hapus semua data hari ini (${TODAY})? Ini tidak bisa dibatalkan.`)) return
            await persistState(TODAY, DEFAULT_STATE)
            window.location.reload()
          }}
        />
      )}
    </>
  )
}

// ── Sidebar / rail / icon helpers ─────────────────────────────────────────────

function closeMatchNumberGap(matches: Match[], removedNumber: number): Match[] {
  return matches.map(m => m.matchNumber > removedNumber ? { ...m, matchNumber: m.matchNumber - 1 } : m)
}

function initials(name: string) {
  return name.split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase()
}
function rp(n: number) { return `Rp ${n.toLocaleString('id-ID')}` }

function MasterPool({ players, onAdd }: { players: Player[]; onAdd: () => void }) {
  const active = players.filter(p => p.status !== 'Left')
  return (
    <div className="rail-card">
      <div className="rail-card-head">
        <h3>Daftar Pemain</h3>
        <span className="rail-count">{active.length} pemain</span>
      </div>
      <div className="rail-pool-list">
        {active.length === 0
          ? <div className="rail-empty">Belum ada pemain.<br />Tambah lewat tombol di bawah.</div>
          : active.map(p => (
            <div key={p.id} className="pool-row">
              <div className={`player-avatar avatar-${p.skill}${p.gender === 'F' ? ' w' : ''}`}>{initials(p.name)}</div>
              <div className="pool-row-name">
                {p.name}
                <span className="pool-row-meta">{(p.type ?? 'member') === 'harian' ? 'Harian' : 'Member'} · {p.gamesPlayed}x</span>
              </div>
              <span className={`skill-badge skill-${p.skill}${p.gender === 'F' ? ' w' : ''}`}>{p.skill}</span>
            </div>
          ))}
      </div>
      <button className="btn btn-ghost btn-sm rail-add" onClick={onAdd}>Tambah pemain</button>
    </div>
  )
}

function LedgerCard({ state, onViewAll }: { state: AppState; onViewAll: () => void }) {
  const matchCost = matchCostByPlayer(state)
  const total = (p: Player) => playerTotal(state, p, matchCost)
  const totalCost = state.players.reduce((s, p) => s + total(p), 0)
  const totalShuttles = state.matches.reduce((s, m) => s + (m.shuttlesUsed ?? 0), 0)
  const rows = [...state.players].filter(p => total(p) > 0).sort((a, b) => total(b) - total(a)).slice(0, 5)
  return (
    <div className="rail-card">
      <div className="rail-card-head">
        <h3>Kas Hari Ini</h3>
        <span className="rail-count">{totalShuttles} bola</span>
      </div>
      <div className="ledger-card-total">
        <span>Belum dibayar</span>
        <strong>{rp(totalCost)}</strong>
      </div>
      <div className="ledger-card-rows">
        {rows.length === 0
          ? <div className="rail-empty">Belum ada yang perlu dibayar.</div>
          : rows.map(p => (
            <div key={p.id} className="ledger-card-row"><span>{p.name}</span><span className="lc-amt">{rp(total(p))}</span></div>
          ))}
      </div>
      <button className="btn btn-ghost btn-sm rail-add" onClick={onViewAll}>Lihat semua transaksi</button>
    </div>
  )
}

/**
 * The board writes on every tap, so the one thing the operator must be able to
 * trust is that the write landed. Connection and save share a single slot:
 * whatever is wrong right now is what it says, and a failure offers the retry
 * instead of asking them to guess which tap to repeat.
 */
function SaveStatus({ saving, failed, onRetry, connected }: {
  saving: boolean; failed: boolean; onRetry: () => void
  connected: 'on' | 'off' | 'pending' | 'local'
}) {
  if (failed) return (
    <button className="db-badge alert bad" onClick={onRetry}>
      <span className="db-dot bad" />
      Gagal disimpan — coba lagi
    </button>
  )
  if (saving) return (
    <div className="db-badge alert" role="status">
      <span className="db-dot pending" />
      Menyimpan…
    </div>
  )
  const label = connected === 'local' ? 'Tersimpan di perangkat ini'
    : connected === 'off' ? 'Koneksi terputus'
    : connected === 'pending' ? 'Menghubungkan…'
    : 'Tersimpan'
  return (
    <div className={`db-badge${connected === 'off' ? ' alert bad' : ''}`} role="status"
      title={connected === 'off' ? 'Perubahan belum tentu tersimpan. Periksa koneksi.' : undefined}>
      <span className={`db-dot ${connected === 'off' ? 'bad' : connected === 'pending' ? 'pending' : connected === 'local' ? 'off' : 'on'}`} />
      {label}
    </div>
  )
}

function Icon({ name }: { name: string }) {
  const paths: Record<string, JSX.Element> = {
    grid: <><rect x="3" y="3" width="7.5" height="7.5" rx="1.6" /><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.6" /><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.6" /><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.6" /></>,
    clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7.5V12l3.2 1.8" /></>,
    bolt: <path d="M13 2.5 4.5 13.5H11l-1 8 8.5-11.5H12l1-7.5z" />,
    history: <><path d="M3.2 9A9 9 0 1 1 3 13" /><path d="M3 3.5V9h5.5" /><path d="M12 8.2V12l3 1.8" /></>,
    users: <><circle cx="9" cy="8" r="3.4" /><path d="M2.8 20a6.2 6.2 0 0 1 12.4 0" /><path d="M16.5 5.3a3.2 3.2 0 0 1 0 5.9" /><path d="M18.2 20a6 6 0 0 0-2.4-4.3" /></>,
    gear: <><circle cx="12" cy="12" r="3.3" /><path d="M12 2.4v3.1M12 18.5v3.1M21.6 12h-3.1M5.5 12H2.4M18.5 5.5l-2.2 2.2M7.7 16.3l-2.2 2.2M18.5 18.5l-2.2-2.2M7.7 7.7 5.5 5.5" /></>,
    wallet: <><rect x="3" y="6" width="18" height="13" rx="2.6" /><path d="M3 10.5h18" /><circle cx="16.5" cy="14.5" r="1.25" fill="currentColor" stroke="none" /></>,
    flag: <><path d="M4.5 21V4" /><path d="M4.5 4.5h12l-1.6 4 1.6 4h-12" /></>,
    trophy: <><path d="M7 4h10v5a5 5 0 0 1-10 0V4z" /><path d="M7 6H4.5v1.5A3.5 3.5 0 0 0 8 11" /><path d="M17 6h2.5v1.5A3.5 3.5 0 0 1 16 11" /><path d="M12 14v3M8.5 20h7M10 17h4l1 3H9l1-3z" /></>,
    plus: <path d="M12 5v14M5 12h14" />,
    calendar: <><rect x="3.2" y="5" width="17.6" height="16" rx="2.4" /><path d="M3.2 10h17.6M8 3v4M16 3v4" /></>,
    logout: <><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><polyline points="16 17 21 12 16 7" /><line x1="21" y1="12" x2="9" y2="12" /></>,
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
      {paths[name]}
    </svg>
  )
}

// ── Assign Court modal ───────────────────────────────────────────────────────

function AssignCourtModal({ allCourts, freeCourts, onAssign, onClose }: {
  allCourts: number[], freeCourts: number[],
  onAssign: (courtId: number) => void, onClose: () => void
}) {
  const dialog = useDialog(onClose)
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" {...dialog} aria-labelledby="pick-court"
        onClick={e => e.stopPropagation()} style={{ maxWidth: 320 }}>
        <div className="modal-header">
          <h2 id="pick-court">Pilih lapangan</h2>
          <button className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Tutup">✕</button>
        </div>
        <div className="modal-body">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8 }}>
            {allCourts.map(id => {
              const free = freeCourts.includes(id)
              return (
                <button
                  key={id}
                  className={`btn ${free ? 'btn-primary' : 'btn-ghost'}`}
                  disabled={!free}
                  style={{ flexDirection: 'column', height: 56, lineHeight: 1.3 }}
                  onClick={() => onAssign(id)}
                >
                  <span>Lapangan {id}</span>
                  <span style={{ fontSize: 10, opacity: 0.75 }}>{free ? 'Kosong ✓' : 'Sedang dipakai'}</span>
                </button>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
}

// ── Config modal ──────────────────────────────────────────────────────────────

interface ConfigModalProps {
  state: AppState
  onSave: (s: AppState) => void
  onClose: () => void
  onHardReset: () => void
}

function ConfigModal({ state, onSave, onClose, onHardReset }: ConfigModalProps) {
  const [form, setForm] = useState({
    sessionDate:   state.sessionDate,
    shuttlePrice:  state.shuttlePrice,
    harianFee:     state.harianFee ?? 25000,
    targetPlayers: state.targetPlayers,
    timeSlots:     state.timeSlots.map(s => ({ ...s })),
  })

  function updateSlot(i: number, field: keyof TimeSlot, val: string | number) {
    setForm(f => ({
      ...f,
      timeSlots: f.timeSlots.map((s, idx) => idx === i ? { ...s, [field]: val } : s),
    }))
  }

  const dialog = useDialog(onClose)
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" {...dialog} aria-labelledby="cfg-title" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h2 id="cfg-title">Konfigurasi sesi</h2>
          <button className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Tutup">✕</button>
        </div>
        <div className="modal-body">
          <div className="config-form">
            <div>
              <label className="config-label">Tanggal sesi</label>
              <input className="config-input" value={form.sessionDate}
                onChange={e => setForm(f => ({ ...f, sessionDate: e.target.value }))} />
            </div>
            <div>
              <label className="config-label">Target jumlah pemain</label>
              <input className="config-input" type="number" min={1} value={form.targetPlayers}
                onChange={e => setForm(f => ({ ...f, targetPlayers: +e.target.value }))} />
            </div>
            <div>
              <label className="config-label">Harga satu bola (Rp)</label>
              <input className="config-input" type="number" min={1} value={form.shuttlePrice}
                onChange={e => setForm(f => ({ ...f, shuttlePrice: +e.target.value }))} />
            </div>
            <div>
              <label className="config-label">Biaya pemain harian (Rp)</label>
              <input className="config-input" type="number" min={0} value={form.harianFee}
                onChange={e => setForm(f => ({ ...f, harianFee: +e.target.value }))} />
            </div>
            <div>
              <label className="config-label">Jam main dan jumlah lapangan</label>
              {form.timeSlots.map((slot, i) => (
                <div key={i} className="slot-row">
                  <input className="config-input" value={slot.start} placeholder="17:00"
                    onChange={e => updateSlot(i, 'start', e.target.value)} />
                  <span style={{ color: 'var(--muted)', flexShrink: 0 }}>–</span>
                  <input className="config-input" value={slot.end} placeholder="20:00"
                    onChange={e => updateSlot(i, 'end', e.target.value)} />
                  <input className="config-input slot-courts-input" type="number" min={1} max={10}
                    value={slot.courts}
                    onChange={e => updateSlot(i, 'courts', +e.target.value)} />
                  <span style={{ fontSize: 11, color: 'var(--dim)', flexShrink: 0 }}>lap</span>
                  {form.timeSlots.length > 1 && (
                    <button className="btn btn-ghost btn-sm"
                      style={{ padding: '4px 8px', flexShrink: 0 }}
                      aria-label={`Hapus slot ${slot.start || i + 1}`} title="Hapus slot ini"
                      onClick={() => setForm(f => ({ ...f, timeSlots: f.timeSlots.filter((_, idx) => idx !== i) }))}>
                      ✕
                    </button>
                  )}
                </div>
              ))}
              <button className="btn btn-ghost btn-sm" style={{ marginTop: 6 }}
                onClick={() => setForm(f => ({ ...f, timeSlots: [...f.timeSlots, { start: '', end: '', courts: 2 }] }))}>
                Tambah slot
              </button>
            </div>

            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn btn-primary" style={{ flex: 1 }}
                onClick={() => onSave({ ...state, ...form })}>
                Simpan
              </button>
              <button className="btn btn-ghost" onClick={onClose}>Batal</button>
            </div>

            <hr style={{ border: 'none', borderTop: '1px solid var(--border)' }} />
            <p className="config-warn">Mengosongkan sesi membuang semua pemain, match dan kas hari ini. Pengaturan di atas tetap.</p>
            <button className="btn btn-danger btn-sm" style={{ width: '100%' }}
              onClick={() => {
                if (!confirm('Kosongkan sesi ini? Semua pemain, match dan kas hari ini terhapus dan tidak bisa dikembalikan.')) return
                onSave({ ...DEFAULT_STATE, ...form })
              }}>
              Kosongkan sesi ini
            </button>

            <details style={{ marginTop: 8 }}>
              <summary style={{ fontSize: 11, color: 'var(--dim)', cursor: 'pointer', userSelect: 'none' }}>
                Alat uji
              </summary>
              <div style={{ marginTop: 8 }}>
                <button className="btn btn-danger btn-sm" style={{ width: '100%', opacity: 0.85 }}
                  onClick={onHardReset}>
                  Hapus semua data hari ini dan muat ulang
                </button>
              </div>
            </details>
          </div>
        </div>
      </div>
    </div>
  )
}

// ── Power & recommendations ───────────────────────────────────────────────────

const teamP1 = (ps: Player[], power: Power) =>
  winProb((power(ps[0]) + power(ps[1])) / 2, (power(ps[2]) + power(ps[3])) / 2)

/** Team 1's chance against team 2 as one bar: gold pulls left, steel right, the notch is even. */
function WinBar({ p1, powers, compact }: { p1: number; powers?: [number, number]; compact?: boolean }) {
  const pct = Math.round(p1 * 100)
  return (
    <span className={`winbar${compact ? ' compact' : ''}`} role="img"
      aria-label={`Peluang menang: tim 1 ${pct}%, tim 2 ${100 - pct}%`}>
      <span className="winbar-side t1">
        <span className="winbar-pct">{pct}%</span>
        {powers && <span className="winbar-power">{powers[0]}</span>}
      </span>
      <span className="winbar-track"><span className="winbar-fill" style={{ width: `${pct}%` }} /></span>
      <span className="winbar-side t2">
        <span className="winbar-pct">{100 - pct}%</span>
        {powers && <span className="winbar-power">{powers[1]}</span>}
      </span>
    </span>
  )
}

interface RecommendProps {
  recs: Rec[]
  power: Power
  onPick: (r: Rec) => void
  onClose: () => void
}

function RecommendModal({ recs, power, onPick, onClose }: RecommendProps) {
  const dialog = useDialog(onClose)
  const avg = (a: Player, b: Player) => Math.round((power(a) + power(b)) / 2)
  const pinned = recs[0]?.four.find(p => recs.every(r => r.four.includes(p)))
  // Spans, not divs: the whole card is one button.
  const row = (p: Player, right?: boolean) => (
    <span key={p.id} className={`mh-player${right ? ' right' : ''}`}>
      <span className={`skill-badge skill-${p.skill}${p.gender === 'F' ? ' w' : ''}`}>{p.skill}</span>
      <span>{p.name}</span>
    </span>
  )

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" {...dialog} aria-labelledby="rec-title" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h2 id="rec-title">Susun otomatis</h2>
          <button className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Tutup">✕</button>
        </div>
        <div className="modal-body">
          {recs.length === 0 ? (
            <p className="rec-empty">
              Tidak ada susunan yang lolos aturan gender. Pilih pemainnya sendiri lewat Match baru.
            </p>
          ) : (
            <>
              <p className="config-label">
                Diurutkan dari yang paling seimbang.
                {pinned && <> Semua memuat <strong>{pinned.name}</strong>, yang paling lama menunggu.</>}
                {' '}Pilih satu untuk masuk antrian.
              </p>
              <ol className="rec-list">
                {recs.map((r, i) => {
                  const [a, b, c, d] = r.four
                  const tag = i === 0 ? 'Best match' : i === recs.length - 1 ? 'Worst' : null
                  return (
                    <li key={r.four.map(p => p.id).join()}>
                      <button className={`rec-card${i === 0 ? ' best' : ''}`} onClick={() => onPick(r)}>
                        <span className="rec-rank">{i + 1}</span>
                        <span className="rec-main">
                          {(tag || r.lopsided) && (
                            <span className="rec-tags">
                              {tag && <span className={`rec-tag ${i === 0 ? 'best' : 'worst'}`}>{tag}</span>}
                              {r.lopsided && <span className="rec-tag lop">Timpang</span>}
                            </span>
                          )}
                          <span className="mh-body">
                            <span className="mh-team-col">{row(a)}{row(b)}</span>
                            <span className="mh-vs">vs</span>
                            <span className="mh-team-col right">{row(c, true)}{row(d, true)}</span>
                          </span>
                          <WinBar p1={r.p1} powers={[avg(a, b), avg(c, d)]} />
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ol>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

// ── Add to Queue modal ────────────────────────────────────────────────────────

interface AddQueueProps {
  state: AppState
  power: Power
  met: Met
  initialSelected?: string[]
  submitLabel?: string
  onSubmit: (four: [string, string, string, string]) => void
  onClose: () => void
}

function AddToQueueModal({ state, power, met, initialSelected, submitLabel, onSubmit, onClose }: AddQueueProps) {
  const [selected, setSelected] = useState<string[]>(initialSelected ?? [])
  const [warning, setWarning] = useState<string | null>(null)
  const [skippedFirst, setSkippedFirst] = useState<string | null>(null)
  const [modalTab, setModalTab] = useState<'menunggu' | 'antrian'>('menunggu')

  const queuedIds     = new Set((state.pregenerated ?? []).flat())
  const notYetPlayed  = [...state.players].filter(p => p.status === 'Waiting' && p.gamesPlayed === 0 && !queuedIds.has(p.id))
  const inQueue       = [...state.players].filter(p => p.status === 'Waiting' && p.gamesPlayed > 0 && !queuedIds.has(p.id)).sort((a, b) => (a.restingSince ?? 0) - (b.restingSince ?? 0))
  const inQueueQueued = [...state.players].filter(p => p.status === 'Waiting' && queuedIds.has(p.id))
  const playing       = state.players.filter(p => p.status === 'Playing')

  const pastPairs = new Set(state.matches.flatMap(m => [
    [...m.team1].sort().join('|'),
    [...m.team2].sort().join('|'),
  ]))
  const pastOpponents = new Set(state.matches.flatMap(m => {
    const [a, b] = m.team1, [c, d] = m.team2
    return [[a,c],[a,d],[b,c],[b,d]].map(p => [...p].sort().join('|'))
  }))

  function toggle(id: string) {
    setWarning(null)
    setSelected(s => s.includes(id) ? s.filter(x => x !== id) : s.length < 4 ? [...s, id] : s)
  }

  function proceedWithConflictCheck() {
    setSkippedFirst(null)
    const [a, b, c, d] = selected
    const pk = (x: string, y: string) => [x, y].sort().join('|')
    const partnerConflict = pastPairs.has(pk(a, b)) || pastPairs.has(pk(c, d))
    const opponentConflict = [pk(a,c), pk(a,d), pk(b,c), pk(b,d)].some(k => pastOpponents.has(k))
    if (partnerConflict || opponentConflict) {
      const msgs = []
      if (partnerConflict) msgs.push('pasangan ini pernah main bersama')
      if (opponentConflict) msgs.push('ada pemain yang pernah bertemu sebagai lawan')
      setWarning(msgs.join(' & '))
    } else {
      onSubmit(selected as [string, string, string, string])
    }
  }

  function checkAndSubmit() {
    if (selected.length !== 4) return
    if (inQueue[0] && !selected.includes(inQueue[0].id) && skippedFirst === null) {
      setSkippedFirst(inQueue[0].name)
      return
    }
    proceedWithConflictCheck()
  }

  const ready = selected.length === 4
  const dialog = useDialog(onClose)

  // The same scoring as Susun otomatis, for the four picked by hand. Splits
  // always keep the first pick on team 1, so it is this split iff slot 2 matches.
  const found = selected.map(id => state.players.find(p => p.id === id)).filter((p): p is Player => !!p)
  const picked = ready && found.length === 4 ? found : null
  const best = picked && bestPairing(picked, power, met)
  function applyBest() {
    if (!best) return
    setWarning(null)
    setSkippedFirst(null)
    setSelected(best.four.map(p => p.id))
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" {...dialog} aria-labelledby="queue-title" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h2 id="queue-title">Susun match</h2>
          <button className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Tutup">✕</button>
        </div>
        <div className="modal-body">
          <div className="config-form">
            <div>
              <label className="config-label">
                Pilih 4 pemain ({selected.length}/4). Dua pertama jadi tim 1, dua berikutnya tim 2.
              </label>
              {(() => {
                const chip = (p: Player) => {
                  const idx = selected.indexOf(p.id)
                  const isTeam1 = idx === 0 || idx === 1
                  return (
                    <div key={p.id} className="waiting-chip pick"
                      aria-pressed={idx >= 0}
                      aria-label={`${p.name}, ${p.skill}${idx >= 0 ? `, pemain ${idx + 1} di tim ${isTeam1 ? 1 : 2}` : ''}`}
                      {...clickable(() => toggle(p.id))}
                      style={{
                        outline: idx >= 0 ? `2px solid ${isTeam1 ? 'var(--gold)' : 'var(--teal)'}` : 'none',
                        opacity: selected.length === 4 && idx < 0 ? 0.4 : 1,
                      }}>
                      {idx >= 0 && <span style={{ fontSize: 10, fontWeight: 800, color: isTeam1 ? 'var(--gold)' : 'var(--teal)', minWidth: 14 }}>{idx + 1}</span>}
                      <div className={`status-dot ${p.status === 'Playing' ? 'playing' : 'waiting'}`} />
                      <span className={`skill-badge skill-${p.skill}${p.gender === 'F' ? ' w' : ''}`}>{p.skill}</span>
                      {p.name}
                      <span className="power-num">{power(p)}</span>
                    </div>
                  )
                }
                const sub = (label: string) => <div className="pick-group">{label}</div>
                return (
                  <>
                    {notYetPlayed.length > 0 && (
                      <div style={{ marginTop: 8 }}>
                        {sub('Belum main')}
                        <div className="waiting-grid">{notYetPlayed.map(chip)}</div>
                      </div>
                    )}
                    {(inQueue.length > 0 || inQueueQueued.length > 0) && (
                      <div style={{ marginTop: 8 }}>
                        <div style={{ display: 'flex', gap: 4, marginBottom: 8 }}>
                          <button className={`btn btn-sm${modalTab === 'menunggu' ? ' btn-primary' : ' btn-ghost'}`} onClick={() => setModalTab('menunggu')}>
                            Menunggu ({inQueue.length})
                          </button>
                          <button className={`btn btn-sm${modalTab === 'antrian' ? ' btn-primary' : ' btn-ghost'}`} onClick={() => setModalTab('antrian')}>
                            Sedang Dalam Antrian ({inQueueQueued.length})
                          </button>
                        </div>
                        <div className="waiting-grid">{(modalTab === 'menunggu' ? inQueue : inQueueQueued).map(chip)}</div>
                      </div>
                    )}
                    {playing.length > 0 && (
                      <div style={{ marginTop: 8 }}>
                        {sub('Sedang main — akan mulai setelah mereka selesai')}
                        <div className="waiting-grid">{playing.map(chip)}</div>
                      </div>
                    )}
                  </>
                )
              })()}
            </div>
          </div>
        </div>

        <div className="modal-footer">
          {selected.length > 0 && (
            <div style={{ fontSize: 12, color: 'var(--muted)', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ color: 'var(--gold)' }}>
                Tim 1: {selected.slice(0,2).map(id => state.players.find(p => p.id === id)?.name ?? '?').join(' · ')}
              </span>
              {selected.length > 2 && (
                <span style={{ color: 'var(--teal)' }}>
                  Tim 2: {selected.slice(2,4).map(id => state.players.find(p => p.id === id)?.name ?? '?').join(' · ')}
                </span>
              )}
            </div>
          )}

          {picked && (
            <div className="pick-meter">
              <WinBar p1={teamP1(picked, power)} powers={[
                Math.round((power(picked[0]) + power(picked[1])) / 2),
                Math.round((power(picked[2]) + power(picked[3])) / 2),
              ]} />
              {best && best.four[1].id !== selected[1] && (
                <button className="btn btn-ghost btn-sm" onClick={applyBest}>
                  Atur pasangan terbaik ({Math.round(best.p1 * 100)}% – {100 - Math.round(best.p1 * 100)}%)
                </button>
              )}
            </div>
          )}

          {skippedFirst ? (
            <div className="warn" role="alert">
              <p className="warn-body">
                <strong>{skippedFirst}</strong> sudah paling lama menunggu dan tidak ada di pilihan ini.
              </p>
              <div className="warn-acts">
                <button className="btn btn-primary" style={{ flex: 1 }} onClick={proceedWithConflictCheck}>Antrikan saja</button>
                <button className="btn btn-ghost" onClick={() => setSkippedFirst(null)}>Ganti pemain</button>
              </div>
            </div>
          ) : warning ? (
            <div className="warn" role="alert">
              <p className="warn-body">Susunan ini mengulang match sebelumnya: {warning}.</p>
              <div className="warn-acts">
                <button className="btn btn-primary" style={{ flex: 1 }} onClick={() => onSubmit(selected as [string, string, string, string])}>
                  Antrikan saja
                </button>
                <button className="btn btn-ghost" onClick={() => setWarning(null)}>Ganti pemain</button>
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                className="btn btn-primary"
                style={{ flex: 1 }}
                disabled={!ready}
                title={ready ? undefined : `Pilih ${4 - selected.length} pemain lagi.`}
                onClick={checkAndSubmit}
              >
                {submitLabel ?? 'Antrikan match'}
              </button>
              <button className="btn btn-ghost" onClick={onClose}>Batal</button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

// ── Edit Match modal ──────────────────────────────────────────────────────────

type EditingMatch = { id: string; bola: number; scoreL: string; scoreR: string }

function EditMatchModal({ editingMatch, setEditingMatch, onSave, onDelete }: {
  editingMatch: EditingMatch
  setEditingMatch: (v: EditingMatch | null) => void
  onSave: (matchId: string, bola: number, score: string) => void
  onDelete: (matchId: string) => void
}) {
  const score = editingMatch.scoreL !== '' || editingMatch.scoreR !== ''
    ? `${editingMatch.scoreL}-${editingMatch.scoreR}` : ''
  const set = (patch: Partial<EditingMatch>) => setEditingMatch({ ...editingMatch, ...patch })
  const dialog = useDialog(() => setEditingMatch(null))
  return (
    <div className="modal-overlay" onClick={() => setEditingMatch(null)}>
      <div className="modal" {...dialog} aria-labelledby="edit-match"
        onClick={e => e.stopPropagation()} style={{ maxWidth: 280 }}>
        <div className="modal-header">
          <h2 id="edit-match">Ubah bola dan skor</h2>
          <button className="btn btn-ghost btn-sm" onClick={() => setEditingMatch(null)} aria-label="Tutup">✕</button>
        </div>
        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <label className="config-label">Bola</label>
            <input
              autoFocus
              type="number" inputMode="numeric" min={0}
              className="config-input"
              value={editingMatch.bola}
              onChange={e => set({ bola: +e.target.value })}
            />
          </div>
          <div>
            <label className="config-label">Skor</label>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <input
                type="number" inputMode="numeric" min={0}
                className="config-input"
                placeholder="Tim 1"
                value={editingMatch.scoreL}
                onChange={e => set({ scoreL: e.target.value })}
                onKeyDown={e => { if (e.key === 'Enter') onSave(editingMatch.id, editingMatch.bola, score) }}
              />
              <span style={{ color: 'var(--muted)', flexShrink: 0 }}>–</span>
              <input
                type="number" inputMode="numeric" min={0}
                className="config-input"
                placeholder="Tim 2"
                value={editingMatch.scoreR}
                onChange={e => set({ scoreR: e.target.value })}
                onKeyDown={e => { if (e.key === 'Enter') onSave(editingMatch.id, editingMatch.bola, score) }}
              />
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-primary" style={{ flex: 1 }}
              onClick={() => onSave(editingMatch.id, editingMatch.bola, score)}>
              Simpan
            </button>
            <button className="btn btn-ghost" onClick={() => setEditingMatch(null)}>
              Batal
            </button>
          </div>
          <div style={{ borderTop: '1px solid var(--border-s)', paddingTop: 12, marginTop: 4 }}>
            <button className="btn btn-danger" style={{ width: '100%' }}
              onClick={() => onDelete(editingMatch.id)}>
              Hapus match ini
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
