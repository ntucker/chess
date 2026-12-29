// Expo's transformer, except on the web. There a lesson (assets/lessons/*.lesson)
// or a side's shared file (*.guides) becomes a JSON module, which Metro splits into a script of its own for its
// `import()`; on Android, whose JavaScript is one bundle, it stays the asset
// metro.config.js makes it, so the bundle doesn't grow with every lesson.
//
// And there a large JSON module becomes `JSON.parse('…')`: browsers parse JSON
// several times faster than the same data as a JavaScript object (the
// Caro-Kann's module: 120 ms instead of 600 ms on a phone-speed CPU). Hermes
// compiles the app's modules ahead of time, so native builds keep the object.
const { Buffer } = require('node:buffer');

const expo = require(require('expo/metro-config').unstable_transformerPath);

// Below about this size, V8 finds the object as quick (its own advice).
const MIN_BYTES = 10 * 1024;

function transform(config, projectRoot, filename, data, options) {
  if (options.platform !== 'web') {
    return expo.transform(config, projectRoot, filename, data, options);
  }
  if (filename.endsWith('.lesson') || filename.endsWith('.guides')) {
    // Expo's transformer knows JSON by its file's name.
    filename += '.json';
    options = { ...options, type: 'module' };
  }
  if (filename.endsWith('.json') && data.length >= MIN_BYTES) {
    const json = JSON.stringify(JSON.parse(data.toString('utf8')));
    // Single quotes, which the minifier keeps: JSON is full of double ones.
    data = Buffer.from(`JSON.parse('${json.replace(/[\\']/g, '\\$&')}')`);
  }
  return expo.transform(config, projectRoot, filename, data, options);
}

// The rest (the cache key, minifying) stays Expo's, which Metro reads from
// this module when Expo's CLI doesn't supply its own.
module.exports = { ...expo, transform };
