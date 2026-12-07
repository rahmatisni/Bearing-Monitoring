// Pembaca .env sederhana tanpa dependency (process.loadEnvFile baru ada di Node 20.12+).
// Format: KEY=VALUE per baris, # untuk komentar, nilai boleh diberi kutip '...' atau "...".
// Variabel yang sudah ada di environment (mis. dari PM2/systemd) tidak ditimpa.
import { readFileSync } from 'node:fs';

export function parseEnv(text) {
  const result = {};
  for (const raw of text.replace(/^﻿/, '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const match = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) continue;
    let value = match[2].trim();
    const quote = value[0];
    if ((quote === '"' || quote === "'") && value.endsWith(quote) && value.length >= 2) {
      value = value.slice(1, -1);
      if (quote === '"') value = value.replace(/\\n/g, '\n');
    } else {
      value = value.replace(/\s+#.*$/, ''); // komentar di akhir baris
    }
    result[match[1]] = value;
  }
  return result;
}

/** Muat file .env ke `env`. Mengembalikan false jika file tidak ada. */
export function loadEnvFile(filePath, env = process.env) {
  let text;
  try {
    text = readFileSync(filePath, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
  for (const [key, value] of Object.entries(parseEnv(text))) {
    if (env[key] === undefined) env[key] = value;
  }
  return true;
}
