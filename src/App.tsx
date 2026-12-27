import { useEffect } from 'react'
import { useRoute, navigate } from './lib/router'
import { startAnalyzer, syncNow } from './lib/analyzer'
import { HomePage } from './pages/HomePage'
import { TacticsPage } from './pages/TacticsPage'
import { PuzzlePage } from './pages/PuzzlePage'
import { AnalysisPage } from './pages/AnalysisPage'
import { SettingsPage } from './pages/SettingsPage'
import { GamesPage } from './pages/GamesPage'
import { GameReviewPage } from './pages/GameReviewPage'
import { LookPage } from './pages/LookPage'
import { PositionPage } from './pages/PositionPage'
import type { Color } from './lib/chess'

const TABS = [
  { path: '/', icon: '🏠', label: 'Início' },
  { path: '/taticas', icon: '🎯', label: 'Táticas' },
  { path: '/partidas', icon: '♟️', label: 'Partidas' },
  { path: '/analise', icon: '🔍', label: 'Análise' },
  { path: '/config', icon: '⚙️', label: 'Config' },
]

export function App() {
  const { path, params } = useRoute()

  // A cada abertura: busca partidas novas no chess.com e analisa as que faltam
  useEffect(() => {
    startAnalyzer()
    void syncNow()
  }, [])

  let page
  if (path.startsWith('/puzzle/')) {
    const mode = path.slice('/puzzle/'.length)
    page = <PuzzlePage key={mode} mode={mode} />
  } else if (path.startsWith('/partida/')) {
    const id = path.slice('/partida/'.length)
    page = <GameReviewPage key={id} id={id} />
  } else if (path === '/partidas') {
    page = <GamesPage />
  } else if (path === '/posicao') {
    page = <PositionPage />
  } else if (path === '/olhar') {
    page = <LookPage />
  } else if (path === '/taticas') {
    page = <TacticsPage />
  } else if (path === '/analise') {
    const fen = params.get('fen') ?? undefined
    page = <AnalysisPage key={fen ?? 'start'} initialFen={fen} initialOrientation={(params.get('o') as Color) ?? undefined} />
  } else if (path === '/config') {
    page = <SettingsPage />
  } else {
    page = <HomePage />
  }

  const activeTab = path.startsWith('/puzzle') || path === '/olhar' || path === '/posicao' ? '/taticas' : path.startsWith('/partida/') ? '/partidas' : path

  return (
    <div className="app">
      <main>{page}</main>
      <nav className="tabbar">
        {TABS.map((t) => (
          <button key={t.path} className={`tab ${activeTab === t.path ? 'active' : ''}`} onClick={() => navigate(t.path)}>
            <span className="tab-icon">{t.icon}</span>
            <span className="tab-label">{t.label}</span>
          </button>
        ))}
      </nav>
    </div>
  )
}
