import { config, vault } from "./vault";
import { familyOf, type Family } from "./algos";
import { algoLabel } from "./presets";

export type KeyVersion = { version: number; type: string; param: string | null; label: string; family: Family; createdAt: string | null; detail: string | null };
export type KeyState = {
  name: string; originalType: string; latestVersion: number; latestType: string; latestLabel: string;
  minDecryptionVersion: number; usages: string[]; versions: KeyVersion[];
};
type Info = { type: string; param: string | null; label: string; at: number };

// El algoritmo de una versión no cambia, así que se cachea. Caduca a los 30 s por si
// alguien borra y vuelve a crear el mount desde el notebook mientras la aplicación corre.
const g = globalThis as unknown as { __versionInfo?: Map<string, Info> };
const cache = (g.__versionInfo ??= new Map<string, Info>());
const TTL_MS = 30_000;

export function forgetVersions(key: string) {
  for (const k of cache.keys()) if (k.startsWith(`${key}:`)) cache.delete(k);
}

export async function versionInfo(key: string, version: number): Promise<Info> {
  const k = `${key}:${version}`;
  const hit = cache.get(k);
  if (hit && Date.now() - hit.at < TTL_MS) return hit;
  const res = await vault.read(`${config.transitMount}/keys/${key}/versions/${version}`);
  const type = String(res.data.type);
  const param = res.data.parameter_set ? String(res.data.parameter_set) : null;
  const info = { type, param, label: algoLabel(type, param), at: Date.now() };
  cache.set(k, info);
  return info;
}

export async function keyState(key: string): Promise<KeyState> {
  const { data } = await vault.read(`${config.transitMount}/keys/${key}`);
  const numbers = Object.keys(data.keys ?? {}).map(Number).sort((a, b) => a - b);
  const versions = await Promise.all(numbers.map(async (version): Promise<KeyVersion> => {
    const info = await versionInfo(key, version);
    const raw = data.keys[String(version)];
    // Simétricas: epoch en segundos. Asimétricas: objeto con creation_time y nombre de curva.
    const createdAt = typeof raw === "number" ? new Date(raw * 1000).toISOString() : raw?.creation_time ?? null;
    const name = typeof raw === "object" && raw?.name ? String(raw.name).replace(/-$/, "") : null;
    const detail = name && name.toLowerCase() !== info.type ? name : null;
    return { version, type: info.type, param: info.param, label: info.label, family: familyOf(info.type), createdAt, detail };
  }));
  const last = versions.at(-1);
  return {
    name: key,
    originalType: data.type,
    latestVersion: data.latest_version,
    latestType: data.latest_version_type ?? last?.type ?? data.type,
    latestLabel: last?.label ?? data.type,
    minDecryptionVersion: data.min_decryption_version,
    usages: data.key_usages ?? [],
    versions,
  };
}
