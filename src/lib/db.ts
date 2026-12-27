// Banco local (IndexedDB) — todo o progresso fica no próprio celular.
import Dexie, { type Table } from 'dexie'

export interface Attempt {
  id?: number
  puzzleId: string
  date: number
  success: boolean
  /** rated = tática com rating; review = revisão; endgame = final contra o computador; lesson = lição do Curso; book = exercício do pacote dos livros */
  mode: 'rated' | 'review' | 'endgame' | 'lesson' | 'book'
  puzzleRating: number
  ratingAfter: number
  themes: string[]
  /** Tempo no exercício até o resultado (ms) */
  timeMs?: number
}

/** Item da fila de revisão espaçada. `source` permite erros de partidas e livros no futuro. */
export interface Review {
  key: string
  source: 'lichess' | 'game' | 'book'
  refId: string
  due: number
  intervalDays: number
  streak: number
  lapses: number
  added: number
}

/** Avaliação de uma posição (ponto de vista das brancas). */
export interface PosEval {
  cp?: number
  mate?: number
  /** Melhor lance e começo da linha principal */
  best?: string
  pv?: string[]
  /** 2º melhor lance (só nas posições em que é a sua vez) */
  second?: { move: string; cp?: number; mate?: number }
  depth: number
}

export type MoveClass =
  | 'brilliant'
  | 'great'
  | 'best'
  | 'excellent'
  | 'good'
  | 'book'
  | 'inaccuracy'
  | 'mistake'
  | 'blunder'
  | 'miss'

export interface GameAnalysis {
  /** evals[i] = posição depois de i lances (evals[0] = posição inicial) */
  evals: PosEval[]
  classes: MoveClass[]
  accuracy: { white: number; black: number }
  analyzedAt: number
  version: number
}

/** Partida Rápida importada do chess.com. */
export interface Game {
  id: string
  url: string
  endTime: number
  timeControl: string
  myColor: 'white' | 'black'
  myRating: number
  opponent: string
  oppRating: number
  result: 'win' | 'loss' | 'draw'
  termination: string
  opening: string
  /** Lances (do começo da partida) que são teoria de abertura, segundo o chess.com */
  bookPlies: number
  initialFen: string
  moves: string[]
  sans: string[]
  /** Segundos restantes no relógio depois de cada lance (vazio se a partida não tiver) */
  clocks: number[]
  chesscomAccuracy?: { white: number; black: number }
  /** Análise parcial, para continuar se o app for fechado no meio */
  partialEvals?: PosEval[]
  analysis?: GameAnalysis
}

/** Exercício do pacote privado dos livros (gerado no PC, importado no celular; nunca publicado). */
export interface BookItem {
  id: string
  book: string
  /** Capítulo / seção de onde veio, para mostrar a referência */
  ref: string
  fen: string
  /** Solução em UCI, começando pelo lance de quem joga (alterna com as respostas do adversário) */
  moves: string[]
  /** Tema do Lichess mais próximo (liga o exercício às lições do Curso) */
  theme: string
  /** Pergunta do livro (nos testes) */
  title?: string
  /** Comentário do autor sobre a posição */
  note?: string
}

export interface KV {
  key: string
  value: unknown
}

class AppDB extends Dexie {
  attempts!: Table<Attempt, number>
  reviews!: Table<Review, string>
  kv!: Table<KV, string>
  games!: Table<Game, string>
  bookItems!: Table<BookItem, string>

  constructor() {
    super('xadrez-treino')
    this.version(1).stores({
      attempts: '++id, puzzleId, date, mode',
      reviews: 'key, source, due',
      kv: 'key',
    })
    this.version(2).stores({
      games: 'id, endTime',
    })
    this.version(3).stores({
      bookItems: 'id, theme, book',
    })
  }
}

export const db = new AppDB()

export async function getKV<T>(key: string, fallback: T): Promise<T> {
  const row = await db.kv.get(key)
  return row ? (row.value as T) : fallback
}

export async function setKV<T>(key: string, value: T): Promise<void> {
  await db.kv.put({ key, value })
}

// ---------- backup ----------

export async function exportBackup(): Promise<Blob> {
  const data = {
    app: 'xadrez-treino',
    version: 1,
    exportedAt: new Date().toISOString(),
    attempts: await db.attempts.toArray(),
    reviews: await db.reviews.toArray(),
    // A tabela de finais é recalculada no aparelho; não vai para o backup
    kv: (await db.kv.toArray()).filter((r) => !r.key.startsWith('kpkTable')),
    games: await db.games.toArray(),
  }
  return new Blob([JSON.stringify(data)], { type: 'application/json' })
}

export async function importBackup(file: File): Promise<void> {
  const data = JSON.parse(await file.text())
  if (data?.app !== 'xadrez-treino') throw new Error('Arquivo não é um backup do Xadrez Treino')
  await db.transaction('rw', [db.attempts, db.reviews, db.kv, db.games], async () => {
    await Promise.all([db.attempts.clear(), db.reviews.clear(), db.kv.clear(), db.games.clear()])
    await db.attempts.bulkAdd(data.attempts ?? [])
    await db.reviews.bulkAdd(data.reviews ?? [])
    await db.kv.bulkAdd(data.kv ?? [])
    await db.games.bulkAdd(data.games ?? [])
  })
}
