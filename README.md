# ArisanChain — On-chain Rotating Savings Circles on Stellar

**Stellar Hacks: Full Orbit** (submission window 14–29 Dec 2026) ·
$10,000 prize pool paid in XLM · No theme · Judging: working product 30, innovation 25,
market fit 25, code quality 20.

> A rotating savings circle (arisan / ROSCA) as a Soroban smart contract.
> A group contributes a fixed amount every round; each round the whole pot goes to
> one member, in rotation. No middleman, no spreadsheet — the contract holds the
> money and pays out.

## Why this matters

Arisan is a centuries-old savings tradition across Indonesia and Southeast Asia —
and the same ROSCA pattern exists worldwide (tandas in Latin America, susus in the
Caribbean, chit funds in India). Millions of people already trust the *social*
mechanism; what they lack is a *trustless* treasurer. ArisanChain puts the
“bendahara” on-chain: contributions are escrowed by the contract, payouts are
automatic and verifiable, and nobody can run away with the pot.

## Live deployment (Stellar testnet)

| Item | Value |
|---|---|
| Contract ID | `CAX4RQJFBESTCVJGNWX3JIGK2KUE43XBVWEMDJQ5PB4ANNO6IK3FHCH3` |
| Explorer | https://stellar.expert/explorer/testnet/contract/CAX4RQJFBESTCVJGNWX3JIGK2KUE43XBVWEMDJQ5PB4ANNO6IK3FHCH3 |
| WASM hash | `49937faf247531e95a47ee9655898416a14aeb46d33199eac25f23a32469fbf1` |
| Upload tx | `920cd978861bfd8df84d57c51b25446b873dcde714fd6e58d3e76f33ef76eba9` |
| Create tx | `659407dfbbfc68e5818871b7d5a755754e71e471aa746c48918677021b240b45` |
| Token | Native XLM (Stellar Asset Contract `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`) |
| Network | Stellar testnet (free — no mainnet funds used) |

## Demo evidence (verified on-chain, 14 Dec 2026)

Circle 0 — “Arisan RT 05 Demo”: 10 XLM contribution, 3 members, 300 s rounds.

| Step | Tx hash |
|---|---|
| Create circle | `2e8f2f67888c974c98ffd0bc32a1378c4b5680783904d653b07a9cb98d01f687` |
| Join Alice | `1f19bda66c9a8043db88bcde97accbc376a320f617f29cb79e7d7493f19d9a5a` |
| Join Bob | `df1e75904923e7c3fcead43b3ff383ff13b3884dd51568e69bc1664bce9df546` |
| Join Carol | `749c755cb5a6ef04facca6012bfe8c37678832e8774a5bbe605fffb6e6479ddf` |
| Payout round 0 | `fe107b388714747cffc760ffa43512011f52aa227754f0490501d90b247d7b76` (successful) |

Payout record (read back from the contract): round 0 → Alice
(`GAHDNBQNQJD3TFY2XC477VIQC2UO354FS46O6U7PVQCXFQ5CYOF2GMWR`), **30 XLM**
(3 contributors × 10 XLM). Alice's balance: 9,999.9066293 → **10,029.9066293 XLM**
(+30.0000000 exactly). Full log: [`scripts/demo.json`](scripts/demo.json).

## How it works

1. **Create** — admin sets name, fixed contribution, max members, round length.
2. **Join** — a member pays the first contribution straight into contract escrow.
3. **Contribute** — each round, members pay the same contribution (one per member
   per round; doubles rejected).
4. **Payout** — after a round's deadline, anyone can trigger it. The pot goes to
   the next member in join order who contributed that round; members who skipped
   a round are skipped in rotation.
5. **Close** — after every member has been paid once, the admin closes the circle.

Empty rounds (nobody contributed) are skipped automatically, so a circle can never
get stuck — this was found by the live testnet demo and fixed before submission
(see [`REPORT.md`](REPORT.md)).

## Project structure

```
arisan/                  Soroban workspace (Rust, soroban-sdk 29)
  contracts/arisan/
    src/lib.rs           Contract: circles, escrow, rotation, payouts, events
    src/test.rs          3 host-side tests (full cycle, validation, empty-round skip)
web/                     Static web app (no build step)
  index.html             UI: live circle view, wallet actions, create circle
  app.js                 Stellar SDK 17 via CDN, Freighter + testnet secret-key signing
scripts/                 Node tooling (deploy / invoke / verify via @stellar/stellar-sdk 17)
  deploy.mjs             Upload WASM + create contract, writes deployment.json
  demo.mjs               Full end-to-end demo, writes demo.json
  recover.mjs            Recover a contract ID from its on-chain create tx
  lib.mjs                Shared helpers (proxy-safe fetch, signing via stellar CLI)
tools/                   stellar-cli 30.0.1 binary (used for builds + key management)
```

## Contract API

| Function | Description |
|---|---|
| `create_circle(admin, name, token, contribution, max_members, round_secs) -> u32` | Create a circle, returns its id |
| `join(circle_id, member)` | Join + pay first contribution (current round) |
| `contribute(circle_id, member)` | Pay this round's contribution |
| `payout(circle_id) -> Payout` | Pay out the oldest due round (skips empty rounds) |
| `close_circle(circle_id)` | Admin closes after a full cycle |
| `get_circle / get_members / get_contributors / get_payouts_done / get_payout / get_current_round / get_next_deadline / get_next_recipient / circle_count` | Read-only views |

Events (`#[contractevent]`): `CircleCreated`, `Joined`, `Contributed`, `PaidOut`,
`RoundSkipped`, `CircleClosed`.

## Run it

```sh
# Contract tests (needs Rust + wasm32v1-none target)
cd arisan && cargo test -p arisan

# Build WASM
./tools/stellar contract build   # from arisan/

# Frontend: serve the static page (any static host works)
cd web && python3 -m http.server 8000
# open http://localhost:8000 — connect Freighter (testnet) or a testnet secret key
```

Fund a testnet account at https://friendbot.stellar.org (or `stellar keys fund`).

## Reproduce the demo

```sh
cd scripts
node deploy.mjs   # deploys, writes deployment.json
node demo.mjs     # full flow, writes demo.json
```

## Submission checklist

- [x] Contract built, tested (3/3), deployed + verified on testnet
- [x] Full end-to-end demo on-chain (create → join ×3 → payout → balances)
- [x] Web app with live circle view + wallet actions (no video / X / voice needed)
- [x] README + report
- [ ] Push to public GitHub repo (needs fadli's GitHub auth) — **on 14 Dec**
- [ ] Fresh in-window deployment + demo re-run (rules: only work done during the
      submission period counts) — **on 14 Dec**
- [ ] Submit on DoraHacks (https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail)
      — **window opens 14 Dec, closes 29 Dec 2026**

## Licence

MIT.
