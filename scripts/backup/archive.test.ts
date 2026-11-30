import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createArchive, verifyArchive } from "./archive";

test("salinan lokal dapat dibuka kembali, dan modifikasi data terenkripsi terdeteksi", { skip: process.platform !== "win32" }, async () => {
  const base = await mkdtemp(join(tmpdir(), "archana-synthetic-"));
  const path = join(base, "backup");
  const archive = await createArchive(path, "https://fixture.invalid");
  const rows = Buffer.from(JSON.stringify([{ id: "fixture", stock_quantity: 3 }]));
  const photo = Buffer.from([0, 128, 255, 19]);
  await archive.append({ kind: "rows", table: "hats", count: 1 }, rows);
  await archive.append({ kind: "photo", path: "folder/CON.jpg" }, photo);
  const summary = { hats: 1, photos: 1 };
  await archive.finish(summary);
  const restored = join(base, "restored");
  assert.deepEqual(await verifyArchive(path, restored), summary);
  assert.deepEqual(await readFile(join(restored, "00000000.json")), rows);
  assert.deepEqual(await readFile(join(restored, "00000001.bin")), photo);
  await assert.rejects(verifyArchive(path, restored)); // Refuses to overwrite a destination.
  const sealed = await readFile(join(path, "00000001.enc"));
  sealed[sealed.length - 1] ^= 1;
  await writeFile(join(path, "00000001.enc"), sealed);
  await assert.rejects(verifyArchive(path));
});
