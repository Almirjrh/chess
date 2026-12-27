# Xadrez Treino

App pessoal de treino de xadrez (PWA para Android), com meta de 1000 nas Rápidas do chess.com.

**App:** https://almirjrh.github.io/chess/

## Funcionalidades

- **Plano do dia** (~15–20 min): revisões → erros das suas partidas → lição do Curso → táticas do tema mais fraco
  → 1 final; marca sozinho, com sequência de dias e meta semanal
- **Lembretes** (notificações às ~8h e ~20h) sem servidor: o GitHub Actions envia o aviso (Web Push) e o próprio
  celular monta a mensagem com o que falta no dia
- Táticas por tema (base aberta do Lichess, faixa 500–1600), com rating próprio e revisão espaçada (1, 3, 7, 14, 30 dias)
- Partidas Rápidas do chess.com analisadas pelo Stockfish no celular; os seus erros viram exercícios
- **Finais** contra o computador: mates com duas Torres, Dama e Torre (Stockfish defende) e Rei e peão
  (ataque e defesa, conferidos lance a lance por uma tabela exata calculada no aparelho)
- **Curso**: 22 lições curtas (táticas e finais) com explicação, exemplo guiado no tabuleiro e exercícios
- Tabuleiro de análise com Stockfish 19, treinos de análise da posição e de "olhar" o tabuleiro
- Backup/restauração do progresso (fica salvo só no aparelho)

### Lembretes: configuração (uma vez)

1. No app: Config › Lembretes › Ativar; copie o código mostrado.
2. No GitHub: Settings › Secrets and variables › Actions › crie `PUSH_SUBSCRIPTIONS` (o código) e
   `VAPID_PRIVATE_KEY` (a chave privada que combina com a pública em `src/lib/notify.ts`).
3. Teste em Actions › Lembretes de treino › Run workflow.

## Desenvolvimento

```bash
npm install
npm run dev        # http://localhost:5173/chess/
npm run build
npm run puzzles    # regenera public/puzzles.json a partir de ../chess-data/lichess_db_puzzle.csv.zst
```

Publicação: todo push na branch `main` publica no GitHub Pages via GitHub Actions.

## Conteúdo protegido

Livros (PDF/ePub) nunca entram no repositório (ver `.gitignore`). As lições do Curso são textos próprios;
exercícios tirados dos livros ficam num pacote privado gerado no PC e importado direto no celular:

```bash
python scripts/extract_book_diagrams.py   # PDF → conteudo-privado/diagramas-taticas.json
node scripts/build_book_pack.mjs          # confere com o Stockfish → conteudo-privado/pacote-livros.json
```

## Créditos

- Táticas: [Lichess puzzle database](https://database.lichess.org/#puzzles) (CC0)
- Motor: [Stockfish.js](https://github.com/nmrugg/stockfish.js) (GPLv3)
- Tabuleiro: [Chessground](https://github.com/lichess-org/chessground) (GPLv3)
- Regras: [chess.js](https://github.com/jhlywa/chess.js)
