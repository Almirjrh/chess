import { useEffect, useState } from 'react'
import { cachedRapidStats, fetchRapidStats, type RapidStats } from '../lib/chesscom'
import { getPlayerRating } from '../lib/puzzles'
import { useSettings } from '../lib/settings'
import { navigate } from '../lib/router'
import { daySummary, streakInfo, usePlan, weekInfo } from '../lib/plan'
import { getKV } from '../lib/db'
import { notifySetupState } from '../lib/notify'

const GOAL = 1000

type Week = Awaited<ReturnType<typeof weekInfo>>
type Summary = Awaited<ReturnType<typeof daySummary>>

export function HomePage() {
  const settings = useSettings()
  const plan = usePlan()
  const [stats, setStats] = useState<RapidStats | null>(null)
  const [syncing, setSyncing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [puzzleRating, setPuzzleRating] = useState<number | null>(null)
  const [streak, setStreak] = useState(0)
  const [week, setWeek] = useState<Week | null>(null)
  const [weeklyGoal, setWeeklyGoal] = useState(5)
  const [summary, setSummary] = useState<Summary | null>(null)
  const [notifyOk, setNotifyOk] = useState(true)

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
    getKV<number>('weeklyGoal', 5).then(setWeeklyGoal)
    notifySetupState().then((s) => setNotifyOk(s === 'ready'))
    sync()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.username])

  // Sequência, semana e resumo acompanham o plano
  useEffect(() => {
    if (!plan) return
    streakInfo().then((s) => setStreak(s.streak))
    weekInfo().then(setWeek)
    if (plan.complete) daySummary().then(setSummary)
  }, [plan])

  const rating = stats?.rating
  const missing = rating !== undefined ? Math.max(0, GOAL - rating) : null
  // Barra de progresso de 600 até a meta
  const progress = rating !== undefined ? Math.min(100, Math.max(0, ((rating - 600) / (GOAL - 600)) * 100)) : 0
  const next = plan?.items.find((i) => !i.complete)
  const started = plan?.items.some((i) => i.done > 0)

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
        {error && <div className="neg small">{error}</div>}
      </section>

      <section className="card plan-card">
        <div className="row between">
          <b>📋 Plano de hoje</b>
          <span className="muted small">
            {plan ? (plan.complete ? 'concluído' : `~${plan.minutesLeft} min restantes`) : ''}
          </span>
        </div>
        {!plan && <span className="muted small">Montando o plano…</span>}
        {plan?.items.map(({ item, done, complete }) => (
          <button key={item.kind} className={`plan-item ${complete ? 'complete' : ''}`} onClick={() => navigate(item.route)}>
            <span className="plan-check">{complete ? '✅' : item.icon}</span>
            <span className="plan-text">
              <b>{item.title}</b>
              <span className="muted small">{item.detail}</span>
            </span>
            <span className="plan-count">
              {done}/{item.target}
            </span>
          </button>
        ))}
        {next && (
          <button className="btn primary big-btn" onClick={() => navigate(next.item.route)}>
            ▶ {started ? 'Continuar' : 'Começar'}: {next.item.title}
          </button>
        )}
        {plan?.complete && summary && (
          <div className="day-summary">
            <b>🎉 Dia completo!</b>
            <span className="small">
              {summary.exercises} exercícios ({summary.solved} certos)
              {summary.endgames ? ` · ${summary.endgames} ${summary.endgames === 1 ? 'final vencido' : 'finais vencidos'}` : ''} · ~
              {summary.minutes} min
              {summary.ratingDelta ? ` · táticas ${summary.ratingDelta > 0 ? '+' : ''}${summary.ratingDelta}` : ''}
            </span>
            <span className="muted small">Quer mais? Jogue uma Rápida no chess.com e depois veja os erros aqui.</span>
          </div>
        )}
      </section>

      <section className="card">
        <div className="row between">
          <span>
            🔥 <b>{streak}</b> {streak === 1 ? 'dia seguido' : 'dias seguidos'}
          </span>
          <span className="muted small">
            Semana: {week?.done ?? 0}/{weeklyGoal} dias {week && week.done >= weeklyGoal ? '✅' : ''}
          </span>
        </div>
        {week && (
          <div className="week-row">
            {week.days.map((d) => (
              <span key={d.key} className={`week-day ${d.state}`}>
                {d.label}
              </span>
            ))}
          </div>
        )}
        <span className="muted small">
          Um dia conta quando o plano fica completo. Rating de táticas: {puzzleRating ?? '—'}
        </span>
      </section>

      {!notifyOk && (
        <button className="btn big-btn review" onClick={() => navigate('/config')}>
          🔔 Ative os lembretes para não perder a sequência
        </button>
      )}

      <div className="home-actions">
        <button className="btn big-btn" onClick={() => navigate('/curso')}>
          📘 Curso
        </button>
        <button className="btn big-btn" onClick={() => navigate('/finais')}>
          ♔ Finais
        </button>
        <button className="btn big-btn" onClick={() => navigate('/taticas')}>
          🎯 Táticas livres
        </button>
        <button className="btn big-btn" onClick={() => navigate('/analise')}>
          🔍 Tabuleiro de análise
        </button>
      </div>
    </div>
  )
}
