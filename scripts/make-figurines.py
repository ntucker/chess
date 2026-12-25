"""Writes assets/fonts/Figurines.ttf, the font that draws a move's piece letters as pieces.

    python3 -m venv .venv-figurines
    .venv-figurines/bin/pip install -r scripts/make-figurines.requirements.txt
    .venv-figurines/bin/python -I scripts/make-figurines.py

Its only glyphs are K, Q, R, B and N, each the board's own piece
(assets/pieces/celtic.json, which src/board/pieceArt.ts draws) in one color:
the piece's whole outline is the glyph, and its inner lines are cut out of it,
drawn thicker than on the board so they stay open at text sizes. Text in the
font takes the color of the words around it.

Each piece is as wide as its art, so a piece is wider than DM Mono's letters;
the script fails until FIGURINE_ADVANCE in src/theme/theme.ts matches the
widest's advance. The font's ascent and descent sit inside the
app's text fonts', so a piece makes no line taller, except a tight one in a
browser, which src/components/Notation.tsx sees to.

The pieces are Maurizio Monge's Celtic set, MIT (assets/pieces/LICENSE).
"""

import json
from pathlib import Path as FilePath

import pathops
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.cu2quPen import Cu2QuPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.svgLib.path import parse_path

ROOT = FilePath(__file__).resolve().parent.parent
# The pieces' art (src/board/pieceArt.ts draws the same).
ART = json.loads((ROOT / 'assets/pieces/celtic.json').read_text())
OUT = ROOT / 'assets/fonts/Figurines.ttf'
THEME = ROOT / 'src/theme/theme.ts'

FAMILY = 'Opening Night Figurines'
LETTERS = {'K': 'king', 'Q': 'queen', 'R': 'rook', 'B': 'bishop', 'N': 'knight'}

UNITS_PER_EM = 1000
# Every piece is drawn at one scale, so they keep the board's sizes relative to
# each other, a little taller than a capital, since a piece fills less of its
# height than a letter.
SCALE = 0.92
# Space on either side of a piece, about a letter's.
SIDE_BEARING = 45
# Inside DM Mono's (992, -310), Instrument Sans's (970, -250) and DM Serif Display's.
ASCENT = 900
DESCENT = -250
# The inner lines' width on the board, multiplied so they stay open at text sizes.
LINE_GROWTH = 1.9
# How far inside its outline a piece's inner lines stop.
EDGE_CLEARANCE = 60


def path_of(d):
    """An SVG path's geometry, before it is filled or stroked."""
    path = pathops.Path()
    parse_path(d, path.getPen())
    return path


def stroked(d, width):
    """The area a round-capped, round-joined line of `width` along `d` paints."""
    path = path_of(d)
    path.stroke(width, pathops.LineCap.ROUND_CAP, pathops.LineJoin.ROUND_JOIN, 4)
    # Round caps and joins come out as conics, which a font can't hold.
    path.convertConicsToQuads()
    path.simplify()
    return path


def silhouette(piece):
    """The piece in one color: its outline filled, less its inner lines."""
    body = path_of(piece['shape'])
    body.fillType = pathops.FillType.EVEN_ODD
    body.simplify()
    solid = pathops.op(body, stroked(piece['shape'], ART['outlineWidth']), pathops.PathOp.UNION)
    # Shading that runs along the edge would cut a halo inside the outline, so
    # the lines cut only the body kept clear of its edge.
    inside = pathops.op(body, stroked(piece['shape'], 2 * EDGE_CLEARANCE), pathops.PathOp.DIFFERENCE)
    for d in piece['lines'] + piece['shading']:
        cut = pathops.op(stroked(d, ART['lineWidth'] * LINE_GROWTH), inside, pathops.PathOp.INTERSECTION)
        solid = pathops.op(solid, cut, pathops.PathOp.DIFFERENCE)
    return solid


def glyph(path, baseline):
    """The piece as a TrueType glyph and its advance; the art's y `baseline` sits on the font's."""
    left, _, right, _ = path.bounds
    pen = TTGlyphPen(None)
    # Flip the art's downward y and scale it to font units, a side bearing in.
    transform = (SCALE, 0, 0, -SCALE, SIDE_BEARING - left * SCALE, baseline * SCALE)
    path.draw(TransformPen(Cu2QuPen(pen, max_err=1, reverse_direction=True), transform))
    return pen.glyph(), round((right - left) * SCALE + 2 * SIDE_BEARING)


def main():
    shapes = {letter: silhouette(ART['pieces'][role]) for letter, role in LETTERS.items()}
    # Every piece stands where the lowest foot does (the art's y grows downward).
    baseline = max(shape.bounds[3] for shape in shapes.values())
    glyphs = {'.notdef': TTGlyphPen(None).glyph(), 'space': TTGlyphPen(None).glyph()}
    advances = {'.notdef': 500, 'space': 250}
    for letter, shape in shapes.items():
        glyphs[letter], advances[letter] = glyph(shape, baseline)

    builder = FontBuilder(UNITS_PER_EM, isTTF=True)
    builder.setupGlyphOrder(list(glyphs))
    builder.setupCharacterMap({0x20: 'space', **{ord(letter): letter for letter in LETTERS}})
    builder.setupGlyf(glyphs)
    metrics = {}
    for name, g in glyphs.items():
        g.recalcBounds(builder.font['glyf'])
        metrics[name] = (advances[name], getattr(g, 'xMin', 0))
    builder.setupHorizontalMetrics(metrics)
    builder.setupHorizontalHeader(ascent=ASCENT, descent=DESCENT)
    builder.setupNameTable(
        {
            'familyName': FAMILY,
            'styleName': 'Regular',
            'copyright': 'Pieces: Celtic by Maurizio Monge, MIT',
            'licenseDescription': 'MIT License',
        }
    )
    builder.setupOS2(
        sTypoAscender=ASCENT,
        sTypoDescender=DESCENT,
        sTypoLineGap=0,
        usWinAscent=ASCENT,
        usWinDescent=-DESCENT,
        sCapHeight=700,
        sxHeight=500,
        fsType=0,
    )
    builder.setupPost()
    # A fixed date, so the same pieces always build the same file.
    builder.font['head'].created = builder.font['head'].modified = 0
    builder.font.recalcTimestamp = False
    OUT.parent.mkdir(parents=True, exist_ok=True)
    builder.save(OUT)
    print(f'Wrote {OUT.relative_to(ROOT)}')
    widest = max(advances[letter] for letter in LETTERS) / UNITS_PER_EM
    if f'FIGURINE_ADVANCE = {widest};' not in THEME.read_text():
        raise SystemExit(f'Set FIGURINE_ADVANCE in {THEME.relative_to(ROOT)} to {widest}.')


if __name__ == '__main__':
    main()
