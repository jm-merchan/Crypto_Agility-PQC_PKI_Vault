// Cambios de algoritmo que ofrece la interfaz. Los cuerpos son los que se envían tal cual a Vault.
import type { Family } from "./algos";

export type Preset = { id: string; label: string; family: Family; body: Record<string, unknown> };

export const ENC_PRESETS: Preset[] = [
  { id: "aes256-gcm96", label: "aes256-gcm96", family: "symmetric", body: { type: "aes256-gcm96" } },
  { id: "aes128-gcm96", label: "aes128-gcm96", family: "symmetric", body: { type: "aes128-gcm96" } },
  { id: "chacha20-poly1305", label: "chacha20-poly1305", family: "symmetric", body: { type: "chacha20-poly1305" } },
];

export const SIGN_PRESETS: Preset[] = [
  { id: "ecdsa-p256", label: "ecdsa-p256", family: "classical", body: { type: "ecdsa-p256" } },
  { id: "ed25519", label: "ed25519", family: "classical", body: { type: "ed25519" } },
  { id: "hybrid", label: "hybrid (ml-dsa-65 + ecdsa-p256)", family: "hybrid", body: { type: "hybrid", parameter_set: "65", hybrid_key_type_pqc: "ml-dsa", hybrid_key_type_ec: "ecdsa-p256" } },
  { id: "ml-dsa-65", label: "ml-dsa-65", family: "pqc", body: { type: "ml-dsa", parameter_set: "65" } },
  { id: "ml-dsa-87", label: "ml-dsa-87", family: "pqc", body: { type: "ml-dsa", parameter_set: "87" } },
  { id: "slh-dsa", label: "slh-dsa-sha2-128s", family: "pqc", body: { type: "slh-dsa", parameter_set: "slh-dsa-sha2-128s" } },
];

const PKI_COMMON = { allowed_domains: "demo.internal", allow_subdomains: true, ttl: "3m", max_ttl: "24h" };
/** El rol se reescribe entero cada vez: lo que no va en el cuerpo vuelve a su valor por defecto. */
export const PKI_PRESETS: Preset[] = [
  { id: "classic", label: "classic", family: "classical", body: { ...PKI_COMMON, issuer_ref: "classic", key_type: "ec", key_bits: 256 } },
  { id: "pqc-chain", label: "pqc-chain", family: "hybrid", body: { ...PKI_COMMON, issuer_ref: "pqc", key_type: "ec", key_bits: 256 } },
  { id: "pqc", label: "pqc", family: "pqc", body: { ...PKI_COMMON, issuer_ref: "pqc", key_type: "ml-dsa", parameter_set: "ml-dsa-65" } },
];

/** ml-dsa + 65 → ml-dsa-65; slh-dsa + slh-dsa-sha2-128s → slh-dsa-sha2-128s; aes256-gcm96 → aes256-gcm96 */
export function algoLabel(type: string, param?: string | null): string {
  if (!param) return type;
  return param.startsWith(type) ? param : `${type}-${param}`;
}
