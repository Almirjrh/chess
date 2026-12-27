import { useEffect, useState } from 'react'
import { ENDGAMES, getEndgameStats, mastery, type EndgameStats } from '../lib/endgames'
import { navigate } from '../lib/router'

export function EndgamesPage() {
  const [stats, setStats] = useState<EndgameStats>({})

  useEffect(() => {
    getEndgameStats().then(setStats)
  }, [])

  return (
    <div className="page">
      <h1>Finais</h1>
      <p className="muted small">
        Os finais básicos que todo jogador precisa saber, jogando contra o computador. Faça na ordem: cada um prepara o
        próximo. Três estrelas = sem erros, sem dicas e no número certo de lances.
      </p>

      <div className="theme-list">
        {ENDGAMES.map((e, i) => {
          const s = stats[e.key]
          const m = mastery(s)
          return (
            <button key={e.key} className="theme-item" onClick={() => navigate(`/final/${e.key}`)}>
              <span className="theme-icon">{e.icon}</span>
              <span className="theme-text">
                <b>
                  {i + 1}. {e.name}
                </b>
                <span className="muted small">{e.desc}</span>
                {s && (
                  <span className="progress small-bar">
                    <span className="progress-fill" style={{ width: `${Math.round(m * 100)}%`, display: 'block' }} />
                  </span>
                )}
              </span>
              <span className="theme-pct">
                {s ? '⭐'.repeat(s.best) || '—' : ''}
                {s && (
                  <span className="muted tiny">
                    {s.wins}/{s.tries}
                  </span>
                )}
              </span>
            </button>
          )
        })}
      </div>

      <p className="muted small center soon">
        Barra = domínio (média de estrelas das últimas 5 tentativas). O Plano do dia escolhe sozinho o próximo final a treinar.
      </p>
    </div>
  )
}
