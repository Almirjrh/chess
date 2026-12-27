// Análise de posição por aspectos (desequilíbrios): quem está melhor em cada um.
// Tudo calculado por regras simples sobre o tabuleiro; os números aparecem para o jogador aprender.
import { Chess, SQUARES, type Color as PColor, type Square } from 'chess.js'
import { getKV, setKV } from './db'
import { loadPuzzles, getPlayerRating, type Puzzle } from './puzzles'
import type { Color } from './chess'
import { dangerous } from './look'

export type Verdict = 'me' | 'even' | 'them'

export type AspectKey = 'material' | 'king' | 'activity' | 'space' | 'structure' | 'passed' | 'files' | 'bishops'

export interface Aspect {
  key: AspectKey
  title: string
  question: string
  verdict: Verdict
  /** Os números por trás do veredito */
  why: string
  /** Casas para destacar no tabuleiro depois da resposta (suas = verde, dele = vermelho) */
  mine: Square[]
  theirs: Square[]
  /** Plano sugerido quando você está melhor / pior neste aspecto */
  planBetter: string
  planWorse: string
}

export const ASPECT_TITLE: Record<AspectKey, string> = {
  material: 'Material',
  king: 'Segurança do Rei',
  activity: 'Atividade das peças',
  space: 'Espaço',
  structure: 'Estrutura de peões',
  passed: 'Peões passados',
  files: 'Colunas abertas',
  bishops: 'Par de bispos',
}

const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 } as const
const other = (c: PColor): PColor => (c === 'w' ? 'b' : 'w')
const file = (sq: Square) => sq.charCodeAt(0) - 97
const rank = (sq: Square) => Number(sq[1])
const at = (f: number, r: number) => (f >= 0 && f < 8 && r >= 1 && r <= 8 ? ((String.fromCharCode(97 + f) + r) as Square) : null)

function piecesOf(chess: Chess, color: PColor) {
  const out: { sq: Square; type: 'p' | 'n' | 'b' | 'r' | 'q' | 'k' }[] = []
  for (const sq of SQUARES) {
    const p = chess.get(sq)
    if (p && p.color === color) out.push({ sq, type: p.type })
  }
  return out
}

function pick(mine: number, theirs: number, min: number): Verdict {
  const d = mine - theirs
  return d >= min ? 'me' : d <= -min ? 'them' : 'even'
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

export function computeAspects(chess: Chess, me: PColor): Aspect[] {
  const he = other(me)
  const mineP = piecesOf(chess, me)
  const theirP = piecesOf(chess, he)
  const pawns = (c: PColor) => (c === me ? mineP : theirP).filter((p) => p.type === 'p').map((p) => p.sq)
  const out: Aspect[] = []

  // 1. Material
  {
    const sum = (list: typeof mineP) => list.reduce((s, p) => s + VALUE[p.type], 0)
    const a = sum(mineP)
    const b = sum(theirP)
    out.push({
      key: 'material',
      title: ASPECT_TITLE.material,
      question: 'Quem tem mais material?',
      verdict: pick(a, b, 1),
      why: `Você ${a} pontos × ele ${b}`,
      mine: [],
      theirs: [],
      planBetter: 'Está na frente: troque peças (principalmente as damas) e simplifique.',
      planWorse: 'Está atrás: evite trocas, complique e procure ataque ao Rei ou xeque perpétuo.',
    })
  }

  // 2. Segurança do Rei (só com damas no jogo)
  const queens = mineP.some((p) => p.type === 'q') || theirP.some((p) => p.type === 'q')
  if (queens) {
    const safety = (c: PColor) => {
      const king = (c === me ? mineP : theirP).find((p) => p.type === 'k')!.sq
      const dir = c === 'w' ? 1 : -1
      const own = new Set(pawns(c))
      let shield = 0
      for (let df = -1; df <= 1; df++) {
        const f = file(king) + df
        const near = [at(f, rank(king) + dir), at(f, rank(king) + 2 * dir)]
        if (near.some((s) => s && own.has(s))) shield++
      }
      let zone = 0
      for (let df = -1; df <= 1; df++)
        for (let dr = -1; dr <= 1; dr++) {
          const s = at(file(king) + df, rank(king) + dr)
          if (s && s !== king && chess.attackers(s, other(c)).length) zone++
        }
      const home = c === 'w' ? 1 : 8
      // Abrigado = na primeira fileira, nas colunas a, b, c, g ou h
      const castled = rank(king) === home && [0, 1, 2, 6, 7].includes(file(king))
      return { king, shield, zone, castled, score: shield * 2 + (castled ? 1 : 0) - zone }
    }
    const a = safety(me)
    const b = safety(he)
    const desc = (s: ReturnType<typeof safety>) => `${plural(s.shield, 'peão', 'peões')} de escudo${s.castled ? ', rei abrigado' : ', rei no centro'}, ${plural(s.zone, 'casa', 'casas')} ao redor sob ataque`
    out.push({
      key: 'king',
      title: ASPECT_TITLE.king,
      question: 'Qual Rei está mais seguro?',
      verdict: pick(a.score, b.score, 2),
      why: `Você: ${desc(a)}. Ele: ${desc(b)}.`,
      mine: [a.king],
      theirs: [b.king],
      planBetter: 'Seu Rei está mais seguro: dá para atacar o Rei dele (peões e peças para esse lado).',
      planWorse: 'Seu Rei está menos seguro: faça o roque e feche a posição antes de atacar.',
    })
  }

  // 3. Atividade das peças: quantas casas as peças (sem peões e Rei) controlam
  {
    const activity = (c: PColor) => {
      let n = 0
      for (const sq of SQUARES) for (const a of chess.attackers(sq, c)) if (!['p', 'k'].includes(chess.get(a)!.type)) n++
      return n
    }
    const a = activity(me)
    const b = activity(he)
    out.push({
      key: 'activity',
      title: ASPECT_TITLE.activity,
      question: 'Quem tem as peças mais ativas?',
      verdict: pick(a, b, Math.max(4, Math.round(Math.max(a, b) * 0.15))),
      why: `Casas controladas pelas peças: você ${a} × ele ${b}`,
      mine: [],
      theirs: [],
      planBetter: 'Suas peças estão mais ativas: aumente a pressão e não troque suas melhores peças.',
      planWorse: 'Suas peças estão menos ativas: leve a pior peça para uma casa melhor, antes de qualquer coisa.',
    })
  }

  // 4. Espaço: casas da metade do adversário controladas por peões (ou ocupadas por eles)
  {
    const space = (c: PColor) => {
      const set = new Set<Square>()
      const dir = c === 'w' ? 1 : -1
      const inEnemyHalf = (s: Square) => (c === 'w' ? rank(s) >= 5 : rank(s) <= 4)
      for (const p of pawns(c)) {
        if (inEnemyHalf(p)) set.add(p)
        for (const df of [-1, 1]) {
          const s = at(file(p) + df, rank(p) + dir)
          if (s && inEnemyHalf(s)) set.add(s)
        }
      }
      return set.size
    }
    const a = space(me)
    const b = space(he)
    out.push({
      key: 'space',
      title: ASPECT_TITLE.space,
      question: 'Quem tem mais espaço?',
      verdict: pick(a, b, 3),
      why: `Casas na metade dele controladas por seus peões: ${a}. Dele na sua metade: ${b}.`,
      mine: [],
      theirs: [],
      planBetter: 'Tem mais espaço: evite trocar peças (quem tem menos espaço quer trocar) e restrinja o adversário.',
      planWorse: 'Tem menos espaço: troque peças para aliviar e prepare um avanço de peão (quebra) no centro.',
    })
  }

  // 5. Estrutura: peões isolados e dobrados
  {
    const weak = (c: PColor) => {
      const own = pawns(c)
      const byFile = new Map<number, Square[]>()
      for (const p of own) byFile.set(file(p), [...(byFile.get(file(p)) ?? []), p])
      const isolated = own.filter((p) => !byFile.has(file(p) - 1) && !byFile.has(file(p) + 1))
      const doubled = [...byFile.values()].filter((l) => l.length > 1).flat()
      return { isolated, doubled, bad: isolated.length + (doubled.length ? doubled.length - new Set(doubled.map(file)).size : 0) }
    }
    const a = weak(me)
    const b = weak(he)
    if (a.bad + b.bad > 0) {
      const d = (w: ReturnType<typeof weak>) => `${plural(w.isolated.length, 'isolado', 'isolados')}, ${plural(w.doubled.length, 'dobrado', 'dobrados')}`
      out.push({
        key: 'structure',
        title: ASPECT_TITLE.structure,
        question: 'Quem tem a melhor estrutura de peões?',
        verdict: pick(b.bad, a.bad, 1), // menos fraquezas = melhor
        why: `Peões fracos — você: ${d(a)}. Ele: ${d(b)}.`,
        mine: [...new Set([...a.isolated, ...a.doubled])],
        theirs: [...new Set([...b.isolated, ...b.doubled])],
        planBetter: 'Os peões dele são mais fracos: ataque os isolados e dobrados com as peças (e leve para o final).',
        planWorse: 'Seus peões são mais fracos: proteja-os e evite chegar a um final sem peças.',
      })
    }
  }

  // 6. Peões passados
  {
    const passed = (c: PColor) =>
      pawns(c).filter((p) => {
        const dir = c === 'w' ? 1 : -1
        return !pawns(other(c)).some((q) => Math.abs(file(q) - file(p)) <= 1 && (rank(q) - rank(p)) * dir > 0)
      })
    const a = passed(me)
    const b = passed(he)
    if (a.length + b.length > 0) {
      out.push({
        key: 'passed',
        title: ASPECT_TITLE.passed,
        question: 'Quem tem peão passado?',
        verdict: pick(a.length, b.length, 1),
        why: `Peões passados — você: ${a.length ? a.join(', ') : 'nenhum'}. Ele: ${b.length ? b.join(', ') : 'nenhum'}.`,
        mine: a,
        theirs: b,
        planBetter: 'Você tem peão passado: apoie-o com as torres e empurre; troque peças para o final.',
        planWorse: 'Ele tem peão passado: bloqueie-o com uma peça (o Cavalo é ótimo) e evite trocas.',
      })
    }
  }

  // 7. Colunas abertas: torres e damas nelas
  {
    const pawnFiles = (c: PColor) => new Set(pawns(c).map(file))
    const mf = pawnFiles(me)
    const hf = pawnFiles(he)
    const open = [0, 1, 2, 3, 4, 5, 6, 7].filter((f) => !mf.has(f) && !hf.has(f))
    const semi = (own: Set<number>, enemy: Set<number>) => [0, 1, 2, 3, 4, 5, 6, 7].filter((f) => !own.has(f) && enemy.has(f))
    const mySemi = semi(mf, hf)
    const hisSemi = semi(hf, mf)
    const heavy = (c: PColor) => (c === me ? mineP : theirP).filter((p) => p.type === 'r' || p.type === 'q')
    if (open.length + mySemi.length + hisSemi.length > 0 && (heavy(me).length || heavy(he).length)) {
      const score = (c: PColor, semiFiles: number[]) => {
        const marked: Square[] = []
        let s = 0
        for (const p of heavy(c)) {
          if (open.includes(file(p.sq))) (s += 2), marked.push(p.sq)
          else if (semiFiles.includes(file(p.sq))) (s += 1), marked.push(p.sq)
        }
        return { s, marked }
      }
      const a = score(me, mySemi)
      const b = score(he, hisSemi)
      const names = open.map((f) => String.fromCharCode(97 + f))
      out.push({
        key: 'files',
        title: ASPECT_TITLE.files,
        question: 'Quem controla melhor as colunas abertas?',
        verdict: pick(a.s, b.s, 1),
        why: `${names.length ? `Colunas abertas: ${names.join(', ')}. ` : ''}Torres/damas em coluna aberta ou semiaberta — você: ${a.marked.length}, ele: ${b.marked.length}.`,
        mine: a.marked,
        theirs: b.marked,
        planBetter: 'Suas torres dominam as colunas: dobre as torres e invada a 7ª fileira.',
        planWorse: 'Ele domina as colunas: dispute-as com uma torre (ou troque as torres).',
      })
    }
  }

  // 8. Par de bispos
  {
    const bishops = (list: typeof mineP) => list.filter((p) => p.type === 'b')
    const a = bishops(mineP)
    const b = bishops(theirP)
    if ((a.length >= 2) !== (b.length >= 2)) {
      out.push({
        key: 'bishops',
        title: ASPECT_TITLE.bishops,
        question: 'Quem tem o par de bispos?',
        verdict: a.length >= 2 ? 'me' : 'them',
        why: `Bispos — você: ${a.length}, ele: ${b.length}`,
        mine: a.map((p) => p.sq),
        theirs: b.map((p) => p.sq),
        planBetter: 'Você tem o par de bispos: abra a posição (troque peões) para eles brilharem.',
        planWorse: 'Ele tem o par de bispos: mantenha a posição fechada e tente trocar um deles.',
      })
    }
  }

  return out
}

// ---------- posições ----------

export interface QuietPosition {
  puzzle: Puzzle
  /** Posição antes do erro do adversário: um meio-jogo de partida real */
  fen: string
  /** Lado que joga (é "você" neste treino) */
  color: Color
}

export async function nextQuietPosition(): Promise<QuietPosition | null> {
  const { list } = await loadPuzzles()
  const seen = new Set(await getKV<string[]>('posSeen', []))
  const { rating } = await getPlayerRating()
  const usable = list.filter((p) => {
    const pieces = p.fen.split(' ')[0].replace(/[^a-zA-Z]/g, '').length
    return pieces >= 14 && !new Chess(p.fen).inCheck() // posições ainda com bastante coisa para comparar
  })
  let pool: Puzzle[] = []
  for (const window of [200, 400, 2000]) {
    pool = usable.filter((p) => !seen.has(p.id) && Math.abs(p.rating - rating) <= window)
    if (pool.length) break
  }
  if (!pool.length) pool = usable
  // Sorteia até achar uma posição calma: nenhuma peça em perigo, de nenhum lado
  let puzzle: Puzzle | null = null
  for (let i = 0; i < 300 && pool.length; i++) {
    const p = pool[Math.floor(Math.random() * pool.length)]
    const c = new Chess(p.fen)
    if (!dangerous(c, 'w').size && !dangerous(c, 'b').size) {
      puzzle = p
      break
    }
  }
  if (!puzzle) return null
  await setKV('posSeen', [...seen, puzzle.id].slice(-400))
  return { puzzle, fen: puzzle.fen, color: puzzle.fen.split(' ')[1] === 'b' ? 'black' : 'white' }
}

// ---------- desempenho ----------

export interface PosStats {
  done: number
  totalMs: number
  steps: Partial<Record<AspectKey | 'overall', { ok: number; total: number }>>
}

export const getPosStats = () => getKV<PosStats>('posStats', { done: 0, totalMs: 0, steps: {} })

export async function recordPos(results: Partial<Record<AspectKey | 'overall', boolean>>, ms: number) {
  const stats = await getPosStats()
  stats.done++
  stats.totalMs += ms
  for (const [k, ok] of Object.entries(results) as [AspectKey | 'overall', boolean][]) {
    const s = (stats.steps[k] ??= { ok: 0, total: 0 })
    s.total++
    if (ok) s.ok++
  }
  await setKV('posStats', stats)
  return stats
}
