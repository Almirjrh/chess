// Wrapper do Stockfish (WASM, single-thread) rodando num Web Worker.
// Uma busca por vez: uma nova análise interrompe a anterior.

export interface EngineLine {
  multipv: number
  depth: number
  /** Avaliação em centipeões do ponto de vista das brancas */
  cp?: number
  /** Mate em N do ponto de vista das brancas (positivo = brancas dão mate) */
  mate?: number
  pv: string[]
}

export interface AnalysisResult {
  bestmove: string | null
  lines: EngineLine[]
  depth: number
}

export interface AnalyzeOptions {
  depth?: number
  movetime?: number
  multiPv?: number
  onInfo?: (lines: EngineLine[], depth: number) => void
}

interface Job {
  fen: string
  opts: AnalyzeOptions
  whiteToMove: boolean
  lines: Map<number, EngineLine>
  depth: number
  resolve: (r: AnalysisResult) => void
}

export class Engine {
  private worker: Worker | null = null
  private ready: Promise<void> | null = null
  private current: Job | null = null
  private pending: Job | null = null
  private stopping = false
  private listeners: ((line: string) => void)[] = []

  private init(): Promise<void> {
    if (this.ready) return this.ready
    this.worker = new Worker(`${import.meta.env.BASE_URL}stockfish/stockfish-19-lite-single.js`)
    this.worker.onmessage = (e: MessageEvent) => this.onLine(String(e.data))
    this.ready = new Promise((resolve) => {
      const wait = (line: string) => {
        if (line === 'uciok') this.send('isready')
        if (line === 'readyok') {
          this.listeners = this.listeners.filter((l) => l !== wait)
          resolve()
        }
      }
      this.listeners.push(wait)
      this.send('uci')
    })
    return this.ready
  }

  private send(cmd: string) {
    this.worker?.postMessage(cmd)
  }

  private onLine(line: string) {
    for (const l of this.listeners) l(line)
    const job = this.current
    if (!job) return

    if (line.startsWith('info') && line.includes(' pv ') && !line.includes('bound')) {
      const parsed = parseInfo(line, job.whiteToMove)
      if (!parsed) return
      job.lines.set(parsed.multipv, parsed)
      if (parsed.multipv === 1) job.depth = parsed.depth
      if (!this.stopping) job.opts.onInfo?.(sortedLines(job.lines), job.depth)
    } else if (line.startsWith('bestmove')) {
      const best = line.split(' ')[1]
      job.resolve({
        bestmove: best && best !== '(none)' ? best : null,
        lines: sortedLines(job.lines),
        depth: job.depth,
      })
      this.current = null
      this.stopping = false
      this.startPending()
    }
  }

  private startPending() {
    const job = this.pending
    if (!job) return
    this.pending = null
    this.current = job
    const multiPv = job.opts.multiPv ?? 1
    this.send(`setoption name MultiPV value ${multiPv}`)
    this.send(`position fen ${job.fen}`)
    if (job.opts.movetime) this.send(`go movetime ${job.opts.movetime}`)
    else this.send(`go depth ${job.opts.depth ?? 16}`)
  }

  /** Analisa uma posição. Interrompe qualquer análise em andamento. */
  async analyze(fen: string, opts: AnalyzeOptions = {}): Promise<AnalysisResult> {
    await this.init()
    return new Promise((resolve) => {
      // Uma análise que ainda não começou é descartada em favor da nova
      if (this.pending) this.pending.resolve({ bestmove: null, lines: [], depth: 0 })
      this.pending = {
        fen,
        opts,
        whiteToMove: fen.split(' ')[1] !== 'b',
        lines: new Map(),
        depth: 0,
        resolve,
      }
      if (this.current) {
        if (!this.stopping) {
          this.stopping = true
          this.send('stop')
        }
      } else {
        this.startPending()
      }
    })
  }

  stop() {
    if (this.pending) {
      this.pending.resolve({ bestmove: null, lines: [], depth: 0 })
      this.pending = null
    }
    if (this.current && !this.stopping) {
      this.stopping = true
      this.send('stop')
    }
  }
}

function sortedLines(map: Map<number, EngineLine>): EngineLine[] {
  return [...map.values()].sort((a, b) => a.multipv - b.multipv)
}

function parseInfo(line: string, whiteToMove: boolean): EngineLine | null {
  const tok = line.split(' ')
  const get = (name: string) => {
    const i = tok.indexOf(name)
    return i >= 0 ? tok[i + 1] : undefined
  }
  const depth = Number(get('depth'))
  const multipv = Number(get('multipv') ?? 1)
  const scoreIdx = tok.indexOf('score')
  const pvIdx = tok.indexOf('pv')
  if (scoreIdx < 0 || pvIdx < 0) return null
  const sign = whiteToMove ? 1 : -1
  const kind = tok[scoreIdx + 1]
  const value = Number(tok[scoreIdx + 2])
  const result: EngineLine = { multipv, depth, pv: tok.slice(pvIdx + 1) }
  if (kind === 'cp') result.cp = value * sign
  else if (kind === 'mate' && value === 0) result.cp = -MATED * sign // quem joga já levou mate
  else if (kind === 'mate') result.mate = value * sign
  return result
}

export const engine = new Engine()

/** Valor em centipeões usado para uma posição de xeque-mate já consumado. */
export const MATED = 100000

// ---------- utilidades de avaliação ----------

/** Chance de vitória (0–100) das brancas, fórmula usada pelo Lichess. */
export function winPercent(line: Pick<EngineLine, 'cp' | 'mate'>): number {
  if (line.mate !== undefined) return line.mate > 0 ? 100 : line.mate < 0 ? 0 : 50
  const cp = Math.max(-1000, Math.min(1000, line.cp ?? 0))
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1)
}

export function formatEval(line: Pick<EngineLine, 'cp' | 'mate'> | undefined): string {
  if (!line) return '…'
  if (line.mate !== undefined) return `${line.mate > 0 ? '' : '-'}M${Math.abs(line.mate)}`
  if (Math.abs(line.cp ?? 0) >= MATED) return '#'
  const v = (line.cp ?? 0) / 100
  return `${v > 0 ? '+' : ''}${v.toFixed(1)}`
}
