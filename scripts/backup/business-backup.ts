import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseEnv } from "node:util";
import { createClient } from "@supabase/supabase-js";
import { createArchive, verifyArchive, type Tables } from "./archive";

const bucket = "product-images";
const columns = {
  hats: "*", expenses: "*", user_profiles: "id,auth_user_id,workspace_owner_id,username,created_at,updated_at",
};
type Row = Record<string, unknown>;
type Writer = Awaited<ReturnType<typeof createArchive>>;

function backupClient(env: NodeJS.Dict<string>) {
  const target = new URL(env.NEXT_PUBLIC_SUPABASE_URL || "");
  if (target.protocol !== "https:" || !target.hostname.endsWith(".supabase.co") || target.href !== target.origin + "/" || !env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error("Periksa URL proyek Supabase dan konfigurasi server di berkas environment.");
  }
  const paths = new Set(Object.keys(columns).map((table) => "/rest/v1/" + table));
  const readOnlyFetch: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    const readTable = paths.has(url.pathname) && ["GET", "HEAD"].includes(request.method);
    const readFile = request.method === "GET" && (url.pathname === "/storage/v1/bucket/" + bucket
      || url.pathname.startsWith("/storage/v1/object/" + bucket + "/")
      || url.pathname.startsWith("/storage/v1/object/authenticated/" + bucket + "/"));
    const listFiles = request.method === "POST" && url.pathname === "/storage/v1/object/list/" + bucket;
    if (url.origin !== target.origin || !(readTable || readFile || listFiles)) throw new Error("Operasi di luar cakupan baca backup.");
    return fetch(request, { redirect: "error", signal: AbortSignal.timeout(90_000) });
  };
  return { origin: target.origin, client: createClient(target.origin, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, global: { fetch: readOnlyFetch },
  }) };
}
type Client = ReturnType<typeof backupClient>["client"];

async function scanTable(client: Client, table: Tables, visit: (rows: Row[]) => Promise<void>) {
  const count = await client.from(table).select("id", { head: true, count: "exact" });
  if (count.error || count.count === null) throw new Error("Gagal menghitung " + table + " (HTTP " + count.status + ").");
  let lastId = "";
  let total = 0;
  const digest = createHash("sha256");
  while (true) {
    let query = client.from(table).select(columns[table]).order("id").limit(40);
    if (lastId) query = query.gt("id", lastId);
    const { data, error, status } = await query;
    if (error || !data) throw new Error("Gagal membaca " + table + " (HTTP " + status + ").");
    const rows = data as unknown as Row[];
    if (!rows.length) break;
    for (const row of rows) {
      if (typeof row.id !== "string" || row.id <= lastId) throw new Error("Urutan halaman database tidak konsisten.");
      lastId = row.id;
      digest.update(JSON.stringify(row) + "\n");
    }
    total += rows.length;
    await visit(rows);
  }
  if (total !== count.count) throw new Error("Jumlah " + table + " berubah selama penyalinan.");
  return digest.digest("hex");
}

async function listPhotos(client: Client) {
  const storage = client.storage.from(bucket);
  const files = new Map<string, string>();
  const folders = [""];
  while (folders.length) {
    const prefix = folders.pop()!;
    let offset = 0;
    while (true) {
      const { data, error } = await storage.list(prefix, { limit: 100, offset, sortBy: { column: "name", order: "asc" } });
      if (error || !data) throw new Error("Gagal membaca daftar foto.");
      if (!data.length) break;
      offset += data.length;
      for (const entry of data) {
        const path = prefix ? prefix + "/" + entry.name : entry.name;
        if (!entry.name || entry.name.includes("/") || [".", ".."].includes(entry.name)) throw new Error("Path Storage tidak valid.");
        if (!entry.id) { folders.push(path); continue; }
        if (files.has(path)) throw new Error("Daftar Storage berubah saat dipindai.");
        files.set(path, JSON.stringify([entry.id, entry.updated_at, entry.metadata?.eTag, entry.metadata?.size]));
      }
    }
  }
  return files;
}

async function copyBusinessData(client: Client, origin: string, archive: Writer) {
  const hashes = new Map<Tables, string>();
  const imagePaths = new Set<string>();
  const summary: Record<string, number> = { hats: 0, expenses: 0, user_profiles: 0, availableUnits: 0, soldRows: 0,
    photos: 0, photoBytes: 0, inlineImageRows: 0, externalImageRows: 0, missingPhotoPaths: 0 };
  for (const table of Object.keys(columns) as Tables[]) {
    hashes.set(table, await scanTable(client, table, async (rows) => {
      await archive.append({ kind: "rows", table, count: rows.length }, Buffer.from(JSON.stringify(rows)));
      summary[table] += rows.length;
      if (table !== "hats") return;
      for (const row of rows) {
        if (row.status === "AVAILABLE") summary.availableUnits += Number(row.stock_quantity ?? 1);
        if (row.status === "SOLD") summary.soldRows++;
        const image = String(row.image_url || "");
        if (!image) continue;
        if (image.startsWith("data:")) { summary.inlineImageRows++; continue; }
        const url = URL.canParse(image) ? new URL(image) : undefined;
        const prefix = "/storage/v1/object/public/" + bucket + "/";
        if (url?.origin === origin && url.pathname.startsWith(prefix)) imagePaths.add(decodeURIComponent(url.pathname.slice(prefix.length)));
        else summary.externalImageRows++;
      }
    }));
    console.log(table + " selesai dibaca (" + summary[table] + " baris).");
  }
  const { data: info, error: bucketError } = await client.storage.getBucket(bucket);
  if (!info || bucketError) throw new Error("Bucket product-images belum dapat diverifikasi.");
  const files = await listPhotos(client);
  for (const path of files.keys()) {
    const { data, error } = await client.storage.from(bucket).download(path);
    if (error || !data) throw new Error("Gagal membaca isi salah satu foto.");
    const bytes = Buffer.from(await data.arrayBuffer());
    await archive.append({ kind: "photo", path }, bytes);
    summary.photos++;
    summary.photoBytes += bytes.length;
    if (summary.photos % 50 === 0) console.log(summary.photos + "/" + files.size + " objek tersalin.");
  }
  summary.missingPhotoPaths = [...imagePaths].filter((p) => !files.has(p)).length;
  for (const [table, before] of hashes) {
    if (await scanTable(client, table, async () => {}) !== before) throw new Error("Isi " + table + " berubah. Ulangi backup pada waktu sepi.");
  }
  const after = await listPhotos(client);
  if (after.size !== files.size || [...files].some(([name, version]) => after.get(name) !== version)) {
    throw new Error("Isi Storage berubah selama penyalinan. Ulangi backup.");
  }
  await archive.finish(summary);
}

async function main() {
  const [action, arg1, arg2] = process.argv.slice(2);
  if ((action === "verify" && arg1 && !arg2) || (action === "extract" && arg1 && arg2)) {
    console.log(JSON.stringify(await verifyArchive(resolve(arg1), arg2 && resolve(arg2))));
    return;
  }
  if (action !== "create" || !arg1 || !arg2) throw new Error("Gunakan create <env-file> <folder-backup>, verify <arsip>, atau extract <arsip> <folder-baru>.");
  const env = parseEnv(await readFile(resolve(arg1), "utf8"));
  const { origin, client } = backupClient(env);
  const base = resolve(arg2);
  await mkdir(base, { recursive: true });
  const name = "ArchanaStock-" + new Date().toISOString().replaceAll(":", "-") + "-" + randomUUID().slice(0, 8);
  const partial = join(base, name + ".partial");
  const archive = await createArchive(partial, origin);
  await copyBusinessData(client, origin, archive);
  const summary = await verifyArchive(partial);
  const finished = join(base, name);
  await rename(partial, finished);
  console.log("Arsip terverifikasi: " + finished);
  console.log(JSON.stringify(summary));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Backup gagal.");
  process.exitCode = 1;
});
