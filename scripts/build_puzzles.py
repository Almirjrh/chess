"""Gera public/puzzles.json a partir da base aberta de táticas do Lichess (CC0).

Uso: python scripts/build_puzzles.py [caminho/lichess_db_puzzle.csv.zst]

Seleciona exercícios bem avaliados na faixa 500–1600, com cota por tema e por
faixa de rating, para que cada tema tenha exercícios do fácil ao difícil sem o
arquivo ficar pesado para o celular.
"""
import csv
import io
import json
import sys
from collections import defaultdict
from pathlib import Path

import zstandard

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_SRC = ROOT.parent / 'chess-data' / 'lichess_db_puzzle.csv.zst'
OUT = ROOT / 'public' / 'puzzles.json'

# Temas do Lichess usados pelo app (a tradução fica em src/lib/themes.ts)
THEMES = [
    'hangingPiece', 'fork', 'pin', 'skewer', 'discoveredAttack', 'doubleCheck',
    'mateIn1', 'mateIn2', 'mateIn3', 'backRankMate', 'smotheredMate',
    'deflection', 'attraction', 'capturingDefender', 'trappedPiece',
    'xRayAttack', 'intermezzo', 'clearance', 'defensiveMove', 'promotion',
]
MIN_RATING, MAX_RATING = 500, 1600
BAND = 100
PER_THEME_PER_BAND = 40
MIN_POPULARITY = 85
MIN_PLAYS = 300
MAX_RD = 90


def main() -> None:
    src = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_SRC
    theme_idx = {t: i for i, t in enumerate(THEMES)}
    counts: dict[tuple[str, int], int] = defaultdict(int)
    selected: list[list] = []
    scanned = 0

    with open(src, 'rb') as fh:
        reader = zstandard.ZstdDecompressor().stream_reader(fh)
        text = io.TextIOWrapper(reader, encoding='utf-8', newline='')
        for row in csv.DictReader(text):
            scanned += 1
            rating = int(row['Rating'])
            if not (MIN_RATING <= rating < MAX_RATING):
                continue
            if (int(row['Popularity']) < MIN_POPULARITY or int(row['NbPlays']) < MIN_PLAYS
                    or int(row['RatingDeviation']) > MAX_RD):
                continue
            themes = [t for t in row['Themes'].split() if t in theme_idx]
            if not themes:
                continue
            band = (rating - MIN_RATING) // BAND
            # Entra se algum dos seus temas ainda tem vaga nesta faixa
            open_themes = [t for t in themes if counts[(t, band)] < PER_THEME_PER_BAND]
            if not open_themes:
                continue
            for t in themes:
                counts[(t, band)] += 1
            selected.append([
                row['PuzzleId'], row['FEN'], row['Moves'], rating,
                [theme_idx[t] for t in themes],
            ])

    selected.sort(key=lambda p: p[3])
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with open(OUT, 'w', encoding='utf-8') as out:
        json.dump({'themes': THEMES, 'puzzles': selected}, out, separators=(',', ':'))

    print(f'{scanned} lidos, {len(selected)} selecionados -> {OUT} ({OUT.stat().st_size // 1024} KB)')
    for t in THEMES:
        total = sum(counts[(t, b)] for b in range((MAX_RATING - MIN_RATING) // BAND))
        print(f'  {t}: {total}')


if __name__ == '__main__':
    main()
