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
| Contract ID | `CAHFUUJJO7FK2SVLOJLCCMP34UU2LWRP7Y56VB2PCGPNVIUKUT3LGUYV` |
| Explorer | https://stellar.expert/explorer/testnet/contract/CAHFUUJJO7FK2SVLOJLCCMP34UU2LWRP7Y56VB2PCGPNVIUKUT3LGUYV |
| WASM hash | `49937faf247531e95a47ee9655898416a14aeb46d33199eac25f23a32469fbf1` |
| Upload tx | `5196d0f863e46cb30d7caed94631b5673946cd9aa7dfc3aec9cb5d61a7358840` |
| Create tx | `64ea63abcc91b7544b027bf0d3914e32537f24769cdbc39ba4b2a87976edcfa9` |
| Token | Native XLM (Stellar Asset Contract `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`) |
| Network | Stellar testnet (free — no mainnet funds used) |

## Demo evidence (verified on-chain, 11 Dec 2026)

Circle 0 — “Arisan RT 05 Demo”: 10 XLM contribution, 3 members, 300 s rounds.

| Step | Tx hash |
|---|---|
| Create circle | `30305cbc4b260f1a20d30ee86124de41726d86104df2930759e04200929e3e43` |
| Join Alice | `c197f85612058b17ee8c9dce009857ddec02d03ad50c039f7785ccab841c9a38` |
| Join Bob | `870ffb4542579a57c28568841eb5f36db2abda6d3e0c4b872bbbce1c459dab28` |
| Join Carol | `efbceff0cc7d7faf58290d4c60cbfaa5aa69a813e0e926c09a4c48c21f8d35f4` |
| Payout round 0 | `09dce399b5528f4fd68ee709911e58818514666a9fbc2bc4ce0f473dfa43f0e3` (ledger 6195284, successful) |

Payout record (read back from the contract): round 0 → Alice
(`GAHDNBQNQJD3TFY2XC477VIQC2UO354FS46O6U7PVQCXFQ5CYOF2GMWR`), **30 XLM**
(3 contributors × 10 XLM). Alice's balance: 9,979.9384056 → **10,009.9384056 XLM**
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
