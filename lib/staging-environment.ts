/** Called after Next loads its env files and before any Supabase client is created. */
export function assertStagingEnvironment(env: NodeJS.Dict<string>) {
  const target = env.NEXT_PUBLIC_SUPABASE_URL;
  const hasKeys = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || env.NEXT_PUBLIC_SUPABASE_ANON_KEY || env.SUPABASE_SERVICE_ROLE_KEY;
  if (!target && !hasKeys) return; // Existing offline demo.

  const url = target && URL.canParse(target) ? new URL(target) : null;
  const loopback = url && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url && !url.username && !url.password && !url.search && !url.hash && url.pathname === "/"
    && ((loopback && ["http:", "https:"].includes(url.protocol))
      || (url.protocol === "https:" && env.ARCHANA_STAGING_SUPABASE_ORIGIN === url.origin))) return;

  throw new Error("Koneksi development diblokir. Gunakan Supabase lokal atau isi ARCHANA_STAGING_SUPABASE_ORIGIN dengan origin proyek staging terpisah.");
}
