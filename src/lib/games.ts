// Importação das partidas Rápidas do chess.com (API pública, sem login).
import { Chess } from 'chess.js'
import { db, getKV, setKV, type Game, type MoveClass } from './db'

const API = 'https://api.chess.com/pub/player'

interface ApiPlayer {
  username: string
  rating: number
  result: string
}

interface ApiGame {
  url: string
  uuid: string
  pgn?: string
  end_time: number
  time_control: string
  time_class: string
  rules: string
  rated: boolean
  initial_setup?: string
  eco?: string
  accuracies?: { white: number; black: number }
  white: ApiPlayer
  black: ApiPlayer
}

const DRAW_RESULTS = new Set(['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient'])

export interface SyncResult {
  added: number
  total: number
}

/**
 * Busca só os meses que podem ter partidas novas: na primeira vez, todos;
 * depois, a partir do mês da última partida importada.
 */
export async function syncGames(username: string): Promise<SyncResult> {
  const user = username.toLowerCase()
  const res = await fetch(`${API}/${encodeURIComponent(user)}/games/archives`)
  if (!res.ok) throw new Error(res.status === 404 ? 'Usuário não encontrado no chess.com' : 'Falha ao acessar o chess.com')
  const { archives } = (await res.json()) as { archives: string[] }

  // Trocou de usuário nas configurações: começa do zero
  const owner = await getKV<string | null>('gamesOwner', null)
  if (owner && owner !== user) await db.games.clear()
  await setKV('gamesOwner', user)

  const last = await db.games.orderBy('endTime').last()
  const fromMonth = last ? monthKey(new Date(last.endTime)) : ''
  const months = archives.filter((url) => monthOf(url) >= fromMonth)

  const known = new Set(await db.games.toCollection().primaryKeys())
  let added = 0
  for (const url of months) {
    const r = await fetch(url)
    if (!r.ok) continue
    const { games } = (await r.json()) as { games: ApiGame[] }
    const fresh = games
      .filter((g) => g.time_class === 'rapid' && g.rules === 'chess' && g.pgn && !known.has(g.uuid))
      .map((g) => toGame(g, user))
      .filter((g): g is Game => g !== null)
    if (fresh.length) await db.games.bulkPut(fresh)
    added += fresh.length
  }
  await setKV('gamesSyncedAt', Date.now())
  return { added, total: await db.games.count() }
}

function monthKey(d: Date) {
  return `${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

/** ".../games/2026/08" → "2026/08" */
function monthOf(url: string) {
  return url.split('/games/')[1] ?? ''
}

function toGame(g: ApiGame, user: string): Game | null {
  const myColor = g.white.username.toLowerCase() === user ? 'white' : 'black'
  const me = g[myColor]
  const opp = g[myColor === 'white' ? 'black' : 'white']

  const chess = new Chess()
  try {
    chess.loadPgn(g.pgn!)
  } catch {
    return null
  }
  const history = chess.history({ verbose: true })
  if (!history.length) return null

  const clocks = [...g.pgn!.matchAll(/\[%clk (\d+):(\d+):(\d+(?:\.\d+)?)\]/g)].map(
    ([, h, m, s]) => Number(h) * 3600 + Number(m) * 60 + Number(s),
  )
  const header = chess.getHeaders()
  const { name, bookPlies } = parseEcoUrl(g.eco ?? header.ECOUrl ?? '')

  return {
    id: g.uuid,
    url: g.url,
    endTime: g.end_time * 1000,
    timeControl: g.time_control,
    myColor,
    myRating: me.rating,
    opponent: opp.username,
    oppRating: opp.rating,
    result: me.result === 'win' ? 'win' : DRAW_RESULTS.has(me.result) ? 'draw' : 'loss',
    termination: describeResult(me.result, opp.result),
    opening: name,
    bookPlies,
    initialFen: history[0].before,
    moves: history.map((m) => m.from + m.to + (m.promotion ?? '')),
    sans: history.map((m) => m.san),
    clocks: clocks.length === history.length ? clocks : [],
    chesscomAccuracy: g.accuracies,
  }
}

/** Motivo do fim da partida, do seu ponto de vista. */
function describeResult(mine: string, theirs: string): string {
  const reason = mine === 'win' ? theirs : mine
  const won = mine === 'win'
  switch (reason) {
    case 'checkmated':
      return won ? 'Vitória por xeque-mate' : 'Derrota por xeque-mate'
    case 'resigned':
      return won ? 'Vitória por abandono' : 'Derrota por abandono'
    case 'timeout':
      return won ? 'Vitória no tempo' : 'Derrota no tempo'
    case 'abandoned':
      return won ? 'Vitória (adversário saiu)' : 'Derrota (abandonou a partida)'
    case 'agreed':
      return 'Empate por acordo'
    case 'repetition':
      return 'Empate por repetição'
    case 'stalemate':
      return 'Empate por afogamento'
    case 'insufficient':
    case 'timevsinsufficient':
      return 'Empate por material insuficiente'
    case '50move':
      return 'Empate pela regra dos 50 lances'
    default:
      return won ? 'Vitória' : 'Derrota'
  }
}

/**
 * O link da abertura do chess.com traz o nome e os lances de teoria, por exemplo
 * ".../Queens-Pawn-Opening-Zukertort-Variation-3.Bf4-Nf6-4.e3" → teoria até o lance 4 das brancas.
 */
export function parseEcoUrl(url: string): { name: string; bookPlies: number } {
  const slug = decodeURIComponent(url.split('/openings/')[1] ?? '')
  if (!slug) return { name: '', bookPlies: 0 }
  const tokens = slug.split('-')
  const nameParts: string[] = []
  let lastPly = -1
  let afterWhite = false
  for (const t of tokens) {
    const black = t.match(/^(\d+)\.\.\.\S+/)
    const white = !black && t.match(/^(\d+)\.\S+/)
    if (black) {
      lastPly = 2 * Number(black[1]) - 1
      afterWhite = false
    } else if (white) {
      lastPly = 2 * Number(white[1]) - 2
      afterWhite = true
    } else if (afterWhite && /^[KQRBNO]?[a-h1-8x]*[a-h][1-8]|^O-O/.test(t)) {
      lastPly++
      afterWhite = false
    } else if (lastPly < 0) {
      nameParts.push(t)
    }
  }
  const name = nameParts.join(' ')
  // Sem lances no link (ex.: "Kings-Pawn-Opening"), só o 1º lance de cada lado conta como teoria
  return { name, bookPlies: lastPly >= 0 ? lastPly + 1 : 2 }
}

export function listGames(): Promise<Game[]> {
  return db.games.orderBy('endTime').reverse().toArray()
}

// ---------- formatação ----------

export function formatDate(ms: number) {
  return new Date(ms).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' })
}

/** "600" → "10 min", "600+5" → "10+5" */
export function formatTimeControl(tc: string) {
  const [base, inc] = tc.split('+').map(Number)
  return inc ? `${base / 60}+${inc}` : `${base / 60} min`
}

/** O lance de índice `ply` (0 = primeiro lance da partida) foi seu? */
export function isMyPly(g: Game, ply: number) {
  const whiteFirst = g.initialFen.split(' ')[1] !== 'b'
  return (ply % 2 === 0) === whiteFirst === (g.myColor === 'white')
}

/** Quantos lances de cada tipo você fez na partida. */
export function myCount(g: Game, cls: MoveClass) {
  return g.analysis?.classes.filter((c, i) => c === cls && isMyPly(g, i)).length ?? 0
}
