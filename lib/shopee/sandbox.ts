import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const SANDBOX_API = "https://openplatform.sandbox.test-stable.shopee.sg";
const AUTHORIZE = "https://open.sandbox.test-stable.shopee.com/auth";
const EXCHANGE = "/api/v2/auth/token/get";
const REFRESH = "/api/v2/auth/access_token/get";
const SHOP = "/api/v2/shop/get_shop_info";

export function sandboxConfig(env: NodeJS.Dict<string> = process.env) {
  const id = Number(env.SHOPEE_PARTNER_ID);
  const key = Buffer.from(env.SHOPEE_TOKEN_ENCRYPTION_KEY || "", "base64");
  const redirect = env.SHOPEE_REDIRECT_URL && URL.canParse(env.SHOPEE_REDIRECT_URL) ? new URL(env.SHOPEE_REDIRECT_URL) : null;
  if (env.VERCEL_ENV === "production" || env.SHOPEE_ENV !== "sandbox" || env.SHOPEE_API_BASE_URL !== SANDBOX_API
    || !Number.isSafeInteger(id) || id < 1 || !env.SHOPEE_PARTNER_KEY || key.length !== 32
    || !redirect || redirect.protocol !== "https:" || redirect.pathname !== "/api/shopee/callback"
    || redirect.search || redirect.hash || redirect.username || redirect.password
    || redirect.hostname === "archana-stock.vercel.app") return null;
  return { id, secret: env.SHOPEE_PARTNER_KEY, key, redirect: redirect.href };
}
export type Config = NonNullable<ReturnType<typeof sandboxConfig>>;
export type Tokens = { access: string; refresh: string; expiresAt: string };
export const nonce = () => randomBytes(32).toString("base64url");
export const fingerprint = (s: string) => createHash("sha256").update(s).digest("hex");
export const sameNonce = (a: string, b: string) =>
  /^[\w-]{43}$/.test(a) && /^[\w-]{43}$/.test(b) && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export function authorizeUrl(config: Config, state: string) {
  const url = new URL(AUTHORIZE);
  url.search = new URLSearchParams({ partner_id: String(config.id), auth_type: "seller",
    redirect_uri: config.redirect, response_type: "code", state }).toString();
  return url.href;
}

export function signRequest(config: Config, path: string, timestamp: number, access = "", shop = "") {
  return createHmac("sha256", config.secret).update(String(config.id) + path + timestamp + access + shop).digest("hex");
}

export function sealTokens(config: Config, owner: string, shop: string, pair: Tokens) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", config.key, iv);
  cipher.setAAD(Buffer.from(["sandbox", config.id, owner, shop].join("/")));
  const bytes = Buffer.concat([cipher.update(JSON.stringify(pair), "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), bytes]).toString("base64");
}

export function readTokens(config: Config, owner: string, shop: string, encrypted: string): Tokens {
  const data = Buffer.from(encrypted, "base64");
  const decipher = createDecipheriv("aes-256-gcm", config.key, data.subarray(0, 12));
  decipher.setAAD(Buffer.from(["sandbox", config.id, owner, shop].join("/")));
  decipher.setAuthTag(data.subarray(12, 28));
  return JSON.parse(Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString());
}

export class ShopeeFailure extends Error {
  constructor(readonly category: "permission" | "limited" | "unavailable" | "authorization" | "invalid_response") { super(category); }
}

export function validShop(value: string) {
  return /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value));
}

export function sandboxClient(config: Config, send: typeof fetch = fetch) {
  async function call(path: string, body?: Record<string, unknown>, access = "", shop = "") {
    // A rotating token/code may have been consumed following a transport error. Only retry reads.
    for (let attempt = 0; ; attempt++) {
      const timestamp = Math.floor(Date.now() / 1000);
      const url = new URL(path, SANDBOX_API);
      url.search = new URLSearchParams({ partner_id: String(config.id), timestamp: String(timestamp),
        sign: signRequest(config, path, timestamp, access, shop), ...(access ? { access_token: access, shop_id: shop } : {}) }).toString();
      let response: Response | undefined;
      try {
        response = await send(url, { method: body ? "POST" : "GET", headers: { "Content-Type": "application/json" },
          body: body && JSON.stringify(body), signal: AbortSignal.timeout(8_000), redirect: "error", cache: "no-store" });
      } catch { /* All transport errors are redacted before returning to a caller. */ }
      if (!body && attempt < 2 && (!response || response.status === 429 || response.status >= 500)) {
        const retrySeconds = Number(response?.headers.get("Retry-After") || 0);
        if (retrySeconds > 3) throw new ShopeeFailure("limited");
        await new Promise(resolve => setTimeout(resolve, Math.max(retrySeconds * 1000 || 0, 250 * 2 ** attempt)));
        continue;
      }
      if (response?.status === 429) throw new ShopeeFailure("limited");
      if (!response || response.status >= 500) throw new ShopeeFailure("unavailable");
      const result = await response.json().catch(() => null);
      if (!result || typeof result !== "object" || Array.isArray(result)) throw new ShopeeFailure("invalid_response");
      if (response.status === 403 || /permission/i.test(String(result.error || ""))) throw new ShopeeFailure("permission");
      if (!response.ok || result.error) throw new ShopeeFailure("authorization");
      return result;
    }
  }
  async function token(path: string, shop: string, params: Record<string, string>): Promise<Tokens> {
    if (!validShop(shop)) throw new ShopeeFailure("authorization");
    const result = await call(path, { partner_id: config.id, shop_id: Number(shop), ...params });
    const ttl = Number(result.expire_in);
    if (typeof result.access_token !== "string" || !result.access_token || typeof result.refresh_token !== "string"
      || !result.refresh_token || !Number.isInteger(ttl) || ttl < 1 || ttl > 14400) throw new ShopeeFailure("invalid_response");
    return { access: result.access_token, refresh: result.refresh_token, expiresAt: new Date(Date.now() + ttl * 1000).toISOString() };
  }
  return {
    exchange: (shop: string, code: string) => token(EXCHANGE, shop, { code }),
    refresh: (shop: string, refreshToken: string) => token(REFRESH, shop, { refresh_token: refreshToken }),
    async shop(shop: string, access: string) {
      if (!validShop(shop)) throw new ShopeeFailure("authorization");
      const result = await call(SHOP, undefined, access, shop);
      if (typeof result.shop_name !== "string" || !result.shop_name) throw new ShopeeFailure("invalid_response");
      return result.shop_name as string;
    },
  };
}
