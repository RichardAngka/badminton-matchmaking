# Sparring / friendly match (Uncrown vs PB SOR) — design

## Intent
Tomorrow (2026-12-10, 19:00, Gor Anugrah) Uncrown plays PB SOR in a friendly: 30 MD + 5 WD,
partai #n vs partai #n. One operator (the admin, also Uncrown's admin) needs to see who has
arrived, know which partai are ready (all 4 players present), and put them on a free court.

## Goals
- Mark each player present/absent, both sides.
- Auto-list partai as Ready when all 4 players are present.
- 6 courts (i1 i2 i3 j1 j2 j3); show which are free; admin assigns a ready partai to a court by hand.
- Score entry frees the court. Running tally of partai won per side.
- Scoring preset switchable at any time: `2x21` (2 sets to 21), `rubber` (3 sets to 21), `single42` (one game to 42).
  Rules for the format are announced later, so presets only change how score fields are entered/who wins.

## Non-goals / anti-goals
- No auto-assignment of courts (manual only, by request).
- No multi-user permissions, no per-team accounts, no ratings/Elo, no schedule/timing estimates.
- Must not lose state on refresh or phone swap.

## Constraints
- Existing stack: Vite + React + Supabase (`tournaments` table, JSON state per id), AuthGate admin login.
- Existing pattern to copy: `InternalAbsen.tsx` (query + realtime invalidate + serialized mutation scope), `upsertTournament` in `supabase.ts`.
- Names repeat across sides (Agung, Anton, Hendry, Albert, Justine): key players by side + partai, never by name.
- MD #6 Uncrown is David Lauli / Kevin Wilsen (one person, pair of 2).

## Approaches
1. **New page in this app, state in a new `tournaments` row (`sparring`)** — chosen. Survives refresh/device swap; reuses auth, realtime, pattern.
2. localStorage only — fastest, but one cleared tab loses the night.
3. Separate app — duplicate setup, no benefit.

## Design
- Data: `SparringState { format, partai: { id, kind: 'MD'|'WD', no, a:[string,string], b:[string,string], present:[bool x4], court?, status:'waiting'|'playing'|'done', sets?: [number,number][] }[] }`.
  Seeded in code from the two lists (35 partai). Courts are a constant array; a court is "busy" if a playing partai holds it (derived, never stored separately).
- Route: `/admin/internal/sparring` (a new tab beside Absen/Jadwal), admin-only edit.
- Screen: three blocks — Waiting (tap a name to toggle present), Ready (tap → pick free court), Courts (current match, Score button, free courts highlighted). Done list with tally.
- Winner derived from `sets` + `format`; the tally is derived, not stored.
- Writes: whole-blob upsert per tap, serialized like InternalAbsen (single operator, so last-write-wins is fine).
- Seed on first load if the row is absent; no migration needed (`tournaments` table exists).

## Left to the builder
Exact styling (reuse the `im-*` classes), score input widget, and a "reset" control if wanted.
