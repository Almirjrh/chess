import { useEffect, useState } from 'react'
import { THEMES } from '../lib/themes'
import { dueReviews, themeStats } from '../lib/puzzles'
import { navigate } from '../lib/router'
import { db } from '../lib/db'

export function TacticsPage() {
  const [stats, setStats] = useState<Record<string, { total: number; solved: number }>>({})
  const [due, setDue] = useState(0)
  const [dueGame, setDueGame] = useState(0)
  const [bookTests, setBookTests] = useState(0)

  useEffect(() => {
    themeStats().then(setStats)
    Promise.all([dueReviews('lichess'), dueReviews('book')]).then(([a, b]) => setDue(a.length + b.length))
    db.bookItems.where('theme').equals('livro').count().then(setBookTests)
    dueReviews('game').then((d) => setDueGame(d.length))
  }, [])

  return (
    <div className="page">
      <h1>Táticas</h1>

      <div className="theme-list">
        <button className="theme-item highlight" onClick={() => navigate('/erros/treino')}>
          <span className="theme-icon">♟️</span>
          <span className="theme-text">
            <b>Erros das minhas partidas</b>
            <span className="muted small">Refaça as posições em que você errou, com dicas e explicação</span>
          </span>
          {dueGame > 0 && <span className="badge">{dueGame}</span>}
        </button>
        <button className="theme-item highlight" onClick={() => navigate('/posicao')}>
          <span className="theme-icon">⚖️</span>
          <span className="theme-text">
            <b>Análise da posição</b>
            <span className="muted small">Quem está melhor em cada aspecto, veredito e plano — contra o relógio</span>
          </span>
        </button>
        <button className="theme-item highlight" onClick={() => navigate('/olhar')}>
          <span className="theme-icon">🧠</span>
          <span className="theme-text">
            <b>Treino de olhar (lances)</b>
            <span className="muted small">Material, ameaças, peças soltas, xeques e lances candidatos</span>
          </span>
        </button>
        <button className="theme-item highlight" onClick={() => navigate('/puzzle/mix')}>
          <span className="theme-icon">🎲</span>
          <span className="theme-text">
            <b>Mix na minha faixa</b>
            <span className="muted small">Temas variados, como numa partida real</span>
          </span>
        </button>
        {bookTests > 0 && (
          <button className="theme-item highlight" onClick={() => navigate('/puzzle/book:livro')}>
            <span className="theme-icon">📚</span>
            <span className="theme-text">
              <b>Testes dos livros</b>
              <span className="muted small">Exercícios mistos do seu pacote privado ({bookTests})</span>
            </span>
          </button>
        )}
        <button className="theme-item" onClick={() => navigate('/puzzle/review')}>
          <span className="theme-icon">🔁</span>
          <span className="theme-text">
            <b>Revisão</b>
            <span className="muted small">Exercícios que você errou, em repetição espaçada</span>
          </span>
          {due > 0 && <span className="badge">{due}</span>}
        </button>

        {THEMES.map((t) => {
          const s = stats[t.key]
          const pct = s && s.total ? Math.round((s.solved / s.total) * 100) : null
          return (
            <button key={t.key} className="theme-item" onClick={() => navigate(`/puzzle/${t.key}`)}>
              <span className="theme-icon">{t.icon}</span>
              <span className="theme-text">
                <b>{t.name}</b>
                <span className="muted small">{t.desc}</span>
              </span>
              {pct !== null && (
                <span className={`theme-pct ${pct >= 70 ? 'pos' : pct < 50 ? 'neg' : ''}`}>
                  {pct}%<span className="muted tiny">{s.total}</span>
                </span>
              )}
            </button>
          )
        })}
      </div>
    </div>
  )
}
