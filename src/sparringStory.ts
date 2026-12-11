import type { SparringState } from './types'
import { COURTS, tally, winner } from './sparring'

/** Instagram story: 1080×1920. IG covers roughly the top and bottom 250px with its own UI. */
const W = 1080, H = 1920, X = 72
const SERIF = '"Instrument Serif", "Times New Roman", serif'
const SANS = 'Inter, system-ui, sans-serif'
export const STORY_HOST = 'sparring.pbsor.org'

const C = {
  gold: '#D4AF37', gold2: '#F4E5A8', goldDim: '#8A6A17', text: '#FAFAF8',
  muted: 'rgba(250,250,248,.68)', dim: 'rgba(250,250,248,.42)', teal: '#93A7CC', green: '#35B37E',
}

/** Shrinks the font until the text fits, then ellipsizes. */
function fit(g: CanvasRenderingContext2D, text: string, max: number, weight: number, size: number, min = 18) {
  for (; size > min; size -= 1) {
    g.font = `${weight} ${size}px ${SANS}`
    if (g.measureText(text).width <= max) return text
  }
  g.font = `${weight} ${min}px ${SANS}`
  while (text.length > 1 && g.measureText(text + '…').width > max) text = text.slice(0, -1)
  return text + '…'
}

export async function drawStory(s: SparringState): Promise<HTMLCanvasElement> {
  await Promise.all([`400 100px ${SERIF}`, `600 30px ${SANS}`, `800 30px ${SANS}`].map(f => document.fonts.load(f)))
  const cv = Object.assign(document.createElement('canvas'), { width: W, height: H })
  const g = cv.getContext('2d')!

  // Night court: navy field fading to black, with one big court drawn faintly behind everything.
  const bg = g.createLinearGradient(0, 0, 0, H)
  bg.addColorStop(0, '#0D1F4C'); bg.addColorStop(.55, '#081634'); bg.addColorStop(1, '#05070C')
  g.fillStyle = bg; g.fillRect(0, 0, W, H)
  g.strokeStyle = 'rgba(250,250,248,.06)'; g.lineWidth = 4
  g.strokeRect(40, 40, W - 80, H - 80)
  for (const y of [H * .34, H * .66]) { g.beginPath(); g.moveTo(40, y); g.lineTo(W - 40, y); g.stroke() }
  g.beginPath(); g.moveTo(W / 2, 40); g.lineTo(W / 2, H - 40); g.stroke()

  const t = tally(s)
  const done = s.partai.filter(p => p.status === 'done')
  const playing = s.partai.filter(p => p.status === 'playing').length

  g.textAlign = 'center'; g.textBaseline = 'alphabetic'
  g.fillStyle = C.gold; g.font = `600 28px ${SANS}`; g.letterSpacing = '6px'
  g.fillText('FRIENDLY MATCH · GOR ANUGRAH', W / 2, 300)
  g.letterSpacing = '0px'

  g.font = `400 72px ${SERIF}`; g.fillStyle = C.muted
  g.textAlign = 'right'; g.fillText('Uncrown', W / 2 - 40, 410)
  g.textAlign = 'left'; g.fillText('PB SOR', W / 2 + 40, 410)
  g.textAlign = 'center'; g.fillStyle = C.dim; g.font = `400 44px ${SERIF}`; g.fillText('vs', W / 2, 408)

  const gold = g.createLinearGradient(0, 440, 0, 660)
  gold.addColorStop(0, C.gold2); gold.addColorStop(.48, C.gold); gold.addColorStop(1, C.goldDim)
  g.fillStyle = gold; g.font = `400 280px ${SERIF}`
  g.textAlign = 'right'; g.fillText(String(t.a), W / 2 - 70, 660)
  g.textAlign = 'left'; g.fillText(String(t.b), W / 2 + 70, 660)
  g.textAlign = 'center'; g.fillStyle = C.dim; g.font = `400 140px ${SERIF}`; g.fillText('–', W / 2, 620)

  g.fillStyle = C.muted; g.font = `500 30px ${SANS}`
  g.fillText(`${done.length} dari ${s.partai.length} partai selesai · ${playing} dari ${COURTS.length} lapangan main`, W / 2, 740)

  g.fillStyle = 'rgba(250,250,248,.16)'; g.fillRect(X, 800, W - 2 * X, 2)

  // Results: as many rows as fit between the scoreline and the address block.
  const top = 860, bottom = 1470, rowH = 52
  const room = Math.floor((bottom - top) / rowH)
  const shown = done.length > room ? done.slice(0, room - 1) : done
  const noW = 96, setsW = 210, sideW = (W - 2 * X - noW - setsW - 24) / 2
  shown.forEach((p, i) => {
    const y = top + i * rowH + 20
    const w = winner(p, s.format)
    g.textAlign = 'left'; g.fillStyle = C.teal; g.font = `800 24px ${SANS}`
    g.fillText(`${p.kind} ${p.no}`, X, y)
    g.fillStyle = w === 'a' ? C.text : C.muted
    g.fillText(fit(g, p.a.join(' / '), sideW, w === 'a' ? 800 : 500, 26), X + noW, y)
    g.textAlign = 'right'; g.fillStyle = w === 'b' ? C.text : C.muted
    g.fillText(fit(g, p.b.join(' / '), sideW, w === 'b' ? 800 : 500, 26), W - X, y)
    g.textAlign = 'center'; g.fillStyle = C.green
    g.fillText(fit(g, (p.sets ?? []).map(x => x.join('-')).join('  '), setsW, 800, 26), X + noW + sideW + 12 + setsW / 2, y)
  })
  g.textAlign = 'center'; g.fillStyle = C.dim; g.font = `500 28px ${SANS}`
  if (!done.length) g.fillText('Belum ada partai selesai — pantau skornya live.', W / 2, top + 40)
  else if (shown.length < done.length) g.fillText(`+${done.length - shown.length} partai lainnya di ${STORY_HOST}`, W / 2, top + shown.length * rowH + 20)

  // The address is the call to action: a gold ticket, loud enough to read at a glance.
  const tw = 760, th = 132, tx = (W - tw) / 2, ty = 1530
  g.fillStyle = C.dim; g.font = `600 26px ${SANS}`; g.letterSpacing = '5px'
  g.fillText('SKOR LIVE DI', W / 2, ty - 28)
  g.letterSpacing = '0px'
  g.shadowColor = 'rgba(212,175,55,.55)'; g.shadowBlur = 60
  const ticket = g.createLinearGradient(tx, ty, tx + tw, ty + th)
  ticket.addColorStop(0, C.gold2); ticket.addColorStop(.5, C.gold); ticket.addColorStop(1, C.goldDim)
  g.fillStyle = ticket; g.beginPath(); g.roundRect(tx, ty, tw, th, th / 2); g.fill()
  g.shadowBlur = 0
  g.fillStyle = '#10100A'; g.font = `800 56px ${SANS}`; g.textBaseline = 'middle'
  g.fillText(STORY_HOST, W / 2, ty + th / 2 + 2)
  g.textBaseline = 'alphabetic'
  g.fillStyle = C.dim; g.font = `500 24px ${SANS}`
  g.fillText(`Update ${new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })} WIB`, W / 2, ty + th + 52)
  return cv
}

/** Opens the phone's share sheet (Instagram is on it) with the PNG; desktops get a download. */
export async function shareStory(s: SparringState) {
  const cv = await drawStory(s)
  const blob = await new Promise<Blob>((ok, no) => cv.toBlob(b => b ? ok(b) : no(new Error('Gagal membuat gambar')), 'image/png'))
  const file = new File([blob], 'sparring-uncrown-vs-pbsor.png', { type: 'image/png' })
  if (navigator.canShare?.({ files: [file] })) {
    try { return await navigator.share({ files: [file] }) }
    catch (e) { if ((e as Error).name === 'AbortError') return } // user closed the sheet
  }
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: file.name })
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}
