// Monta o pacote PRIVADO de exercícios do livro de Táticas (nunca vai para o repositório).
// Entrada: conteudo-privado/diagramas-taticas.json (scripts/extract_book_diagrams.py)
// Saída:   conteudo-privado/pacote-livros.json → importar no celular em Config › Pacote dos livros.
//
// Cada diagrama só vira exercício se o lance-chave citado no livro for também o melhor lance do Stockfish,
// com folga clara para o 2º melhor. A continuação usa a linha do Stockfish enquanto o seu lance for o único bom.
// Uso: node scripts/build_book_pack.mjs
import { spawn } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const { Chess } = await import(pathToFileURL(join(ROOT, 'node_modules/chess.js/dist/esm/chess.js')).href)
const IN = join(ROOT, 'conteudo-privado', 'diagramas-taticas.json')
const OUT = join(ROOT, 'conteudo-privado', 'pacote-livros.json')
const DEPTH = 16
const GAP = 150 // centipeões: o lance precisa ser claramente o melhor
const MAX_USER_MOVES = 3

// ---------- Stockfish ----------
const sf = spawn('node', [join(ROOT, 'node_modules/stockfish/bin/stockfish-19-lite-single.js')])
let buf = ''
let waiter = null
let lines = []
sf.stdout.on('data', (d) => {
  buf += d
  let i
  while ((i = buf.indexOf('\n')) >= 0) {
    const l = buf.slice(0, i).trim()
    buf = buf.slice(i + 1)
    lines.push(l)
    if ((l.startsWith('bestmove') || l === 'readyok') && waiter) {
      const w = waiter
      waiter = null
      w(lines)
      lines = []
    }
  }
})
const send = (s) => sf.stdin.write(s + '\n')
const wait = () => new Promise((r) => (waiter = r))
send('uci')
send('setoption name MultiPV value 2')
send('isready')
await wait()

/** Duas melhores linhas, com nota do ponto de vista de quem joga (mate = ±100000 − distância). */
async function analyse(fen) {
  send('position fen ' + fen)
  send('go depth ' + DEPTH)
  const out = await wait()
  const best = {}
  for (const l of out) {
    if (!l.startsWith('info') || !l.includes(' pv ')) continue
    const pv = Number(l.match(/multipv (\d+)/)?.[1] ?? 1)
    const sc = l.match(/score (cp|mate) (-?\d+)/)
    if (!sc) continue
    const v = sc[1] === 'cp' ? Number(sc[2]) : Math.sign(Number(sc[2])) * (100000 - Math.abs(Number(sc[2])))
    best[pv] = { score: v, mate: sc[1] === 'mate' ? Number(sc[2]) : null, pv: l.split(' pv ')[1].split(' ') }
  }
  return [best[1], best[2]].filter(Boolean)
}

// ---------- notação ----------
const PT = { R: 'K', D: 'Q', T: 'R', B: 'B', C: 'N' }
const SAN_RE = /(O-O-O|O-O|0-0-0|0-0|[RDTBC][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8](?:=?[DTBC])?|[a-h][1-8](?:=?[DTBC])?)[+#]?/g

function tokens(text) {
  return [...(text ?? '').matchAll(SAN_RE)].map((m) =>
    m[1].replace(/0/g, 'O').replace(/^[RDTBC]/, (p) => PT[p]).replace(/=?([DTBC])$/, (_, p) => '=' + PT[p]),
  )
}

function tryMove(chess, san) {
  try {
    return chess.move(san)
  } catch {
    return null
  }
}

/** Direitos de roque deduzidos das peças nas casas iniciais. */
function castling(board) {
  const c = new Chess(board + ' w - - 0 1')
  const at = (sq, t, col) => {
    const p = c.get(sq)
    return p && p.type === t && p.color === col
  }
  let s = ''
  if (at('e1', 'k', 'w') && at('h1', 'r', 'w')) s += 'K'
  if (at('e1', 'k', 'w') && at('a1', 'r', 'w')) s += 'Q'
  if (at('e8', 'k', 'b') && at('h8', 'r', 'b')) s += 'k'
  if (at('e8', 'k', 'b') && at('a8', 'r', 'b')) s += 'q'
  return s || '-'
}

const uciOf = (m) => m.from + m.to + (m.promotion ?? '')

/** Posição possível? (diagramas mal lidos podem travar o Stockfish) */
function sane(fen) {
  const board = fen.split(' ')[0]
  if ((board.match(/K/g) ?? []).length !== 1 || (board.match(/k/g) ?? []).length !== 1) return false
  const rows = board.split('/')
  if (/[pP]/.test(rows[0]) || /[pP]/.test(rows[7])) return false
  // Quem não joga não pode estar em xeque
  const parts = fen.split(' ')
  parts[1] = parts[1] === 'w' ? 'b' : 'w'
  try {
    return !new Chess(parts.join(' ')).inCheck()
  } catch {
    return false
  }
}

/** Confere se `key` é o melhor lance em `fen`, com folga; devolve a solução (UCI) ou null. */
async function solve(fen, keyUci) {
  const moves = []
  let cur = fen
  for (let n = 0; n < MAX_USER_MOVES; n++) {
    const [a, b] = await analyse(cur)
    if (!a) break
    const unique = !b || a.score - b.score >= GAP || (a.mate !== null && a.mate > 0 && (b.mate === null || b.mate <= 0))
    const good = a.score >= 150
    if (n === 0 && (a.pv[0] !== keyUci || !unique || !good)) return null
    if (n > 0 && (!unique || !good)) break
    const c = new Chess(cur)
    const mine = tryMove(c, { from: a.pv[0].slice(0, 2), to: a.pv[0].slice(2, 4), promotion: a.pv[0][4] })
    if (!mine) break
    moves.push(a.pv[0])
    if (c.isGameOver() || !a.pv[1]) break
    const reply = tryMove(c, { from: a.pv[1].slice(0, 2), to: a.pv[1].slice(2, 4), promotion: a.pv[1][4] })
    if (!reply) break
    // Só continua se ainda houver lance do jogador depois da resposta
    if (c.isGameOver()) break
    moves.push(a.pv[1])
    cur = c.fen()
  }
  // A solução termina sempre num lance do jogador
  if (moves.length % 2 === 0) moves.pop()
  return moves.length ? moves : null
}

// ---------- montagem ----------
const diagrams = JSON.parse(readFileSync(IN, 'utf8'))
const items = []
let tried = 0
for (const d of diagrams) {
  if (!d.board || !d.theme || !d.label) continue
  const text = `${d.question ?? ''} ${d.solution ?? ''}`
  const toks = tokens(text)
  if (!toks.length) continue
  const first = text.match(/\b1\s*\.(\s*\.\s*\.)?/)
  const sides = d.side ? [d.side] : first?.[1] ? ['b', 'w'] : ['w', 'b']
  let done = false
  for (const side of sides) {
    if (done) break
    let start
    try {
      start = new Chess(`${d.board} ${side} ${castling(d.board)} - 0 1`)
    } catch {
      continue
    }
    if (!sane(start.fen()) || start.isGameOver()) continue
    tried++
    // P0: a posição do diagrama; P1: depois do primeiro lance citado (testes do tipo "e se ele jogar…?")
    const legalAt = (c, from = 0) => {
      for (let i = from; i < toks.length; i++) {
        const m = tryMove(new Chess(c.fen()), toks[i])
        if (m) return { i, m }
      }
      return null
    }
    const k0 = legalAt(start)
    if (!k0) continue
    let sol = await solve(start.fen(), uciOf(k0.m))
    let fen = start.fen()
    if (!sol) {
      const p1 = new Chess(start.fen())
      p1.move(k0.m.san)
      const k1 = p1.isGameOver() ? null : legalAt(p1, k0.i + 1)
      if (k1) {
        sol = await solve(p1.fen(), uciOf(k1.m))
        fen = p1.fen()
      }
    }
    if (!sol) continue
    done = true
    items.push({
      id: `taticas-${String(d.page).padStart(3, '0')}-${d.label.replace(/\s+/g, '').toLowerCase()}`,
      book: 'Xadrez Vitorioso – Táticas',
      ref: `${d.label}${d.chapter ? ` · cap. ${d.chapter}` : ''} · p. ${d.page}`,
      fen,
      moves: sol,
      theme: d.theme,
    })
    process.stdout.write('.')
  }
}
sf.kill()
writeFileSync(OUT, JSON.stringify({ app: 'skabush-livros', version: 1, createdAt: new Date().toISOString(), items }, null, 1))
const byTheme = {}
for (const it of items) byTheme[it.theme] = (byTheme[it.theme] ?? 0) + 1
console.log(`\n${items.length} exercícios aprovados de ${tried} posições testadas`)
console.log(byTheme)
console.log(`-> ${OUT}`)
