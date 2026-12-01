# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A crypto-agility lab for Vault Enterprise 2.2: change a key's or a certificate's algorithm (AES → ChaCha20, ECDSA → ML-DSA, EC certs → ML-DSA certs) in Vault while the consuming application keeps running with no redeploy and no config change.

Three pieces, driven in this order by the notebook:

- `Crypto_Agility_Vault_ES.ipynb` (Spanish, the original) and `Crypto_Agility_Vault_EN.ipynb` (English translation) — the same notebook in two languages, and the source of truth for the whole environment. Any change to one must be mirrored in the other. It deploys Vault on minikube, configures Transit, PKI, policies and Kubernetes auth, installs Vault Secrets Operator (VSO), builds and deploys the app, then walks through the algorithm transitions. All Vault-side configuration lives **only** in notebook cells (there is no Terraform or script equivalent).
- `app/` — Next.js 16 (App Router, React 19, TypeScript) demo UI + API that encrypts, signs and serves TLS using Vault.
- `k8s/` — `app.yaml` (namespace, ServiceAccount, Deployment, Service) and `vso.yaml` (VaultConnection, VaultAuth, VaultPKISecret).

Apart from the `_EN` notebook and `README.md` (English, for repo visitors), everything user-facing — notebook prose, code comments, UI strings, error messages — is written in Spanish. Keep it that way. UI strings go in `app/src/lib/i18n.ts`, which holds both `es` (default) and `en`.

## Commands

App (run from `app/`):

```bash
npm run dev          # next dev on :3000
npm run build        # production build (output: standalone)
npx tsc --noEmit     # type check — the only static check available
```

There is no test suite and no linter configured.

Next.js here is 16.x, with breaking changes relative to older versions. Before writing Next-specific code (route handlers, `instrumentation.ts`, config, caching), read the matching guide in `app/node_modules/next/dist/docs/` instead of relying on memory. `app/AGENTS.md` says the same; `next dev` generates it and re-creates it if deleted, so commit it rather than removing it.

Local `npm run dev` outside the cluster: `lib/vault.ts` falls back to `VAULT_TOKEN` when the ServiceAccount token file is absent. Use the values in `.work/config.env` plus `NODE_EXTRA_CA_CERTS=.work/vault.ca`, with the Vault port-forward up. The HTTPS listener on :3443 only starts if `TLS_DIR` contains `tls.crt`/`tls.key`.

Rebuild and redeploy the app into minikube (what notebook section 7 does):

```bash
minikube image build -p workshop-k8s -t crypto-agility-app:demo app/
kubectl --context workshop-k8s -n crypto-agility rollout restart deploy/crypto-agility-app
```

The image is built inside minikube (`imagePullPolicy: Never`), so there is no registry. A rollout restart is required to pick up a rebuilt image, and it wipes the in-memory ledger.

Fixed names used everywhere: minikube profile and kubectl context `workshop-k8s`, Vault namespace `vault-ca`, app namespace `crypto-agility`, ServiceAccount `crypto-agility-app`. Always pass `--context workshop-k8s` to kubectl/helm, as the notebook does.

Access from the host goes through background port-forwards started by the notebook's `port_forward()` helper (PIDs and logs in `.work/pf-*.pid|log`): Vault on `https://127.0.0.1:8200`, the app on `http://localhost:3000` and `https://localhost:3443`.

Host tooling: `minikube` (podman driver), `kubectl`, `helm`, `vault`, `jq`, and OpenSSL ≥ 3.5 for anything touching ML-DSA. macOS's `/usr/bin/openssl` and system `curl` are LibreSSL and cannot negotiate or parse ML-DSA — use the notebook's `$OPENSSL` (Homebrew `openssl@3`) and `openssl s_client` rather than `curl` against :3443.

## `.work/` and secrets

`.work/` (gitignored) holds the unseal key and root token (`cluster-keys.json`, `config.env`), Vault's TLS key, the lab CA certs, and `lib.sh`. Losing it leaves the cluster permanently sealed. Do not delete or regenerate it, and do not print `cluster-keys.json`, `config.env` or `vault.key`. `vault.hclic` (the Enterprise license, also gitignored) must sit at the repo root.

`.work/lib.sh` and `.work/overrides.yaml` are **generated** by notebook cells (sections 3 and 8.3 for `lib.sh`, section 2 for the Helm values). Edit the notebook cell, not the generated file.

## Notebook conventions

- Two language versions that must stay in lockstep: 88 cells each, same order and cell types. `_ES` keeps its saved outputs; `_EN` is stored with outputs cleared. Commands, Vault/Kubernetes object names and `grep` patterns are identical in both — only prose, comments, echoed strings and the sample plaintexts differ. Both write the same `.work/lib.sh`, so table headers and labels come out in the language of whichever notebook generated it last.
- Notebooks are edited as JSON, not through a kernel: for a small wording fix, do an exact text replace on the raw file so the rest stays byte-identical (and saved outputs survive).
- Section 1 sets all environment variables via `os.environ`; every later `%%bash` cell depends on it, so it must run first in a fresh kernel.
- Cells are written to be idempotent (`kubectl apply` with `--dry-run=client -o yaml |`, `helm upgrade --install`, init guarded by `vault status`). Preserve this when editing. Exception: the Transit and PKI setup cells start with `vault secrets disable`, so re-running them destroys existing keys and CAs.
- Destructive or environment-altering cells (keychain trust, retiring the classic CA, cleanup) are deliberately **raw** cells so "Run All" skips them. The last cleanup cell uninstalls Vault and runs `rm -rf .work`.
- The VSO certificate lifetime is stated in three places that must agree: `k8s/vso.yaml` (`ttl`, `expiryOffset`), the prose of notebook section 6, and the comment at the top of `app/src/lib/tls.ts`.
- Sections 3–4 use lab-only objects (`lab-data`, `lab-sign`, role `app-pqc`). The app's own objects are created in section 5: Transit keys `app-data` / `app-sign`, PKI role `app`.

## Architecture

### Two Vault identities, one ServiceAccount

The pod authenticates with Kubernetes auth using its ServiceAccount JWT; there is no Vault token in any manifest. The same JWT logs into two Vault roles:

- `crypto-agility-app` → policy allows *using* the keys (encrypt/decrypt/rewrap/sign/verify), reading key metadata, and reading PKI role/issuers.
- `crypto-agility-operator` → policy allows only `transit/keys/<key>/algorithm` and writing `pki/roles/app`.

`lib/vault.ts` exports these as `vault` and `operator`. The separation between using a key and deciding its algorithm is the point of the demo: only `api/algorithm` and `api/pki-role` may use `operator`. If a route needs a new Vault path, the matching policy in the notebook (section 5) must be extended too, otherwise it 403s.

Sessions are cached per identity on `globalThis`, re-login happens 30 s before expiry, and a 403 triggers at most one forced re-login per minute (a 403 may also be a genuine policy denial).

### No algorithm names in the app's request path

The app only knows key names and a role name (env vars in `k8s/app.yaml`, defaults in `lib/vault.ts` `config`). The algorithm of a ciphertext/signature is derived after the fact from the `vault:v<N>:` prefix plus `transit/keys/<key>/versions/<N>` (`lib/transit.ts`, cached 30 s). Note that Vault's `type` field on a key stays at the *original* type after an algorithm change; the current one is `latest_version_type`.

Algorithm names appear only in `lib/presets.ts` (the bodies the operator buttons send verbatim to Vault) and `lib/algos.ts` (classification into `symmetric | classical | pqc | hybrid`, and `toneOf()` for the colour: one per asymmetric family, and one per algorithm within symmetric so AES → ChaCha20 is as visible as ECDSA → ML-DSA). PKI presets rewrite the whole role each time — any field omitted from the body resets to its Vault default.

### Request tracing

Every API route is wrapped in `route()` from `lib/http.ts`, which runs the handler inside an `AsyncLocalStorage` scope (`lib/trace.ts`). Each Vault call made through `vault`/`operator` is recorded and returned to the browser as `trace`, which `TracePanel` renders as the literal REST request and response. `record()` redacts tokens, JWTs and private keys and truncates long strings; anything new that could carry a secret must go through it. `/api/state` (polled every 5 s by `Dashboard`) omits the trace unless `?trace=1`.

New routes should follow the existing shape: `export const runtime = "nodejs"`, `dynamic = "force-dynamic"`, and `route(async () => ok(...) | bad(...))`. Vault errors are passed through with their status code by `fail()`.

### TLS: certificate delivered by VSO, hot-reloaded by the app

The app does not request its own certificate. `VaultPKISecret` in `k8s/vso.yaml` issues from `pki/issue/app` into the Secret `crypto-agility-app-tls`, mounted at `/tls`. Lifetime is deliberately tiny (ttl 2m, renewed 90 s before expiry) so a role change in Vault shows up within a renewal cycle plus kubelet's Secret sync delay.

`lib/tls.ts`, started once from `src/instrumentation.ts`, runs a second HTTPS server on :3443 inside the Next.js process that reverse-proxies to the HTTP server on :3000. It polls the mounted files every 3 s (not `fs.watch` — Secret volumes swap via symlink) and calls `setSecureContext` on change, keeping the previous context if key and cert are momentarily mismatched. It sends intermediates but not self-signed roots, which is what lets the cross-signed PQC CA cert bridge clients that only trust the classic root.

`api/tls-probe` performs real TLS handshakes against :3443 with three trust stores (classic root, PQC root, both) to show which consumers validate.

`lib/der.ts` is a hand-written X.509 DER parser, used because `node:crypto` does not reliably recognise ML-DSA OIDs. The image is `node:24-alpine` because serving ML-DSA TLS needs OpenSSL ≥ 3.5.

### In-process state

The ledger of encrypted/signed items (`lib/store.ts`), Vault sessions, the version cache and TLS state all live on `globalThis` in the single Node process. This is why the Deployment has `replicas: 1`, and why state disappears on pod restart.

### PKI layout (configured in notebook section 4)

One `pki` mount with three issuers: `classic` (EC P-256 root, the default issuer), `pqc` (ML-DSA-65 root), and `pqc-xsigned` (the PQC CA key cross-signed by the classic root). The role `app` moves through three states matching `PKI_PRESETS`: classic → PQC chain with EC leaf key → full ML-DSA.

### Styling

`app/src/app/tokens.css` is marked as generated from `brand/tokens.json` by `brand/build.mjs`, but that generator is not in this repo. Component styles are in `globals.css`; theme (`data-theme`) and language are persisted in `localStorage`.

### Architecture diagrams: layout shared with the blog post

The diagrams in `app/src/components/` (`TransitArchitecture.tsx`, `CertArchitecture.tsx`, on the `Architecture.tsx` canvas) were ported to the personal site for the blog post and then rearranged there. The site versions are the reference. The app's Transit and Certificates diagrams have been brought in line with them (same coordinates, but the app keeps its live data: real key versions, the role's current issuer and key type, the served algorithm). Reference files, in the site repo, a sibling checkout of this one (`../Personal_Site/site/src/components/diagrams/`): `Architecture.astro`, `TransitArchitecture.astro`, `TransitBeforeArchitecture.astro`, `CertArchitecture.astro`.

All three read left to right on the 960-wide canvas: the consumer on the left, Vault on the right, straight horizontal arrows between them with their labels in the gap, and the Operator box **below** Vault with the orange arrow pointing up.

- **Transit (sign / encrypt).** No Kubernetes zone: the app is a standalone `surface` node at `x=64 y=114 w=232 h=232` with a row of language icons (Next.js, Go, Rust, Python). Vault zone at `x=520 y=24 w=400 h=346`, Transit box at `x=532 y=78 w=376 h=280`. The two key versions are **stacked**, v1 on top (`x=544 y=114 w=352 h=96`) and v2 below (`y=250`). Arrows: 1 app → v1 at `y=146` (label above), 4 v1 → app at `y=186` dashed (label below), 3 app → v2 at `y=298` (label above), 2 Operator (`x=626 y=446 w=188 h=64`) → v2 going up at `x=720`. Height 534.
- **Transit before 2.2** (site only, there is no app equivalent yet). Same canvas with two keys, `app-sign` and `app-sign-pqc`, instead of two versions. A Developer box sits below the app, mirroring the Operator, with an arrow up into the app, and the app node shows the code change as a two-line diff on translucent orange that appears with that arrow. Five steps: 1 sign with the old key, 2 operator creates the second key, 3 developer changes the code and redeploys, 4 app calls the new endpoint, 5 old signatures verify on the old endpoint.
- **Certificates.** Kubernetes zone on the left (`x=24 y=24 w=300 h=490`) with Vault Secrets Operator, Secret and the app in a column, and the TLS client below it, outside the zone. Vault zone on the right (`x=520 y=24 w=416 h=346`) with the PKI box (`x=532 y=78 w=392 h=280`) holding the role (`x=544 y=114 w=156 h=232`) and the two CAs stacked to its right, classical on top and post-quantum below (`x=748 w=164 h=96`, `y=114` and `y=250`). VSO → role at `y=146`, the reply dashed at `y=186`. Arrow 3 is now a straight arrow from the role to the post-quantum CA, not a curve. Operator below Vault at `x=532 y=446`, arrow up into the role. Height 666.

The app canvas already supports a list as a node `icon` (rendered as a row) and has the Go, Rust and Python icons in `app/src/lib/icons.ts`. It still lacks one site feature, needed only if the "before 2.2" diagram is ported: a node carrying `mark: { lines, step }` (highlighted mono lines that appear with a step, styled by `.dg-mark`).

Wording used in the post, to keep the UI strings in `app/src/lib/i18n.ts` consistent with it: the app is "aplicación demo" / "demo app"; the CAs are "CA root clásica" and "CA root poscuántica" (both are roots; the cross-signed certificate is the "certificado de CA intermedia" and issues nothing); "raíz" and "puente" are no longer used on their own.

## Open tests

- **Does Chrome trust the ML-DSA root once imported?** Tested so far (notebook section 7): Chrome 159 completes the TLS 1.3 handshake with the ML-DSA-65 certificate. Not tested: whether it accepts the ML-DSA root as a trust anchor after importing it. To test, with the role `app` in its full ML-DSA state: import `.work/pqc-root.pem` (and only that root, not the classic one, so the cross-signed path cannot mask the result) into the login keychain with the raw cell in section 7, open `https://localhost:3443`, and record whether the padlock is clean or the page still warns, plus the Chrome version. Repeat with only `.work/classic-root.pem` trusted to see whether Chrome builds the path through the cross-signed certificate. The cell changes the user's keychain and asks for a password, so a human runs it; undo with the `security delete-certificate` commands in that cell. Record the result in the notebook prose (both languages) and in the blog post, which currently says it was not tested.
