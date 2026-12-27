// Banco de táticas (Lichess, CC0), rating de táticas do jogador e revisão espaçada.
import { db, getKV, setKV, type BookItem, type Review } from './db'

export interface Puzzle {
  id: string
  fen: string
  /** moves[0] é o lance do adversário; a partir daí alternam jogador/adversário (exceto com `userFirst`) */
  moves: string[]
  rating: number
  themes: string[]
  /** Exercício do pacote dos livros: o jogador faz o primeiro lance */
  userFirst?: boolean
  source?: 'book'
  /** Referência (livro/capítulo) */
  ref?: string
  /** Pergunta e comentário do autor (exercícios dos livros) */
  question?: string
  note?: string
}

interface PuzzleFile {
  themes: string[]
  puzzles: [string, string, string, number, number[]][]
}

let cache: Promise<{ list: Puzzle[]; byId: Map<string, Puzzle> }> | null = null

export function loadPuzzles() {
  if (!cache) {
    cache = fetch(`${import.meta.env.BASE_URL}puzzles.json`)
      .then((r) => {
        if (!r.ok) throw new Error('Falha ao carregar táticas')
        return r.json() as Promise<PuzzleFile>
      })
      .then((data) => {
        const list = data.puzzles.map(([id, fen, moves, rating, themes]) => ({
          id,
          fen,
          moves: moves.split(' '),
          rating,
          themes: themes.map((i) => data.themes[i]),
        }))
        return { list, byId: new Map(list.map((p) => [p.id, p])) }
      })
    cache.catch(() => (cache = null))
  }
  return cache
}

/** Converte um exercício do pacote dos livros para o formato dos exercícios. */
export function bookPuzzle(b: BookItem): Puzzle {
  return {
    id: `book:${b.id}`,
    fen: b.fen,
    moves: b.moves,
    rating: 0,
    themes: [b.theme],
    userFirst: true,
    source: 'book',
    ref: `${b.book} · ${b.ref}`,
    question: b.title,
    note: b.note,
  }
}

/**
 * Próximo exercício do pacote dos livros deste tema que ainda não foi feito.
 * Com `cycle`, depois de fazer todos recomeça pelo feito há mais tempo (temas sem exercícios do Lichess).
 */
export async function pickBookPuzzle(theme: string, cycle = false): Promise<Puzzle | null> {
  const items = await db.bookItems.where('theme').equals(theme).sortBy('id')
  if (!items.length) return null
  const last = new Map<string, number>()
  for (const a of await db.attempts.where('mode').equals('book').toArray()) last.set(a.puzzleId, Math.max(a.date, last.get(a.puzzleId) ?? 0))
  const next = items.find((b) => !last.has(`book:${b.id}`))
  if (next) return bookPuzzle(next)
  if (!cycle) return null
  const oldest = [...items].sort((a, b) => (last.get(`book:${a.id}`) ?? 0) - (last.get(`book:${b.id}`) ?? 0))[0]
  return bookPuzzle(oldest)
}

// ---------- rating de táticas ----------

export interface PlayerRating {
  rating: number
  games: number
}

const START_RATING = 800

export async function getPlayerRating(): Promise<PlayerRating> {
  return getKV<PlayerRating>('puzzleRating', { rating: START_RATING, games: 0 })
}

function kFactor(games: number) {
  if (games < 20) return 40
  if (games < 60) return 24
  return 16
}

/** Atualiza o rating (Elo) e retorna o novo valor. */
export async function updatePlayerRating(puzzleRating: number, success: boolean): Promise<PlayerRating> {
  const cur = await getPlayerRating()
  const expected = 1 / (1 + 10 ** ((puzzleRating - cur.rating) / 400))
  const delta = Math.round(kFactor(cur.games) * ((success ? 1 : 0) - expected))
  const next = { rating: Math.max(400, cur.rating + delta), games: cur.games + 1 }
  await setKV('puzzleRating', next)
  return next
}

// ---------- seleção ----------

export async function pickPuzzle(theme: string | null, rating: number): Promise<Puzzle | null> {
  const { list } = await loadPuzzles()
  const seen = new Set((await db.attempts.orderBy('date').reverse().limit(3000).toArray()).map((a) => a.puzzleId))
  const pool = theme ? list.filter((p) => p.themes.includes(theme)) : list
  const target = rating + 25 // leve desafio acima do nível atual
  for (const window of [75, 150, 250, 400, 2000]) {
    const candidates = pool.filter((p) => !seen.has(p.id) && Math.abs(p.rating - target) <= window)
    if (candidates.length) return candidates[Math.floor(Math.random() * candidates.length)]
  }
  // Todos já vistos: repete algum do tema
  return pool.length ? pool[Math.floor(Math.random() * pool.length)] : null
}

// ---------- revisão espaçada ----------

const INTERVALS = [1, 3, 7, 14, 30]
const DAY = 24 * 60 * 60 * 1000

function startOfToday() {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

/** Coloca (ou recoloca) um item na revisão: vence amanhã, ou já hoje com `dueNow`. */
export async function scheduleReview(source: Review['source'], refId: string, dueNow = false): Promise<void> {
  const key = `${source}:${refId}`
  const existing = await db.reviews.get(key)
  const now = Date.now()
  await db.reviews.put({
    key,
    source,
    refId,
    due: dueNow ? now : startOfToday() + DAY,
    intervalDays: 1,
    streak: 0,
    lapses: (existing?.lapses ?? 0) + (existing ? 1 : 0),
    added: existing?.added ?? now,
  })
}

/** Registra o resultado de uma revisão. Após acertar no intervalo máximo, o item sai da fila. */
export async function answerReview(key: string, success: boolean): Promise<'mastered' | 'next' | 'again'> {
  const r = await db.reviews.get(key)
  if (!r) return 'next'
  if (!success) {
    await db.reviews.put({ ...r, due: startOfToday() + DAY, intervalDays: 1, streak: 0, lapses: r.lapses + 1 })
    return 'again'
  }
  const idx = INTERVALS.indexOf(r.intervalDays)
  if (idx === INTERVALS.length - 1) {
    await db.reviews.delete(key)
    return 'mastered'
  }
  const interval = INTERVALS[idx + 1] ?? INTERVALS[0]
  await db.reviews.put({ ...r, due: startOfToday() + interval * DAY, intervalDays: interval, streak: r.streak + 1 })
  return 'next'
}

export async function dueReviews(source?: Review['source']): Promise<Review[]> {
  const due = await db.reviews.where('due').belowOrEqual(Date.now()).toArray()
  return source ? due.filter((r) => r.source === source) : due
}

// ---------- estatísticas ----------

export async function todayStats() {
  const today = await db.attempts.where('date').aboveOrEqual(startOfToday()).toArray()
  const solved = today.filter((a) => a.success).length
  return { total: today.length, solved }
}

/** Dias seguidos (até hoje ou ontem) com pelo menos um exercício. */
export async function streakDays(): Promise<number> {
  const dates = await db.attempts.orderBy('date').reverse().limit(5000).toArray()
  const days = new Set(dates.map((a) => new Date(a.date).toDateString()))
  let streak = 0
  const d = new Date()
  if (!days.has(d.toDateString())) d.setDate(d.getDate() - 1)
  while (days.has(d.toDateString())) {
    streak++
    d.setDate(d.getDate() - 1)
  }
  return streak
}

export async function themeStats(): Promise<Record<string, { total: number; solved: number }>> {
  const all = await db.attempts.where('mode').equals('rated').toArray()
  const stats: Record<string, { total: number; solved: number }> = {}
  for (const a of all) {
    for (const t of a.themes) {
      stats[t] ??= { total: 0, solved: 0 }
      stats[t].total++
      if (a.success) stats[t].solved++
    }
  }
  return stats
}
