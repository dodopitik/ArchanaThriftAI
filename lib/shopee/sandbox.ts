import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const SANDBOX_API = "https://openplatform.sandbox.test-stable.shopee.sg";
const AUTHORIZE = "https://open.sandbox.test-stable.shopee.com/auth";
const EXCHANGE = "/api/v2/auth/token/get";
const REFRESH = "/api/v2/auth/access_token/get";
const SHOP = "/api/v2/shop/get_shop_info";
const ITEM_LIST = "/api/v2/product/get_item_list";
const ITEM_BASE = "/api/v2/product/get_item_base_info";
const ORDER_LIST = "/api/v2/order/get_order_list";
const ORDER_DETAIL = "/api/v2/order/get_order_detail";
const ITEMS_PAGE_MAX = 100;
const ORDERS_PAGE_MAX = 100;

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
    async items(shop: string, access: string) {
      if (!validShop(shop)) throw new ShopeeFailure("authorization");
      const ids: number[] = [];
      for (let offset = 0, guard = 0; guard < ITEMS_PAGE_MAX; guard++) {
        const list = await call(`${ITEM_LIST}?${new URLSearchParams({ offset: String(offset), page_size: "50", item_status: "NORMAL" })}`, undefined, access, shop);
        const response = list.response;
        if (!response || typeof response !== "object" || !Array.isArray(response.item)) throw new ShopeeFailure("invalid_response");
        const page = response.item as Array<Record<string, unknown>>;
        for (const entry of page) {
          const id = Number(entry.item_id);
          if (!Number.isSafeInteger(id) || id < 1) throw new ShopeeFailure("invalid_response");
          ids.push(id);
        }
        if (response.has_next_page !== true || !page.length || ids.length >= 2000) break;
        offset += page.length;
      }
      const details: Array<{ item_id: string; item_name: string | null; item_sku: string | null; item_status: string; price: number | null; currency: string | null; stock: number | null }> = [];
      for (let index = 0; index < ids.length; index += 50) {
        const chunk = ids.slice(index, index + 50);
        const base = await call(`${ITEM_BASE}?${new URLSearchParams({ item_id_list: chunk.join(",") })}`, undefined, access, shop);
        const response = base.response;
        if (!response || typeof response !== "object" || !Array.isArray(response.item_list)) throw new ShopeeFailure("invalid_response");
        type Item = {
          item_id: unknown; item_name: unknown; item_sku: unknown; item_status: unknown;
          price_info: unknown; stock_info: unknown; stock_info_v2: unknown;
        };
        for (const item of response.item_list as Item[]) {
          const id = Number(item.item_id);
          if (!Number.isSafeInteger(id) || id < 1) throw new ShopeeFailure("invalid_response");
          const priceInfo = Array.isArray(item.price_info) ? item.price_info[0] : (item.price_info as Record<string, unknown> | undefined);
          const stockInfo = item.stock_info as Record<string, unknown> | undefined;
          const stockV2 = item.stock_info_v2 as Record<string, unknown> | undefined;
          const v2Summary = stockV2 && Array.isArray(stockV2.summary) ? stockV2.summary[0] : undefined;
          const price = Number(priceInfo?.current_price);
          const v2Stock = v2Summary ? (v2Summary as Record<string, unknown>).total_available_stock : undefined;
          const stock = Number(v2Stock ?? stockInfo?.current_stock);
          const currency = priceInfo && typeof priceInfo.currency === "string" ? priceInfo.currency : null;
          details.push({
            item_id: String(id),
            item_name: typeof item.item_name === "string" ? item.item_name : null,
            item_sku: typeof item.item_sku === "string" ? item.item_sku : null,
            item_status: typeof item.item_status === "string" ? item.item_status : "NORMAL",
            price: Number.isFinite(price) ? price : null,
            currency,
            stock: Number.isFinite(stock) ? stock : null,
          });
        }
      }
      return details;
    },
    async orders(shop: string, access: string, timeFrom: number, timeTo: number) {
      if (!validShop(shop)) throw new ShopeeFailure("authorization");
      const all: Array<{ order_sn: string; order_status: string | null }> = [];
      for (let cursor = "", guard = 0; guard < ORDERS_PAGE_MAX; guard++) {
        const params = new URLSearchParams({ time_range_type: "create_time", time_from: String(timeFrom), time_to: String(timeTo),
          page_size: "50", ...(cursor ? { cursor } : {}) });
        const list = await call(`${ORDER_LIST}?${params}`, undefined, access, shop);
        const response = list.response;
        if (!response || typeof response !== "object" || !Array.isArray(response.order_list)) throw new ShopeeFailure("invalid_response");
        for (const entry of response.order_list as Array<Record<string, unknown>>) {
          const sn = entry.order_sn;
          if (typeof sn !== "string" || !sn) throw new ShopeeFailure("invalid_response");
          all.push({ order_sn: sn, order_status: typeof entry.order_status === "string" ? entry.order_status : null });
        }
        if (response.more !== true || !response.order_list.length) break;
        cursor = typeof response.next_cursor === "string" ? response.next_cursor : "";
        if (!cursor) break;
      }
      return all;
    },
    async orderDetail(shop: string, access: string, orderSn: string) {
      if (!validShop(shop)) throw new ShopeeFailure("authorization");
      const params = new URLSearchParams({ order_sn_list: orderSn, response_optional_fields: "item_list,total_amount,currency,buyer_username,pay_time,order_status" });
      const result = await call(`${ORDER_DETAIL}?${params}`, undefined, access, shop);
      const response = result.response;
      if (!response || typeof response !== "object" || !Array.isArray(response.order_list) || response.order_list.length !== 1) {
        throw new ShopeeFailure("invalid_response");
      }
      const order = response.order_list[0] as Record<string, unknown>;
      if (typeof order.order_sn !== "string" || !order.order_sn) throw new ShopeeFailure("invalid_response");
      const items = Array.isArray(order.item_list) ? order.item_list as Array<Record<string, unknown>> : [];
      return {
        order_sn: order.order_sn,
        order_status: typeof order.order_status === "string" ? order.order_status : null,
        total_amount: Number.isFinite(Number(order.total_amount)) ? Number(order.total_amount) : null,
        currency: typeof order.currency === "string" ? order.currency : null,
        buyer_username: typeof order.buyer_username === "string" ? order.buyer_username : null,
        pay_time: Number.isFinite(Number(order.pay_time)) ? new Date(Number(order.pay_time) * 1000).toISOString() : null,
        items: items.map((item) => ({
          item_id: typeof item.item_id !== "undefined" && Number.isSafeInteger(Number(item.item_id)) ? String(item.item_id) : null,
          model_id: typeof item.model_id !== "undefined" && Number.isSafeInteger(Number(item.model_id)) ? String(item.model_id) : null,
          item_name: typeof item.item_name === "string" ? item.item_name : null,
          model_sku: typeof item.model_sku === "string" ? item.model_sku : null,
          quantity: Number.isInteger(Number(item.quantity)) && Number(item.quantity) > 0 ? Number(item.quantity) : 1,
          price: Number.isFinite(Number(item.model_discounted_price ?? item.model_original_price)) ? Number(item.model_discounted_price ?? item.model_original_price) : null,
        })),
      };
    },
  };
}
