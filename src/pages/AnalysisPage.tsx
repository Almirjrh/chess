import { useEffect, useMemo, useRef, useState } from 'react'
import { Chess } from 'chess.js'
import type { DrawShape } from 'chessground/draw'
import type { Key } from 'chessground/types'
import { Board } from '../components/Board'
import { EvalBar } from '../components/EvalBar'
import { DrawButton, DrawTools, useDrawing } from '../components/DrawTools'
import { engine, formatEval, type EngineLine } from '../lib/engine'
import { formatLine, parseUci, playUci, pvToSan, toPortuguese, type Color } from '../lib/chess'
import { sound } from '../lib/sound'
import { useSettings } from '../lib/settings'

interface Props {
  initialFen?: string
  initialOrientation?: Color
}

interface Node {
  fen: string
  san?: string
  lastMove?: [string, string]
}

export function AnalysisPage({ initialFen, initialOrientation }: Props) {
  const settings = useSettings()
  const startFen = useMemo(() => {
    try {
      return new Chess(initialFen).fen()
    } catch {
      return new Chess().fen()
    }
  }, [initialFen])

  const [nodes, setNodes] = useState<Node[]>([{ fen: startFen }])
  const [idx, setIdx] = useState(0)
  const drawing = useDrawing()
  const [orientation, setOrientation] = useState<Color>(initialOrientation ?? 'white')
  const [engineOn, setEngineOn] = useState(true)
  const [lines, setLines] = useState<EngineLine[]>([])
  const [depth, setDepth] = useState(0)
  const [fenInput, setFenInput] = useState('')
  const [fenError, setFenError] = useState(false)
  const moveListRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setNodes([{ fen: startFen }])
    setIdx(0)
  }, [startFen])

  const node = nodes[idx]
  const chess = useMemo(() => new Chess(node.fen), [node.fen])

  // Análise contínua da posição atual
  useEffect(() => {
    setLines([])
    setDepth(0)
    if (!engineOn || chess.isGameOver()) {
      engine.stop()
      return
    }
    engine.analyze(node.fen, {
      depth: settings.analysisDepth,
      multiPv: 3,
      onInfo: (l, d) => {
        setLines(l)
        setDepth(d)
      },
    })
    return () => engine.stop()
  }, [node.fen, engineOn, chess, settings.analysisDepth])

  useEffect(() => {
    moveListRef.current?.querySelector('.current')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [idx])

  const play = (uci: string) => {
    const c = new Chess(node.fen)
    const m = playUci(c, uci)
    if (!m) return
    if (m.captured) sound.capture()
    else sound.move()
    const next: Node = { fen: c.fen(), san: m.san, lastMove: [m.from, m.to] }
    // Se o lance já é o próximo da linha, só avança; senão corta o futuro
    if (nodes[idx + 1]?.fen === next.fen) {
      setIdx(idx + 1)
      return
    }
    setNodes([...nodes.slice(0, idx + 1), next])
    setIdx(idx + 1)
  }

  const loadFen = () => {
    try {
      const fen = new Chess(fenInput.trim()).fen()
      setNodes([{ fen }])
      setIdx(0)
      setFenError(false)
      setFenInput('')
    } catch {
      setFenError(true)
    }
  }

  const shapes = useMemo<DrawShape[]>(() => {
    const best = lines[0]?.pv[0]
    if (!engineOn || !best) return []
    const { from, to } = parseUci(best)
    return [{ orig: from as Key, dest: to as Key, brush: 'paleBlue' }]
  }, [lines, engineOn])

  const status = chess.isCheckmate()
    ? 'Xeque-mate'
    : chess.isStalemate()
      ? 'Afogamento (empate)'
      : chess.isDraw()
        ? 'Empate'
        : null

  return (
    <div className="page analysis-page">
      <div className="board-row">
        <EvalBar line={engineOn ? lines[0] : undefined} orientation={orientation} hidden={!engineOn} />
        <Board
          chess={chess}
          fen={node.fen}
          orientation={orientation}
          movableColor="both"
          lastMove={node.lastMove}
          shapes={shapes}
          onMove={play}
          draw={drawing.draw}
        />
      </div>

      <DrawTools {...drawing} />

      <div className="nav-controls">
        <button className="btn" onClick={() => setIdx(0)} disabled={idx === 0}>
          ⏮
        </button>
        <button className="btn" onClick={() => setIdx(Math.max(0, idx - 1))} disabled={idx === 0}>
          ◀
        </button>
        <button className="btn" onClick={() => setIdx(Math.min(nodes.length - 1, idx + 1))} disabled={idx >= nodes.length - 1}>
          ▶
        </button>
        <button className="btn" onClick={() => setIdx(nodes.length - 1)} disabled={idx >= nodes.length - 1}>
          ⏭
        </button>
        <button className="btn" onClick={() => setOrientation(orientation === 'white' ? 'black' : 'white')}>
          ⇅
        </button>
        <DrawButton {...drawing} />
      </div>

      {status && <div className="feedback solved">{status}</div>}

      <section className="card engine-card">
        <div className="row between">
          <label className="switch">
            <input type="checkbox" checked={engineOn} onChange={(e) => setEngineOn(e.target.checked)} />
            <span>Stockfish 19</span>
          </label>
          {engineOn && <span className="muted small">profundidade {depth}/{settings.analysisDepth}</span>}
        </div>
        {engineOn &&
          lines.map((l) => (
            <button key={l.multipv} className="engine-line" onClick={() => l.pv[0] && play(l.pv[0])}>
              <span className={`eval-chip ${(l.mate ?? l.cp ?? 0) >= 0 ? 'w' : 'b'}`}>{formatEval(l)}</span>
              <span className="pv">{formatLine(node.fen, pvToSan(node.fen, l.pv, 8))}</span>
            </button>
          ))}
      </section>

      {nodes.length > 1 && (
        <div className="move-list" ref={moveListRef}>
          {nodes.slice(1).map((n, i) => (
            <button key={i} className={`move ${i + 1 === idx ? 'current' : ''}`} onClick={() => setIdx(i + 1)}>
              {toPortuguese(n.san ?? '')}
            </button>
          ))}
        </div>
      )}

      <section className="card">
        <div className="muted small">Carregar posição (FEN)</div>
        <div className="row gap">
          <input
            className={`input ${fenError ? 'error' : ''}`}
            value={fenInput}
            placeholder="Cole uma FEN aqui"
            onChange={(e) => setFenInput(e.target.value)}
          />
          <button className="btn" onClick={loadFen} disabled={!fenInput.trim()}>
            OK
          </button>
        </div>
        <div className="row gap wrap">
          <button className="btn small" onClick={() => navigator.clipboard?.writeText(node.fen)}>
            Copiar FEN
          </button>
          <button
            className="btn small"
            onClick={() => {
              setNodes([{ fen: new Chess().fen() }])
              setIdx(0)
            }}
          >
            Nova partida
          </button>
        </div>
      </section>
    </div>
  )
}
