"""Extrai os diagramas do livro "Xadrez Vitorioso – Táticas" (PDF na raiz, fora do git).

Gera conteudo-privado/diagramas-taticas.json (fora do git) com a posição de cada diagrama, quem joga
e os trechos de texto onde os lances da solução aparecem. O passo seguinte (scripts/build_book_pack.mjs)
confere tudo com o Stockfish e monta o pacote privado que é importado no celular.

Uso: python scripts/extract_book_diagrams.py
"""
import json
import logging
import re
import sys
from pathlib import Path

import pypdf

ROOT = Path(__file__).resolve().parent.parent
PDF = next(ROOT.glob('Xadrez Vitorioso - T*ticas*.pdf'), None)
OUT = ROOT / 'conteudo-privado' / 'diagramas-taticas.json'

# Capítulo (pela página de início) → tema do Lichess usado nas lições
CHAPTERS = [
    (15, 1, 'livro'), (19, 2, 'fork'), (39, 3, 'pin'), (47, 4, 'skewer'), (51, 5, 'mateIn2'), (69, 6, 'deflection'),
    (75, 7, 'mateIn2'), (85, 8, 'promotion'), (93, 9, 'attraction'), (97, 10, 'clearance'),
    (103, 11, 'xRayAttack'), (109, 12, 'intermezzo'), (111, 13, 'defensiveMove'), (125, 14, 'livro'),
    (177, 21, 'livro'), (183, 24, None),
]
# Linhas que são parte de um diagrama (não entram nos comentários)
DIAGRAM_LINE = re.compile(r'^(/\.0\d|/FL|!"|.?[ +A-Za-z]{8}%$|/\W{8}\)$|(Diagrama|Teste) \d+\.?( Jogam as (brancas|pretas)\.?)?$)')

# Fonte da Parte 1 (nomes de glifo): máscara (casa escura) + peça; maiúscula = branca
MASKS = set('ztmvws')
PIECE = {'p': 'p', 'n': 'n', 'l': 'b', 'r': 'r', 'q': 'q', 'k': 'k'}
# Fonte da Parte 2 (Chess Merida): brancas pnbrqk/PNBRQK, pretas omvtwl/OMVTWL
MERIDA = {c: c.upper() for c in 'pnbrqkPNBRQK'}
MERIDA_BLACK = dict(zip('omvtwl', 'pnbrqk'))


def chapter_of(page):
    cur = (None, None)
    for start, num, theme in CHAPTERS:
        if page >= start:
            cur = (num, theme)
    return cur


def glyph_tokens(line):
    out = []
    for tok in re.findall(r'/\.00\d\d|/FL00[0-9A-F]{2}h|[^/\s]', line):
        if tok.startswith('/.00'):
            out.append(chr(int(tok[4:])))
        elif tok.startswith('/FL'):
            out.append(chr(int(tok[5:7], 16)))
        else:
            out.append(tok)
    return out


def decode_rank_glyphs(line):
    """Linha da Parte 1 → 8 casas (letra FEN ou None) ou None se não fechar 8 casas."""
    toks = glyph_tokens(line)[1:-1]  # tira o número da fileira e a borda
    squares = []
    i = 0
    while i < len(toks):
        t = toks[i]
        if t in '-+':
            squares.append(None)
        elif t in MASKS and i + 1 < len(toks) and toks[i + 1].lower() in PIECE:
            nxt = toks[i + 1]
            squares.append(PIECE[nxt.lower()].upper() if nxt.isupper() else PIECE[nxt])
            i += 1
        elif t.lower() in PIECE:
            squares.append(PIECE[t.lower()].upper() if t.isupper() else PIECE[t])
        else:
            return None
        i += 1
    return squares if len(squares) == 8 else None


def decode_rank_merida(line):
    body = line[1:-1]
    if len(body) != 8:
        return None
    out = []
    for c in body:
        if c in ' +':
            out.append(None)
        elif c in MERIDA_BLACK or c.lower() in MERIDA_BLACK:
            out.append(MERIDA_BLACK[c.lower()])
        elif c in MERIDA:
            out.append(MERIDA[c])
        else:
            return None
    return out


def to_fen_board(ranks):
    rows = []
    for r in ranks:
        s, empty = '', 0
        for sq in r:
            if sq is None:
                empty += 1
            else:
                if empty:
                    s += str(empty)
                    empty = 0
                s += sq
        rows.append(s + (str(empty) if empty else ''))
    return '/'.join(rows)


def main():
    if not PDF:
        sys.exit('PDF do livro de Táticas não encontrado na raiz do projeto.')
    logging.disable(logging.CRITICAL)
    reader = pypdf.PdfReader(str(PDF))
    pages = [p.extract_text() or '' for p in reader.pages]

    diagrams = []
    for pno, text in enumerate(pages):
        lines = text.split('\n')
        i = 0
        while i < len(lines):
            line = lines[i].strip()
            ranks, fmt = None, None
            if line.startswith('/.0088'):
                rows = [decode_rank_glyphs(l.strip()) for l in lines[i + 1:i + 9]]
                ranks, fmt, end = rows, 'glyph', i + 10
            elif line.startswith('!""""""""#'):
                rows = [decode_rank_merida(l.strip()) for l in lines[i + 1:i + 9]]
                ranks, fmt, end = rows, 'merida', i + 10
            if ranks is None:
                i += 1
                continue
            caption = ' '.join(l.strip() for l in lines[end:end + 3])
            m = re.match(r'(Diagrama|Teste)\s*(\d+)', caption)
            label = f'{m.group(1)} {m.group(2)}' if m else None
            side = 'w' if 'Jogam as brancas' in caption else 'b' if 'Jogam as pretas' in caption else None
            ok = all(r is not None for r in ranks)
            chap, theme = chapter_of(pno)
            diagrams.append({
                'page': pno, 'label': label, 'side': side, 'format': fmt, 'chapter': chap, 'theme': theme,
                'board': to_fen_board(ranks) if ok else None,
            })
            i = end
        # fim da página

    full = '\n'.join(f'\n=====PAGE {i}\n{t}' for i, t in enumerate(pages))
    # Enunciados e soluções dos testes: "TESTE N. ..." até o próximo "TESTE"
    # (sem fontTools o pypdf troca os acentos por '�': as buscas no texto ignoram acentos)
    sol_start = [m.start() for m in re.finditer(r'Solu..es dos testes da Parte 1', full)][-1]  # a última é o capítulo (a 1ª é a introdução)
    questions = {int(n): body for n, body in re.findall(r'TESTE\s*(\d+)\s*\.(.*?)(?=TESTE\s*\d+\s*\.|=====PAGE|$)', full[:sol_start], re.S)}
    solutions = {}
    for n, body in re.findall(r'TESTE\s*(\d+)\s*\.(.*?)(?=TESTE\s*\d+\s*\.|TESTES DO CAP|Solu..es dos testes|\n\d+\s*\n[A-Z]|$)', full[sol_start:], re.S):
        solutions.setdefault(int(n), re.sub(r'=====PAGE \d+\n\d+\n', ' ', body))

    for d in diagrams:
        if not d['label']:
            continue
        kind, num = d['label'].split()
        num = int(num)
        if kind == 'Teste':
            q = re.sub(r'\s+', ' ', questions.get(num, ''))
            d['question'] = q
            d['solution'] = re.sub(r'\s+', ' ', solutions.get(num, ''))
            if not d['side']:
                d['side'] = 'w' if 'Jogam as brancas' in q else 'b' if 'Jogam as pretas' in q else None
        else:
            # Texto do capítulo que cita o diagrama (mesma página e vizinhas)
            # Do ponto em que o diagrama é citado até a citação de outro diagrama (máx. ~900 letras),
            # sem as linhas dos diagramas
            near = ' '.join(l for l in '\n'.join(pages[max(0, d['page'] - 1):d['page'] + 2]).split('\n') if not DIAGRAM_LINE.match(l.strip()))
            parts = []
            for m in re.finditer(rf'Diagramas? (?:\d+ e )?{num}\b', near):
                rest = near[m.start():m.start() + 900]
                other = [o.start() for o in re.finditer(r'Diagramas? (\d+)', rest) if o.start() > 0 and int(o.group(1)) != num]
                parts.append(rest[:other[0]] if other else rest)
            d['solution'] = re.sub(r'\s+', ' ', ' '.join(parts))

    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(json.dumps(diagrams, ensure_ascii=False, indent=1), encoding='utf-8')
    good = [d for d in diagrams if d['board']]
    print(f'{len(diagrams)} diagramas, {len(good)} decodificados, {sum(1 for d in good if d["side"])} com lado definido')
    print(f'-> {OUT.relative_to(ROOT)}')


if __name__ == '__main__':
    main()
