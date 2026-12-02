import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Config } from './config';

export async function copyConfig(from: string, to: string, config: Config) {
  const text = await readFile(join(from, config.name), 'utf8');
  await writeFile(join(to, config.name), text);
}
