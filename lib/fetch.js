// Zero-dependency fetch:
// - Node >= 18 has global fetch → use directly
// - Node 16 and below (no global fetch) → lightweight fallback using http/https
//   sufficient API for bot needs: ok/status/statusText/json()/text()

const http = require('http');
const https = require('https');
const zlib = require('zlib');

function fetchFallback(url, options = {}) {
  return new Promise((resolve, reject) => {
    let u;
    try {
      u = new URL(url);
    } catch (e) {
      reject(new TypeError(`Invalid URL: ${url}`));
      return;
    }
    const lib = u.protocol === 'https:' ? https : http;
    const req = lib.request(
      u,
      {
        method: options.method || 'GET',
        headers: options.headers || {},
      },
      (res) => {
        // follow redirect (max 5 times, like native fetch)
        if (
          res.statusCode >= 300 &&
          res.statusCode < 400 &&
          res.headers.location &&
          options._redirects !== 5
        ) {
          res.resume();
          fetchFallback(new URL(res.headers.location, u).href, {
            ...options,
            _redirects: (options._redirects || 0) + 1,
          }).then(resolve, reject);
          return;
        }
        const chunks = [];
        const enc = String(res.headers['content-encoding'] || '').toLowerCase();
        const stream =
          enc === 'gzip' ? res.pipe(zlib.createGunzip()) : enc === 'deflate' ? res.pipe(zlib.createInflate()) : res;
        stream.on('data', (c) => chunks.push(c));
        // Handle connection drop or gzip error mid-stream
        stream.on('error', (e) => {
          const err = new TypeError('fetch failed');
          err.cause = e;
          err.code = e.code;
          reject(err);
        });
        stream.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf-8');
          resolve({
            ok: res.statusCode >= 200 && res.statusCode < 300,
            status: res.statusCode,
            statusText: res.statusMessage || '',
            json: async () => JSON.parse(text),
            text: async () => text,
          });
        });
      }
    );
    req.on('error', (e) => {
      const err = new TypeError('fetch failed');
      err.cause = e;
      err.code = e.code;
      reject(err);
    });
    if (options.body) req.write(options.body);
    req.end();
  });
}

module.exports = typeof fetch === 'function' ? fetch : fetchFallback;