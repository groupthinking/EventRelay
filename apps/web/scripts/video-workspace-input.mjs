import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const entities = { '&nbsp;': ' ', '&amp;': '&', '&#39;': "'", '&lt;': '<', '&gt;': '>', '&quot;': '"' };

// Parse WebVTT formatting into plain text. The template escapes text at render time.
export function captionText(input) {
  return input
    .replace(/<(?:\d{2}:\d{2}:\d{2}\.\d{3}|\/?(?:b|i|u|ruby|rt|c)(?:\.[\w-]+)*|\/?(?:v|lang)(?: [^<>\n]*)?)>|&(?:nbsp|amp|#39|lt|gt|quot);/g,
      token => entities[token] ?? '')
    .replace(/\s+/g, ' ').trim();
}

// Read the temporary build once, before any browser requests reach the server.
export function previewAssets(dist) {
  const index = readFileSync(join(dist, 'index.html'));
  const assets = new Map([['/', index], ['/index.html', index]]);
  for (const entry of readdirSync(join(dist, 'assets'), { withFileTypes: true })) {
    if (entry.isFile() && /^[\w.-]+\.(?:js|css)$/.test(entry.name)) {
      assets.set('/assets/' + entry.name, readFileSync(join(dist, 'assets', entry.name)));
    }
  }
  return assets;
}
