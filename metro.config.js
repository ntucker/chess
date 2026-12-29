// https://docs.expo.dev/guides/customizing-metro
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');

const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
// Maia's networks (assets/maia/*.bin) and Stockfish (assets/stockfish: the
// engine's .wasm and its loader as .txt) ship with the app as assets, as do the
// lessons and each side's shared file (.guides), except on the web (metro.transform.js).
config.resolver.assetExts.push('bin', 'wasm', 'txt', 'lesson', 'guides');
// The dev server asks for a module that loads late, as a lesson does, by its
// path without the extension, which it finds only among source extensions.
// None may end a module's name in node_modules, as `.shared` does.
config.resolver.sourceExts.push('lesson', 'guides');
config.transformerPath = require.resolve('./metro.transform.js');
// Expo's cache key leaves a custom transformer out, so its edits change the cache's version.
const transformerHash = createHash('sha256')
  .update(readFileSync(config.transformerPath))
  .digest('hex')
  .slice(0, 8);
config.cacheVersion += `-${transformerHash}`;

// An app's build (`expo export:embed`, which Gradle runs) copies public/ into
// the app beside its DOM components' pages. public/ holds only full Stockfish
// (99 MB, scripts/copy-stockfish.mjs), which the app downloads instead, so the
// build reads public/ from a folder that doesn't exist. Web builds keep it.
if (process.argv.includes('export:embed')) process.env.EXPO_PUBLIC_FOLDER = 'no-public-in-apps';

module.exports = config;
