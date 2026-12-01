// Clasificación de algoritmos para pintarlos. No decide nada de seguridad: solo agrupa.
export type Family = "symmetric" | "classical" | "pqc" | "hybrid";

export function familyOf(type: string): Family {
  const t = type.toLowerCase();
  if (t.startsWith("hybrid")) return "hybrid";
  if (t.startsWith("ml-dsa") || t.startsWith("slh-dsa") || t.startsWith("ml-kem")) return "pqc";
  if (t.startsWith("aes") || t.startsWith("chacha") || t.startsWith("hmac")) return "symmetric";
  return "classical";
}

/** vault:v3:AAAA → { version: 3, bytes: <tamaño del payload> } */
export function parseVaultPrefix(value: string): { version: number; bytes: number } {
  const m = /^vault:v(\d+):(.*)$/s.exec(value);
  if (!m) return { version: 0, bytes: 0 };
  return { version: Number(m[1]), bytes: Buffer.from(m[2], "base64").length };
}
