export class Timer {
  private started = 0;

  start() {
    this.started = Date.now();
  }

  elapsed() {
    return Date.now() - this.started;
  }
}
