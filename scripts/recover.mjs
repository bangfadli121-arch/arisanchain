// Recover a deployed contract's ID from its on-chain create tx envelope,
// verify it answers, and (re)write scripts/deployment.json.
// Usage: node recover.mjs <createTxHash> <uploadTxHash> <wasmHashHex>
import fs from "node:fs";
import path from "node:path";
import * as StellarSdk from "@stellar/stellar-sdk";
import { PROJECT_ROOT, getServer, getKeypair } from "./lib.mjs";

const [createHash, uploadHash, wasmHashHex] = process.argv.slice(2);
if (!createHash) throw new Error("usage: node recover.mjs <createTxHash> [uploadTxHash] [wasmHashHex]");

const get = (obj, name) => {
  const v = obj[name];
  return typeof v === "function" ? v.call(obj) : v;
};

const r = await fetch(`https://horizon-testnet.stellar.org/transactions/${createHash}`);
const j = await r.json();
const env = StellarSdk.xdr.TransactionEnvelope.fromXDR(j.envelope_xdr, "base64");
const tx = get(get(env, "value"), "tx");
const op = get(tx, "operations")[0];
const ihf = get(get(op, "body"), "value");
const args = get(get(ihf, "hostFunction"), "value");
const fromAddr = get(get(args, "contractIdPreimage"), "value");
const networkId = StellarSdk.hash(Buffer.from(StellarSdk.Networks.TESTNET));
const preimage = StellarSdk.xdr.HashIdPreimage.envelopeTypeContractId(
  new StellarSdk.xdr.HashIdPreimageContractId({
    networkId,
    contractIdPreimage: StellarSdk.xdr.ContractIdPreimage.contractIdPreimageFromAddress(fromAddr),
  }),
);
const contractId = StellarSdk.StrKey.encodeContract(StellarSdk.hash(preimage.toXDR()));
console.log("contract ID:", contractId);

const server = getServer();
const admin = getKeypair("arisan-admin");
const account = await server.getAccount(admin.publicKey());
let checkTx = new StellarSdk.TransactionBuilder(account, {
  fee: "100000",
  networkPassphrase: StellarSdk.Networks.TESTNET,
})
  .addOperation(StellarSdk.Operation.invokeContractFunction({ contract: contractId, function: "circle_count", args: [] }))
  .setTimeout(60)
  .build();
checkTx = await server.prepareTransaction(checkTx);
const sim = await server.simulateTransaction(checkTx);
console.log("circle_count:", StellarSdk.scValToNative(sim.result.retval), "error:", sim.error || "none");

const out = {
  network: "testnet",
  contractId,
  wasmHash: wasmHashHex || null,
  uploadTxHash: uploadHash || null,
  createTxHash: createHash,
  deployer: admin.publicKey(),
  explorer: `https://stellar.expert/explorer/testnet/contract/${contractId}`,
  deployedAt: new Date().toISOString(),
  note: "Recovered from on-chain create tx; contract ID verified via circle_count simulation.",
};
fs.writeFileSync(
  path.join(PROJECT_ROOT, "scripts", "deployment.json"),
  JSON.stringify(out, null, 2),
);
console.log("wrote scripts/deployment.json");
