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

Algorithm names appear only in `lib/presets.ts` (the bodies the operator buttons send verbatim to Vault) and `lib/algos.ts` (classification into `symmetric | classical | pqc | hybrid` for colouring). PKI presets rewrite the whole role each time — any field omitted from the body resets to its Vault default.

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
