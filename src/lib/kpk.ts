// Tabela exata de Rei e peão × Rei (calculada no próprio aparelho, uma vez por sessão).
// Para cada posição sabe se as brancas ganham e em quantos lances (meios-lances) o peão chega a promover
// com segurança — usada para conferir cada lance do jogador e para o "adversário perfeito".
// Convenção: o peão é sempre branco; casas 0–63 com a1 = 0, b1 = 1 … h8 = 63.

import { getKV, setKV } from './db'

const CACHE_KEY = 'kpkTable:v1'
const INVALID = 1
const DRAW = 2
const WIN = 3

export type KpkResult = 'win' | 'draw'

export interface KpkPos {
  wk: number
  bk: number
  wp: number
  /** true = brancas jogam */
  white: boolean
}

const file = (s: number) => s & 7
const rank = (s: number) => s >> 3
const dist = (a: number, b: number) => Math.max(Math.abs(file(a) - file(b)), Math.abs(rank(a) - rank(b)))

const KING_STEPS: number[][] = []
for (let s = 0; s < 64; s++) {
  const list: number[] = []
  for (let df = -1; df <= 1; df++)
    for (let dr = -1; dr <= 1; dr++) {
      if (!df && !dr) continue
      const f = file(s) + df
      const r = rank(s) + dr
      if (f >= 0 && f < 8 && r >= 0 && r < 8) list.push(r * 8 + f)
    }
  KING_STEPS.push(list)
}

const idx = (white: boolean, wk: number, bk: number, wp: number) => (((white ? 0 : 1) * 64 + wk) * 64 + bk) * 64 + wp
const pawnAttacks = (wp: number, s: number) =>
  rank(s) === rank(wp) + 1 && Math.abs(file(s) - file(wp)) === 1

interface Table {
  res: Uint8Array
  dtc: Uint8Array
}

let table: Table | null = null

/** Movimentos legais (posição seguinte) de quem joga. `null` no lugar da posição = peão capturado/promovido sem segurança. */
function successors(white: boolean, wk: number, bk: number, wp: number): (number | 'draw')[] {
  const out: (number | 'draw')[] = []
  if (white) {
    for (const to of KING_STEPS[wk]) {
      if (to === wp || dist(to, bk) <= 1) continue
      out.push(idx(false, to, bk, wp))
    }
    const up = wp + 8
    if (up !== wk && up !== bk) {
      if (rank(up) === 7) {
        // Promove: só é seguro se o Rei preto não puder capturar a nova Dama
        if (dist(bk, up) > 1 || dist(wk, up) <= 1) out.push(-1)
        else out.push('draw')
      } else {
        out.push(idx(false, wk, bk, up))
        const up2 = wp + 16
        if (rank(wp) === 1 && up2 !== wk && up2 !== bk) out.push(idx(false, wk, bk, up2))
      }
    }
  } else {
    for (const to of KING_STEPS[bk]) {
      if (dist(to, wk) <= 1 || pawnAttacks(wp, to)) continue
      if (to === wp) {
        out.push('draw') // capturou o peão (já sabemos que não está defendido)
        continue
      }
      out.push(idx(true, wk, to, wp))
    }
  }
  return out
}

function build(): Table {
  const N = 2 * 64 * 64 * 64
  const res = new Uint8Array(N)
  const dtc = new Uint8Array(N)
  const todo: number[] = []

  for (let w = 0; w < 2; w++)
    for (let wk = 0; wk < 64; wk++)
      for (let bk = 0; bk < 64; bk++)
        for (let wp = 8; wp < 56; wp++) {
          const white = w === 0
          const i = idx(white, wk, bk, wp)
          if (wk === bk || wk === wp || bk === wp || dist(wk, bk) <= 1 || (white && pawnAttacks(wp, bk))) {
            res[i] = INVALID
            continue
          }
          if (white && rank(wp) === 6) {
            const q = wp + 8
            if (q !== wk && q !== bk && (dist(bk, q) > 1 || dist(wk, q) <= 1)) {
              res[i] = WIN
              dtc[i] = 1
              continue
            }
          }
          if (!white) {
            const moves = successors(false, wk, bk, wp)
            if (moves.length === 0) {
              // Sem lances: afogado (empate) ou mate pelo peão (vitória)
              res[i] = pawnAttacks(wp, bk) ? WIN : DRAW
              continue
            }
            if (moves.includes('draw')) {
              res[i] = DRAW
              continue
            }
          }
          todo.push(i)
        }

  // Iteração para trás: a cada passada resolve as posições cujo resultado já se conhece um lance adiante
  let pass = 1
  let pending = todo
  while (pending.length) {
    pass++
    const next: number[] = []
    const resolved: [number, number, number][] = []
    for (const i of pending) {
      const wp = i & 63
      const bk = (i >> 6) & 63
      const wk = (i >> 12) & 63
      const white = i >> 18 === 0
      const moves = successors(white, wk, bk, wp)
      let r = 0
      let d = 0
      if (white) {
        let unknown = false
        let best = 255
        for (const m of moves) {
          if (m === 'draw') continue
          if (m === -1) {
            best = 0
            continue
          }
          if (res[m] === WIN) best = Math.min(best, dtc[m])
          else if (res[m] !== DRAW) unknown = true
        }
        if (best < 255) {
          r = WIN
          d = best + 1
        } else if (!unknown) r = DRAW
      } else {
        let unknown = false
        let worst = 0
        for (const m of moves) {
          if (m === 'draw' || m === -1) continue
          if (res[m] === DRAW) {
            r = DRAW
            break
          }
          if (res[m] === WIN) worst = Math.max(worst, dtc[m])
          else unknown = true
        }
        if (!r && !unknown) {
          r = WIN
          d = worst + 1
        }
      }
      if (r) resolved.push([i, r, d])
      else next.push(i)
    }
    // Aplica só depois da passada, para a distância ser exata
    for (const [i, r, d] of resolved) {
      res[i] = r
      dtc[i] = Math.min(255, d)
    }
    if (resolved.length === 0) {
      for (const i of next) res[i] = DRAW
      break
    }
    pending = next
  }
  return { res, dtc }
}

function getTable(): Table {
  table ??= build()
  return table
}

/** Prepara a tabela: lê do aparelho ou calcula (1–3 s no celular, só na primeira vez). */
export async function prepareKpk(): Promise<void> {
  if (table) return
  const saved = await getKV<Table | null>(CACHE_KEY, null).catch(() => null)
  if (saved?.res?.length === 2 * 64 * 64 * 64) {
    table = saved
    return
  }
  await new Promise((r) => setTimeout(r, 30)) // deixa a tela mostrar "Preparando…"
  getTable()
  void setKV(CACHE_KEY, table).catch(() => {})
}

export function probe(p: KpkPos): { result: KpkResult; dtc: number } | null {
  const t = getTable()
  const i = idx(p.white, p.wk, p.bk, p.wp)
  const r = t.res[i]
  if (r === INVALID || r === 0) return null
  return { result: r === WIN ? 'win' : 'draw', dtc: t.dtc[i] }
}

// ---------- ponte com FEN ----------

export const sqName = (s: number) => 'abcdefgh'[file(s)] + (rank(s) + 1)
export const sqIndex = (name: string) => (Number(name[1]) - 1) * 8 + 'abcdefgh'.indexOf(name[0])

/** Lê uma FEN de Rei e peão × Rei. `flip` quando o peão é preto (a tabela é sempre do ponto de vista do peão branco). */
export function fromFen(fen: string): (KpkPos & { flip: boolean }) | null {
  const [board, turn] = fen.split(' ')
  const pieces: Record<string, number[]> = {}
  board.split('/').forEach((row, r) => {
    let f = 0
    for (const ch of row) {
      if (/\d/.test(ch)) f += Number(ch)
      else {
        ;(pieces[ch] ??= []).push((7 - r) * 8 + f)
        f++
      }
    }
  })
  const keys = Object.keys(pieces).sort().join('')
  if (keys === 'KPk' && pieces.P.length === 1) {
    return { wk: pieces.K[0], bk: pieces.k[0], wp: pieces.P[0], white: turn === 'w', flip: false }
  }
  if (keys === 'Kkp' && pieces.p.length === 1) {
    const m = (s: number) => (7 - rank(s)) * 8 + file(s)
    return { wk: m(pieces.k[0]), bk: m(pieces.K[0]), wp: m(pieces.p[0]), white: turn === 'b', flip: true }
  }
  return null
}

export function toFen(p: KpkPos): string {
  const rows: string[] = []
  for (let r = 7; r >= 0; r--) {
    let row = ''
    let empty = 0
    for (let f = 0; f < 8; f++) {
      const s = r * 8 + f
      const ch = s === p.wk ? 'K' : s === p.bk ? 'k' : s === p.wp ? 'P' : ''
      if (ch) {
        if (empty) row += empty
        empty = 0
        row += ch
      } else empty++
    }
    if (empty) row += empty
    rows.push(row)
  }
  return `${rows.join('/')} ${p.white ? 'w' : 'b'} - - 0 1`
}

/** Avalia a posição de uma FEN qualquer com Rei e peão × Rei. */
export function probeFen(fen: string): { result: KpkResult; dtc: number } | null {
  const p = fromFen(fen)
  return p ? probe(p) : null
}

// ---------- geração de exercícios ----------

/** Todos os lances de quem joga, com o resultado de cada um (do ponto de vista das brancas). */
export function scoredMoves(p: KpkPos): { uci: string; result: KpkResult; dtc: number }[] {
  const out: { uci: string; result: KpkResult; dtc: number }[] = []
  const add = (from: number, to: number, next: KpkPos | 'win' | 'draw', promo = '') => {
    const uci = sqName(from) + sqName(to) + promo
    if (next === 'win' || next === 'draw') out.push({ uci, result: next, dtc: 0 })
    else {
      const r = probe(next)
      if (r) out.push({ uci, ...r })
    }
  }
  if (p.white) {
    for (const to of KING_STEPS[p.wk]) {
      if (to === p.wp || dist(to, p.bk) <= 1) continue
      add(p.wk, to, { ...p, wk: to, white: false })
    }
    const up = p.wp + 8
    if (up !== p.wk && up !== p.bk) {
      if (rank(up) === 7) add(p.wp, up, dist(p.bk, up) > 1 || dist(p.wk, up) <= 1 ? 'win' : 'draw', 'q')
      else {
        add(p.wp, up, { ...p, wp: up, white: false })
        const up2 = p.wp + 16
        if (rank(p.wp) === 1 && up2 !== p.wk && up2 !== p.bk) add(p.wp, up2, { ...p, wp: up2, white: false })
      }
    }
  } else {
    for (const to of KING_STEPS[p.bk]) {
      if (dist(to, p.wk) <= 1 || pawnAttacks(p.wp, to)) continue
      if (to === p.wp) add(p.bk, to, 'draw')
      else add(p.bk, to, { ...p, bk: to, white: true })
    }
  }
  return out
}

export type KpkDrill = 'attack' | 'defend'

/**
 * Sorteia uma posição instrutiva:
 * - attack: brancas jogam e ganham, mas só 1–2 lances mantêm a vitória;
 * - defend: pretas jogam e empatam, mas só 1–2 lances seguram o empate.
 */
export function randomKpk(drill: KpkDrill, rnd = Math.random): KpkPos {
  for (let tries = 0; tries < 20000; tries++) {
    const wp = 8 + Math.floor(rnd() * 32) // peão da 2ª à 5ª fileira
    const pf = file(wp)
    if (drill === 'attack' && (pf === 0 || pf === 7) && rnd() < 0.8) continue // peão de torre quase sempre empata
    const near = () => {
      const f = Math.min(7, Math.max(0, file(wp) + Math.floor(rnd() * 5) - 2))
      const r = Math.min(7, Math.max(0, rank(wp) + Math.floor(rnd() * 5) - 1))
      return r * 8 + f
    }
    const wk = near()
    const bk = drill === 'defend' && rnd() < 0.3 ? Math.floor(rnd() * 64) : near() + (rnd() < 0.5 ? 8 : 16)
    if (bk > 63) continue
    const p: KpkPos = { wk, bk, wp, white: drill === 'attack' }
    const r = probe(p)
    if (!r) continue
    if (drill === 'attack') {
      if (r.result !== 'win' || r.dtc < 9) continue
      const moves = scoredMoves(p)
      const good = moves.filter((m) => m.result === 'win').length
      if (good === 0 || good > 2 || moves.length - good < 2) continue
    } else {
      if (r.result !== 'draw') continue
      const moves = scoredMoves(p)
      const good = moves.filter((m) => m.result === 'draw').length
      if (good === 0 || good > 2 || moves.length - good < 2) continue
    }
    return p
  }
  // Posição clássica de oposição, caso o sorteio não encontre nada
  return drill === 'attack'
    ? { wk: sqIndex('e4'), bk: sqIndex('e6'), wp: sqIndex('e3'), white: true }
    : { wk: sqIndex('e5'), bk: sqIndex('e7'), wp: sqIndex('e4'), white: false }
}
