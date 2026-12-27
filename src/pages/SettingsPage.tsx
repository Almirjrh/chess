import { useEffect, useRef, useState } from 'react'
import { exportBackup, getKV, importBackup, setKV } from '../lib/db'
import { updateSettings, useSettings } from '../lib/settings'
import {
  enableNotifications,
  markSubscriptionSent,
  notifySetupState,
  subscriptionChanged,
  subscriptionCode,
  testNotification,
  type NotifyState,
} from '../lib/notify'
import { importBookPack, bookPackInfo } from '../lib/bookpack'

function RemindersCard() {
  const [state, setState] = useState<NotifyState | null>(null)
  const [code, setCode] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [goal, setGoal] = useState(5)

  const refresh = async () => {
    const st = await notifySetupState()
    setState(st)
    if (st === 'ready') {
      setCode(await subscriptionCode())
      setPending(await subscriptionChanged())
    }
  }

  useEffect(() => {
    void refresh()
    getKV<number>('weeklyGoal', 5).then(setGoal)
  }, [])

  const enable = async () => {
    setMsg(null)
    try {
      await enableNotifications()
      await refresh()
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Não foi possível ativar')
    }
  }

  const copy = async () => {
    if (!code) return
    try {
      await navigator.clipboard.writeText(code)
      setMsg('Código copiado.')
    } catch {
      setMsg('Não deu para copiar: toque e segure no código para selecionar.')
    }
  }

  const share = async () => {
    if (!code) return
    try {
      await navigator.share({ title: 'Código dos lembretes (Skabush Chess)', text: code })
    } catch {
      // cancelado
    }
  }

  return (
    <section className="card">
      <b>🔔 Lembretes</b>
      <p className="muted small">
        Dois por dia: ~8h com o plano do dia e ~20h — se o treino ainda não foi feito — para não perder a sequência. A
        mensagem diz exatamente o que falta.
      </p>
      {state === 'unsupported' && <p className="small">Abra o app instalado no Chrome do Android para ativar.</p>}
      {state === 'denied' && (
        <p className="small">
          As notificações estão bloqueadas. No Android: Configurações › Apps › Skabush (ou Chrome) › Notificações ›
          Permitir. Depois volte aqui.
        </p>
      )}
      {state === 'off' && (
        <button className="btn primary" onClick={enable}>
          Ativar lembretes
        </button>
      )}
      {state === 'ready' && (
        <>
          <div className="row between">
            <span className="small">✅ Ativado neste celular</span>
            <button className="btn small" onClick={() => testNotification().catch((e) => setMsg(e.message))}>
              Testar
            </button>
          </div>
          {pending ? (
            <div className="step-notes">
              <b>Último passo (uma vez só): mande este código para o GitHub</b>
              <span className="small">
                Toque em Compartilhar e envie para você mesmo (WhatsApp ou e-mail). No PC, cole o código na conversa com
                o Claude — ou no GitHub em Settings › Secrets › Actions › <code>PUSH_SUBSCRIPTIONS</code>.
              </span>
              <textarea className="input code-box" readOnly value={code ?? ''} rows={3} onFocus={(e) => e.target.select()} />
              <div className="row gap wrap">
                <button className="btn small primary" onClick={share}>
                  Compartilhar
                </button>
                <button className="btn small" onClick={copy}>
                  Copiar
                </button>
                <button
                  className="btn small"
                  onClick={async () => {
                    await markSubscriptionSent()
                    setPending(false)
                  }}
                >
                  Já enviei
                </button>
              </div>
            </div>
          ) : (
            <span className="muted small">Código enviado ao GitHub. Se um dia o app pedir de novo, é só reenviar.</span>
          )}
        </>
      )}
      <div className="row between">
        <span className="small">Meta semanal (dias com o plano completo)</span>
        <select
          className="input select"
          value={goal}
          onChange={(e) => {
            const v = Number(e.target.value)
            setGoal(v)
            void setKV('weeklyGoal', v)
          }}
        >
          {[3, 4, 5, 6, 7].map((n) => (
            <option key={n} value={n}>
              {n} dias
            </option>
          ))}
        </select>
      </div>
      {msg && <div className="small">{msg}</div>}
    </section>
  )
}

function BookPackCard() {
  const [info, setInfo] = useState<{ count: number; books: string[] } | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    bookPackInfo().then(setInfo)
  }, [])

  const doImport = async (file: File) => {
    try {
      const n = await importBookPack(file)
      setMsg(`${n} exercícios importados. Eles aparecem nas lições do Curso, antes dos exercícios do Lichess.`)
      setInfo(await bookPackInfo())
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Falha ao importar')
    }
  }

  return (
    <section className="card">
      <b>📚 Pacote dos livros (privado)</b>
      <p className="muted small">
        Exercícios tirados dos seus livros, gerados no PC. Ficam só neste celular e nunca vão para a internet.
      </p>
      {info && info.count > 0 && (
        <span className="small">
          ✅ {info.count} exercícios · {info.books.join(', ')}
        </span>
      )}
      <button className="btn" onClick={() => fileRef.current?.click()}>
        ⬆ Importar pacote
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
      {msg && <div className="small">{msg}</div>}
    </section>
  )
}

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

      <RemindersCard />

      <BookPackCard />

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
