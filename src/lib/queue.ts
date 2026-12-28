export class QueueTimeoutError extends Error {
  constructor() {
    super("生成队列繁忙，请稍后重试");
    this.name = "QueueTimeoutError";
  }
}

export class QueueCancelledError extends Error {
  constructor() {
    super("生成已被客户端取消");
    this.name = "QueueCancelledError";
  }
}

export class Semaphore {
  private active = 0;
  private readonly waiting: Array<{ resume: () => void; reject: (error: Error) => void }> = [];

  constructor(private readonly limit: number, private readonly maxWaiting = 16) {}

  async acquire(timeoutMs = 120_000, signal?: AbortSignal): Promise<() => void> {
    if (signal?.aborted) throw new QueueCancelledError();
    if (this.active >= this.limit) {
      if (this.waiting.length >= this.maxWaiting) throw new QueueTimeoutError();
      await new Promise<void>((resolve, reject) => {
        const cleanup = () => {
          clearTimeout(timer);
          signal?.removeEventListener("abort", onAbort);
        };
        const entry = {
          resume: () => { cleanup(); resolve(); },
          reject: (error: Error) => { cleanup(); reject(error); },
        };
        const remove = () => {
          const index = this.waiting.indexOf(entry);
          if (index >= 0) this.waiting.splice(index, 1);
        };
        const onAbort = () => {
          remove();
          entry.reject(new QueueCancelledError());
        };
        const timer = setTimeout(() => {
          // 超时的等待者必须从队列移除，否则会吞掉一次 release 唤醒。
          remove();
          entry.reject(new QueueTimeoutError());
        }, timeoutMs);
        signal?.addEventListener("abort", onAbort, { once: true });
        this.waiting.push(entry);
      });
    } else {
      this.active += 1;
    }
    let released = false;
    const release = () => {
      // 幂等释放，避免 disconnect 与 finally 重复调用导致并发计数下溢。
      if (released) return;
      released = true;
      const next = this.waiting.shift();
      if (next) next.resume();
      else this.active -= 1;
    };
    if (signal?.aborted) {
      release();
      throw new QueueCancelledError();
    }
    return release;
  }
}

export const generationQueue = new Semaphore(2);
