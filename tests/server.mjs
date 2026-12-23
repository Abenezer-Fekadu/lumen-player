// Static server with byte ranges, which browsers need for seeking in plain files.
import { createServer } from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mp3': 'audio/mpeg',
  '.m3u8': 'application/vnd.apple.mpegurl', '.mpd': 'application/dash+xml', '.vtt': 'text/vtt', '.jpg': 'image/jpeg', '.webmanifest': 'application/manifest+json' };

export function serve(roots, port = 0) {
  const log = [];
  const server = createServer((req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
    log.push({ path, headers: req.headers });
    for (const [prefix, dir] of Object.entries(roots)) {
      if (!path.startsWith(prefix)) continue;
      let file = join(dir, path.slice(prefix.length));
      try {
        if (statSync(file).isDirectory()) file = join(file, 'index.html');
        const { size } = statSync(file);
        const head = { 'content-type': types[extname(file)] ?? 'application/octet-stream', 'accept-ranges': 'bytes', 'access-control-allow-origin': '*' };
        const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? '');
        const from = m ? +m[1] : 0, to = m?.[2] ? +m[2] : size - 1;
        res.writeHead(m ? 206 : 200, { ...head, 'content-length': to - from + 1, ...(m ? { 'content-range': `bytes ${from}-${to}/${size}` } : {}) });
        if (req.method === 'HEAD') return res.end();
        return createReadStream(file, { start: from, end: to }).on('error', () => res.destroy()).pipe(res);
      } catch { /* try the next root */ }
    }
    res.writeHead(404).end();
  });
  return new Promise((ok) => server.listen(port, '127.0.0.1', () => ok({ url: `http://127.0.0.1:${server.address().port}`, log, close: () => server.close() })));
}
