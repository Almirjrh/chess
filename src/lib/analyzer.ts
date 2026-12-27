// Análise das partidas em segundo plano, das mais recentes para as mais antigas.
// Usa um Stockfish só para isso (outro Web Worker), então não atrapalha exercícios nem a tela de análise.
import { useEffect, useState } from 'react'
import { Chess } from 'chess.js'
import { Engine, MATED } from './engine'
import { db, type Game, type PosEval } from './db'
import { syncGames } from './games'
import { ANALYSIS_VERSION, classifyGame, gameAccuracy } from './review'
import { getSettings, settingsReady } from './settings'
import { queueNewMistakes } from './mistakes'

/** Profundidade da 1ª passada (todos os lances) e da reanálise dos seus erros. */
const FAST_DEPTH = 12
const DEEP_DEPTH = 18

export interface GamesStatus {
  syncing: boolean
  syncError: string | null
  /** Partida sendo analisada agora */
  gameId: string | null
  deep: boolean
  ply: number
  total: number
  /** Partidas ainda sem análise */
  pending: number
  /** Muda sempre que uma partida é importada ou termina de ser analisada */
  version: number
}

let status: GamesStatus = { syncing: false, syncError: null, gameId: null, deep: false, ply: 0, total: 0, pending: 0, version: 0 }
const subscribers = new Set<(s: GamesStatus) => void>()

function emit(patch: Partial<GamesStatus>) {
  status = { ...status, ...patch }
  subscribers.forEach((fn) => fn(status))
}

export function useGamesStatus(): GamesStatus {
  const [s, setS] = useState(status)
  useEffect(() => {
    subscribers.add(setS)
    setS(status)
    return () => {
      subscribers.delete(setS)
    }
  }, [])
  return s
}

// ---------- sincronização ----------

export async function syncNow(): Promise<void> {
  if (status.syncing) return
  emit({ syncing: true, syncError: null })
  try {
    await settingsReady
    const { added } = await syncGames(getSettings().username)
    emit({ syncing: false, version: added ? status.version + 1 : status.version })
  } catch (e) {
    emit({ syncing: false, syncError: e instanceof Error ? e.message : 'Sem conexão' })
  }
  wake()
}

// ---------- fila de análise ----------

let engine: Engine | null = null
let started = false
let priority: string | null = null
const failed = new Set<string>()
let waiter: (() => void) | null = null

function wake() {
  waiter?.()
  waiter = null
}

function sleep(): Promise<void> {
  return new Promise((resolve) => (waiter = resolve))
}

/** Pede para analisar esta partida antes das outras (ao abrir a revisão de uma partida ainda na fila). */
export function prioritize(id: string) {
  priority = id
  wake()
}

export function startAnalyzer() {
  if (started) return
  started = true
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) wake()
  })
  void loop()
}

const needsAnalysis = (g: Game) => (!g.analysis || g.analysis.version < ANALYSIS_VERSION) && !failed.has(g.id)

async function loop() {
  engine = new Engine()
  await queueNewMistakes().catch(() => 0)
  for (;;) {
    // Com o app em segundo plano, espera voltar (economiza bateria)
    if (document.hidden) {
      await sleep()
      continue
    }
    const games = (await db.games.toArray()).filter(needsAnalysis)
    emit({ pending: games.length })
    if (!games.length) {
      emit({ gameId: null })
      await sleep()
      continue
    }
    const next = games.find((g) => g.id === priority) ?? games.sort((a, b) => b.endTime - a.endTime)[0]
    try {
      await analyzeGame(next)
    } catch (e) {
      console.error('Falha ao analisar partida', next.id, e)
      failed.add(next.id)
    }
  }
}

/** Analisa uma partida inteira. Retorna antes do fim se outra partida ganhou prioridade (o progresso fica salvo). */
async function analyzeGame(game: Game) {
  const chess = new Chess(game.initialFen)
  const fens = [chess.fen()]
  for (const uci of game.moves) {
    chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
    fens.push(chess.fen())
  }
  const myTurn = (i: number) => (fens[i].split(' ')[1] === 'w') === (game.myColor === 'white')
  const evals: PosEval[] = game.partialEvals?.slice(0, fens.length) ?? []
  emit({ gameId: game.id, deep: false, ply: evals.length, total: fens.length })

  for (let i = evals.length; i < fens.length; i++) {
    while (document.hidden) await sleep()
    if (priority && priority !== game.id) {
      await db.games.update(game.id, { partialEvals: evals })
      return
    }
    evals.push(await evalPosition(fens[i], FAST_DEPTH, myTurn(i) ? 2 : 1))
    emit({ ply: i + 1 })
    if ((i + 1) % 8 === 0) await db.games.update(game.id, { partialEvals: evals })
  }

  // Reanálise mais funda nos seus erros (são eles que viram exercícios)
  const input = { initialFen: game.initialFen, moves: game.moves, evals, bookPlies: game.bookPlies }
  const first = classifyGame(input)
  const deep = new Set<number>()
  first.forEach((c, i) => {
    if (myTurn(i) && (c === 'mistake' || c === 'blunder' || c === 'miss')) {
      deep.add(i)
      deep.add(i + 1)
    }
  })
  emit({ deep: true, ply: 0, total: deep.size })
  let done = 0
  for (const i of [...deep].sort((a, b) => a - b)) {
    while (document.hidden) await sleep()
    evals[i] = await evalPosition(fens[i], DEEP_DEPTH, myTurn(i) ? 2 : 1)
    emit({ ply: ++done })
  }

  await db.games.update(game.id, {
    analysis: {
      evals,
      classes: classifyGame(input),
      accuracy: gameAccuracy(game.initialFen, evals),
      analyzedAt: Date.now(),
      version: ANALYSIS_VERSION,
    },
    partialEvals: undefined,
  })
  if (priority === game.id) priority = null
  // Os erros desta partida entram na revisão
  await queueNewMistakes()
  emit({ version: status.version + 1 })
}

async function evalPosition(fen: string, depth: number, multiPv: number): Promise<PosEval> {
  const c = new Chess(fen)
  if (c.isCheckmate()) return { cp: c.turn() === 'w' ? -MATED : MATED, depth }
  if (c.isStalemate() || c.isInsufficientMaterial()) return { cp: 0, depth }
  const { lines } = await engine!.analyze(fen, { depth, multiPv })
  const [top, second] = lines
  if (!top) return { cp: 0, depth }
  return {
    cp: top.cp,
    mate: top.mate,
    best: top.pv[0],
    pv: top.pv.slice(0, 8),
    second: second?.pv[0] ? { move: second.pv[0], cp: second.cp, mate: second.mate } : undefined,
    depth,
  }
}
