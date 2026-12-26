import { useRef, useState } from 'react'
import { exportBackup, importBackup } from '../lib/db'
import { updateSettings, useSettings } from '../lib/settings'

export function SettingsPage() {
  const settings = useSettings()
  const [username, setUsername] = useState(settings.username)
  const [message, setMessage] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const doExport = async () => {
    const blob = await exportBackup()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `xadrez-treino-backup-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
    setMessage('Backup exportado. Guarde o arquivo no Drive ou no WhatsApp.')
  }

  const doImport = async (file: File) => {
    if (!window.confirm('Importar este backup vai substituir todo o progresso atual. Continuar?')) return
    try {
      await importBackup(file)
      setMessage('Backup restaurado! Recarregando…')
      setTimeout(() => window.location.reload(), 800)
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Falha ao importar')
    }
  }

  return (
    <div className="page">
      <h1>Configurações</h1>

      <section className="card">
        <div className="muted small">Usuário do chess.com</div>
        <div className="row gap">
          <input className="input" value={username} onChange={(e) => setUsername(e.target.value.trim())} />
          <button
            className="btn"
            disabled={!username || username === settings.username}
            onClick={() => updateSettings({ username })}
          >
            Salvar
          </button>
        </div>
      </section>

      <section className="card">
        <div className="row between">
          <span>Profundidade da análise</span>
          <b>{settings.analysisDepth}</b>
        </div>
        <input
          type="range"
          min={12}
          max={24}
          value={settings.analysisDepth}
          onChange={(e) => updateSettings({ analysisDepth: Number(e.target.value) })}
        />
        <div className="muted small">Maior = mais preciso, porém mais lento e gasta mais bateria.</div>
      </section>

      <section className="card">
        <label className="switch">
          <input type="checkbox" checked={settings.coordinates} onChange={(e) => updateSettings({ coordinates: e.target.checked })} />
          <span>Mostrar coordenadas no tabuleiro</span>
        </label>
        <label className="switch">
          <input type="checkbox" checked={settings.sound} onChange={(e) => updateSettings({ sound: e.target.checked })} />
          <span>Sons</span>
        </label>
      </section>

      <section className="card">
        <b>Backup</b>
        <p className="muted small">
          Seu progresso fica salvo só neste celular. Exporte um backup de vez em quando para não perder nada.
        </p>
        <div className="row gap wrap">
          <button className="btn primary" onClick={doExport}>
            ⬇ Exportar backup
          </button>
          <button className="btn" onClick={() => fileRef.current?.click()}>
            ⬆ Importar backup
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) doImport(f)
              e.target.value = ''
            }}
          />
        </div>
        {message && <div className="small">{message}</div>}
      </section>

      <p className="muted tiny center">
        Táticas: base aberta do Lichess (CC0) · Motor: Stockfish 19 (GPLv3) · Tabuleiro: Chessground
      </p>
    </div>
  )
}
