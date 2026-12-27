// Erros das suas partidas: viram exercícios (revisão espaçada, source 'game') e alimentam o painel "Meus erros".
// A explicação de cada erro é montada por regras (peça deixada solta, ameaça não vista, mate, garfo…).
import { Chess, type Square } from 'chess.js'
import { db, getKV, setKV, type Game, type MoveClass, type PosEval } from './db'
import { whiteWin } from './review'
import { isMyPly } from './games'
import { dangerous, pieceName } from './look'
import { scheduleReview } from './puzzles'
import { parseUci, playUci, toPortuguese } from './chess'

export type MistakeKind = 'mateMissed' | 'allowedMate' | 'hung' | 'threatIgnored' | 'allowedAttack' | 'freePiece' | 'fork' | 'other'
export type GamePhase = 'opening' | 'middlegame' | 'endgame'

export const KIND_INFO: Record<MistakeKind, { name: string; icon: string; hint: string; theme: string | null }> = {
  hung: {
    name: 'Peça deixada solta',
    icon: '🎁',
    hint: 'Antes de jogar, confira: o lance deixa alguma peça sua sem defesa?',
    theme: 'hangingPiece',
  },
  threatIgnored: {
    name: 'Ameaça não vista',
    icon: '👀',
    hint: 'O adversário está ameaçando algo. O que o último lance dele quer?',
    theme: 'defensiveMove',
  },
  allowedAttack: {
    name: 'Permitiu um ataque',
    icon: '⚔️',
    hint: 'Antes de jogar, pergunte: qual a melhor resposta dele ao meu lance?',
    theme: 'defensiveMove',
  },
  freePiece: {
    name: 'Peça solta não capturada',
    icon: '🍒',
    hint: 'Tem uma peça dele mal defendida. Olhe todas as capturas.',
    theme: 'hangingPiece',
  },
  fork: { name: 'Garfo perdido', icon: '🍴', hint: 'Uma peça sua pode atacar duas dele ao mesmo tempo.', theme: 'fork' },
  mateMissed: { name: 'Mate perdido', icon: '🎯', hint: 'Há xeque-mate nesta posição. Comece pelos xeques.', theme: 'mateIn2' },
  allowedMate: {
    name: 'Permitiu mate',
    icon: '☠️',
    hint: 'Cuidado com o seu Rei: o adversário ameaça mate. Defenda primeiro.',
    theme: 'defensiveMove',
  },
  other: {
    name: 'Lance impreciso',
    icon: '🧭',
    hint: 'Compare os candidatos: xeques, capturas e ameaças primeiro.',
    theme: null,
  },
}

export const PHASE_NAME: Record<GamePhase, string> = { opening: 'Abertura', middlegame: 'Meio-jogo', endgame: 'Final' }

const ERROR_CLASSES: MoveClass[] = ['mistake', 'blunder', 'miss']
const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }

export interface GameMistake {
  /** `${gameId}:${ply}` — também é o refId na revisão espaçada */
  key: string
  gameId: string
  ply: number
  /** Posição antes do seu lance */
  fen: string
  color: 'white' | 'black'
  lastMove?: [string, string]
  played: string
  playedSan: string
  best: string
  bestSan: string
  line: string[]
  bestEval: PosEval
  cls: MoveClass
  /** Chance de vitória perdida (0–100) */
  loss: number
  moveNo: number
  phase: GamePhase
  /** Segundos no seu relógio antes do lance (null se a partida não tem relógio) */
  clock: number | null
  opponent: string
  endTime: number
  kind: MistakeKind
  explanation: string
}

const norm = (u: string) => (u.length === 5 && u[4] === 'q' ? u.slice(0, 4) : u)
export const sameMove = (a: string, b: string) => norm(a) === norm(b)

function sanOf(fen: string, uci: string): string {
  const m = playUci(new Chess(fen), uci)
  return m ? toPortuguese(m.san) : uci
}

function phaseOf(chess: Chess, moveNo: number): GamePhase {
  let pieces = 0
  for (const row of chess.board()) for (const p of row) if (p && p.type !== 'p') pieces += VALUE[p.type]
  if (pieces <= 20) return 'endgame'
  return moveNo <= 12 ? 'opening' : 'middlegame'
}

/** Todos os seus erros (erro, capivarada, oportunidade perdida) numa partida analisada. */
export function mistakesOf(game: Game): GameMistake[] {
  const a = game.analysis
  if (!a) return []
  const chess = new Chess(game.initialFen)
  const out: GameMistake[] = []
  const base = Number(game.timeControl.split('+')[0]) || null
  game.moves.forEach((uci, ply) => {
    const fen = chess.fen()
    const cls = a.classes[ply]
    const before = a.evals[ply]
    const after = a.evals[ply + 1]
    if (isMyPly(game, ply) && ERROR_CLASSES.includes(cls) && before?.best && after && !sameMove(uci, before.best)) {
      const white = chess.turn() === 'w'
      const pov = (w: number) => (white ? w : 100 - w)
      const loss = Math.max(0, pov(whiteWin(before)) - pov(whiteWin(after)))
      const moveNo = Number(fen.split(' ')[5])
      const prev = game.moves[ply - 1]
      const { kind, text } = explain(fen, uci, before, after, white, cls, loss)
      out.push({
        key: `${game.id}:${ply}`,
        gameId: game.id,
        ply,
        fen,
        color: white ? 'white' : 'black',
        lastMove: prev ? [prev.slice(0, 2), prev.slice(2, 4)] : undefined,
        played: uci,
        playedSan: sanOf(fen, uci),
        best: before.best,
        bestSan: sanOf(fen, before.best),
        line: before.pv?.length ? before.pv : [before.best],
        bestEval: before,
        cls,
        loss,
        moveNo,
        phase: phaseOf(chess, moveNo),
        clock: game.clocks.length ? (ply >= 2 ? game.clocks[ply - 2] : base) : null,
        opponent: game.opponent,
        endTime: game.endTime,
        kind,
        explanation: text,
      })
    }
    playUci(chess, uci)
  })
  return out
}

/** Classifica o erro e escreve a explicação, olhando o seu lance, a resposta do adversário e o melhor lance. */
function explain(
  fen: string,
  played: string,
  before: PosEval,
  after: PosEval,
  white: boolean,
  cls: MoveClass,
  loss: number,
): { kind: MistakeKind; text: string } {
  const me = white ? 'w' : 'b'
  const them = white ? 'b' : 'w'
  const mySign = white ? 1 : -1
  const bestSan = sanOf(fen, before.best!)
  const playedSan = sanOf(fen, played)

  if (before.mate !== undefined && before.mate * mySign > 0) {
    return { kind: 'mateMissed', text: `Havia mate em ${Math.abs(before.mate)}, começando com ${bestSan}.` }
  }

  const afterMine = new Chess(fen)
  const pm = playUci(afterMine, played)!
  const reply = after.best
  const replySan = reply ? sanOf(afterMine.fen(), reply) : null

  if (after.mate !== undefined && after.mate * mySign < 0) {
    return { kind: 'allowedMate', text: `Depois de ${playedSan}, o adversário tem mate em ${Math.abs(after.mate)}: ${replySan}…` }
  }

  // O que o melhor lance conseguia
  const opportunity = (): { kind: MistakeKind; text: string } | null => {
    const start = new Chess(fen)
    const b = new Chess(fen)
    const bm = playUci(b, before.best!)
    if (!bm) return null
    if (bm.captured && dangerous(start, them).has(bm.to as Square)) {
      return { kind: 'freePiece', text: `${pieceName(start, bm.to as Square)} estava mal defendido: ${bestSan} ganhava material.` }
    }
    const loose = dangerous(b, them)
    const targets = [] as string[]
    for (const row of b.board())
      for (const p of row) {
        if (!p || p.color !== them) continue
        const hit = b.attackers(p.square, me).includes(bm.to as Square)
        if (hit && (p.type === 'k' || (loose.has(p.square) && VALUE[p.type] >= 3))) targets.push(pieceName(b, p.square))
      }
    if (targets.length >= 2) return { kind: 'fork', text: `${bestSan} atacava duas peças ao mesmo tempo (garfo): ${targets.join(' e ')}.` }
    return null
  }

  if (cls === 'miss') {
    const o = opportunity()
    if (o) return o
  }

  // O que o seu lance permitiu
  if (reply) {
    const r = parseUci(reply)
    const target = afterMine.get(r.to as Square)
    if (target && target.color === me && dangerous(afterMine, me).has(r.to as Square)) {
      const name = pieceName(afterMine, r.to as Square)
      const wasThreatened = r.to !== pm.to && dangerous(new Chess(fen), me).has(r.to as Square)
      if (wasThreatened) {
        return { kind: 'threatIgnored', text: `${name} já estava atacado e ficou sem defesa: ele toma com ${replySan}. O melhor era ${bestSan}.` }
      }
      return {
        kind: 'hung',
        text:
          r.to === pm.to
            ? `${playedSan} levou a peça para uma casa onde ela pode ser capturada: ${replySan}. O melhor era ${bestSan}.`
            : `${playedSan} deixou sem defesa: ${name}. Ele toma com ${replySan}. O melhor era ${bestSan}.`,
      }
    }
  }

  // A resposta dele não captura, mas cria ataque a peças suas que estavam seguras
  if (reply) {
    const afterReply = new Chess(afterMine.fen())
    if (playUci(afterReply, reply)) {
      const safe = dangerous(afterMine, me)
      // Só peças: um peão atacado raramente é o motivo real do erro
      const hit = [...dangerous(afterReply, me).keys()].filter((s) => !safe.has(s) && afterReply.get(s)?.type !== 'p')
      const check = afterReply.inCheck()
      if (hit.length) {
        const names = hit.map((s) => pieceName(afterReply, s)).join(' e ')
        return {
          kind: 'allowedAttack',
          text: `Depois de ${playedSan}, ${replySan} ataca ${check ? 'o Rei e ' : ''}${names}. O melhor era ${bestSan}.`,
        }
      }
    }
  }

  const o = opportunity()
  if (o) return o
  if (cls === 'miss') {
    return {
      kind: 'other',
      text: `O adversário tinha errado no lance anterior e ${playedSan} não aproveitou: o melhor era ${bestSan}. Você perdeu ${Math.round(loss)}% de chance de vitória.`,
    }
  }
  return {
    kind: 'other',
    text: `O melhor era ${bestSan}${replySan ? `; depois de ${playedSan}, a resposta forte dele é ${replySan}` : ''}. Você perdeu ${Math.round(loss)}% de chance de vitória.`,
  }
}

/** Encontra um erro pela chave `${gameId}:${ply}`. */
export async function getMistake(key: string): Promise<GameMistake | null> {
  const i = key.lastIndexOf(':')
  const game = await db.games.get(key.slice(0, i))
  if (!game) return null
  return mistakesOf(game).find((m) => m.key === key) ?? null
}

export async function allMistakes(): Promise<{ games: Game[]; mistakes: GameMistake[] }> {
  const games = (await db.games.orderBy('endTime').reverse().toArray()).filter((g) => g.analysis)
  return { games, mistakes: games.flatMap(mistakesOf) }
}

/** Coloca na revisão os erros novos das 10 partidas mais recentes e dos últimos 30 dias (as outras ficam só no painel). */
export async function queueNewMistakes(): Promise<number> {
  const since = Date.now() - 30 * 24 * 60 * 60 * 1000
  const recent = await db.games.orderBy('endTime').reverse().limit(10).toArray()
  const games = [...recent, ...(await db.games.where('endTime').above(since).toArray())].filter(
    (g, i, all) => g.analysis && all.findIndex((x) => x.id === g.id) === i,
  )
  const queued = new Set(await getKV<string[]>('mistakesQueued', []))
  let added = 0
  for (const g of games)
    for (const m of mistakesOf(g)) {
      if (queued.has(m.key)) continue
      await scheduleReview('game', m.key, true)
      queued.add(m.key)
      added++
    }
  if (added) await setKV('mistakesQueued', [...queued])
  return added
}
