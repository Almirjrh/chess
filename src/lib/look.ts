// Treino de olhar: os passos de análise de uma posição (material, ameaças, peças soltas,
// xeques/capturas, lances candidatos). Tudo é calculado pelas regras do xadrez, sem motor.
import { Chess, SQUARES, type Color as PColor, type PieceSymbol, type Square } from 'chess.js'
import { getKV, setKV } from './db'
import { getPlayerRating, loadPuzzles, type Puzzle } from './puzzles'
import { parseUci, playUci, type Color } from './chess'

const VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 }
const NAME: Record<PieceSymbol, [string, 'm' | 'f']> = {
  p: ['Peão', 'm'],
  n: ['Cavalo', 'm'],
  b: ['Bispo', 'm'],
  r: ['Torre', 'f'],
  q: ['Dama', 'f'],
  k: ['Rei', 'm'],
}

export type StepKey = 'material' | 'threats' | 'loose' | 'cct' | 'candidates' | 'choice'

export const STEP_LABEL: Record<StepKey, string> = {
  material: 'Material',
  threats: 'Ameaças dele',
  loose: 'Peças soltas',
  cct: 'Xeques e capturas',
  candidates: 'Lances candidatos',
  choice: 'Escolha final',
}

/** "Cavalo preto em f6" */
export function pieceName(chess: Chess, sq: Square): string {
  const p = chess.get(sq)
  if (!p) return sq
  const [name, gender] = NAME[p.type]
  const color = p.color === 'w' ? (gender === 'm' ? 'branco' : 'branca') : gender === 'm' ? 'preto' : 'preta'
  return `${name} ${color} em ${sq}`
}

function piecesOf(chess: Chess, color?: PColor) {
  const out: { sq: Square; type: PieceSymbol; color: PColor }[] = []
  for (const sq of SQUARES) {
    const p = chess.get(sq)
    if (p && (!color || p.color === color)) out.push({ sq, type: p.type, color: p.color })
  }
  return out
}

/** Pontos de material de cada lado (P=1, C/B=3, T=5, D=9). */
export function material(chess: Chess): { w: number; b: number } {
  const total = { w: 0, b: 0 }
  for (const p of piecesOf(chess)) if (p.type !== 'k') total[p.color] += VALUE[p.type]
  return total
}

/**
 * Peças de `color` em perigo: atacadas e (sem defesa, atacadas por uma peça de menor valor
 * ou com mais atacantes do que defensores).
 * Devolve, para cada uma, a casa do atacante mais barato.
 */
export function dangerous(chess: Chess, color: PColor): Map<Square, Square> {
  const enemy: PColor = color === 'w' ? 'b' : 'w'
  const out = new Map<Square, Square>()
  for (const p of piecesOf(chess, color)) {
    if (p.type === 'k') continue
    const attackers = chess.attackers(p.sq, enemy)
    if (!attackers.length) continue
    const cheapest = attackers.reduce((a, b) => (VALUE[chess.get(b)!.type] < VALUE[chess.get(a)!.type] ? b : a))
    const defenders = chess.attackers(p.sq, color).length
    if (!defenders || VALUE[chess.get(cheapest)!.type] < VALUE[p.type] || attackers.length > defenders) out.set(p.sq, cheapest)
  }
  return out
}

/** Peças (sem contar Reis e peões) dos dois lados que nenhuma peça amiga defende. */
export function loosePieces(chess: Chess): Square[] {
  return piecesOf(chess)
    .filter((p) => p.type !== 'k' && p.type !== 'p' && chess.attackers(p.sq, p.color).length === 0)
    .map((p) => p.sq)
}

/** Lances de quem joga (um por par origem-destino) que dão xeque e que capturam. */
export function checksAndCaptures(chess: Chess) {
  const checks = new Map<string, { from: Square; to: Square }>()
  const captures = new Map<string, { from: Square; to: Square }>()
  for (const m of chess.moves({ verbose: true })) {
    const key = m.from + m.to
    if (m.san.includes('+') || m.san.includes('#')) checks.set(key, { from: m.from, to: m.to })
    if (m.captured) captures.set(key, { from: m.from, to: m.to })
  }
  return { checks: [...checks.values()], captures: [...captures.values()] }
}

// ---------- posições ----------

export interface LookPosition {
  puzzle: Puzzle
  /** Posição depois do lance do adversário: é a vez do jogador */
  fen: string
  color: Color
  /** Último lance do adversário (para destacar) */
  last: [string, string]
  /** Melhor lance (UCI) e continuação da solução */
  best: string
  line: string[]
}

const SEEN_KEY = 'lookSeen'

export async function nextLookPosition(): Promise<LookPosition | null> {
  const { list } = await loadPuzzles()
  const seen = new Set(await getKV<string[]>(SEEN_KEY, []))
  const { rating } = await getPlayerRating()
  // Posições com solução curta e que o jogador consiga ler com calma
  const usable = list.filter((p) => p.moves.length >= 2 && p.moves.length <= 6)
  let pool: Puzzle[] = []
  for (const window of [150, 300, 600, 2000]) {
    pool = usable.filter((p) => !seen.has(p.id) && Math.abs(p.rating - rating) <= window)
    if (pool.length) break
  }
  if (!pool.length) pool = usable
  if (!pool.length) return null
  const puzzle = pool[Math.floor(Math.random() * pool.length)]
  const chess = new Chess(puzzle.fen)
  const m = playUci(chess, puzzle.moves[0])
  if (!m) return null
  const { from, to } = parseUci(puzzle.moves[0])
  await setKV(SEEN_KEY, [...seen, puzzle.id].slice(-400))
  return {
    puzzle,
    fen: chess.fen(),
    color: chess.turn() === 'w' ? 'white' : 'black',
    last: [from, to],
    best: puzzle.moves[1],
    line: puzzle.moves.slice(1),
  }
}

/** O lance é o da solução ou dá mate (alguns exercícios têm mais de um mate). */
export function isGoodMove(fen: string, uci: string, best: string): boolean {
  if (uci === best) return true
  const c = new Chess(fen)
  return !!playUci(c, uci) && c.isCheckmate()
}

// ---------- desempenho ----------

export type LookStats = {
  done: number
  steps: Partial<Record<StepKey, { ok: number; total: number }>>
}

export function getLookStats() {
  return getKV<LookStats>('lookStats', { done: 0, steps: {} })
}

export async function recordLook(results: Partial<Record<StepKey, boolean>>) {
  const stats = await getLookStats()
  stats.done++
  for (const [k, ok] of Object.entries(results) as [StepKey, boolean][]) {
    const s = (stats.steps[k] ??= { ok: 0, total: 0 })
    s.total++
    if (ok) s.ok++
  }
  await setKV('lookStats', stats)
  return stats
}
