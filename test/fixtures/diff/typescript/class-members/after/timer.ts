export class Timer {
  private started = 0;
  private stopped?: number;

  constructor(private readonly clock: () => number = Date.now) {}

  start() {
    this.started = this.clock();
    this.stopped = undefined;
  }

  stop() {
    this.stopped = this.clock();
  }

  elapsed() {
    return (this.stopped ?? this.clock()) - this.started;
  }
}
