// Monta o pacote PRIVADO de exercícios do livro de Táticas (nunca vai para o repositório).
// Entrada: conteudo-privado/diagramas-taticas.json (scripts/extract_book_diagrams.py)
// Saída:   conteudo-privado/pacote-livros.json → importar no celular em Config › Pacote dos livros.
//
// Quem manda é o autor: o lance-chave é o que ele marca com "!" (nunca um marcado com "?") e a continuação é
// a linha que ele dá no texto. O Stockfish é só rede de segurança: descarta um lance do livro apenas se ele for
// claramente ruim (sinal de diagrama mal lido ou de lance citado como armadilha).
// Uso: node scripts/build_book_pack.mjs
import { spawn } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const { Chess } = await import(pathToFileURL(join(ROOT, 'node_modules/chess.js/dist/esm/chess.js')).href)
const IN = join(ROOT, 'conteudo-privado', 'diagramas-taticas.json')
const OUT = join(ROOT, 'conteudo-privado', 'pacote-livros.json')
const DEPTH = 14
/** O lance do livro é descartado só se ficar mais de 2 peões abaixo do melhor e sem vantagem clara. */
const MAX_LOSS = 200
const STILL_WINNING = 300
const MAX_USER_MOVES = 4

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
send('isready')
await wait()

/** Nota da posição do ponto de vista de quem joga (mate = ±100000 − distância) e o melhor lance. */
async function evaluate(fen) {
  const c = new Chess(fen)
  if (c.isCheckmate()) return { score: -100000, best: null }
  if (c.isDraw() || c.isStalemate()) return { score: 0, best: null }
  send('position fen ' + fen)
  send('go depth ' + DEPTH)
  const out = await wait()
  let score = 0
  for (const l of out) {
    const sc = l.startsWith('info') && l.includes(' pv ') ? l.match(/score (cp|mate) (-?\d+)/) : null
    if (sc) score = sc[1] === 'cp' ? Number(sc[2]) : Math.sign(Number(sc[2])) * (100000 - Math.abs(Number(sc[2])))
  }
  const best = out.find((l) => l.startsWith('bestmove'))?.split(' ')[1]
  return { score, best: best && best !== '(none)' ? best : null }
}

/** O lance (UCI) é aceitável em `fen`? Compara com o melhor do Stockfish, com folga generosa. */
async function acceptable(fen, uci, maxLoss = MAX_LOSS) {
  const before = await evaluate(fen)
  const c = new Chess(fen)
  c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
  const after = -(await evaluate(c.fen())).score
  return { ok: before.score - after <= maxLoss || after >= STILL_WINNING, score: after, best: before.best }
}

// ---------- notação ----------
const PT = { R: 'K', D: 'Q', T: 'R', B: 'B', C: 'N' }
// número do lance (opcional, "1." ou "1..."), lance, xeque e anotação (! ? !! ?? !? ?!)
const MOVE_RE =
  /(?:(\d+)\s*\.((?:\s*\.){2})?\s*)?(?<![\w-])(O-O-O|O-O|0-0-0|0-0|[RDTBC][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8](?:=?[DTBC])?|[a-h][1-8](?:=?[DTBC])?)([+#]*)\s*([!?]*)/g

// Palavras com que o autor condena um lance logo depois de citá-lo
const BAD_WORDS = /desastre|erro|armadilha|falha|engano|infelizmente|perde |perderia|ruim|inútil|refuta|não funciona|não dá certo/i

function tokens(text) {
  const t = text ?? ''
  return [...t.matchAll(MOVE_RE)].map((m) => ({
    num: m[1] ? Number(m[1]) : null,
    black: !!m[2],
    san: m[3].replace(/0/g, 'O').replace(/^[RDTBC]/, (p) => PT[p]).replace(/=?([DTBC])$/, (_, p) => '=' + PT[p]),
    good: m[5].includes('!') && !m[5].includes('?'),
    marked: m[5].includes('?'),
    bad: m[5].includes('?') || (!m[5].includes('!') && BAD_WORDS.test(t.slice(m.index + m[0].length, m.index + m[0].length + 140))),
  }))
}

function tryMove(chess, san) {
  try {
    return chess.move(san)
  } catch {
    return null
  }
}

/** O lance citado cabe na posição (legal e com o número/cor certos, quando o texto traz o número)? */
function fits(chess, t) {
  if (t.num !== null) {
    const [, turn, , , , full] = chess.fen().split(' ')
    if (Number(full) !== t.num || (turn === 'b') !== t.black) return null
  }
  return tryMove(new Chess(chess.fen()), t.san)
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

/** Posição possível? (diagramas mal lidos podem travar o Stockfish) */
function sane(fen) {
  const board = fen.split(' ')[0]
  if ((board.match(/K/g) ?? []).length !== 1 || (board.match(/k/g) ?? []).length !== 1) return false
  const rows = board.split('/')
  if (/[pP]/.test(rows[0]) || /[pP]/.test(rows[7])) return false
  const parts = fen.split(' ')
  parts[1] = parts[1] === 'w' ? 'b' : 'w'
  try {
    return !new Chess(parts.join(' ')).inCheck()
  } catch {
    return false
  }
}

const uciOf = (m) => m.from + m.to + (m.promotion ?? '')

/**
 * Exercício a partir de `fen`: lance-chave do autor (marcado com "!" de preferência) e a linha dele em seguida.
 * Devolve { moves, why } — moves = null quando nada serve.
 */
async function fromAuthor(fen, toks) {
  const start = new Chess(fen)
  const cands = toks.map((t, i) => ({ t, i, m: fits(start, t) })).filter((c) => c.m && !c.t.bad)
  cands.sort((a, b) => Number(b.t.good) - Number(a.t.good)) // "!" primeiro, depois a ordem do texto
  for (const cand of cands) {
    const check = await acceptable(fen, uciOf(cand.m), cand.t.good ? MAX_LOSS : 100)
    if (!check.ok) continue
    // Linha do autor depois do lance-chave
    const c = new Chess(fen)
    const me = c.turn()
    c.move(cand.m.san)
    const moves = [uciOf(cand.m)]
    let userMoves = 1
    for (let j = cand.i + 1; j < toks.length && userMoves < MAX_USER_MOVES && !c.isGameOver(); j++) {
      const t = toks[j]
      const m = fits(c, t)
      if (!m) {
        if (t.num !== null) break // o texto mudou de variante
        continue // palavra solta que parece lance (ex.: "casa-h8")
      }
      if (c.turn() === me) {
        if (t.bad) break
        const ok = await acceptable(c.fen(), uciOf(m))
        if (!ok.ok) break
        userMoves++
      }
      c.move(m.san)
      moves.push(uciOf(m))
    }
    if (moves.length % 2 === 0) moves.pop() // termina sempre num lance do jogador
    return { moves, why: 'ok' }
  }
  return { moves: null, why: cands.length ? 'lance do livro claramente ruim pelo Stockfish' : 'nenhum lance citado cabe na posição' }
}

function clean(text) {
  return (text ?? '').replace(/\s+/g, ' ').trim().slice(0, 900)
}

// ---------- montagem ----------
const diagrams = JSON.parse(readFileSync(IN, 'utf8'))
const items = []
const reasons = {}
const reason = (r) => (reasons[r] = (reasons[r] ?? 0) + 1)
for (const d of diagrams) {
  if (!d.board) {
    reason('diagrama não decodificado')
    continue
  }
  if (!d.theme || !d.label) {
    reason('fora dos capítulos de exercícios')
    continue
  }
  const isTest = d.label.startsWith('Teste')
  const solToks = tokens(d.solution)
  const allToks = isTest ? [...tokens(d.question), ...solToks] : solToks
  if (!solToks.length) {
    reason('o texto não traz lances')
    continue
  }
  const first = (d.solution ?? '').match(/\b1\s*\.(\s*\.\s*\.)?/)
  const sides = d.side ? [d.side] : first?.[1] ? ['b', 'w'] : ['w', 'b']
  let result = null
  let why = 'posição impossível (leitura errada)'
  for (const side of sides) {
    let start
    try {
      start = new Chess(`${d.board} ${side} ${castling(d.board)} - 0 1`)
    } catch {
      continue
    }
    if (!sane(start.fen()) || start.isGameOver()) continue
    // P0: a posição do diagrama
    let r = await fromAuthor(start.fen(), solToks)
    let fen = start.fen()
    // P1: depois do lance "isca" (ex.: "as pretas jogam 1...Cxb3 de modo triunfal… mas 2.Bd5+!")
    if (!r.moves) {
      // a isca marcada pelo autor ("??"/"?" ou condenada no texto) tem preferência
      const baits = allToks.map((t) => ({ t, m: fits(start, t) })).filter((x) => x.m)
      const bait = baits.find((x) => x.t.marked) ?? baits.find((x) => x.t.bad) ?? baits[0]
      if (bait) {
        const p1 = new Chess(start.fen())
        p1.move(bait.m.san)
        if (!p1.isGameOver()) {
          const r1 = await fromAuthor(p1.fen(), solToks)
          if (r1.moves) {
            r = r1
            fen = p1.fen()
          }
        }
      }
    }
    why = r.why
    if (r.moves) {
      result = { fen, moves: r.moves }
      break
    }
  }
  if (!result) {
    reason(why)
    continue
  }
  reason('aprovado')
  items.push({
    id: `taticas-${String(d.page).padStart(3, '0')}-${d.label.replace(/\s+/g, '').toLowerCase()}`,
    book: 'Xadrez Vitorioso – Táticas',
    ref: `${d.label}${d.chapter ? ` · cap. ${d.chapter}` : ''} · p. ${d.page}`,
    fen: result.fen,
    moves: result.moves,
    theme: d.theme,
    title: isTest ? clean(d.question) : undefined,
    note: clean(d.solution),
  })
  process.stdout.write('.')
}
sf.kill()
writeFileSync(OUT, JSON.stringify({ app: 'skabush-livros', version: 2, createdAt: new Date().toISOString(), items }, null, 1))
const byTheme = {}
for (const it of items) byTheme[it.theme] = (byTheme[it.theme] ?? 0) + 1
console.log(`\n${items.length} exercícios no pacote`)
console.log('motivos:', reasons)
console.log('por tema:', byTheme)
console.log(`-> ${OUT}`)
