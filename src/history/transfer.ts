// Backups read many separate objects. Leave capacity for foreground activity
// inside the API's 360 requests per minute per IP. Static seed files are local
// to GitHub Pages and do not need the Worker budget.
export const intervalMS = 250;
export function clockForPhotos(now: () => number = () => performance.now()) {
    let next = 0;
    return () => {
        const current = now();
        const delay = Math.max(0, next - current);
        next = current + delay + intervalMS;
        return Math.ceil(delay);
    };
}

export function wait(ms: number, signal?: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
        signal?.throwIfAborted();
        const cancel = () => {
            clearTimeout(timer);
            reject(signal?.reason);
        };
        const timer = setTimeout(() => {
            signal?.removeEventListener("abort", cancel);
            resolve();
        }, ms);
        signal?.addEventListener("abort", cancel, {once:true});
    });
}

export interface ReadOptions {
    signal?: AbortSignal;
    current?: () => boolean;
    onRetry?: (seconds: number) => void;
}

// Retry only reads. A POST may have succeeded even if the reply was lost.
// KV can take a minute to converge, including cached misses in another region.
export async function readPhoto<T>(read: () => Promise<T>, options: ReadOptions = {}, delay = wait): Promise<T> {
    const intervals = [2000, 10000, 54000];
    let throttled = false;
    for (let attempt = 0; ; attempt++) {
        options.signal?.throwIfAborted();
        if (options.current && !options.current()) throw new DOMException("已离开图片", "AbortError");
        try {
            return await read();
        } catch (error) {
            options.signal?.throwIfAborted();
            if (!(error instanceof Error) || attempt >= intervals.length) throw error;
            const status = error.cause;
            let pause = intervals[attempt];
            if (status === 429 && !throttled) {
                pause = 65000;
                throttled = true;
            } else if (!(status === 0 || status === 502 || status === 503 || status === 504 ||
                error.name === "TimeoutError" || error.name === "TypeError")) {
                throw error;
            }
            options.onRetry?.(pause / 1000);
            await delay(pause, options.signal);
        }
    }
}
