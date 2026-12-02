import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { Config } from './config';

export async function copyConfig(from: string, to: string, config: Config) {
  const text = await readFile(join(from, config.name), 'utf8');
  const target = join(to, config.name);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, text);
}
