// End-to-end demo of ArisanChain on Stellar testnet.
// Creates a circle, joins 3 members, waits for round 0 to end, pays out,
// and verifies balances. Writes scripts/demo.json (tx hashes + results).
// Idempotent-ish: if a circle already exists it resumes with the latest one.
import fs from "node:fs";
import path from "node:path";
import * as StellarSdk from "@stellar/stellar-sdk";
import {
  PROJECT_ROOT,
  HORIZON_URL,
  getServer,
  getKeypair,
  submitTx,
} from "./lib.mjs";

const SAC = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const CONTRIBUTION = 100_000_000n; // 10 XLM
const ROUND_SECS = 300n;
const CIRCLE_NAME = "Arisan RT 05 Demo";

const deployment = JSON.parse(
  fs.readFileSync(path.join(PROJECT_ROOT, "scripts", "deployment.json"), "utf8"),
);
const CONTRACT_ID = deployment.contractId;
const server = getServer();
const admin = getKeypair("arisan-admin");
const alice = getKeypair("arisan-alice");
const bob = getKeypair("arisan-bob");
const carol = getKeypair("arisan-carol");
const addr = (kp) => new StellarSdk.Address(kp.publicKey()).toScVal();
const u32 = (n) => StellarSdk.nativeToScVal(n, { type: "u32" });

async function simulate(fn, args) {
  const account = await server.getAccount(admin.publicKey());
  let tx = new StellarSdk.TransactionBuilder(account, {
    fee: "100000",
    networkPassphrase: StellarSdk.Networks.TESTNET,
  })
    .addOperation(
      StellarSdk.Operation.invokeContractFunction({
        contract: CONTRACT_ID,
        function: fn,
        args,
      }),
    )
    .setTimeout(60)
    .build();
  tx = await server.prepareTransaction(tx);
  const sim = await server.simulateTransaction(tx);
  if (sim.error) throw new Error(`simulate ${fn} failed: ${sim.error}`);
  return StellarSdk.scValToNative(sim.result.retval);
}

async function invoke(signer, fn, args, label) {
  const account = await server.getAccount(signer.publicKey());
  const tx = new StellarSdk.TransactionBuilder(account, {
    fee: "1000000",
    networkPassphrase: StellarSdk.Networks.TESTNET,
  })
    .addOperation(
      StellarSdk.Operation.invokeContractFunction({
        contract: CONTRACT_ID,
        function: fn,
        args,
      }),
    )
    .setTimeout(300)
    .build();
  const { hash } = await submitTx(server, tx, signer, label);
  return hash;
}

async function balance(pubkey) {
  const r = await fetch(`${HORIZON_URL}/accounts/${pubkey}`);
  const j = await r.json();
  const native = (j.balances || []).find((b) => b.asset_type === "native");
  return native ? native.balance : null;
}

const bigIntJson = (k, v) => (typeof v === "bigint" ? v.toString() : v);
const results = { contractId: CONTRACT_ID, steps: {} };

// 1. Create circle (skip if one already exists from an earlier run)
let circleId = Number(await simulate("circle_count", [])) - 1;
if (circleId < 0) {
  const createHash = await invoke(
    admin,
    "create_circle",
    [
      addr(admin),
      StellarSdk.nativeToScVal(CIRCLE_NAME, { type: "string" }),
      new StellarSdk.Address(SAC).toScVal(),
      StellarSdk.nativeToScVal(CONTRIBUTION, { type: "i128" }),
      StellarSdk.nativeToScVal(3, { type: "u32" }),
      StellarSdk.nativeToScVal(ROUND_SECS, { type: "u64" }),
    ],
    "create_circle",
  );
  circleId = Number(await simulate("circle_count", [])) - 1;
  results.steps.create_circle = { tx: createHash, circleId };
} else {
  results.steps.create_circle = { note: "circle already existed", circleId };
}
console.log("circle id:", circleId);

// 2. Join x3 (each pays 10 XLM into the contract)
for (const [name, kp] of [["alice", alice], ["bob", bob], ["carol", carol]]) {
  const h = await invoke(kp, "join", [u32(circleId), addr(kp)], `join ${name}`);
  results.steps[`join_${name}`] = { tx: h };
}
const members = await simulate("get_members", [u32(circleId)]);
console.log("members:", JSON.stringify(members));
const contributors0 = await simulate("get_contributors", [u32(circleId), u32(0)]);
console.log("round 0 contributors:", contributors0.length);
results.steps.members = members;
results.steps.round0_contributors = contributors0.length;

// 3. Wait for round 0 to end
const deadline = Number(await simulate("get_next_deadline", [u32(circleId)]));
const nowSec = Math.floor(Date.now() / 1000);
const waitSec = Math.max(0, deadline - nowSec + 6);
console.log(`round 0 deadline ${deadline} (now ${nowSec}) — waiting ${waitSec}s...`);
results.steps.round0_deadline = deadline;
await new Promise((r) => setTimeout(r, waitSec * 1000));

// 4. Payout (anyone can call; admin does it)
const balBefore = { alice: await balance(alice.publicKey()) };
const payoutHash = await invoke(admin, "payout", [u32(circleId)], "payout round 0");
results.steps.payout = { tx: payoutHash };
const payoutRecord = await simulate("get_payout", [u32(circleId), u32(0)]);
const payoutsDone = await simulate("get_payouts_done", [u32(circleId)]);
console.log("payout record:", JSON.stringify(payoutRecord, bigIntJson));
console.log("payouts done:", payoutsDone);
results.steps.payout_record = payoutRecord;
results.steps.payouts_done = payoutsDone;

// 5. Verify balances: Alice paid 10, received 30 -> ~10020 minus fees
await new Promise((r) => setTimeout(r, 5000));
const balAfter = { alice: await balance(alice.publicKey()) };
console.log("alice balance before:", balBefore.alice, "after:", balAfter.alice);
results.steps.balances = { before: balBefore, after: balAfter };

fs.writeFileSync(
  path.join(PROJECT_ROOT, "scripts", "demo.json"),
  JSON.stringify(results, bigIntJson, 2),
);
console.log("wrote scripts/demo.json");
