// Curso (Fase 4): trilhas de lições curtas — explicação → exemplo guiado → exercícios → revisão.
// Os textos são escritos com palavras próprias (inspirados na ordem dos temas dos livros, sem copiar nada deles).
// Exemplos: posições montadas para o app ou exercícios da base aberta do Lichess (CC0).
// Exercícios tirados dos livros só entram pelo pacote privado importado no celular (tabela bookItems).
import { db, getKV, setKV } from './db'
import type { EndgameKey } from './endgames'

export interface GuidedStep {
  /** Lances aceitos (UCI). Vazio quando `check` decide */
  moves: string[]
  /** kpk = qualquer lance que mantém o resultado na tabela; engine = qualquer lance que o Stockfish aprova */
  check?: 'kpk' | 'engine'
  /** O que procurar neste lance */
  prompt: string
  /** Explicação depois de acertar */
  explain: string
  /** Resposta do adversário (UCI). Nos modos `check`, a resposta é calculada */
  reply?: string
}

export interface GuidedExample {
  fen: string
  /** Lance do adversário mostrado antes de começar (exercícios do Lichess começam assim) */
  setup?: string
  intro: string
  steps: GuidedStep[]
  /** Fonte, quando não é posição própria */
  credit?: string
}

export type Practice = { kind: 'puzzles'; theme: string; count: number } | { kind: 'endgame'; endgame: EndgameKey; count: number }

export interface Lesson {
  id: string
  track: 'taticas' | 'finais'
  title: string
  icon: string
  summary: string
  theory: string[]
  keyPoints: string[]
  example: GuidedExample
  practice: Practice
}

const LICHESS = (id: string) => `Exercício ${id} da base aberta do Lichess (CC0)`

export const LESSONS: Lesson[] = [
  // ---------------- Trilha de Táticas ----------------
  {
    id: 'seguranca',
    track: 'taticas',
    title: 'Peças soltas e a checagem de segurança',
    icon: '🎁',
    summary: 'A maioria das partidas até 1000 é decidida por uma peça deixada sem defesa.',
    theory: [
      'Uma peça "solta" é uma peça sem nenhum defensor. Ela pode ser capturada de graça — e, no nível até 1000, é isso que decide a maior parte das partidas, muito mais do que planos ou aberturas.',
      'Por isso, antes de cada lance, faça a checagem de segurança em dois tempos. Primeiro olhe o tabuleiro do adversário: alguma peça dele está solta ou atacada mais vezes do que defendida? Se sim, capture.',
      'Depois olhe o seu lado: o lance que você quer fazer deixa alguma peça sua sem defesa, ou coloca uma peça numa casa atacada? A pergunta "o que ele faz depois do meu lance?" evita a maioria das capivaradas.',
      'Ordem que funciona: xeques, capturas e ameaças — dele e suas. Só depois pense em melhorar posição.',
    ],
    keyPoints: [
      'Antes de jogar: tem peça dele solta? Tem peça minha ficando solta?',
      'Peça atacada mais vezes do que defendida também está em perigo.',
      'Xeques, capturas e ameaças primeiro — sempre.',
    ],
    example: {
      fen: '6k1/5ppp/8/3b4/8/2N5/5PPP/6K1 w - - 0 1',
      intro: 'As pretas acabaram de colocar o Bispo em d5. Faça a checagem: alguma peça delas está sem defesa?',
      steps: [
        {
          moves: ['c3d5'],
          prompt: 'Procure uma peça preta sem defensor que o seu Cavalo alcança.',
          explain: 'Cxd5! Nenhuma peça preta defendia d5: um Bispo inteiro de graça. É isso que a checagem de segurança encontra.',
        },
      ],
    },
    practice: { kind: 'puzzles', theme: 'hangingPiece', count: 5 },
  },
  {
    id: 'garfo',
    track: 'taticas',
    title: 'Garfo (ataque duplo)',
    icon: '🍴',
    summary: 'Uma peça ataca duas ao mesmo tempo; o adversário só salva uma.',
    theory: [
      'Garfo é quando uma única peça ataca duas (ou mais) peças do adversário ao mesmo tempo. Ele só consegue salvar uma delas, e você ganha a outra.',
      'O Cavalo é o rei dos garfos, porque ataca em "L" e as peças atacadas não conseguem atacá-lo de volta. Mas qualquer peça pode dar garfo: Dama, peão, Torre, Bispo e até o Rei.',
      'O garfo mais forte é com xeque: o adversário é obrigado a cuidar do Rei e perde a outra peça. Fique atento às casas de onde o seu Cavalo atacaria o Rei e mais uma peça.',
      'Às vezes o garfo ainda não existe, mas pode ser criado: uma troca ou um sacrifício leva as peças dele para casas "garfáveis".',
    ],
    keyPoints: [
      'Procure duas peças dele que uma peça sua possa atacar juntas.',
      'Garfo com xeque é o mais forte.',
      'Peças dele separadas por um salto de Cavalo = alerta de garfo.',
    ],
    example: {
      fen: 'r3k3/7p/8/1N6/8/8/7P/4K3 w - - 0 1',
      intro: 'O Rei preto em e8 e a Torre em a8 estão a um salto de Cavalo da mesma casa.',
      steps: [
        {
          moves: ['b5c7'],
          reply: 'e8d7',
          prompt: 'Qual casa o Cavalo ataca o Rei e a Torre ao mesmo tempo?',
          explain: 'Cc7+! Garfo com xeque: o Rei precisa sair, e a Torre fica para trás.',
        },
        {
          moves: ['c7a8'],
          prompt: 'Recolha o lucro.',
          explain: 'Cxa8. Uma Torre a mais — partida ganha.',
        },
      ],
    },
    practice: { kind: 'puzzles', theme: 'fork', count: 5 },
  },
  {
    id: 'cravada',
    track: 'taticas',
    title: 'Cravada',
    icon: '📌',
    summary: 'A peça não pode sair da frente sem expor outra mais valiosa.',
    theory: [
      'Na cravada, uma peça de longo alcance (Bispo, Torre ou Dama) ataca uma peça que tem atrás de si outra mais valiosa. A peça da frente fica "pregada": se sair, a de trás é capturada.',
      'Quando a peça de trás é o Rei, a cravada é absoluta: a peça da frente simplesmente não pode se mexer. Quando é a Dama ou uma Torre, a cravada é relativa — ela até pode sair, mas perde material.',
      'Peça cravada é peça que não defende de verdade e não foge. O jeito de explorar é atacá-la de novo, de preferência com um peão: ela não tem como escapar.',
      'Do lado da defesa: cuidado com o seu Cavalo na frente do Rei ou da Dama na mesma diagonal de um Bispo dele.',
    ],
    keyPoints: [
      'Peça na frente do Rei ou da Dama, na linha de um Bispo/Torre/Dama dele = cravada possível.',
      'Peça cravada: ataque de novo, de preferência com peão.',
      'Peça cravada não defende nada de verdade.',
    ],
    example: {
      fen: '4k3/8/2n5/8/3P4/8/8/4KB2 w - - 0 1',
      intro: 'O Cavalo preto em c6 está na mesma diagonal do Rei em e8.',
      steps: [
        {
          moves: ['f1b5'],
          reply: 'e8d7',
          prompt: 'Qual lance do Bispo prende o Cavalo ao Rei?',
          explain: 'Bb5! Agora o Cavalo não pode se mexer: se sair, o Rei fica em xeque. As pretas defendem com o Rei.',
        },
        {
          moves: ['d4d5'],
          prompt: 'Ataque a peça cravada com o peão.',
          explain: 'd5! O Cavalo continua cravado (o Rei em d7 está atrás dele) e não pode fugir. Ele está perdido.',
        },
      ],
    },
    practice: { kind: 'puzzles', theme: 'pin', count: 5 },
  },
  {
    id: 'espeto',
    track: 'taticas',
    title: 'Espeto',
    icon: '🍢',
    summary: 'O contrário da cravada: a peça valiosa na frente sai e a de trás cai.',
    theory: [
      'O espeto é a cravada ao contrário: a peça mais valiosa está NA FRENTE. Você a ataca, ela é obrigada a sair, e a peça que estava atrás dela na mesma linha é capturada.',
      'O espeto mais comum é com xeque: o Rei é atacado, foge, e a Dama ou Torre que estava atrás fica sem proteção.',
      'Procure Rei e Dama (ou Rei e Torre) do adversário na mesma fileira, coluna ou diagonal, sem nada entre eles.',
    ],
    keyPoints: [
      'Duas peças dele na mesma linha, a mais valiosa na frente = espeto.',
      'Com xeque é obrigatório: o Rei sai e a peça de trás cai.',
    ],
    example: {
      fen: '8/1q5p/8/3k4/8/8/P7/2K2B2 w - - 0 1',
      intro: 'O Rei preto em d5 e a Dama em b7 estão na mesma diagonal (a grande diagonal clara).',
      steps: [
        {
          moves: ['f1g2'],
          reply: 'd5c5',
          prompt: 'Dê xeque na diagonal onde estão o Rei e a Dama.',
          explain: 'Bg2+! O Rei tem que sair da diagonal…',
        },
        {
          moves: ['g2b7'],
          prompt: 'E agora?',
          explain: 'Bxb7: a Dama que estava atrás do Rei cai. Isso é um espeto.',
        },
      ],
    },
    practice: { kind: 'puzzles', theme: 'skewer', count: 5 },
  },
  {
    id: 'descoberto',
    track: 'taticas',
    title: 'Ataque descoberto e xeque duplo',
    icon: '🎭',
    summary: 'Uma peça sai da frente e revela o ataque de outra.',
    theory: [
      'No ataque descoberto, uma peça sai do caminho e "descobre" o ataque de uma peça de longo alcance que estava atrás dela. São dois ataques num lance só: o da peça que se moveu e o da que foi revelada.',
      'Se o ataque revelado é um xeque (xeque descoberto), a peça que se moveu pode ir para quase qualquer lugar — até capturar a Dama — porque o adversário precisa primeiro cuidar do Rei.',
      'Xeque duplo é quando as duas peças dão xeque ao mesmo tempo. Aí o Rei é obrigado a andar: não adianta capturar uma das peças nem bloquear.',
      'Procure suas peças "na frente" de uma Torre, Bispo ou Dama sua que aponta para o Rei ou a Dama dele.',
    ],
    keyPoints: [
      'Peça sua bloqueando a linha de outra peça sua = ataque descoberto possível.',
      'Xeque descoberto: a peça que se move pode capturar o que quiser.',
      'Xeque duplo: o Rei é obrigado a andar.',
    ],
    example: {
      fen: 'q3k3/8/8/8/4B3/8/8/4RK2 w - - 0 1',
      intro: 'A Torre em e1 aponta para o Rei em e8, mas o seu Bispo em e4 está no caminho. E a Dama preta está na diagonal do Bispo.',
      steps: [
        {
          moves: ['e4a8'],
          prompt: 'Tire o Bispo da coluna e com isso ganhe algo grande.',
          explain: 'Bxa8+! O Bispo captura a Dama e, ao sair da coluna e, revela o xeque da Torre. As pretas cuidam do Rei e ficam sem a Dama.',
        },
      ],
    },
    practice: { kind: 'puzzles', theme: 'discoveredAttack', count: 5 },
  },
  {
    id: 'corredor',
    track: 'taticas',
    title: 'Mate no corredor',
    icon: '🧱',
    summary: 'O Rei preso atrás dos próprios peões leva mate na última fileira.',
    theory: [
      'Quando o Rei está na primeira fileira atrás dos peões que nunca se mexeram, ele não tem para onde fugir. Uma Torre ou Dama que chegue à última fileira dá mate.',
      'Para atacar: veja se a última fileira dele está sem defensores. Às vezes basta um sacrifício para desviar a única peça que cuida dela.',
      'Para defender: abra uma "janela" (luft) para o seu Rei, avançando um peão (h3 ou g3) quando tiver tempo, e não deixe a primeira fileira sem nenhuma Torre ou Dama.',
    ],
    keyPoints: [
      'Rei atrás de três peões sem casa de fuga = perigo de mate no corredor.',
      'Conte quem defende a última fileira.',
      'Na defesa: h3/g3 na hora certa evita o mate.',
    ],
    example: {
      fen: '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1',
      intro: 'O Rei preto está preso pelos próprios peões, e ninguém defende a 8ª fileira.',
      steps: [
        {
          moves: ['d1d8'],
          prompt: 'Leve a Torre à última fileira.',
          explain: 'Td8#! O Rei não tem casa de fuga: f7, g7 e h7 estão ocupadas pelos próprios peões.',
        },
      ],
    },
    practice: { kind: 'puzzles', theme: 'backRankMate', count: 5 },
  },
  {
    id: 'mateDama',
    track: 'taticas',
    title: 'Mate com a Dama apoiada',
    icon: '1️⃣',
    summary: 'A Dama colada no Rei, protegida por outra peça, costuma ser mate.',
    theory: [
      'O mate mais comum do meio-jogo: a Dama encosta no Rei inimigo, numa casa protegida por outra peça sua. O Rei não pode capturá-la e as casas em volta ficam todas cobertas.',
      'Os padrões clássicos são a Dama em h7 (ou g7) apoiada por um Bispo, um Cavalo ou um peão. Quando o Roque dele perdeu um peão, essas casas viram alvo.',
      'Para achar mates: comece SEMPRE pelos xeques. Para cada xeque, conte as casas de fuga do Rei.',
    ],
    keyPoints: [
      'Dama encostada no Rei + apoio de outra peça = mate quase sempre.',
      'Procure os xeques primeiro e conte as fugas.',
    ],
    example: {
      fen: '5rk1/5pp1/8/7Q/8/3B4/5PPP/6K1 w - - 0 1',
      intro: 'O seu Bispo em d3 mira a casa h7, bem ao lado do Rei preto.',
      steps: [
        {
          moves: ['h5h7'],
          prompt: 'Encoste a Dama no Rei, numa casa protegida.',
          explain: 'Dh7#! A Dama está protegida pelo Bispo, e f8 está ocupada pela própria Torre preta: sem fuga.',
        },
      ],
    },
    practice: { kind: 'puzzles', theme: 'mateIn1', count: 5 },
  },
  {
    id: 'mate2',
    track: 'taticas',
    title: 'Mate em 2: xeques que forçam',
    icon: '2️⃣',
    summary: 'Um xeque que deixa só uma resposta, e depois o mate.',
    theory: [
      'Num mate em dois, o primeiro lance quase sempre é um xeque (ou uma ameaça impossível de parar) que deixa o adversário com uma única resposta. Depois, o segundo lance é mate.',
      'Como calcular: liste todos os xeques. Para cada um, veja TODAS as respostas dele (fugir, capturar, bloquear). Se todas levam a um mate, achou.',
      'Bloquear o xeque com uma peça é uma defesa comum — e às vezes essa peça bloqueadora pode ser capturada com mate.',
    ],
    keyPoints: ['Liste os xeques.', 'Para cada xeque: fugir, capturar ou bloquear — veja todas.', 'O bloqueio pode virar alvo.'],
    example: {
      fen: '5k2/2R3pp/4Kp2/5P2/4P3/8/8/7r b - - 3 52',
      setup: 'h1d1',
      intro: 'As pretas jogaram Td1, ameaçando dar xeques. Mas o Rei preto em f8 está preso na última fileira…',
      steps: [
        {
          moves: ['c7c8'],
          reply: 'd1d8',
          prompt: 'Dê um xeque na 8ª fileira.',
          explain: 'Tc8+! A única defesa é bloquear com a Torre em d8.',
        },
        {
          moves: ['c8d8'],
          prompt: 'O bloqueio vira alvo.',
          explain: 'Txd8#. O seu Rei em e6 cobre e7 e f7: mate.',
        },
      ],
      credit: LICHESS('0RAjl'),
    },
    practice: { kind: 'puzzles', theme: 'mateIn2', count: 5 },
  },
  {
    id: 'defesa',
    track: 'taticas',
    title: 'Defesa: qual é a ameaça dele?',
    icon: '🏰',
    summary: 'Antes de atacar, descubra o que o último lance dele quer.',
    theory: [
      'Todo lance do adversário tem uma intenção. Antes de pensar no seu plano, pergunte: "o que ele ameaça agora?" — capturar algo, dar um xeque perigoso, dar mate?',
      'Se há uma ameaça, você tem três caminhos: defender (proteger, afastar a peça, bloquear), contra-atacar com algo ainda mais forte (um xeque ou uma ameaça maior), ou eliminar a peça que ameaça.',
      'Um truque útil: imagine que é a vez dele de novo. O que ele faria? Esse é o lance que você precisa impedir.',
    ],
    keyPoints: [
      'A cada lance dele: o que ele ameaça?',
      'Defender, contra-atacar mais forte ou eliminar o atacante.',
      'Imagine que é a vez dele de novo.',
    ],
    example: {
      fen: '3r2k1/3r1ppp/8/8/8/8/Q4PPP/2R3K1 w - - 0 1',
      intro: 'As pretas dobraram as Torres na coluna d. O que elas ameaçam? (Pense em Td1+.)',
      steps: [
        {
          moves: [],
          check: 'engine',
          prompt: 'Elas ameaçam Td1+ Txd1 Txd1 mate no corredor. Encontre uma defesa.',
          explain:
            'Isso! Ou você abre uma janela para o Rei (h3, g3…), ou cobre a casa d1 (por exemplo com a Dama). O importante foi ver a ameaça antes de jogar.',
        },
      ],
    },
    practice: { kind: 'puzzles', theme: 'defensiveMove', count: 5 },
  },
  {
    id: 'deflexao',
    track: 'taticas',
    title: 'Deflexão: tire o defensor do lugar',
    icon: '↪️',
    summary: 'Force uma peça a abandonar a função de defender.',
    theory: [
      'Muitas peças têm uma "tarefa": defender outra peça ou uma casa importante. Na deflexão você obriga essa peça a sair do lugar — com uma captura, um xeque ou um sacrifício — e aí o que ela defendia fica desprotegido.',
      'Uma peça que defende duas coisas ao mesmo tempo está "sobrecarregada": ela não dá conta das duas. Ataque uma delas e a outra cai.',
      'Pergunte: quem defende esta peça/casa? Consigo obrigar esse defensor a ir embora?',
    ],
    keyPoints: ['Quem defende o alvo?', 'Xeque ou sacrifício para desviar o defensor.', 'Defensor com duas tarefas = sobrecarregado.'],
    example: {
      fen: '8/3r4/8/2p1kp2/1pP5/1P1PKR2/1P6/8 w - - 4 57',
      setup: 'f3f4',
      intro: 'As brancas jogaram Tf4, atacando o peão f5 (você joga com as pretas). A Torre branca em f4 só está defendida pelo Rei…',
      steps: [
        {
          moves: ['d7d3'],
          reply: 'e3d3',
          prompt: 'Afaste o Rei branco da defesa da Torre.',
          explain: 'Txd3+! O xeque obriga o Rei a capturar em d3 — e ele deixa de defender a Torre em f4.',
        },
        {
          moves: ['e5f4'],
          prompt: 'Recolha.',
          explain: 'Rxf4. Você deu a Torre por um peão e ganhou a Torre dele: final ganho.',
        },
      ],
      credit: LICHESS('cZjMw'),
    },
    practice: { kind: 'puzzles', theme: 'deflection', count: 5 },
  },
  {
    id: 'isca',
    track: 'taticas',
    title: 'Isca (atração)',
    icon: '🧲',
    summary: 'Atraia uma peça para uma casa ruim com um sacrifício.',
    theory: [
      'Na isca você oferece uma peça para ATRAIR uma peça inimiga (muitas vezes o Rei) para uma casa onde ela sofre outra tática: um garfo, um xeque, uma promoção.',
      'A diferença para a deflexão: na deflexão você tira o defensor de um lugar; na isca você puxa a peça PARA um lugar.',
      'Pense: "se o Rei dele estivesse naquela casa, eu teria um golpe?" Se sim, procure um sacrifício que o obrigue a ir para lá.',
    ],
    keyPoints: ['Que casa seria ruim para o Rei/Dama dele?', 'Sacrifique para forçá-lo a ir até lá.'],
    example: {
      fen: 'R7/P1k1n3/1p4p1/8/1P1b4/8/7K/8 b - - 0 46',
      setup: 'e7c8',
      intro: 'As pretas bloquearam a 8ª fileira com o Cavalo em c8. O seu peão em a7 quer virar Dama.',
      steps: [
        {
          moves: ['a8c8'],
          reply: 'c7c8',
          prompt: 'Sacrifique para atrair o Rei.',
          explain: 'Txc8+! O Rei é obrigado a capturar e vem para c8…',
        },
        {
          moves: ['a7a8q'],
          prompt: 'Agora o peão passa.',
          explain: 'a8=D+. A nova Dama nasce com xeque e não pode ser capturada: você trocou a Torre por uma Dama.',
        },
      ],
      credit: LICHESS('TfozC'),
    },
    practice: { kind: 'puzzles', theme: 'attraction', count: 5 },
  },
  {
    id: 'defensor',
    track: 'taticas',
    title: 'Eliminar o defensor',
    icon: '🛡️',
    summary: 'Capture a peça que segura tudo.',
    theory: [
      'Se uma peça dele só está segura porque outra a defende, capture o DEFENSOR primeiro — mesmo que isso custe uma troca. Depois o alvo cai de graça.',
      'Isso vale também para casas: a peça que impede um mate ou uma invasão é o alvo número um.',
      'Conte: quantas vezes o alvo é atacado e quantas é defendido. Tirar um defensor muda a conta a seu favor.',
    ],
    keyPoints: ['Quem segura o alvo?', 'Capture o defensor, depois o alvo.'],
    example: {
      fen: '8/1k6/2p5/1p1b2p1/4r3/P2K3p/1P5R/4B3 b - - 3 55',
      setup: 'e4h4',
      intro: 'As pretas jogaram Th4 para defender o peão h3.',
      steps: [
        {
          moves: ['e1h4'],
          reply: 'g5h4',
          prompt: 'Elimine o defensor do peão.',
          explain: 'Bxh4! Você troca o Bispo pela Torre que defendia h3.',
        },
        {
          moves: ['h2h3'],
          prompt: 'E agora o alvo.',
          explain: 'Txh3. Sem a Torre preta, o peão caiu — e você ainda ganhou material na troca.',
        },
      ],
      credit: LICHESS('jO7f8'),
    },
    practice: { kind: 'puzzles', theme: 'capturingDefender', count: 5 },
  },
  {
    id: 'desobstrucao',
    track: 'taticas',
    title: 'Desobstrução',
    icon: '🧹',
    summary: 'Libere uma casa ou linha que a sua própria peça está bloqueando.',
    theory: [
      'Às vezes a peça que atrapalha um golpe é a sua. Na desobstrução você tira essa peça do caminho — de preferência com ganho de tempo (xeque, captura, ameaça) — para liberar a casa ou a linha.',
      'É comum com peões prestes a promover: a Torre que está na frente do peão sai com xeque e o peão corre.',
    ],
    keyPoints: ['Qual peça minha está no caminho?', 'Saia do caminho com xeque ou ameaça.'],
    example: {
      fen: '8/6k1/8/3N4/3KP3/8/p4R2/r7 w - - 0 60',
      setup: 'd5c3',
      intro: 'Você joga com as pretas. O peão a2 quer promover, mas a sua própria Torre está em a1.',
      steps: [
        {
          moves: ['a1d1'],
          reply: 'c3d1',
          prompt: 'Tire a Torre da casa de promoção com ganho de tempo.',
          explain: 'Td1+! A Torre sai de a1 dando xeque (o Cavalo branco é obrigado a capturar).',
        },
        {
          moves: ['a2a1q'],
          prompt: 'Caminho livre.',
          explain: 'a1=D+. A casa foi liberada e o peão virou Dama.',
        },
      ],
      credit: LICHESS('2uutO'),
    },
    practice: { kind: 'puzzles', theme: 'clearance', count: 5 },
  },
  {
    id: 'raiox',
    track: 'taticas',
    title: 'Raio X',
    icon: '🔦',
    summary: 'Uma peça age através de outra na mesma linha.',
    theory: [
      'Peças de longo alcance continuam "vendo" através de uma peça que está na linha delas: quando essa peça sai, o ataque ou a defesa aparece.',
      'O caso típico: duas Torres na mesma fileira. Você troca na casa disputada e, quando a peça dele captura, a sua Torre de trás passa a atacar através da casa que ficou vazia.',
      'Na hora de contar ataques e defesas, conte também as peças atrás (as baterias e os raios X).',
    ],
    keyPoints: ['Conte também a peça de trás.', 'Quando a peça da frente sai, o raio X aparece.'],
    example: {
      fen: 'Rrb4k/5Bpp/8/1r6/8/3R4/6PP/6K1 b - - 4 28',
      setup: 'c8f5',
      intro: 'As pretas tiraram o Bispo de c8 atacando a sua Torre. Mas olhe a 8ª fileira: a sua Torre a8 enxerga através da Torre preta em b8.',
      steps: [
        {
          moves: ['d3d8'],
          reply: 'b8d8',
          prompt: 'Invada a última fileira.',
          explain: 'Td8+! A Torre preta de b8 captura…',
        },
        {
          moves: ['a8d8'],
          prompt: 'E agora o raio X.',
          explain: 'Txd8#. Com b8 vazia, a Torre de a8 alcança d8: mate no corredor.',
        },
      ],
      credit: LICHESS('7TwUl'),
    },
    practice: { kind: 'puzzles', theme: 'xRayAttack', count: 5 },
  },
  {
    id: 'intermediario',
    track: 'taticas',
    title: 'Lance intermediário',
    icon: '⏸️',
    summary: 'Antes de recapturar, um lance mais forte.',
    theory: [
      'Quando o adversário captura uma peça, o reflexo é recapturar na hora. Mas às vezes existe um lance intermediário (zwischenzug) melhor: um xeque ou uma ameaça que ele precisa responder primeiro.',
      'Depois que ele responde, você recaptura numa situação melhor — ou ganha algo a mais.',
      'Antes de recapturar automaticamente, pergunte: "tenho um xeque ou uma ameaça maior antes?"',
    ],
    keyPoints: ['Não recapture no automático.', 'Um xeque antes pode mudar tudo.'],
    example: {
      fen: '6k1/R4p2/4q1p1/7p/1P6/5Q2/P2r1PK1/8 b - - 0 34',
      setup: 'd2a2',
      intro: 'As pretas capturaram em a2. Se você retomar já com Txa2, a Dama preta captura em a2 (pela diagonal e6–a2).',
      steps: [
        {
          moves: ['f3a8'],
          reply: 'g8g7',
          prompt: 'Primeiro um xeque que coloque a sua Dama defendendo a coluna a.',
          explain: 'Da8+! O Rei precisa se mexer, e agora a sua Dama protege a Torre de a7 pela coluna a.',
        },
        {
          moves: ['a7a2'],
          prompt: 'Agora sim, recapture.',
          explain: 'Txa2. Você recuperou a Torre com segurança: a Torre em a2 está protegida pela Dama.',
        },
      ],
      credit: LICHESS('0yzqM'),
    },
    practice: { kind: 'puzzles', theme: 'intermezzo', count: 5 },
  },
  {
    id: 'promocao',
    track: 'taticas',
    title: 'Peões que viram Dama',
    icon: '👑',
    summary: 'Peão passado avançado vale ouro.',
    theory: [
      'Peão passado é aquele sem peões inimigos na frente nem nas colunas vizinhas. Quanto mais avançado, mais perigoso: o adversário precisa gastar peças para pará-lo.',
      'Perto da promoção, conte os lances: o meu peão chega antes de ele conseguir capturá-lo ou bloqueá-lo?',
      'Táticas frequentes: sacrificar uma peça para desviar o bloqueador, ou avançar com ganho de tempo (xeque) para promover.',
    ],
    keyPoints: ['Peão passado avançado = prioridade.', 'Conte os lances até a promoção.'],
    example: {
      fen: '6K1/8/4n2P/4k3/8/8/8/8 b - - 21 66',
      setup: 'e5f6',
      intro: 'O seu peão em h6 está a dois passos da promoção.',
      steps: [
        {
          moves: ['h6h7'],
          reply: 'e6g5',
          prompt: 'Avance!',
          explain: 'h7! O Cavalo corre para g5 tentando atacar…',
        },
        {
          moves: ['h7h8q'],
          prompt: 'Promova.',
          explain: 'h8=D+. O Cavalo em g5 não cobre h8: Dama nova, com xeque.',
        },
      ],
      credit: LICHESS('8ixnO'),
    },
    practice: { kind: 'puzzles', theme: 'promotion', count: 5 },
  },

  // ---------------- Trilha de Finais ----------------
  {
    id: 'escada',
    track: 'finais',
    title: 'Mate com duas Torres (escada)',
    icon: '🪜',
    summary: 'As Torres sobem como degraus até a borda.',
    theory: [
      'O mate com duas Torres é o primeiro que todo jogador deve saber, porque não precisa do Rei: as Torres fazem tudo sozinhas.',
      'Uma Torre "corta" o Rei numa fileira, a outra dá xeque na fileira seguinte. O Rei recua; a Torre de trás passa para a frente e dá o próximo xeque. Fileira por fileira, como uma escada.',
      'Se o Rei dele chegar perto de uma Torre, leve-a para o lado oposto do tabuleiro, na mesma fileira. Torre longe do Rei dele não pode ser atacada.',
    ],
    keyPoints: ['Uma Torre corta, a outra dá xeque.', 'Torre ameaçada: para o outro lado do tabuleiro.'],
    example: {
      fen: '8/8/8/6k1/R7/8/8/1R2K3 w - - 0 1',
      intro: 'A Torre em a4 já corta o Rei preto: ele não pode descer para a 4ª fileira.',
      steps: [
        { moves: ['b1b5'], reply: 'g5g6', prompt: 'Xeque na 5ª fileira.', explain: 'Tb5+! O Rei tem que subir para a 6ª.' },
        { moves: ['a4a6'], reply: 'g6g7', prompt: 'A outra Torre sobe um degrau.', explain: 'Ta6+! Mais um degrau.' },
        { moves: ['b5b7'], reply: 'g7g8', prompt: 'Continue a escada.', explain: 'Tb7+! O Rei chega à borda.' },
        { moves: ['a6a8'], prompt: 'O último degrau.', explain: 'Ta8#! A Torre de b7 cobre a 7ª fileira: mate.' },
      ],
    },
    practice: { kind: 'endgame', endgame: 'krrk', count: 1 },
  },
  {
    id: 'mateComDama',
    track: 'finais',
    title: 'Mate com Dama (sem afogar!)',
    icon: '👑',
    summary: 'A Dama fecha a caixa; o Rei ajuda no final.',
    theory: [
      'Com Rei e Dama contra Rei, a Dama sozinha empurra o Rei inimigo até a borda: fique a um salto de Cavalo dele e vá acompanhando — ele nunca consegue atravessar.',
      'Na borda, PARE de apertar: o grande perigo é o afogamento (o Rei dele sem lances e sem estar em xeque = empate). Traga o seu Rei para perto primeiro.',
      'O mate final: a Dama encosta no Rei dele, protegida pelo seu Rei, ou dá xeque na borda com o seu Rei cobrindo as casas da frente.',
    ],
    keyPoints: ['Dama a um salto de Cavalo do Rei dele.', 'Na borda: traga o seu Rei.', 'Antes de cada lance: ele ainda tem para onde ir?'],
    example: {
      fen: '7k/8/5K2/8/8/8/8/6Q1 w - - 0 1',
      intro: 'O Rei preto está no canto, e o seu Rei já está perto. Cuidado: Dg6?? seria afogamento (empate)!',
      steps: [
        {
          moves: ['g1g7'],
          prompt: 'Encoste a Dama no Rei, protegida pelo seu Rei.',
          explain: 'Dg7#! A Dama está protegida pelo Rei em f6. Compare com Dg6??: o Rei preto ficaria sem lances e sem xeque — empate.',
        },
      ],
    },
    practice: { kind: 'endgame', endgame: 'kqk', count: 1 },
  },
  {
    id: 'mateComTorre',
    track: 'finais',
    title: 'Mate com Torre',
    icon: '🏰',
    summary: 'Reis frente a frente e xeque da Torre.',
    theory: [
      'Com uma Torre só, o seu Rei precisa ajudar. A Torre corta o Rei dele numa caixa; o seu Rei se aproxima até ficar de frente para o dele, com uma casa entre os dois (oposição).',
      'Com os Reis em oposição, o xeque da Torre empurra o Rei dele para trás. Se ele não ficar de frente, faça um lance de espera com a Torre, sem soltar o corte.',
      'Na borda: Reis em oposição + xeque da Torre na última fileira = mate.',
    ],
    keyPoints: ['Torre corta, Rei se aproxima.', 'Oposição + xeque empurra o Rei.', 'Lance de espera com a Torre quando precisar.'],
    example: {
      fen: '4k3/8/4K3/8/8/8/8/7R w - - 0 1',
      intro: 'Os Reis estão em oposição (e6 contra e8). É a hora do xeque.',
      steps: [
        {
          moves: ['h1h8'],
          prompt: 'Xeque na última fileira.',
          explain: 'Th8#! O seu Rei em e6 cobre d7, e7 e f7; a Torre cobre a 8ª fileira.',
        },
      ],
    },
    practice: { kind: 'endgame', endgame: 'krk', count: 1 },
  },
  {
    id: 'quadrado',
    track: 'finais',
    title: 'Regra do quadrado',
    icon: '⬛',
    summary: 'Sem contar lances: o Rei alcança o peão?',
    theory: [
      'Quando um peão corre sozinho para promover, existe um atalho para saber se o Rei consegue alcançá-lo: imagine um quadrado com um lado indo do peão até a casa de promoção.',
      'Se o Rei de quem defende está dentro do quadrado (ou entra nele no seu lance), ele alcança o peão. Se não, o peão promove.',
      'Atenção: um peão na casa inicial pode andar duas casas, então conte o quadrado a partir da casa logo à frente. E o Rei do atacante pode atrapalhar — a regra vale para o peão sozinho.',
    ],
    keyPoints: ['Quadrado do peão até a promoção.', 'Rei dentro do quadrado = alcança.', 'Peão na casa inicial: conte uma casa à frente.'],
    example: {
      fen: '8/8/8/8/k7/8/6P1/K7 b - - 0 1',
      intro:
        'Você joga com as pretas. O peão g2 pode andar duas casas no primeiro lance, então conte o quadrado a partir de g3: ele vai de g3 até b8. O seu Rei em a4 está fora — mas é a sua vez.',
      steps: [
        {
          moves: [],
          check: 'kpk',
          prompt: 'Entre no quadrado do peão.',
          explain: 'Isso! Com o Rei na direção do peão, você alcança ele a tempo.',
        },
        {
          moves: [],
          check: 'kpk',
          prompt: 'Continue indo atrás do peão.',
          explain: 'Ele não escapa: o Rei preto está dentro do quadrado.',
        },
      ],
    },
    practice: { kind: 'endgame', endgame: 'kpkDef', count: 1 },
  },
  {
    id: 'oposicao',
    track: 'finais',
    title: 'Oposição: Rei e peão contra Rei',
    icon: '♙',
    summary: 'O Rei na frente do peão e as casas-chave.',
    theory: [
      'Rei e peão contra Rei é o final que mais aparece na prática. A regra de ouro: o Rei vai NA FRENTE do peão, abrindo caminho — o peão vem atrás.',
      'Oposição: os dois Reis na mesma coluna, com uma casa entre eles. Quem NÃO tem a vez "tem a oposição": o outro é obrigado a dar passagem.',
      'Casas-chave: se o seu Rei chega a uma das três casas duas fileiras à frente do peão, a vitória é garantida (exceto com peão de torre).',
      'Um lance de peão pode servir de "lance de espera" para ganhar a oposição.',
    ],
    keyPoints: ['Rei na frente do peão.', 'Oposição: quem não joga, ganha a briga.', 'Rei nas casas-chave = vitória.'],
    example: {
      fen: '8/8/4k3/8/8/4K3/4P3/8 w - - 0 1',
      intro: 'O peão ainda está em e2. Não tenha pressa de avançá-lo: primeiro o Rei.',
      steps: [
        {
          moves: [],
          check: 'kpk',
          prompt: 'Avance o Rei para a frente do peão.',
          explain: 'Bom! O Rei avança na frente do peão, ganhando espaço.',
        },
        {
          moves: [],
          check: 'kpk',
          prompt: 'Continue ganhando terreno (pense na oposição).',
          explain: 'Isso: o seu Rei segue ganhando espaço e se aproxima das casas-chave.',
        },
        {
          moves: [],
          check: 'kpk',
          prompt: 'Mais um lance certo.',
          explain: 'Perfeito. Daqui em diante é treinar no tabuleiro: Rei na frente, oposição, e o peão vem atrás.',
        },
      ],
    },
    practice: { kind: 'endgame', endgame: 'kpk', count: 1 },
  },
  {
    id: 'defesaPeao',
    track: 'finais',
    title: 'Defender contra Rei e peão',
    icon: '🛡️',
    summary: 'Na frente do peão e com a oposição, é empate.',
    theory: [
      'Quem defende quer ficar na frente do peão, de preferência na casa por onde ele vai passar.',
      'Na defesa também vale a oposição: quando o Rei atacante se aproxima, fique de frente para ele (uma casa entre os dois) para não dar passagem.',
      'Quando o peão avança dando xeque, recue em linha reta, para a casa da frente dele — nunca para o lado.',
    ],
    keyPoints: ['Fique na frente do peão.', 'Tome a oposição.', 'Xeque do peão: recue em linha reta.'],
    example: {
      fen: '4k3/8/8/4K3/4P3/8/8/8 b - - 0 1',
      intro: 'Você joga com as pretas. Só um lance segura o empate aqui.',
      steps: [
        {
          moves: ['e8e7'],
          check: 'kpk',
          prompt: 'Fique de frente para o Rei branco.',
          explain: 'Re7! Oposição: os Reis frente a frente com uma casa entre eles, e quem tem que jogar são as brancas.',
        },
        {
          moves: [],
          check: 'kpk',
          prompt: 'Mantenha a oposição (ou fique na frente do peão).',
          explain: 'Isso. Seguindo assim, o Rei branco nunca passa: empate.',
        },
      ],
    },
    practice: { kind: 'endgame', endgame: 'kpkDef', count: 1 },
  },
]

export const LESSON_BY_ID: Record<string, Lesson> = Object.fromEntries(LESSONS.map((l) => [l.id, l]))

/** Ordem recomendada: as trilhas se alternam (2 de táticas, 1 de finais). */
export const COURSE_ORDER: string[] = [
  'seguranca',
  'garfo',
  'escada',
  'cravada',
  'espeto',
  'mateComDama',
  'descoberto',
  'corredor',
  'mateComTorre',
  'mateDama',
  'mate2',
  'quadrado',
  'defesa',
  'deflexao',
  'oposicao',
  'isca',
  'defensor',
  'defesaPeao',
  'desobstrucao',
  'raiox',
  'intermediario',
  'promocao',
]

// ---------- progresso ----------

/** Lições concluídas: id → quando terminou. */
export function lessonsDone(): Promise<Record<string, number>> {
  return getKV<Record<string, number>>('lessonsDone', {})
}

export async function markLessonDone(id: string) {
  const done = await lessonsDone()
  await setKV('lessonsDone', { ...done, [id]: Date.now() })
  await db.attempts.add({
    puzzleId: `lesson:${id}`,
    date: Date.now(),
    success: true,
    mode: 'lesson',
    puzzleRating: 0,
    ratingAfter: 0,
    themes: [],
  })
}

/** Primeira lição da ordem ainda não feita. */
export async function nextLesson(): Promise<Lesson | null> {
  const done = await lessonsDone()
  const id = COURSE_ORDER.find((x) => !done[x])
  return id ? LESSON_BY_ID[id] : null
}

/** Momento em que a parte de exercícios da lição começou (para contar os feitos depois disso). */
export async function lessonPracticeStart(id: string): Promise<number> {
  const key = `lessonStart:${id}`
  const saved = await getKV<number | null>(key, null)
  if (saved) return saved
  const now = Date.now()
  await setKV(key, now)
  return now
}

/** Exercícios feitos na prática da lição (desde que ela começou). */
export async function lessonPracticeCount(lesson: Lesson): Promise<{ done: number; solved: number }> {
  const start = await getKV<number | null>(`lessonStart:${lesson.id}`, null)
  if (!start) return { done: 0, solved: 0 }
  const p = lesson.practice
  const list = await db.attempts.where('date').aboveOrEqual(start).toArray()
  const relevant =
    p.kind === 'puzzles'
      ? list.filter((a) => (a.mode === 'rated' || a.mode === 'book') && a.themes.includes(p.theme))
      : list.filter((a) => a.mode === 'endgame' && a.themes.includes(p.endgame) && a.success)
  return { done: relevant.length, solved: relevant.filter((a) => a.success).length }
}
