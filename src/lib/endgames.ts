// Finais básicos contra o computador (Fase 3).
// Mates (duas Torres, Dama, Torre): o Stockfish defende. Rei e peão: tabela exata (kpk.ts) — cada lance é conferido.
import { Chess } from 'chess.js'
import { db, getKV, setKV } from './db'
import { randomKpk, toFen, type KpkDrill } from './kpk'

export type EndgameKey = 'krrk' | 'kqk' | 'krk' | 'kpk' | 'kpkDef'

export interface EndgameInfo {
  key: EndgameKey
  name: string
  icon: string
  goal: string
  desc: string
  /** Técnica explicada em passos curtos */
  steps: string[]
  /** Lado do jogador */
  color: 'white' | 'black'
  /** Mates: número de lances (seus) que um bom jogador leva; usado nas estrelas quando o Stockfish não acha o mate */
  par: number
  /** Mates: limite de lances antes de contar como fracasso */
  maxMoves: number
  kind: 'mate' | KpkDrill
}

export const ENDGAMES: EndgameInfo[] = [
  {
    key: 'krrk',
    name: 'Mate com duas Torres',
    icon: '🪜',
    goal: 'Dê xeque-mate usando as duas Torres (a "escada").',
    desc: 'O mate mais fácil: as Torres empurram o Rei fileira por fileira até a borda.',
    steps: [
      'Uma Torre corta o Rei numa fileira (ou coluna); a outra dá xeque na fileira seguinte.',
      'O Rei é obrigado a recuar uma fileira. Agora a primeira Torre sobe e dá o próximo xeque — e assim por diante, como degraus.',
      'Se o Rei inimigo se aproximar de uma Torre, leve-a para o lado oposto do tabuleiro (bem longe), na mesma fileira.',
      'Na borda, o xeque da Torre com a outra Torre cortando a fileira de cima é mate.',
    ],
    color: 'white',
    par: 7,
    maxMoves: 20,
    kind: 'mate',
  },
  {
    key: 'kqk',
    name: 'Mate com Dama',
    icon: '👑',
    goal: 'Dê xeque-mate com Rei e Dama — sem afogar!',
    desc: 'A Dama faz uma "caixa" em volta do Rei inimigo e vai fechando; depois o seu Rei ajuda.',
    steps: [
      'Coloque a Dama a um salto de Cavalo do Rei inimigo: ela forma uma caixa que ele não consegue atravessar.',
      'Cada vez que o Rei dele se move, a Dama acompanha (de novo a um salto de Cavalo), diminuindo a caixa.',
      'Quando ele estiver preso na borda, PARE de apertar com a Dama: traga o seu Rei para perto.',
      'Cuidado com o afogamento: antes de cada lance da Dama, confira se o Rei dele ainda tem para onde ir.',
      'Mate: Dama encostada no Rei dele, protegida pelo seu Rei — ou Dama na borda com o seu Rei de frente.',
    ],
    color: 'white',
    par: 10,
    maxMoves: 25,
    kind: 'mate',
  },
  {
    key: 'krk',
    name: 'Mate com Torre',
    icon: '🏰',
    goal: 'Dê xeque-mate com Rei e Torre.',
    desc: 'O mais trabalhoso dos básicos: Rei e Torre trabalham juntos, usando a oposição.',
    steps: [
      'A Torre corta o Rei inimigo numa parte do tabuleiro (uma "caixa" limitada por fileira e coluna).',
      'Traga o seu Rei para perto, de frente para o dele (oposição: os Reis frente a frente, com uma casa entre eles).',
      'Com os Reis em oposição, o xeque da Torre empurra o Rei dele uma fileira para trás.',
      'Se o Rei dele não sair da frente, faça um "lance de espera" com a Torre (ao longo da mesma linha, sem soltá-la).',
      'Na borda: Reis em oposição + xeque da Torre na borda = mate.',
      'Se o Rei dele atacar a sua Torre, afaste-a para o outro lado do tabuleiro, mantendo o corte.',
    ],
    color: 'white',
    par: 16,
    maxMoves: 40,
    kind: 'mate',
  },
  {
    key: 'kpk',
    name: 'Rei e peão: vencer',
    icon: '♙',
    goal: 'Leve o peão até virar Dama, com segurança. Só 1 ou 2 lances ganham em cada posição!',
    desc: 'Oposição e casas-chave: o Rei vai na frente do peão.',
    steps: [
      'O Rei vai NA FRENTE do peão, abrindo caminho. Peão sozinho na frente do Rei costuma ser capturado ou bloqueado.',
      'Oposição: Reis na mesma coluna com uma casa entre eles. Quem NÃO precisa jogar "tem a oposição" e obriga o outro a ceder espaço.',
      'Casas-chave: se o seu Rei chega a uma das casas duas fileiras à frente do peão (a casa da frente ou as vizinhas), a vitória é certa.',
      'Com o Rei na 6ª fileira à frente do peão (não de torre), ganha sempre, não importa quem joga.',
      'Lance de peão também serve para "passar a vez" e ganhar a oposição — use-o na hora certa.',
      'Peão de torre (colunas a e h): se o Rei inimigo chegar na casa de promoção, é empate.',
    ],
    color: 'white',
    par: 0,
    maxMoves: 0,
    kind: 'attack',
  },
  {
    key: 'kpkDef',
    name: 'Rei e peão: defender',
    icon: '🛡️',
    goal: 'Com o Rei sozinho, segure o empate: capture o peão ou bloqueie-o. Só 1 ou 2 lances seguram!',
    desc: 'Regra do quadrado e oposição do lado de quem defende.',
    steps: [
      'Regra do quadrado: desenhe um quadrado do peão até a casa de promoção. Se o seu Rei entra nele (na sua vez), alcança o peão.',
      'Fique na frente do peão, de preferência na casa onde ele quer chegar.',
      'Busque a oposição: Reis frente a frente com uma casa entre eles, e o outro tendo que jogar.',
      'Quando o peão avança e dá xeque, recue em linha reta (para a casa da frente dele), não para o lado.',
      'Contra peão de torre, corra para a casa de promoção: dali ninguém tira o seu Rei.',
    ],
    color: 'black',
    par: 0,
    maxMoves: 10,
    kind: 'defend',
  },
]

/** Capítulos do livro de Finais: temas dos exercícios do pacote privado (#/puzzle/book:<key>). */
export const BOOK_ENDGAME_CHAPTERS: { key: string; name: string; icon: string }[] = [
  { key: 'finalMates', name: 'Mates básicos', icon: '♚' },
  { key: 'finalPeoes', name: 'Rei e peão', icon: '♙' },
  { key: 'finalDama', name: 'Dama e peão', icon: '♕' },
  { key: 'finalTorre', name: 'Finais de Torre', icon: '♖' },
  { key: 'finalBispo', name: 'Finais de Bispo', icon: '♗' },
  { key: 'finalCavalo', name: 'Finais de Cavalo', icon: '♘' },
  { key: 'finalBispoCavalo', name: 'Bispo contra Cavalo', icon: '⚖️' },
  { key: 'finalTorreMenor', name: 'Torre contra peças menores', icon: '🏰' },
  { key: 'finalRaros', name: 'Os raros e os "perfeitos"', icon: '💎' },
]

export const BOOK_ENDGAME_BY_KEY = Object.fromEntries(BOOK_ENDGAME_CHAPTERS.map((c) => [c.key, c]))

export const ENDGAME_BY_KEY = Object.fromEntries(ENDGAMES.map((e) => [e.key, e])) as Record<EndgameKey, EndgameInfo>

// ---------- posições ----------

const SQ = (f: number, r: number) => 'abcdefgh'[f] + (r + 1)
const rint = (n: number) => Math.floor(Math.random() * n)

/** Sorteia uma posição de mate: Rei preto longe das bordas, peças brancas seguras, sem xeque. */
function randomMate(key: 'krrk' | 'kqk' | 'krk'): string {
  const pieces = key === 'krrk' ? ['R', 'R'] : key === 'kqk' ? ['Q'] : ['R']
  for (let tries = 0; tries < 5000; tries++) {
    // Rei preto no miolo (c–f, 3ª–6ª) para exigir a técnica inteira
    const bk: [number, number] = [2 + rint(4), 2 + rint(4)]
    const wk: [number, number] = [rint(8), rint(8)]
    if (Math.max(Math.abs(bk[0] - wk[0]), Math.abs(bk[1] - wk[1])) < 3) continue
    const occupied = new Set([SQ(...bk), SQ(...wk)])
    const placed: [string, string][] = []
    for (const p of pieces) {
      let sq = ''
      do sq = SQ(rint(8), rint(8))
      while (occupied.has(sq))
      occupied.add(sq)
      placed.push([p, sq])
    }
    const c = new Chess()
    c.clear()
    c.put({ type: 'k', color: 'w' }, SQ(...wk) as never)
    c.put({ type: 'k', color: 'b' }, SQ(...bk) as never)
    for (const [p, sq] of placed) c.put({ type: p.toLowerCase() as 'q' | 'r', color: 'w' }, sq as never)
    // Pretas não podem estar em xeque (é a vez das brancas) nem ter peça branca ao alcance do Rei
    const asBlack = new Chess(c.fen().replace(' w ', ' b '))
    if (asBlack.inCheck()) continue
    if (asBlack.moves({ verbose: true }).some((m) => m.captured)) continue
    if (asBlack.moves().length < 3) continue
    return c.fen()
  }
  return key === 'kqk' ? '8/8/8/3k4/8/8/8/Q3K3 w - - 0 1' : '8/8/8/3k4/8/8/8/R3K2R w - - 0 1'
}

export function randomPosition(key: EndgameKey): string {
  if (key === 'kpk') return toFen(randomKpk('attack'))
  if (key === 'kpkDef') return toFen(randomKpk('defend'))
  return randomMate(key)
}

// ---------- estatísticas ----------

export interface EndgameStat {
  tries: number
  wins: number
  /** Melhor resultado em estrelas (1–3) */
  best: number
  /** Estrelas das últimas tentativas (mais recente por último) */
  recent: number[]
  lastAt: number
}

export type EndgameStats = Partial<Record<EndgameKey, EndgameStat>>

export function getEndgameStats(): Promise<EndgameStats> {
  return getKV<EndgameStats>('endgameStats', {})
}

/** Registra uma tentativa (0 estrelas = não conseguiu). */
export async function recordEndgame(key: EndgameKey, stars: number, timeMs: number): Promise<void> {
  const all = await getEndgameStats()
  const s = all[key] ?? { tries: 0, wins: 0, best: 0, recent: [], lastAt: 0 }
  all[key] = {
    tries: s.tries + 1,
    wins: s.wins + (stars > 0 ? 1 : 0),
    best: Math.max(s.best, stars),
    recent: [...s.recent, stars].slice(-10),
    lastAt: Date.now(),
  }
  await setKV('endgameStats', all)
  await db.attempts.add({
    puzzleId: `end:${key}`,
    date: Date.now(),
    success: stars > 0,
    mode: 'endgame',
    puzzleRating: 0,
    ratingAfter: 0,
    themes: [key],
    timeMs,
  })
}

/** Domínio (0–1) de um final: média das estrelas das últimas tentativas. */
export function mastery(s: EndgameStat | undefined): number {
  if (!s || s.recent.length === 0) return 0
  const last = s.recent.slice(-5)
  return last.reduce((a, b) => a + b, 0) / (last.length * 3)
}

/** Próximo final a treinar: o primeiro da ordem ainda não dominado (ou o menos dominado). */
export async function nextEndgame(): Promise<EndgameKey> {
  const stats = await getEndgameStats()
  const open = ENDGAMES.find((e) => mastery(stats[e.key]) < 0.75 || (stats[e.key]?.recent.length ?? 0) < 3)
  if (open) return open.key
  return [...ENDGAMES].sort((a, b) => (stats[a.key]?.lastAt ?? 0) - (stats[b.key]?.lastAt ?? 0))[0].key
}
