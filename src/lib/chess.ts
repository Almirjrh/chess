import { Chess, type Square } from 'chess.js'
import type { Key } from 'chessground/types'

export type Color = 'white' | 'black'

export function turnColor(chess: Chess): Color {
  return chess.turn() === 'w' ? 'white' : 'black'
}

/** Lances legais no formato do Chessground (origem -> destinos). */
export function legalDests(chess: Chess): Map<Key, Key[]> {
  const dests = new Map<Key, Key[]>()
  for (const m of chess.moves({ verbose: true })) {
    const list = dests.get(m.from as Key) ?? []
    list.push(m.to as Key)
    dests.set(m.from as Key, list)
  }
  return dests
}

export function isPromotion(chess: Chess, from: string, to: string): boolean {
  const piece = chess.get(from as Square)
  return piece?.type === 'p' && (to[1] === '8' || to[1] === '1')
}

export function parseUci(uci: string) {
  return { from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci.length > 4 ? uci[4] : undefined }
}

/** Aplica um lance UCI e devolve o objeto do chess.js (ou null se ilegal). */
export function playUci(chess: Chess, uci: string) {
  try {
    return chess.move(parseUci(uci))
  } catch {
    return null
  }
}

/** Converte uma sequência UCI em SAN a partir de uma posição. */
export function pvToSan(fen: string, pv: string[], max = 8): string[] {
  const c = new Chess(fen)
  const out: string[] = []
  for (const uci of pv.slice(0, max)) {
    const m = playUci(c, uci)
    if (!m) break
    out.push(m.san)
  }
  return out
}

/** Numeração "12. Cf3 Cc6" a partir do número de lance e de quem joga. */
export function formatLine(fen: string, sans: string[]): string {
  const parts = fen.split(' ')
  let moveNo = Number(parts[5] ?? 1)
  let white = parts[1] !== 'b'
  const out: string[] = []
  sans.forEach((san, i) => {
    if (white) out.push(`${moveNo}.`)
    else if (i === 0) out.push(`${moveNo}...`)
    out.push(toPortuguese(san))
    if (!white) moveNo++
    white = !white
  })
  return out.join(' ')
}

const PT: Record<string, string> = { N: 'C', B: 'B', R: 'T', Q: 'D', K: 'R' }

/** Notação em português (C=Cavalo, B=Bispo, T=Torre, D=Dama, R=Rei). */
export function toPortuguese(san: string): string {
  return san.replace(/[NBRQK]/g, (p) => PT[p])
}
