// Banco local (IndexedDB) — todo o progresso fica no próprio celular.
import Dexie, { type Table } from 'dexie'

export interface Attempt {
  id?: number
  puzzleId: string
  date: number
  success: boolean
  mode: 'rated' | 'review'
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

export interface KV {
  key: string
  value: unknown
}

class AppDB extends Dexie {
  attempts!: Table<Attempt, number>
  reviews!: Table<Review, string>
  kv!: Table<KV, string>

  constructor() {
    super('xadrez-treino')
    this.version(1).stores({
      attempts: '++id, puzzleId, date, mode',
      reviews: 'key, source, due',
      kv: 'key',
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
    kv: await db.kv.toArray(),
  }
  return new Blob([JSON.stringify(data)], { type: 'application/json' })
}

export async function importBackup(file: File): Promise<void> {
  const data = JSON.parse(await file.text())
  if (data?.app !== 'xadrez-treino') throw new Error('Arquivo não é um backup do Xadrez Treino')
  await db.transaction('rw', db.attempts, db.reviews, db.kv, async () => {
    await Promise.all([db.attempts.clear(), db.reviews.clear(), db.kv.clear()])
    await db.attempts.bulkAdd(data.attempts ?? [])
    await db.reviews.bulkAdd(data.reviews ?? [])
    await db.kv.bulkAdd(data.kv ?? [])
  })
}
