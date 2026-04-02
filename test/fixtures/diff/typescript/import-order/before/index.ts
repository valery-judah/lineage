import { writeFile } from 'node:fs/promises';
import { formatReport, type Report } from './report';
import path from 'node:path';
import { loadConfig } from './config';
import { readFile } from 'node:fs/promises';
import { collectStats } from './stats';

export async function run(configPath: string): Promise<void> {
  const config = await loadConfig(configPath);
  const raw = await readFile(config.input, 'utf8');
  const report: Report = collectStats(raw);
  const outFile = path.join(config.outDir, 'report.txt');
  await writeFile(outFile, formatReport(report));
}
