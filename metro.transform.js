// Expo's transformer, except for lessons (assets/lessons/*.lesson, JSON of up
// to 6 MB) and, on the web, other large JSON modules.
//
// A lesson loads only when it opens. On Android it stays the asset its
// extension makes it (metro.config.js), a file outside the app's JavaScript,
// which is one bundle that would hold them all. On the web it becomes a JSON
// module, which Metro splits into a script of its own for its `import()`.
//
// On the web a large JSON module becomes `JSON.parse('…')`: browsers parse
// JSON several times faster than the same data as a JavaScript object (the
// Caro-Kann's module: 120 ms instead of 600 ms on a phone-speed CPU). Hermes
// compiles the app's modules ahead of time, so native builds keep the object.
const { Buffer } = require('node:buffer');

const expo = require(require('expo/metro-config').unstable_transformerPath);

// Below about this size, V8 finds the object as quick (its own advice).
const MIN_BYTES = 10 * 1024;

function transform(config, projectRoot, filename, data, options) {
  if (options.platform === 'web' && filename.endsWith('.lesson')) {
    // Expo's transformer knows JSON by its file's name.
    filename += '.json';
    options = { ...options, type: 'module' };
  }
  if (options.platform === 'web' && filename.endsWith('.json') && data.length >= MIN_BYTES) {
    const json = JSON.stringify(JSON.parse(data.toString('utf8')));
    // Single quotes, which the minifier keeps: JSON is full of double ones.
    data = Buffer.from(`JSON.parse('${json.replace(/[\\']/g, '\\$&')}')`);
  }
  return expo.transform(config, projectRoot, filename, data, options);
}

// The rest (the cache key, minifying) stays Expo's, which Metro reads from
// this module when Expo's CLI doesn't supply its own.
module.exports = { ...expo, transform };
