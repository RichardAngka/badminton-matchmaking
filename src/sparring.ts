import type { SparringFormat, SparringPartai, SparringState } from './types'

export const COURTS = ['i1', 'i2', 'i3', 'j1', 'j2', 'j3']
export const FORMATS: Record<SparringFormat, { label: string; sets: number }> = {
  '2x21': { label: '2 set 21', sets: 2 },
  rubber: { label: 'Rubber 3 set', sets: 3 },
  single42: { label: '1 game 42', sets: 1 },
}

const pair = (s: string): [string, string] => s.split('|') as [string, string]

const UNCROWN_MD = `Tegar|Fadlan,Bayu|Agung,Mufti|Ramzi,Didi|Gaga,Husein|Haykal,David Lauli|Kevin Wilsen,Andhika|Aqil,Frans|Rio,David Nyoman|Delvin,Dave|Yangga,Oscar|Yusrial,Max. H|Marco,Steven Yu|Yuhendra,KC|Justin,David A|Michael,Yongki|Claudio,Filbert|Syahmi,MJ|Jusvhine,Velasco|Hendry,Billinje|Sen,Ac|Albert,Arman|Arjun,Ayden|Kendri,Excel|Galih,Eric. T|Louis,Anton|Sulardi,Ricky Wu|Kacuak,Rudy|Swardi,Devin|Fio,Ayong|RTV`
const SOR_MD = `Arya|Idi,Erlangga|Darrel,Fidi|Mubarok,Fahri|Ikhsan Habibie,Paris P|Iqbal,Syahrial|Andrian,Harwin|Rendy,Alpen|Wesley,Kenzie|Doa,Jericko|Andrew,Agung|Riyo,Paul|Ojahan,Alvin S|Henly,Leo|Bagus,Fred W|Danil,Davin K|Rambe,Alim|Doni,Galang|Uncle Anton,Ricky Ong|Supri,Albert Kamord|Ferry,Justine|Gilbert Thedy,Felix W|Fredik,Hendry|Jones,Nicholas Hans|Winson,Bima|Alex,Alvin|David Cai,Haudy|Acung,Kewver|Justine W,Jeksen|Josua,Ricky H|RA`
const UNCROWN_WD = `Priscilla|Sissy,Geo|Corrin,Sylvia|Vivian,Diana|Sherlyn,Ceko|Fenty`
const SOR_WD = `Vidya|Emma,Nazwa|Syifa,Stefanny Ong|Deby,Widya|Ci Moni,Fellya|Vicky`

export function seedSparring(): SparringState {
  const build = (kind: 'MD' | 'WD', a: string, b: string): SparringPartai[] => {
    const as = a.split(','), bs = b.split(',')
    return as.map((x, i) => ({
      id: `${kind}${i + 1}`, kind, no: i + 1, a: pair(x), b: pair(bs[i]),
      present: [false, false, false, false], status: 'waiting',
    }))
  }
  return {
    format: '2x21',
    partai: [...build('MD', UNCROWN_MD, SOR_MD), ...build('WD', UNCROWN_WD, SOR_WD)],
  }
}

export const isReady = (p: SparringPartai) => p.status === 'waiting' && p.present.every(Boolean)

export const busyCourts = (s: SparringState) =>
  new Set(s.partai.filter(p => p.status === 'playing' && p.court).map(p => p.court!))

export const freeCourts = (s: SparringState) => {
  const busy = busyCourts(s)
  return COURTS.filter(c => !busy.has(c))
}

const edit = (s: SparringState, id: string, f: (p: SparringPartai) => SparringPartai): SparringState =>
  ({ ...s, partai: s.partai.map(p => p.id === id ? f(p) : p) })

export function assign(s: SparringState, id: string, court: string): SparringState {
  const p = s.partai.find(x => x.id === id)
  if (!p || !isReady(p)) throw new Error('partai belum siap')
  if (!freeCourts(s).includes(court)) throw new Error('lapangan terpakai')
  return edit(s, id, x => ({ ...x, status: 'playing', court }))
}

/** Saving a score ends the partai; the court frees because only `playing` holds one. */
export const setScore = (s: SparringState, id: string, sets: [number, number][]) =>
  edit(s, id, x => ({ ...x, status: 'done', sets }))

/** Higher points win a set; the verdict follows the format, so a format switch re-derives it. */
export function winner(p: SparringPartai, format: SparringFormat): 'a' | 'b' | null {
  const need = FORMATS[format].sets
  const played = (p.sets ?? []).slice(0, need)
  const a = played.filter(([x, y]) => x > y).length
  const b = played.filter(([x, y]) => y > x).length
  const win = Math.floor(need / 2) + 1
  return a >= win ? 'a' : b >= win ? 'b' : null
}

export function tally(s: SparringState) {
  const t = { a: 0, b: 0 }
  for (const p of s.partai) { const w = winner(p, s.format); if (w) t[w]++ }
  return t
}

/** Undo a court assignment (wrong court, players not ready after all): back to the ready list. */
export const unassign = (s: SparringState, id: string) =>
  edit(s, id, x => ({ ...x, status: 'waiting', court: undefined, sets: undefined }))
