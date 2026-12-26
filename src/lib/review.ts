// Classificação dos lances e precisão de uma partida, a partir das avaliações do Stockfish.
// Tudo é medido em "chance de vitória" (0–100), como fazem o Lichess e o chess.com:
// perder 15 pontos de chance numa posição equilibrada pesa muito mais do que com 10 peões a mais.
import { Chess, type Square } from 'chess.js'
import { MATED, winPercent } from './engine'
import type { MoveClass, PosEval } from './db'

export const ANALYSIS_VERSION = 1

export const CLASS_INFO: Record<MoveClass, { name: string; symbol: string; color: string }> = {
  brilliant: { name: 'Brilhante', symbol: '!!', color: '#1baca6' },
  great: { name: 'Ótimo', symbol: '!', color: '#5c8bb0' },
  best: { name: 'Melhor', symbol: '★', color: '#7fa650' },
  excellent: { name: 'Excelente', symbol: '👍', color: '#96bc4b' },
  good: { name: 'Bom', symbol: '✓', color: '#97af8b' },
  book: { name: 'Teoria', symbol: '📖', color: '#a88865' },
  inaccuracy: { name: 'Imprecisão', symbol: '?!', color: '#f0c15c' },
  mistake: { name: 'Erro', symbol: '?', color: '#e58f2a' },
  blunder: { name: 'Capivarada', symbol: '??', color: '#ca3431' },
  miss: { name: 'Oportunidade perdida', symbol: '✕', color: '#ee6b55' },
}

/** Ordem de exibição no resumo. */
export const CLASS_ORDER: MoveClass[] = [
  'brilliant',
  'great',
  'best',
  'excellent',
  'good',
  'book',
  'inaccuracy',
  'mistake',
  'miss',
  'blunder',
]

/** Chance de vitória das brancas (0–100), com mate já consumado valendo 0 ou 100. */
export function whiteWin(e: Pick<PosEval, 'cp' | 'mate'>): number {
  if (e.cp !== undefined && Math.abs(e.cp) >= MATED) return e.cp > 0 ? 100 : 0
  return winPercent(e)
}

const VALUES: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }

export interface ClassifyInput {
  initialFen: string
  moves: string[]
  evals: PosEval[]
  bookPlies: number
}

export function classifyGame({ initialFen, moves, evals, bookPlies }: ClassifyInput): MoveClass[] {
  const chess = new Chess(initialFen)
  const classes: MoveClass[] = []
  const losses: number[] = []
  let prevMove: { to: string; captured?: string } | null = null

  moves.forEach((uci, i) => {
    const white = chess.turn() === 'w'
    const pov = (w: number) => (white ? w : 100 - w)
    const before = evals[i]
    const after = evals[i + 1]
    const winBefore = pov(whiteWin(before))
    const winAfter = pov(whiteWin(after))
    const loss = Math.max(0, winBefore - winAfter)
    losses.push(loss)

    const legalCount = chess.moves().length
    const move = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
    const isBest = sameMove(uci, before.best)

    let cls: MoveClass
    if (i < bookPlies) cls = 'book'
    else if (isBest || loss <= 1) cls = 'best'
    else if (loss <= 2.5) cls = 'excellent'
    else if (loss <= 5) cls = 'good'
    else if (loss <= 10) cls = 'inaccuracy'
    else if (loss <= 20) cls = 'mistake'
    else cls = 'blunder'

    // Oportunidade perdida: o adversário acabou de errar (ou havia mate forçado) e você não aproveitou
    const mateMissed = moverMate(before, white) > 0 && !(moverMate(after, white) > 0)
    const oppErred = i > 0 && losses[i - 1] >= 10
    if (cls !== 'book' && ((oppErred && loss >= 10) || (mateMissed && loss >= 5)) && winAfter >= 35) cls = 'miss'

    if (cls === 'best' && legalCount > 1) {
      // Ótimo: o único lance bom — o 2º melhor era bem pior (não conta recaptura óbvia)
      const recapture = prevMove?.captured && move.captured && prevMove.to === move.to
      if (before.second && !recapture && winAfter >= 30) {
        const winSecond = pov(whiteWin(before.second))
        if (winBefore - winSecond >= 15) cls = 'great'
      }
    }

    if ((cls === 'best' || cls === 'great' || cls === 'excellent') && winBefore < 97 && winAfter >= 45) {
      if (isSacrifice(chess, move.to, move.captured)) cls = 'brilliant'
    }

    classes.push(cls)
    prevMove = { to: move.to, captured: move.captured }
  })
  return classes
}

/** Mate forçado a favor de quem jogou (positivo) ou contra (negativo). */
function moverMate(e: PosEval, white: boolean): number {
  if (e.mate === undefined) return 0
  return white ? e.mate : -e.mate
}

function sameMove(a: string, b?: string) {
  if (!b) return false
  const norm = (u: string) => (u.length === 5 && u[4] === 'q' ? u.slice(0, 4) : u)
  return norm(a) === norm(b)
}

/**
 * Sacrifício: a peça que acabou de jogar (cavalo ou maior) fica onde o adversário
 * pode tomá-la ganhando material — e mesmo assim o lance é bom.
 */
function isSacrifice(chess: Chess, to: Square, captured?: string): boolean {
  const piece = chess.get(to)
  if (!piece) return false
  const value = VALUES[piece.type]
  if (value < 3) return false
  const them = chess.turn()
  const attackers = chess.attackers(to, them)
  if (!attackers.length) return false
  const cheapest = Math.min(...attackers.map((sq) => VALUES[chess.get(sq)?.type ?? 'k'] || 100))
  const defended = chess.isAttacked(to, piece.color)
  const lost = defended ? Math.max(0, value - cheapest) : value
  return lost - (captured ? VALUES[captured] : 0) >= 2
}

// ---------- precisão (fórmula do Lichess) ----------

/** Precisão de um lance a partir da chance de vitória perdida. */
function moveAccuracy(winBefore: number, winAfter: number) {
  const loss = Math.max(0, winBefore - winAfter)
  return Math.min(100, Math.max(0, 103.1668 * Math.exp(-0.04354 * loss) - 3.1669 + 1)) // +1: margem pela análise imperfeita
}

function stdDev(xs: number[]) {
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length
  return Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / xs.length)
}

/**
 * Média entre a média ponderada pela "volatilidade" da posição e a média harmônica
 * (que pune mais as capivaradas), como no Lichess.
 */
export function gameAccuracy(initialFen: string, evals: PosEval[]): { white: number; black: number } {
  const wins = evals.map(whiteWin)
  const n = wins.length - 1
  if (n < 1) return { white: 100, black: 100 }
  const whiteFirst = initialFen.split(' ')[1] !== 'b'
  const size = Math.min(8, Math.max(2, Math.floor(n / 10)))
  const windows: number[][] = []
  for (let i = 0; i < Math.min(size - 2, n); i++) windows.push(wins.slice(0, size))
  for (let i = 0; i + size <= wins.length; i++) windows.push(wins.slice(i, i + size))
  const weights = windows.map((w) => Math.min(12, Math.max(0.5, stdDev(w))))

  const acc = { white: [] as number[], black: [] as number[] }
  const wts = { white: [] as number[], black: [] as number[] }
  for (let i = 0; i < n; i++) {
    const isWhite = (i % 2 === 0) === whiteFirst
    const side = isWhite ? 'white' : 'black'
    const pov = (w: number) => (isWhite ? w : 100 - w)
    acc[side].push(moveAccuracy(pov(wins[i]), pov(wins[i + 1])))
    wts[side].push(weights[Math.min(i, weights.length - 1)] ?? 1)
  }
  const final = (side: 'white' | 'black') => {
    const a = acc[side]
    if (!a.length) return 100
    const w = wts[side]
    const weighted = a.reduce((s, x, i) => s + x * w[i], 0) / w.reduce((s, x) => s + x, 0)
    const harmonic = a.length / a.reduce((s, x) => s + 1 / Math.max(x, 1), 0)
    return Math.round(((weighted + harmonic) / 2) * 10) / 10
  }
  return { white: final('white'), black: final('black') }
}
