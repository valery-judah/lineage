// Entry point of the engine worker thread. The extension host starts it (see src/extension/engine-client.ts)
// and sends it EngineRequest messages; it answers each one with an EngineResponse.
import { parentPort, workerData } from 'node:worker_threads';
import type { EngineOptions, EngineRequest, EngineResponse } from './api';
import { createEngine } from './index';

if (!parentPort) throw new Error('worker.ts must run in a worker thread');
const port = parentPort;
const enginePromise = createEngine(workerData as EngineOptions);

async function handle(request: EngineRequest): Promise<unknown> {
  const engine = await enginePromise;
  switch (request.method) {
    case 'parse':
      return (await engine.parse(request.params.languageId, request.params.text)) ?? null;
    case 'diff': {
      const { languageId, before, after, options } = request.params;
      return engine.diff(languageId, before, after, options);
    }
    case 'outline':
      return (await engine.outline(request.params.languageId, request.params.text)) ?? null;
  }
}

port.on('message', async (request: EngineRequest) => {
  let response: EngineResponse;
  try {
    response = { id: request.id, result: await handle(request) };
  } catch (error) {
    const message = error instanceof Error ? (error.stack ?? error.message) : String(error);
    response = { id: request.id, error: message };
  }
  port.postMessage(response);
});
