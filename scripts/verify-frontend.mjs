import * as StellarSdk from "@stellar/stellar-sdk";
import { getServer, getKeypair } from "./lib.mjs";
// Same calls the web page makes on load (circle 0, fixed contract).
const CONTRACT_ID = "CAHFUUJJO7FK2SVLOJLCCMP34UU2LWRP7Y56VB2PCGPNVIUKUT3LGUYV";
const server = getServer();
const admin = getKeypair("arisan-admin");
const u32 = (n) => StellarSdk.nativeToScVal(n, { type: "u32" });
async function simulate(fn, args) {
  const account = await server.getAccount(admin.publicKey());
  let tx = new StellarSdk.TransactionBuilder(account, { fee: "100000", networkPassphrase: StellarSdk.Networks.TESTNET })
    .addOperation(StellarSdk.Operation.invokeContractFunction({ contract: CONTRACT_ID, function: fn, args }))
    .setTimeout(60).build();
  tx = await server.prepareTransaction(tx);
  const sim = await server.simulateTransaction(tx);
  if (sim.error) throw new Error(fn + ": " + sim.error);
  return StellarSdk.scValToNative(sim.result.retval);
}
const circle = await simulate("get_circle", [u32(0)]);
const members = await simulate("get_members", [u32(0)]);
const round = await simulate("get_current_round", [u32(0)]);
const done = await simulate("get_payouts_done", [u32(0)]);
const payout0 = await simulate("get_payout", [u32(0), u32(0)]);
console.log("circle:", JSON.stringify(circle, (k,v)=>typeof v==="bigint"?v.toString():v));
console.log("members:", members.length, "| round:", round, "| payouts done:", done);
console.log("payout0:", JSON.stringify(payout0, (k,v)=>typeof v==="bigint"?v.toString():v));
