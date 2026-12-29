"""Writes assets/fonts/Icons.ttf and assets/fonts/Icons.json: the app's icons.

    python3 -m venv .venv-web-fonts
    .venv-web-fonts/bin/pip install -r scripts/make-web-fonts.requirements.txt
    .venv-web-fonts/bin/python -I scripts/make-icon-font.py

The font is Ionicons (from @expo/vector-icons) with only the glyphs ICONS
names: the whole font is 390 KB, which a web page downloads before its first
icon shows. Icons.json holds each name's code point, which src/components/Icon.ts
draws and whose names TypeScript checks, and the source TTF's path, glyph map
and SHA-256: src/components/Icon.test.ts fails once the package's font changes
until this runs again. To use another icon, add its name here and run this.
"""

import hashlib
import json
from pathlib import Path as FilePath

from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = FilePath(__file__).resolve().parent.parent
VECTOR_ICONS = ROOT / 'node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons'
SOURCE = VECTOR_ICONS / 'Fonts/Ionicons.ttf'
GLYPHS = VECTOR_ICONS / 'glyphmaps/Ionicons.json'
OUT = ROOT / 'assets/fonts'

ICONS = [
    'alert-circle-outline',
    'analytics-outline',
    'arrow-back',
    'arrow-forward',
    'arrow-undo',
    'arrow-up-circle-outline',
    'barbell-outline',
    'bookmark',
    'bookmark-outline',
    'bulb-outline',
    'checkmark',
    'checkmark-circle',
    'chevron-back',
    'chevron-down',
    'chevron-forward',
    'chevron-up',
    'clipboard-outline',
    'close',
    'close-circle',
    'contrast-outline',
    'download-outline',
    'eye-off-outline',
    'eye-outline',
    'fish-outline',
    'flash-outline',
    'footsteps-outline',
    'funnel',
    'funnel-outline',
    'help-circle-outline',
    'hourglass-outline',
    'information-circle-outline',
    'link-outline',
    'location-outline',
    'logo-github',
    'moon-outline',
    'open-outline',
    'person-add-outline',
    'play',
    'play-forward',
    'play-outline',
    'play-skip-back',
    'play-skip-forward',
    'reader-outline',
    'refresh',
    'return-down-forward',
    'rocket-outline',
    'search',
    'settings-outline',
    'share-social-outline',
    'shield-half-outline',
    'sparkles',
    'sunny-outline',
    'swap-vertical',
    'time-outline',
    'timer-outline',
    'trash-outline',
    'trophy-outline',
    'unlink-outline',
    'videocam-outline',
    'warning',
]


def main() -> None:
    every = json.loads(GLYPHS.read_text())
    glyphs = {name: every[name] for name in sorted(ICONS)}
    # The source's own timestamps, so the same TTF always writes the same file.
    font = TTFont(SOURCE, recalcTimestamp=False)
    options = subset.Options()
    # Keep the name table whole: it holds the font's copyright and license.
    options.name_IDs = ['*']
    options.name_languages = ['*']
    subsetter = subset.Subsetter(options)
    subsetter.populate(unicodes=glyphs.values())
    subsetter.subset(font)
    target = OUT / 'Icons.ttf'
    font.save(target)
    print(f'{target.relative_to(ROOT)}: {SOURCE.stat().st_size} -> {target.stat().st_size} bytes')
    record = {
        'source': {
            'ttf': SOURCE.relative_to(ROOT).as_posix(),
            'glyphMap': GLYPHS.relative_to(ROOT).as_posix(),
            'sha256': hashlib.sha256(SOURCE.read_bytes()).hexdigest(),
        },
        'glyphs': glyphs,
    }
    (OUT / 'Icons.json').write_text(json.dumps(record, indent=2) + '\n')


if __name__ == '__main__':
    main()
