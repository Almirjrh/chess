# Xadrez Treino

App pessoal de treino de xadrez (PWA para Android), com meta de 1000 nas Rápidas do chess.com.

**App:** https://almirjrh.github.io/chess/

## Funcionalidades (Fase 1)

- Táticas por tema (base aberta do Lichess, faixa 500–1600), com rating próprio que se ajusta ao desempenho
- Revisão espaçada dos exercícios errados (1, 3, 7, 14, 30 dias)
- Tabuleiro de análise com Stockfish 19 (roda no celular), barra de avaliação e 3 melhores linhas
- Rating das Rápidas do chess.com (API pública) e progresso até a meta
- Backup/restauração do progresso (fica salvo só no aparelho)

## Desenvolvimento

```bash
npm install
npm run dev        # http://localhost:5173/chess/
npm run build
npm run puzzles    # regenera public/puzzles.json a partir de ../chess-data/lichess_db_puzzle.csv.zst
```

Publicação: todo push na branch `main` publica no GitHub Pages via GitHub Actions.

## Conteúdo protegido

Livros (PDF/ePub) nunca entram no repositório (ver `.gitignore`). Conteúdo derivado de livros fica em
pacotes privados importados direto no celular.

## Créditos

- Táticas: [Lichess puzzle database](https://database.lichess.org/#puzzles) (CC0)
- Motor: [Stockfish.js](https://github.com/nmrugg/stockfish.js) (GPLv3)
- Tabuleiro: [Chessground](https://github.com/lichess-org/chessground) (GPLv3)
- Regras: [chess.js](https://github.com/jhlywa/chess.js)
