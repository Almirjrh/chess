import { useEffect, useState } from 'react'
import type { Game } from '../lib/db'
import { formatDate, formatTimeControl, listGames, myCount } from '../lib/games'
import { syncNow, useGamesStatus } from '../lib/analyzer'
import { navigate } from '../lib/router'
import { useSettings } from '../lib/settings'
import { RatingChart } from '../components/RatingChart'

const RESULT_TEXT = { win: 'Vitória', loss: 'Derrota', draw: 'Empate' }

export function GamesPage() {
  const settings = useSettings()
  const status = useGamesStatus()
  const [games, setGames] = useState<Game[] | null>(null)

  useEffect(() => {
    listGames().then(setGames)
  }, [status.version])

  const analyzed = games?.filter((g) => g.analysis).length ?? 0
  const current = games?.find((g) => g.id === status.gameId)
  const recent = games?.filter((g) => g.analysis).slice(0, 10) ?? []
  const avgAcc = recent.length
    ? Math.round(recent.reduce((s, g) => s + g.analysis!.accuracy[g.myColor], 0) / recent.length)
    : null
  const blundersPerGame = recent.length
    ? (recent.reduce((s, g) => s + myCount(g, 'blunder'), 0) / recent.length).toFixed(1)
    : null

  return (
    <div className="page">
      <div className="row between">
        <h1>Minhas partidas</h1>
        <button className="btn ghost small" onClick={syncNow} disabled={status.syncing}>
          {status.syncing ? 'Buscando…' : '↻ Buscar novas'}
        </button>
      </div>
      {status.syncError && <div className="neg small">{status.syncError}</div>}

      {games && games.length > 0 && (
        <section className="card">
          <div className="row between small">
            <span className="muted">Rápidas de @{settings.username}</span>
            <span>
              {analyzed}/{games.length} analisadas
            </span>
          </div>
          {status.gameId && current && (
            <>
              <div className="progress small-bar">
                <div className="progress-fill alt" style={{ width: `${(status.ply / Math.max(1, status.total)) * 100}%` }} />
              </div>
              <div className="muted small">
                {status.deep ? 'Conferindo seus erros com mais profundidade' : 'Analisando'} a partida contra{' '}
                {current.opponent}… O Stockfish analisa enquanto o app está aberto.
              </div>
            </>
          )}
          {avgAcc !== null && (
            <div className="stat-row">
              <div>
                <span className="big-num">{avgAcc}%</span>
                <span className="muted small">precisão média</span>
              </div>
              <div>
                <span className="big-num neg">{blundersPerGame}</span>
                <span className="muted small">capivaradas por partida</span>
              </div>
            </div>
          )}
          {avgAcc !== null && <div className="muted tiny">Nas últimas {recent.length} partidas analisadas</div>}
          {analyzed > 0 && (
            <button className="btn" onClick={() => navigate('/erros')}>
              📉 Meus erros: tipos, fases e relógio
            </button>
          )}
        </section>
      )}

      {games && games.length > 1 && (
        <section className="card">
          <b>Rating nas Rápidas</b>
          <RatingChart games={games} goal={1000} />
        </section>
      )}

      {games === null && <p className="muted">Carregando…</p>}
      {games?.length === 0 && (
        <div className="card center">
          <p>{status.syncing ? 'Buscando suas partidas no chess.com…' : 'Nenhuma partida Rápida encontrada.'}</p>
        </div>
      )}

      <div className="game-list">
        {games?.map((g) => {
          const analyzing = g.id === status.gameId
          return (
            <button key={g.id} className={`game-item ${g.result}`} onClick={() => navigate(`/partida/${g.id}`)}>
              <span className="game-main">
                <b>
                  <span className={`dot ${g.myColor}`} /> {g.opponent} <span className="muted small">({g.oppRating})</span>
                </b>
                <span className="muted small">
                  {RESULT_TEXT[g.result]} · {formatDate(g.endTime)} · {formatTimeControl(g.timeControl)} · {g.myRating}
                </span>
              </span>
              <span className="game-side">
                {g.analysis ? (
                  <>
                    <span className="acc">{Math.round(g.analysis.accuracy[g.myColor])}%</span>
                    <span className="tiny">
                      {myCount(g, 'blunder') > 0 && <span className="cls-blunder">??{myCount(g, 'blunder')} </span>}
                      {myCount(g, 'mistake') > 0 && <span className="cls-mistake">?{myCount(g, 'mistake')}</span>}
                    </span>
                  </>
                ) : (
                  <span className="muted tiny">{analyzing ? `analisando ${Math.round((status.ply / Math.max(1, status.total)) * 100)}%` : 'na fila'}</span>
                )}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
