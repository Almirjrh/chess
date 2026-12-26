// API pública do chess.com (sem login, sem custo, permite acesso direto do navegador).
import { getKV, setKV } from './db'

export interface RapidStats {
  rating: number
  best: number
  win: number
  loss: number
  draw: number
  fetchedAt: number
}

export interface RatingPoint {
  date: string // AAAA-MM-DD
  rating: number
}

export async function fetchRapidStats(username: string): Promise<RapidStats> {
  const res = await fetch(`https://api.chess.com/pub/player/${encodeURIComponent(username.toLowerCase())}/stats`)
  if (!res.ok) throw new Error(res.status === 404 ? 'Usuário não encontrado no chess.com' : 'Falha ao acessar o chess.com')
  const data = await res.json()
  const rapid = data.chess_rapid
  if (!rapid) throw new Error('Sem partidas Rápidas nesta conta')
  const stats: RapidStats = {
    rating: rapid.last.rating,
    best: rapid.best?.rating ?? rapid.last.rating,
    win: rapid.record?.win ?? 0,
    loss: rapid.record?.loss ?? 0,
    draw: rapid.record?.draw ?? 0,
    fetchedAt: Date.now(),
  }
  await setKV('rapidStats', stats)
  await recordRatingPoint(stats.rating)
  return stats
}

export function cachedRapidStats(): Promise<RapidStats | null> {
  return getKV<RapidStats | null>('rapidStats', null)
}

/** Guarda um ponto por dia para o gráfico de evolução. */
async function recordRatingPoint(rating: number) {
  const history = await getKV<RatingPoint[]>('rapidHistory', [])
  const today = new Date().toISOString().slice(0, 10)
  const last = history[history.length - 1]
  if (last?.date === today) last.rating = rating
  else history.push({ date: today, rating })
  await setKV('rapidHistory', history)
}

export function ratingHistory(): Promise<RatingPoint[]> {
  return getKV<RatingPoint[]>('rapidHistory', [])
}
