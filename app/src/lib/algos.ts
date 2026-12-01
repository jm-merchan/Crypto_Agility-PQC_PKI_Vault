// Clasificación de algoritmos para pintarlos. No decide nada de seguridad: solo agrupa.
export type Family = "symmetric" | "classical" | "pqc" | "hybrid";

export function familyOf(type: string): Family {
  const t = type.toLowerCase();
  if (t.startsWith("hybrid")) return "hybrid";
  if (t.startsWith("ml-dsa") || t.startsWith("slh-dsa") || t.startsWith("ml-kem")) return "pqc";
  if (t.startsWith("aes") || t.startsWith("chacha") || t.startsWith("hmac")) return "symmetric";
  return "classical";
}

// Color con el que se pinta un algoritmo. Las familias asimétricas llevan un color cada una; dentro de la
// simétrica cada algoritmo lleva el suyo, para que un cambio de AES a ChaCha20 se vea igual que uno de ECDSA a ML-DSA.
export type Tone = "yellow" | "pink" | "teal" | "blue" | "green" | "purple";

export function toneOf(family: Family, algorithm?: string | null): Tone {
  if (family === "classical") return "blue";
  if (family === "pqc") return "green";
  if (family === "hybrid") return "purple";
  const a = (algorithm ?? "").toLowerCase();
  if (a.startsWith("chacha")) return "teal";
  if (a.startsWith("aes128")) return "pink";
  return "yellow";
}

/** vault:v3:AAAA → { version: 3, bytes: <tamaño del payload> } */
export function parseVaultPrefix(value: string): { version: number; bytes: number } {
  const m = /^vault:v(\d+):(.*)$/s.exec(value);
  if (!m) return { version: 0, bytes: 0 };
  return { version: Number(m[1]), bytes: Buffer.from(m[2], "base64").length };
}
