// Copia o Stockfish lite (single-thread) do node_modules para public/,
// para ser servido como Web Worker estático (funciona no GitHub Pages sem headers especiais).
import { copyFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const src = join(root, 'node_modules', 'stockfish', 'bin')
const dest = join(root, 'public', 'stockfish')
mkdirSync(dest, { recursive: true })

for (const file of ['stockfish-19-lite-single.js', 'stockfish-19-lite-single.wasm']) {
  copyFileSync(join(src, file), join(dest, file))
}
console.log('Stockfish copiado para public/stockfish')
