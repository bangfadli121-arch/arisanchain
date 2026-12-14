// ArisanChain web app — Stellar testnet.
// Static page, no build step. Talks to Soroban RPC + Horizon directly.
import * as StellarSdk from "https://cdn.jsdelivr.net/npm/@stellar/stellar-sdk@17.5.0/+esm";

const CONTRACT_ID = "CAX4RQJFBESTCVJGNWX3JIGK2KUE43XBVWEMDJQ5PB4ANNO6IK3FHCH3";
const RPC_URL = "https://soroban-testnet.stellar.org";
const HORIZON_URL = "https://horizon-testnet.stellar.org";
const SAC = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC"; // native XLM
const ADMIN_PUB = "GDG2FSBV4KLU4O6ICPAXOJOIGMD2NOIG2WW7YDCK47TKMIUMEZTAQZT2"; // read-only source
const NETWORK = StellarSdk.Networks.TESTNET;
const STROOPS = 10_000_000n;

const server = new StellarSdk.rpc.Server(RPC_URL);
const $ = (id) => document.getElementById(id);
const logEl = $("log");
let wallet = null; // { publicKey, sign(tx) }

function log(msg) {
  logEl.textContent += msg + "\n";
  logEl.scrollTop = logEl.scrollHeight;
}
const short = (s) => (s ? s.slice(0, 6) + "…" + s.slice(-4) : s);
const xlm = (stroops) => (Number(stroops) / 10_000_000).toFixed(7);
const u32 = (n) => StellarSdk.nativeToScVal(n, { type: "u32" });
const addrScVal = (pub) => new StellarSdk.Address(pub).toScVal();
const explorerTx = (h) => `https://stellar.expert/explorer/testnet/tx/${h}`;

async function simulate(fn, args, sourcePub = ADMIN_PUB) {
  const account = await server.getAccount(sourcePub);
  let tx = new StellarSdk.TransactionBuilder(account, {
    fee: "100000",
    networkPassphrase: NETWORK,
  })
    .addOperation(
      StellarSdk.Operation.invokeContractFunction({ contract: CONTRACT_ID, function: fn, args }),
    )
    .setTimeout(60)
    .build();
  tx = await server.prepareTransaction(tx);
  const sim = await server.simulateTransaction(tx);
  if (sim.error) throw new Error(`simulate ${fn}: ${sim.error}`);
  return StellarSdk.scValToNative(sim.result.retval);
}

async function invoke(fn, args, label) {
  if (!wallet) throw new Error("Connect a wallet first.");
  const account = await server.getAccount(wallet.publicKey);
  const tx = new StellarSdk.TransactionBuilder(account, {
    fee: "1000000",
    networkPassphrase: NETWORK,
  })
    .addOperation(
      StellarSdk.Operation.invokeContractFunction({ contract: CONTRACT_ID, function: fn, args }),
    )
    .setTimeout(300)
    .build();
  const prepared = await server.prepareTransaction(tx);
  const signed = await wallet.sign(prepared);
  const sent = await server.sendTransaction(signed);
  if (sent.status === "ERROR") throw new Error(`${label}: send failed ${JSON.stringify(sent.errorResult)}`);
  log(`${label}: sent ${sent.hash}`);
  for (let i = 0; i < 30; i++) {
    const res = await server.getTransaction(sent.hash);
    if (res.status === "SUCCESS") {
      log(`${label}: SUCCESS — ${explorerTx(sent.hash)}`);
      return sent.hash;
    }
    if (res.status === "FAILED") throw new Error(`${label}: tx FAILED ${sent.hash}`);
    await new Promise((r) => setTimeout(r, 3000));
  }
  throw new Error(`${label}: timed out waiting for ${sent.hash}`);
}

async function refresh() {
  const circleId = Number($("circleId").value || 0);
  $("contractId").textContent = CONTRACT_ID;
  $("footerContract").textContent = CONTRACT_ID;
  $("explorerLink").href = `https://stellar.expert/explorer/testnet/contract/${CONTRACT_ID}`;
  const stateEl = $("circleState");
  const statsEl = $("stats");
  const payoutsEl = $("payouts");
  try {
    const [circle, members, round, done, deadline, next] = await Promise.all([
      simulate("get_circle", [u32(circleId)]),
      simulate("get_members", [u32(circleId)]),
      simulate("get_current_round", [u32(circleId)]),
      simulate("get_payouts_done", [u32(circleId)]),
      simulate("get_next_deadline", [u32(circleId)]),
      simulate("get_next_recipient", [u32(circleId)]).catch(() => null),
    ]);
    const contributors = await simulate("get_contributors", [u32(circleId), u32(round)]);
    const deadlineDate = new Date(Number(deadline) * 1000);
    const pot = BigInt(contributors.length) * BigInt(circle.contribution);
    stateEl.innerHTML = `
      <table>
        <tr><th>Name</th><td><b>${circle.name}</b></td></tr>
        <tr><th>Admin</th><td class="mono">${circle.admin}</td></tr>
        <tr><th>Contribution</th><td>${xlm(circle.contribution)} XLM per member / round</td></tr>
        <tr><th>Members</th><td>${members.length} / ${circle.max_members} — ${members.map(short).join(", ") || "—"}</td></tr>
        <tr><th>Token</th><td class="mono">${short(circle.token)} (native XLM)</td></tr>
        <tr><th>Status</th><td>${circle.closed
          ? '<span class="pill done">CLOSED</span>'
          : '<span class="pill ok">OPEN</span>'}</td></tr>
      </table>`;
    statsEl.innerHTML = `
      <div class="stat"><b>${round}</b><span>current round</span></div>
      <div class="stat"><b>${contributors.length}</b><span>contributed this round</span></div>
      <div class="stat"><b>${xlm(pot)} XLM</b><span>pot this round</span></div>
      <div class="stat"><b>${done}</b><span>payouts done</span></div>
      <div class="stat"><b>${next ? short(next) : "—"}</b><span>next recipient</span></div>
      <div class="stat"><b>${deadlineDate.toLocaleString()}</b><span>round deadline</span></div>`;
    if (done > 0) {
      const rows = [];
      for (let i = 0; i < done; i++) {
        const p = await simulate("get_payout", [u32(circleId), u32(i)]);
        rows.push(`<tr><td>${p.round}</td><td class="mono">${short(p.recipient)}</td><td>${xlm(p.amount)} XLM</td></tr>`);
      }
      payoutsEl.innerHTML = `<table><tr><th>Round</th><th>Recipient</th><th>Amount</th></tr>${rows.join("")}</table>`;
    } else {
      payoutsEl.innerHTML = `<p class="muted">No payouts yet — round ${round} is in progress.</p>`;
    }
    log(`Refreshed circle ${circleId} (round ${round}, ${contributors.length} contributors).`);
  } catch (e) {
    stateEl.innerHTML = `<p class="warn">Could not load circle ${circleId}: ${e.message}</p>`;
    statsEl.innerHTML = "";
    payoutsEl.innerHTML = "<p class='muted'>—</p>";
    log(`Refresh failed: ${e.message}`);
  }
}

function setWallet(pub, signFn, label) {
  wallet = { publicKey: pub, sign: signFn };
  $("walletStatus").textContent = `Connected: ${short(pub)} (${label})`;
  for (const id of ["joinBtn", "contributeBtn", "payoutBtn", "createBtn"]) $(id).disabled = false;
  log(`Wallet connected: ${pub} (${label})`);
}

$("connectBtn").addEventListener("click", async () => {
  try {
    if (!window.freighterApi) {
      log("Freighter not detected. Install Freighter or paste a testnet secret key below.");
      return;
    }
    const pub = await window.freighterApi.getPublicKey();
    setWallet(pub, async (tx) => {
      const signedXdr = await window.freighterApi.signTransaction(tx.toXDR(), {
        networkPassphrase: NETWORK,
        address: pub,
      });
      return StellarSdk.TransactionBuilder.fromXDR(signedXdr, NETWORK);
    }, "Freighter");
  } catch (e) {
    log(`Freighter connect failed: ${e.message}`);
  }
});

$("secretInput").addEventListener("change", () => {
  const secret = $("secretInput").value.trim();
  if (!secret) return;
  try {
    const kp = StellarSdk.Keypair.fromSecret(secret);
    setWallet(kp.publicKey(), async (tx) => {
      tx.sign(kp);
      return tx;
    }, "testnet secret key — never use a mainnet key here");
    log("WARNING: secret key entered. Use testnet keys only.");
  } catch (e) {
    log(`Invalid secret key: ${e.message}`);
  }
});

$("refreshBtn").addEventListener("click", refresh);
$("circleId").addEventListener("change", refresh);

$("joinBtn").addEventListener("click", async () => {
  const id = Number($("circleId").value || 0);
  try {
    await invoke("join", [u32(id), addrScVal(wallet.publicKey)], `join circle ${id}`);
    await refresh();
  } catch (e) { log(`Join failed: ${e.message}`); }
});

$("contributeBtn").addEventListener("click", async () => {
  const id = Number($("circleId").value || 0);
  try {
    await invoke("contribute", [u32(id), addrScVal(wallet.publicKey)], `contribute circle ${id}`);
    await refresh();
  } catch (e) { log(`Contribute failed: ${e.message}`); }
});

$("payoutBtn").addEventListener("click", async () => {
  const id = Number($("circleId").value || 0);
  try {
    await invoke("payout", [u32(id)], `payout circle ${id}`);
    await refresh();
  } catch (e) { log(`Payout failed: ${e.message}`); }
});

$("createBtn").addEventListener("click", async () => {
  try {
    const name = $("newName").value.trim() || "Arisan";
    const amount = BigInt(Math.round(Number($("newAmount").value || 10) * 10_000_000));
    const max = Number($("newMax").value || 5);
    const roundSecs = BigInt(Number($("newRound").value || 300));
    const hash = await invoke("create_circle", [
      addrScVal(wallet.publicKey),
      StellarSdk.nativeToScVal(name, { type: "string" }),
      addrScVal(SAC),
      StellarSdk.nativeToScVal(amount, { type: "i128" }),
      StellarSdk.nativeToScVal(max, { type: "u32" }),
      StellarSdk.nativeToScVal(roundSecs, { type: "u64" }),
    ], `create circle "${name}"`);
    const count = await simulate("circle_count", []);
    const newId = Number(count) - 1;
    $("circleId").value = newId;
    log(`Created circle ${newId} (tx ${hash}).`);
    await refresh();
  } catch (e) { log(`Create failed: ${e.message}`); }
});

refresh();
