export const api = document.body.dataset.api || "";
const home = location.pathname;
const pendingKey = "history-archive:sign-in";
const resumeKey = "history-archive:resume";
let token = "";
let expires = 0;
export const signedIn = () => !!token && Date.now() < expires;
const hex = (bytes: Uint8Array) => Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");

function forget() {
    token = "";
    expires = 0;
    delete document.body.dataset.signedIn;
    try { sessionStorage.removeItem(resumeKey); sessionStorage.removeItem(pendingKey); } catch {}
}

export async function beginLogin() {
    if (!api) return;
    if (window.top !== window) throw new Error("请直接打开资料库登录。");
    const verifier = hex(crypto.getRandomValues(new Uint8Array(32)));
    const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
    const callback = new URL("/admin/history/login", api);
    callback.searchParams.set("challenge", hex(new Uint8Array(bytes)));
    // Only this tab can redeem the callback. No credential or clip in a query string.
    const hash = location.hash.startsWith("#login=") ? "#calendar" : location.hash.slice(0, 240000);
    sessionStorage.setItem(pendingKey, JSON.stringify({ verifier, hash, time: Date.now() }));
    sessionStorage.removeItem(resumeKey);
    history.replaceState(null, "", home);
    location.replace(callback.href);
}

export async function restoreSession() {
    if (!api || window.top !== window) return;
    const match = /^#login=([a-f0-9]{64})$/.exec(location.hash);
    if (match) {
        history.replaceState(null, "", home);
        const pending = JSON.parse(sessionStorage.getItem(pendingKey) || "null");
        sessionStorage.removeItem(pendingKey);
        if (!pending || Date.now() - pending.time > 900000) throw new Error("登录已过期，请重新登录。");
        const response = await fetch(api + "exchange", {
            credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store", redirect: "error",
            method: "POST", headers: {"Content-Type":"application/json"},
            body: JSON.stringify({ code: match[1], verifier: pending.verifier }),
            signal: AbortSignal.timeout(18000),
        });
        if (!response.ok) throw new Error("验证未完成或已超时，请重新登录。");
        const result = await response.json();
        if (!/^[a-f0-9]{64}$/.test(result.token) || !(result.ttl > 0)) throw new Error("未能验证登录状态。");
        token = result.token;
        expires = Date.now() + Math.min(result.ttl, 14400) * 1000;
        document.body.dataset.signedIn = "true";
        sessionStorage.setItem(resumeKey, String(expires));
        const hash = String(pending.hash || "#calendar");
        history.replaceState(null, "", home + (hash.startsWith("#") ? hash : "#calendar"));
        window.setTimeout(expire, expires - Date.now());
    } else if (Number(sessionStorage.getItem(resumeKey)) > Date.now() && performance.getEntriesByType("navigation")
        .some(e => (e as PerformanceNavigationTiming).type === "reload")) {
        // Re-authenticate on reload with the existing first-party Access session.
        // Tokens are never stored in web storage or included in image URLs.
        await beginLogin();
    } else {
        sessionStorage.removeItem(pendingKey);
        sessionStorage.removeItem(resumeKey);
    }
    window.addEventListener("pagehide", () => {
        if (token) document.documentElement.style.visibility = "hidden";
    });
    window.addEventListener("pageshow", event => {
        if (event.persisted && token) location.reload();
    });
    document.addEventListener("visibilitychange", () => {
        if (token && !signedIn()) expire();
    });
}

function expire() {
    if (!token) return;
    forget();
    if (document.querySelector("#clip-editor[open], #editor[open]")) {
        // Do not lose work if an owner spends several hours in the editor.
        document.body.dataset.draftOnly = "true";
        const text = "登录已过期，请复制尚未保存的内容，再刷新登录。";
        const alert = document.querySelector<HTMLElement>("dialog[open] .error");
        if (alert) { alert.hidden = false; alert.textContent = text; }
        document.querySelector("dialog[open]")?.addEventListener("close", () => location.replace(home+"?expired=1"), {once: true});
        return;
    }
    location.replace(home + "?expired=1");
}

export async function ownerFetch(path: string, body?: FormData | string, signal?: AbortSignal) {
    if (!signedIn()) throw new Error("登录已过期，请重新登录。");
    const response = await fetch(api + path, {
        method: body === undefined ? "GET" : "POST", body, credentials: "omit", redirect: "error",
        cache: "no-store", referrerPolicy: "no-referrer", signal: signal ?? AbortSignal.timeout(45000),
        headers: { Authorization: "Bearer " + token, ...(typeof body === "string" ? {"Content-Type": "application/json"} : {}) },
    }).catch(error => {
        if (signal?.aborted) throw error;
        throw new Error("网络未连接或响应超时。请检查网络，核对是否已保存后再试。", {cause: 0});
    });
    if (response.status === 401) expire();
    if (!response.ok) {
        const problem = await response.json().catch(() => null);
        throw new Error(problem?.error || (response.status === 429 ? "今日免费额度已用尽或请求过快，请稍后再试。" : "云端暂时无法处理请求，请稍后重试。"), {cause: response.status});
    }
    return response;
}

export async function logout() {
    try { if (signedIn()) await ownerFetch("logout", "{}", AbortSignal.timeout(5000)); }
    catch { /* Revoke local access even if the session was already invalid. */ }
    finally {
        forget();
        history.replaceState(null, "", home);
        document.documentElement.style.visibility = "hidden";
        location.replace(new URL("/cdn-cgi/access/logout", api).href);
    }
}
