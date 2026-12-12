import type { SparringState } from './types'
import { tally, winner } from './sparring'

/** Instagram story: 1080×1920. IG covers roughly the top and bottom 250px with its own UI. */
const W = 1080, H = 1920, X = 72
const SERIF = '"Instrument Serif", "Times New Roman", serif'
const SANS = 'Inter, system-ui, sans-serif'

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

  // PB SOR shield as a faint watermark behind the results.
  try {
    const logo = new Image()
    logo.src = encodeURI('/Logo PB SOR.png')
    await logo.decode()
    const lw = 760, lh = lw * logo.height / logo.width
    g.globalAlpha = .07; g.drawImage(logo, (W - lw) / 2, 1120 - lh / 2, lw, lh); g.globalAlpha = 1
  } catch { /* no logo file: the story reads fine without it */ }

  const t = tally(s)
  const done = s.partai.filter(p => p.status === 'done')

  g.textAlign = 'center'; g.textBaseline = 'alphabetic'
  g.fillStyle = C.gold; g.font = `600 26px ${SANS}`; g.letterSpacing = '6px'
  g.fillText('FRIENDLY MATCH · GOR ANUGRAH', W / 2, 250)
  g.letterSpacing = '0px'

  // One scoreline, as on the board: teams on the edges, the tally in the middle.
  g.font = `400 64px ${SERIF}`; g.fillStyle = C.muted
  g.textAlign = 'left'; g.fillText('Uncrown', X, 400)
  g.textAlign = 'right'; g.fillText('PB SOR', W - X, 400)
  const gold = g.createLinearGradient(0, 270, 0, 420)
  gold.addColorStop(0, C.gold2); gold.addColorStop(.48, C.gold); gold.addColorStop(1, C.goldDim)
  g.fillStyle = gold; g.font = `400 190px ${SERIF}`
  g.textAlign = 'right'; g.fillText(String(t.a), W / 2 - 46, 420)
  g.textAlign = 'left'; g.fillText(String(t.b), W / 2 + 46, 420)
  g.textAlign = 'center'; g.fillStyle = C.dim; g.font = `400 96px ${SERIF}`; g.fillText('–', W / 2, 390)

  g.fillStyle = 'rgba(250,250,248,.16)'; g.fillRect(X, 480, W - 2 * X, 2)

  // Every finished partai: rows shrink to fit, so the full list always makes the story.
  const top = 510, bottom = 1700
  const rowH = Math.min(54, Math.floor((bottom - top) / Math.max(done.length, 1)))
  const fs = Math.max(16, Math.round(rowH * .52))
  // Scores are never cut: the sets column takes the width of the longest score; names give way instead.
  const sets = done.map(p => (p.sets ?? []).map(x => x.join('-')).join('  '))
  let setsFs = fs, setsW = 0
  for (; setsFs > 12; setsFs--) {
    g.font = `800 ${setsFs}px ${SANS}`
    setsW = Math.max(0, ...sets.map(x => g.measureText(x).width)) + 24
    if (setsW <= (W - 2 * X) * .38) break
  }
  const noW = fs * 3.6, sideW = (W - 2 * X - noW - setsW) / 2
  done.forEach((p, i) => {
    const y = top + i * rowH + rowH * .7
    const w = winner(p, s.format)
    if (i % 2) { g.fillStyle = 'rgba(250,250,248,.035)'; g.fillRect(X - 12, top + i * rowH, W - 2 * X + 24, rowH) }
    g.textAlign = 'left'; g.fillStyle = C.teal; g.font = `800 ${fs - 2}px ${SANS}`
    g.fillText(`${p.kind} ${p.no}`, X, y)
    g.fillStyle = w === 'a' ? C.text : C.muted
    g.fillText(fit(g, p.a.join(' / '), sideW - 12, w === 'a' ? 800 : 500, fs, 14), X + noW, y)
    g.textAlign = 'right'; g.fillStyle = w === 'b' ? C.text : C.muted
    g.fillText(fit(g, p.b.join(' / '), sideW - 12, w === 'b' ? 800 : 500, fs, 14), W - X, y)
    g.textAlign = 'center'; g.fillStyle = C.green; g.font = `800 ${setsFs}px ${SANS}`
    g.fillText(sets[i], X + noW + sideW + setsW / 2, y)
  })
  g.textAlign = 'center'
  if (!done.length) { g.fillStyle = C.dim; g.font = `500 28px ${SANS}`; g.fillText('Belum ada partai selesai.', W / 2, top + 60) }

  g.fillStyle = C.dim; g.font = `500 22px ${SANS}`
  g.fillText('See more at sparring.pbsor.org', W / 2, 1752)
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
