import { Worker } from 'node:worker_threads';
import type * as vscode from 'vscode';
import type { EngineMethods, EngineOptions, EngineRequest, EngineResponse } from '../engine/api';

interface Pending {
  resolve: (result: unknown) => void;
  reject: (error: Error) => void;
}

/** Sends requests to the diff engine worker thread. Starts the worker on first use. */
export class EngineClient implements vscode.Disposable {
  private worker: Worker | undefined;
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();

  constructor(
    private readonly workerPath: string,
    private readonly options: EngineOptions,
  ) {}

  request<M extends keyof EngineMethods>(
    method: M,
    params: EngineMethods[M]['params'],
  ): Promise<EngineMethods[M]['result']> {
    const worker = this.getWorker();
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (result: unknown) => void, reject });
      worker.postMessage({ id, method, params } as EngineRequest);
    });
  }

  dispose(): void {
    void this.worker?.terminate();
    this.worker = undefined;
  }

  private getWorker(): Worker {
    if (this.worker) return this.worker;

    const worker = new Worker(this.workerPath, { workerData: this.options });
    worker.on('message', (response: EngineResponse) => {
      const pending = this.pending.get(response.id);
      if (!pending) return;
      this.pending.delete(response.id);
      if ('error' in response) pending.reject(new Error(response.error));
      else pending.resolve(response.result);
    });
    worker.on('error', (error) => this.rejectAll(error));
    worker.on('exit', (exitCode) => {
      if (this.worker === worker) this.worker = undefined;
      this.rejectAll(new Error(`Diff engine stopped (exit code ${exitCode}).`));
    });

    this.worker = worker;
    return worker;
  }

  private rejectAll(error: Error): void {
    for (const pending of this.pending.values()) pending.reject(error);
    this.pending.clear();
  }
}
