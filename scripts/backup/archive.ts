import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

export const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
export type Tables = "hats" | "expenses" | "user_profiles";
export type Part = { kind: "rows"; table: Tables; count: number } | { kind: "photo"; path: string };
type Entry = Part & { bytes: number; sha256: string };
export type Manifest = {
  version: 1; origin: string; startedAt: string; checkedAt: string;
  entries: Entry[]; summary: Record<string, number>;
};

function dpapi(input: Buffer, operation: "Protect" | "Unprotect"): Buffer {
  if (process.platform !== "win32") throw new Error("Arsip ini memakai Windows DPAPI CurrentUser.");
  const program = [
    "$ErrorActionPreference = 'Stop'",
    "Add-Type -AssemblyName System.Security",
    "$bytes = [Convert]::FromBase64String([Console]::In.ReadToEnd())",
    `$out = [Security.Cryptography.ProtectedData]::${operation}($bytes, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)`,
    "[Console]::Write([Convert]::ToBase64String($out))",
  ].join("; ");
  const shell = join(process.env.SystemRoot || "C:/Windows", "System32/WindowsPowerShell/v1.0/powershell.exe");
  const result = spawnSync(shell, ["-NoProfile", "-NonInteractive", "-Command", program], {
    input: input.toString("base64"), encoding: "utf8", windowsHide: true,
  });
  if (result.status !== 0 || !result.stdout) throw new Error("Windows gagal membuka atau melindungi kunci. Gunakan profil Windows pembuat backup.");
  return Buffer.from(result.stdout, "base64");
}

async function seal(dir: string, name: string, data: Buffer, key: Buffer) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(name));
  const encrypted = Buffer.concat([cipher.update(data), cipher.final()]);
  await writeFile(join(dir, name), Buffer.concat([iv, cipher.getAuthTag(), encrypted]), { flag: "wx" });
}

async function open(dir: string, name: string, key: Buffer) {
  const data = await readFile(join(dir, name));
  const decipher = createDecipheriv("aes-256-gcm", key, data.subarray(0, 12));
  decipher.setAAD(Buffer.from(name));
  decipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]);
}

function partName(index: number) {
  return String(index).padStart(8, "0") + ".enc";
}

export async function createArchive(dir: string, origin: string) {
  const manifest: Manifest = {
    version: 1, origin, startedAt: new Date().toISOString(), checkedAt: "", entries: [], summary: {},
  };
  const key = randomBytes(32);
  await mkdir(dir);
  await writeFile(join(dir, "key.dpapi"), dpapi(key, "Protect"), { flag: "wx" });
  return {
    async append(part: Part, bytes: Buffer) {
      await seal(dir, partName(manifest.entries.length), bytes, key);
      manifest.entries.push({ ...part, bytes: bytes.length, sha256: sha256(bytes) });
    },
    async finish(summary: Record<string, number>) {
      manifest.checkedAt = new Date().toISOString();
      manifest.summary = summary;
      await seal(dir, "manifest.enc", Buffer.from(JSON.stringify(manifest)), key);
      key.fill(0);
    },
  };
}

/** Destination is optional and must be new. Storage keys stay in the manifest, never in local paths. */
export async function verifyArchive(dir: string, destination?: string) {
  const key = dpapi(await readFile(join(dir, "key.dpapi")), "Unprotect");
  try {
    const manifest = JSON.parse((await open(dir, "manifest.enc", key)).toString("utf8")) as Manifest;
    if (manifest.version !== 1 || !Array.isArray(manifest.entries)) throw new Error("Format arsip tidak dikenal.");
    if (destination) await mkdir(destination);
    for (const [index, entry] of manifest.entries.entries()) {
      const bytes = await open(dir, partName(index), key);
      if (bytes.length !== entry.bytes || sha256(bytes) !== entry.sha256) throw new Error("Isi arsip gagal diverifikasi.");
      if (entry.kind === "rows" && JSON.parse(bytes.toString()).length !== entry.count) throw new Error("Jumlah baris arsip berbeda.");
      if (destination) {
        const suffix = entry.kind === "rows" ? ".json" : ".bin";
        await writeFile(join(destination, String(index).padStart(8, "0") + suffix), bytes, { flag: "wx" });
      }
    }
    if (destination) await writeFile(join(destination, "manifest.json"), JSON.stringify(manifest, null, 2), { flag: "wx" });
    return manifest.summary;
  } finally {
    key.fill(0);
  }
}
