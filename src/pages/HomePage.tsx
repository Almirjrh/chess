import { useEffect, useState } from 'react'
import { cachedRapidStats, fetchRapidStats, type RapidStats } from '../lib/chesscom'
import { dueReviews, getPlayerRating, streakDays, todayStats } from '../lib/puzzles'
import { useSettings } from '../lib/settings'
import { navigate } from '../lib/router'

const GOAL = 1000
const DAILY_TARGET = 15

export function HomePage() {
  const settings = useSettings()
  const [stats, setStats] = useState<RapidStats | null>(null)
  const [syncing, setSyncing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [puzzleRating, setPuzzleRating] = useState<number | null>(null)
  const [today, setToday] = useState({ total: 0, solved: 0 })
  const [streak, setStreak] = useState(0)
  const [due, setDue] = useState(0)
  const [dueGame, setDueGame] = useState(0)

  const sync = async () => {
    setSyncing(true)
    setError(null)
    try {
      setStats(await fetchRapidStats(settings.username))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Sem conexão')
    } finally {
      setSyncing(false)
    }
  }

  useEffect(() => {
    cachedRapidStats().then((s) => s && setStats(s))
    getPlayerRating().then((r) => setPuzzleRating(r.rating))
    todayStats().then(setToday)
    streakDays().then(setStreak)
    dueReviews('lichess').then((d) => setDue(d.length))
    dueReviews('game').then((d) => setDueGame(d.length))
    sync()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.username])

  const rating = stats?.rating
  const missing = rating !== undefined ? Math.max(0, GOAL - rating) : null
  // Barra de progresso de 600 até a meta
  const progress = rating !== undefined ? Math.min(100, Math.max(0, ((rating - 600) / (GOAL - 600)) * 100)) : 0
  const dailyPct = Math.min(100, (today.total / DAILY_TARGET) * 100)

  return (
    <div className="page">
      <header className="home-header">
        <h1>
          <img className="logo" src={`${import.meta.env.BASE_URL}icons/logo-knight.png`} alt="" /> Skabush Chess
        </h1>
        <span className="muted small">@{settings.username}</span>
      </header>

      <section className="card goal-card">
        <div className="row between">
          <span className="muted">Meta: Rápidas</span>
          <button className="btn ghost small" onClick={sync} disabled={syncing}>
            {syncing ? 'Sincronizando…' : '↻ Sincronizar'}
          </button>
        </div>
        <div className="goal-numbers">
          <span className="big">{rating ?? '—'}</span>
          <span className="muted"> / {GOAL}</span>
        </div>
        <div className="progress">
          <div className="progress-fill" style={{ width: `${progress}%` }} />
        </div>
        <div className="row between small">
          <span>{missing === null ? '' : missing === 0 ? '🏆 Meta alcançada!' : `Faltam ${missing} pontos`}</span>
          {stats && <span className="muted">Recorde: {stats.best}</span>}
        </div>
        {stats && (
          <div className="muted small">
            {stats.win}V · {stats.loss}D · {stats.draw}E
          </div>
        )}
        {error && <div className="neg small">{error}</div>}
      </section>

      <section className="card">
        <div className="row between">
          <span className="muted">Treino de hoje</span>
          <span>🔥 {streak} {streak === 1 ? 'dia' : 'dias'}</span>
        </div>
        <div className="progress small-bar">
          <div className="progress-fill alt" style={{ width: `${dailyPct}%` }} />
        </div>
        <div className="row between small">
          <span>
            {today.total}/{DAILY_TARGET} exercícios · {today.solved} certos
          </span>
          <span className="muted">Rating táticas: {puzzleRating ?? '—'}</span>
        </div>
      </section>

      <div className="home-actions">
        {dueGame > 0 && (
          <button className="btn big-btn review" onClick={() => navigate('/erros/treino')}>
            ♟️ Treinar erros das partidas <span className="badge">{dueGame}</span>
          </button>
        )}
        {due > 0 && (
          <button className="btn big-btn review" onClick={() => navigate('/puzzle/review')}>
            🔁 Revisar táticas <span className="badge">{due}</span>
          </button>
        )}
        <button className="btn big-btn primary" onClick={() => navigate('/puzzle/mix')}>
          🎯 Treinar táticas
        </button>
        <button className="btn big-btn" onClick={() => navigate('/partidas')}>
          ♟️ Minhas partidas
        </button>
        <button className="btn big-btn" onClick={() => navigate('/taticas')}>
          📚 Escolher tema
        </button>
        <button className="btn big-btn" onClick={() => navigate('/analise')}>
          🔍 Tabuleiro de análise
        </button>
      </div>

      <p className="muted small center soon">
        Em breve: exercícios com os seus erros nas partidas, Curso guiado e Finais.
      </p>
    </div>
  )
}
