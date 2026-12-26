import { useRoute, navigate } from './lib/router'
import { HomePage } from './pages/HomePage'
import { TacticsPage } from './pages/TacticsPage'
import { PuzzlePage } from './pages/PuzzlePage'
import { AnalysisPage } from './pages/AnalysisPage'
import { SettingsPage } from './pages/SettingsPage'
import type { Color } from './lib/chess'

const TABS = [
  { path: '/', icon: '🏠', label: 'Início' },
  { path: '/taticas', icon: '🎯', label: 'Táticas' },
  { path: '/analise', icon: '🔍', label: 'Análise' },
  { path: '/config', icon: '⚙️', label: 'Config' },
]

export function App() {
  const { path, params } = useRoute()

  let page
  if (path.startsWith('/puzzle/')) {
    const mode = path.slice('/puzzle/'.length)
    page = <PuzzlePage key={mode} mode={mode} />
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

  const activeTab = path.startsWith('/puzzle') ? '/taticas' : path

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
