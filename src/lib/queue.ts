export class QueueTimeoutError extends Error {
  constructor() {
    super("生成队列繁忙，请稍后重试");
    this.name = "QueueTimeoutError";
  }
}

export class Semaphore {
  private active = 0;
  private readonly waiting: Array<{ resume: () => void; reject: (error: Error) => void }> = [];

  constructor(private readonly limit: number) {}

  async acquire(timeoutMs = 120_000): Promise<() => void> {
    if (this.active >= this.limit) {
      await new Promise<void>((resolve, reject) => {
        const entry = {
          resume: () => { clearTimeout(timer); resolve(); },
          reject: (error: Error) => { clearTimeout(timer); reject(error); },
        };
        const timer = setTimeout(() => {
          // 超时的等待者必须从队列移除，否则会吞掉一次 release 唤醒。
          const index = this.waiting.indexOf(entry);
          if (index >= 0) this.waiting.splice(index, 1);
          entry.reject(new QueueTimeoutError());
        }, timeoutMs);
        this.waiting.push(entry);
      });
    }
    this.active += 1;
    return () => {
      this.active -= 1;
      this.waiting.shift()?.resume();
    };
  }
}

export const generationQueue = new Semaphore(2);
