// Registro en memoria de lo que ha cifrado y firmado esta réplica.
// Es una demo: se pierde al reiniciar el pod y no se comparte entre réplicas.
import type { Family } from "./algos";

export type EncEntry = {
  id: string; createdAt: string; ciphertext: string; version: number; algorithm: string; family: Family;
  rewraps: { at: string; fromVersion: number; fromAlgorithm: string; toVersion: number; toAlgorithm: string }[];
};
export type SignEntry = {
  id: string; createdAt: string; message: string; signature: string; version: number; algorithm: string; family: Family; bytes: number;
};

type Store = { enc: EncEntry[]; sign: SignEntry[]; seq: number };
const g = globalThis as unknown as { __ledger?: Store };
export const store: Store = (g.__ledger ??= { enc: [], sign: [], seq: 0 });

export const nextId = () => `${Date.now().toString(36)}-${(++store.seq).toString(36)}`;

export function push<T>(list: T[], item: T, cap: number) {
  list.unshift(item);
  if (list.length > cap) list.length = cap;
}
