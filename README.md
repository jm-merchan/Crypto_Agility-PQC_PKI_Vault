# Crypto agility with Vault

A hands-on lab that changes cryptographic algorithms in HashiCorp Vault Enterprise 2.2 while the application using them keeps running, with no redeploy and no configuration change.

The lab moves a running application through three transitions:

| What | From | To | Vault feature |
|---|---|---|---|
| Encryption | AES-256-GCM | ChaCha20-Poly1305 | Transit `keys/<name>/algorithm` |
| Signing | ECDSA P-256 | ML-DSA-65 (optionally via hybrid) | Transit `keys/<name>/algorithm` |
| TLS certificate | EC, classical CA | ML-DSA, post-quantum CA | PKI `key_type=ml-dsa` |

The application only knows key names and a role name. Which algorithm sits behind them is decided in Vault.

## What is in the repo

- `Crypto_Agility_Vault_EN.ipynb` — the lab, in English. A Jupyter notebook that deploys everything and walks through the transitions.
- `Crypto_Agility_Vault_ES.ipynb` — the same notebook in Spanish (the original, with saved outputs).
- `app/` — a Next.js demo application that encrypts, signs and serves TLS through Vault. For every action it shows the REST request sent to Vault and the response.
- `k8s/` — Kubernetes manifests for the application and for Vault Secrets Operator.

Code comments and the manifests are in Spanish. The application UI is available in Spanish and English.

## Requirements

- `minikube`, `kubectl`, `helm`, the `vault` CLI and `jq`
- A container runtime (the notebook uses Podman as the minikube driver)
- A Vault Enterprise license file, saved as `vault.hclic` at the root of the repo. It is not included; both the Transit algorithm change and ML-DSA in PKI are Enterprise features.
- OpenSSL 3.5 or later to inspect ML-DSA certificates (`brew install openssl@3`). The OpenSSL shipped with macOS is LibreSSL and does not understand them.
- Jupyter with a Python 3 kernel, or VS Code with the Jupyter extension

The notebook was written on macOS. The optional cell that trusts the lab CAs uses the macOS keychain.

## Running the lab

1. Put your license in `vault.hclic` at the repo root.
2. Open `Crypto_Agility_Vault_EN.ipynb` from the repo root and run the cells from top to bottom. Section 1 sets the environment variables every later cell depends on, so it must run first.
3. When section 7 finishes, open the application:
   - https://localhost:3443 — served with the Vault PKI certificate, so the browser is itself a consumer of the certificate transition
   - http://localhost:3000 — the same interface without TLS, for browsers that cannot negotiate an ML-DSA certificate
4. Do the transitions in section 8, either with the "Change algorithm" buttons on the page or with the notebook cells. Both do the same thing.

The notebook covers, in order:

| Section | Content |
|---|---|
| 1–2 | Environment, and Vault Enterprise on minikube with TLS |
| 3 | Transit: algorithm change, rewrap, mixed-version batches, retiring old versions |
| 4 | PKI: a classical and an ML-DSA CA in one mount, and cross-signing as a bridge |
| 5 | Policies and Kubernetes auth for the application |
| 6 | Vault Secrets Operator delivering the application's TLS certificate |
| 7 | Building and deploying the application |
| 8 | The live transition |
| 9 | What to know before doing this for real |
| 10 | Cleanup |

Cells that are destructive or change your machine (trusting the lab CAs, retiring the classical CA, cleanup) are raw cells, so "Run All" skips them. Change them to code cells to use them.

## How the application works

- **No Vault secret in the deployment.** The pod logs in with its Kubernetes ServiceAccount token.
- **Two identities.** One Vault role lets the application use the keys. A second, separate role can only change a key's algorithm or the PKI role, and is used only by the "Change algorithm" buttons. Using a key and deciding its algorithm are different permissions. Giving the second role to the application is a demo shortcut; in a real environment it belongs to the security team or a pipeline.
- **TLS from Vault PKI.** Vault Secrets Operator requests a short-lived certificate and keeps it renewed in a Kubernetes Secret. The application serves HTTPS on port 3443 with it and reloads it without restarting, so a change to the PKI role shows up at the next renewal.

## The `.work/` directory

The notebook stores the unseal key, the root token, Vault's TLS key and the lab CA certificates in `.work/`, which is excluded from git. If you delete it while the cluster exists, Vault can no longer be unsealed.

## Limits

This is a lab: a single Vault node, one unseal key, and the root token on disk. None of that is suitable for production.

Things the notebook demonstrates that are worth knowing in advance:

- Changing a key's algorithm does not migrate existing data. Old ciphertexts stay on the old algorithm until you rewrap them.
- An ML-DSA-65 signature is about 3,300 bytes, against about 70 for ECDSA P-256.
- Transit has no ML-KEM key type. In Transit, post-quantum means signatures.
- With certificates, the client decides. A TLS client without ML-DSA support cannot complete the handshake.
- In Vault 2.2 an ML-DSA CA cannot be used for OCSP or ACME.

## Cleanup

Section 10 of the notebook has two raw cells. The first removes the application and the Vault configuration created by the lab. The second also removes Vault, its data and `.work/`.

## References

- [Vault Transit secrets engine](https://developer.hashicorp.com/vault/docs/secrets/transit)
- [Transit API](https://developer.hashicorp.com/vault/api-docs/secret/transit)
- [PKI API](https://developer.hashicorp.com/vault/api-docs/secret/pki)
- [Vault Secrets Operator](https://developer.hashicorp.com/vault/docs/deploy/kubernetes/vso)
- [Vault on minikube with TLS](https://developer.hashicorp.com/vault/tutorials/kubernetes/kubernetes-minikube-tls)
- [Cloudflare: Post-quantum cryptography is still safe](https://blog.cloudflare.com/pq-is-still-safe/)
