// Lector mínimo de certificados X.509 (DER). Solo saca lo que enseña la demo.
// Se hace a mano porque node:crypto no reconoce todavía los OID de ML-DSA en todas las versiones.
import { familyOf, type Family } from "./algos";

type TLV = { tag: number; start: number; end: number };

function tlv(buf: Buffer, off: number): TLV {
  const tag = buf[off];
  let len = buf[off + 1];
  let p = off + 2;
  if (len & 0x80) {
    const n = len & 0x7f;
    len = 0;
    for (let i = 0; i < n; i++) len = len * 256 + buf[p + i];
    p += n;
  }
  if (p + len > buf.length) throw new Error("DER truncado");
  return { tag, start: p, end: p + len };
}

function children(buf: Buffer, parent: TLV): TLV[] {
  const out: TLV[] = [];
  let off = parent.start;
  while (off < parent.end) {
    const t = tlv(buf, off);
    out.push(t);
    off = t.end;
  }
  return out;
}

function oid(buf: Buffer, t: TLV): string {
  const b = buf.subarray(t.start, t.end);
  const parts = [Math.floor(b[0] / 40), b[0] % 40];
  let v = 0;
  for (let i = 1; i < b.length; i++) {
    v = v * 128 + (b[i] & 0x7f);
    if (!(b[i] & 0x80)) { parts.push(v); v = 0; }
  }
  return parts.join(".");
}

const OIDS: Record<string, string> = {
  "1.2.840.10045.2.1": "EC",
  "1.2.840.10045.3.1.7": "P-256",
  "1.3.132.0.34": "P-384",
  "1.3.132.0.35": "P-521",
  "1.2.840.113549.1.1.1": "RSA",
  "1.3.101.112": "Ed25519",
  "1.2.840.10045.4.3.2": "ECDSA-SHA256",
  "1.2.840.10045.4.3.3": "ECDSA-SHA384",
  "1.2.840.10045.4.3.4": "ECDSA-SHA512",
  "1.2.840.113549.1.1.11": "RSA-SHA256",
  "1.2.840.113549.1.1.12": "RSA-SHA384",
  "1.2.840.113549.1.1.13": "RSA-SHA512",
  "1.2.840.113549.1.1.10": "RSA-PSS",
  "2.16.840.1.101.3.4.3.17": "ML-DSA-44",
  "2.16.840.1.101.3.4.3.18": "ML-DSA-65",
  "2.16.840.1.101.3.4.3.19": "ML-DSA-87",
};

const famOfName = (name: string): Family => (name.startsWith("ML-DSA") ? "pqc" : familyOf(name));

function commonName(buf: Buffer, name: TLV): string {
  const parts: string[] = [];
  for (const rdn of children(buf, name)) {
    for (const atv of children(buf, rdn)) {
      const [type, value] = children(buf, atv);
      const text = buf.subarray(value.start, value.end).toString("utf8");
      if (oid(buf, type) === "2.5.4.3") return text;
      parts.push(text);
    }
  }
  return parts.join(", ");
}

function time(buf: Buffer, t: TLV): string {
  const s = buf.subarray(t.start, t.end).toString("ascii");
  // UTCTime (YYMMDDhhmmssZ) o GeneralizedTime (YYYYMMDDhhmmssZ)
  const full = t.tag === 0x17 ? (Number(s.slice(0, 2)) >= 50 ? "19" : "20") + s : s;
  return `${full.slice(0, 4)}-${full.slice(4, 6)}-${full.slice(6, 8)}T${full.slice(8, 10)}:${full.slice(10, 12)}:${full.slice(12, 14)}Z`;
}

export type ParsedCert = {
  subject: string;
  issuer: string;
  serial: string;
  notBefore: string;
  notAfter: string;
  publicKeyAlgorithm: string;
  publicKeyOid: string;
  publicKeyBytes: number;
  publicKeyFamily: Family;
  signatureAlgorithm: string;
  signatureOid: string;
  signatureBytes: number;
  signatureFamily: Family;
  derBytes: number;
  selfSigned: boolean;
};

export function pemToDer(pem: string): Buffer {
  const m = /-----BEGIN CERTIFICATE-----([\s\S]+?)-----END CERTIFICATE-----/.exec(pem);
  if (!m) throw new Error("No es un certificado PEM");
  return Buffer.from(m[1].replace(/\s+/g, ""), "base64");
}

export function derToPem(der: Buffer): string {
  return `-----BEGIN CERTIFICATE-----\n${der.toString("base64").replace(/(.{64})/g, "$1\n").trim()}\n-----END CERTIFICATE-----\n`;
}

export const parseCert = (pem: string): ParsedCert => parseDer(pemToDer(pem));

export function parseDer(buf: Buffer): ParsedCert {
  const cert = tlv(buf, 0);
  const [tbs, sigAlg, sig] = children(buf, cert);
  const f = children(buf, tbs);
  // [0] versión explícita (opcional), serie, algoritmo de firma, emisor, validez, sujeto, clave pública
  const i = f[0].tag === 0xa0 ? 1 : 0;
  const [serial, , issuer, validity, subject, spki] = f.slice(i);
  const [notBefore, notAfter] = children(buf, validity);
  const [spkiAlg, spkiKey] = children(buf, spki);
  const algParts = children(buf, spkiAlg);
  const publicKeyOid = oid(buf, algParts[0]);
  let publicKeyAlgorithm = OIDS[publicKeyOid] ?? publicKeyOid;
  if (publicKeyOid === "1.2.840.10045.2.1" && algParts[1]?.tag === 0x06) {
    const curve = oid(buf, algParts[1]);
    publicKeyAlgorithm = `EC ${OIDS[curve] ?? curve}`;
  }
  const signatureOid = oid(buf, children(buf, sigAlg)[0]);
  const signatureAlgorithm = OIDS[signatureOid] ?? signatureOid;
  const issuerCn = commonName(buf, issuer);
  const subjectCn = commonName(buf, subject);
  return {
    subject: subjectCn,
    issuer: issuerCn,
    serial: buf.subarray(serial.start, serial.end).toString("hex").replace(/(..)(?=.)/g, "$1:"),
    notBefore: time(buf, notBefore),
    notAfter: time(buf, notAfter),
    publicKeyAlgorithm,
    publicKeyOid,
    publicKeyBytes: spkiKey.end - spkiKey.start - 1,
    publicKeyFamily: famOfName(publicKeyAlgorithm),
    signatureAlgorithm,
    signatureOid,
    signatureBytes: sig.end - sig.start - 1,
    signatureFamily: famOfName(signatureAlgorithm),
    derBytes: buf.length,
    selfSigned: buf.subarray(issuer.start, issuer.end).equals(buf.subarray(subject.start, subject.end)),
  };
}
