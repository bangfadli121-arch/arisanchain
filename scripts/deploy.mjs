// Deploy the ArisanChain contract to Stellar testnet.
// Writes scripts/deployment.json (contract ID + tx hashes, no secrets).
import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import * as StellarSdk from "@stellar/stellar-sdk";
import {
  PROJECT_ROOT,
  getServer,
  getKeypair,
  submitTx,
} from "./lib.mjs";

const WASM_PATH = path.join(
  PROJECT_ROOT,
  "arisan",
  "target",
  "wasm32v1-none",
  "release",
  "arisan.wasm",
);

const server = getServer();
const admin = getKeypair("arisan-admin");
console.log("deployer:", admin.publicKey());

const wasm = fs.readFileSync(WASM_PATH);
console.log("wasm bytes:", wasm.length);

// 1. Upload WASM
const adminAccount = await server.getAccount(admin.publicKey());
const uploadTx = new StellarSdk.TransactionBuilder(adminAccount, {
  fee: "1000000",
  networkPassphrase: StellarSdk.Networks.TESTNET,
})
  .addOperation(StellarSdk.Operation.uploadContractWasm({ wasm }))
  .setTimeout(300)
  .build();
const { hash: uploadHash } = await submitTx(server, uploadTx, admin, "upload WASM");

// The uploaded WASM hash is the sha256 of the wasm bytes.
const wasmHash = StellarSdk.hash(wasm);
console.log("wasm hash:", Buffer.from(wasmHash).toString("hex"));

// 2. Create contract instance (deterministic ID from admin + salt)
const salt = randomBytes(32);
const createAccount = await server.getAccount(admin.publicKey());
const createTx = new StellarSdk.TransactionBuilder(createAccount, {
  fee: "1000000",
  networkPassphrase: StellarSdk.Networks.TESTNET,
})
  .addOperation(
    StellarSdk.Operation.createCustomContract({
      wasmHash,
      address: StellarSdk.Address.fromString(admin.publicKey()),
      salt,
    }),
  )
  .setTimeout(300)
  .build();
const { hash: createHash } = await submitTx(server, createTx, admin, "create contract");

// Derive the contract ID the same way the network does.
const networkId = StellarSdk.hash(Buffer.from(StellarSdk.Networks.TESTNET));
const preimage = StellarSdk.xdr.HashIdPreimage.envelopeTypeContractId(
  new StellarSdk.xdr.HashIdPreimageContractId({
    networkId,
    contractIdPreimage: StellarSdk.xdr.ContractIdPreimage.contractIdPreimageFromAddress(
      new StellarSdk.xdr.ContractIdPreimageFromAddress({
        address: StellarSdk.Address.fromString(admin.publicKey()).toScAddress(),
        salt,
      }),
    ),
  }),
);
const contractId = StellarSdk.StrKey.encodeContract(
  StellarSdk.hash(preimage.toXDR()),
);
console.log("contract ID:", contractId);

// 3. Sanity check: the contract answers a read-only call.
const checkAccount = await server.getAccount(admin.publicKey());
let checkTx = new StellarSdk.TransactionBuilder(checkAccount, {
  fee: "100000",
  networkPassphrase: StellarSdk.Networks.TESTNET,
})
  .addOperation(
    StellarSdk.Operation.invokeContractFunction({
      contract: contractId,
      function: "circle_count",
      args: [],
    }),
  )
  .setTimeout(60)
  .build();
checkTx = await server.prepareTransaction(checkTx);
const sim = await server.simulateTransaction(checkTx);
console.log("circle_count simulation:", JSON.stringify(sim.result?.retval));

const out = {
  network: "testnet",
  contractId,
  wasmHash: Buffer.from(wasmHash).toString("hex"),
  uploadTxHash: uploadHash,
  createTxHash: createHash,
  deployer: admin.publicKey(),
  explorer: `https://stellar.expert/explorer/testnet/contract/${contractId}`,
  deployedAt: new Date().toISOString(),
};
fs.writeFileSync(
  path.join(PROJECT_ROOT, "scripts", "deployment.json"),
  JSON.stringify(out, null, 2),
);
console.log("wrote scripts/deployment.json");
