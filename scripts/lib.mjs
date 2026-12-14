// Shared helpers for Stellar testnet scripts (ArisanChain).
// Secrets are read at runtime from the stellar CLI identity store
// (`stellar keys secret <name>`) and never written to disk or logs.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import * as StellarSdk from "@stellar/stellar-sdk";

export const RPC_URL = "https://soroban-testnet.stellar.org";
export const HORIZON_URL = "https://horizon-testnet.stellar.org";
export const PROJECT_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
export const STELLAR_CLI = path.join(PROJECT_ROOT, "tools", "stellar");

export function getServer() {
  return new StellarSdk.rpc.Server(RPC_URL);
}

export function getKeypair(name) {
  const secret = execFileSync(STELLAR_CLI, ["keys", "secret", name], {
    encoding: "utf8",
  }).trim();
  return StellarSdk.Keypair.fromSecret(secret);
}

export async function waitForTx(server, hash, label, timeoutMs = 90000) {
  const start = Date.now();
  for (;;) {
    const res = await server.getTransaction(hash);
    if (res.status === "SUCCESS") return res;
    if (res.status === "FAILED") {
      throw new Error(
        `${label} tx ${hash} FAILED: ${JSON.stringify(res.resultXdr).slice(0, 500)}`,
      );
    }
    if (Date.now() - start > timeoutMs) {
      throw new Error(`${label} tx ${hash} timed out (still ${res.status})`);
    }
    await new Promise((r) => setTimeout(r, 3000));
  }
}

export async function submitTx(server, tx, keypair, label) {
  const prepared = await server.prepareTransaction(tx);
  prepared.sign(keypair);
  const sent = await server.sendTransaction(prepared);
  if (sent.status === "ERROR") {
    throw new Error(`${label} sendTransaction ERROR: ${JSON.stringify(sent.errorResult).slice(0, 500)}`);
  }
  console.log(`${label}: sent ${sent.hash} (status ${sent.status})`);
  const res = await waitForTx(server, sent.hash, label);
  console.log(`${label}: SUCCESS ${sent.hash}`);
  return { hash: sent.hash, result: res };
}

export function xlm(stroops) {
  return (Number(stroops) / 10_000_000).toFixed(7);
}
