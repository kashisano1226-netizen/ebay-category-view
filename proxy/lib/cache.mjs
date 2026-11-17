import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

export class FileCache {
  constructor(directory, ttlMs = 24 * 60 * 60 * 1000, now = () => Date.now()) {
    this.directory = directory; this.ttlMs = ttlMs; this.now = now;
  }
  file(key) { return path.join(this.directory, `${String(key).replace(/[^a-zA-Z0-9_-]/g, '_')}.json`); }
  async get(key) {
    try {
      const entry = JSON.parse(await readFile(this.file(key), 'utf8'));
      return this.now() - entry.savedAt < this.ttlMs ? entry.value : null;
    } catch { return null; }
  }
  async set(key, value) {
    await mkdir(this.directory, { recursive: true });
    await writeFile(this.file(key), JSON.stringify({ savedAt: this.now(), value }), 'utf8');
    return value;
  }
}

