#![cfg(test)]

use super::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger as _},
    token::StellarAssetClient,
    Address, Env, String,
};

const CONTRIBUTION: i128 = 10_0000000; // 10 XLM
const ROUND_SECS: u64 = 120;

struct Fixture {
    env: Env,
    contract_id: Address,
    token_id: Address,
    admin: Address,
    alice: Address,
    bob: Address,
    carol: Address,
}

fn setup() -> Fixture {
    let env = Env::default();
    env.mock_all_auths();
    let admin = Address::generate(&env);
    let alice = Address::generate(&env);
    let bob = Address::generate(&env);
    let carol = Address::generate(&env);

    // Native XLM asset contract (test env) with the admin as issuer/admin.
    let token = env.register_stellar_asset_contract_v2(admin.clone());
    let token_id = token.address();
    let token_client = StellarAssetClient::new(&env, &token_id);
    token_client.mint(&alice, &1_000_0000000);
    token_client.mint(&bob, &1_000_0000000);
    token_client.mint(&carol, &1_000_0000000);

    let contract_id = env.register(ArisanContract, ());
    Fixture {
        env,
        contract_id,
        token_id,
        admin,
        alice,
        bob,
        carol,
    }
}

#[test]
fn full_cycle_three_members() {
    let f = setup();
    let client = ArisanContractClient::new(&f.env, &f.contract_id);
    f.env.ledger().set_timestamp(1_000);

    let id = client.create_circle(
        &f.admin,
        &String::from_str(&f.env, "Arisan RT 05"),
        &f.token_id,
        &CONTRIBUTION,
        &3,
        &ROUND_SECS,
    );
    assert_eq!(id, 0);

    // Everyone joins in round 0 (pays 10 XLM each).
    client.join(&id, &f.alice);
    client.join(&id, &f.bob);
    client.join(&id, &f.carol);
    assert_eq!(client.get_members(&id).len(), 3);
    assert_eq!(client.get_contributors(&id, &0).len(), 3);

    // Payout too early must fail.
    let early = client.try_payout(&id);
    assert!(matches!(early, Err(_) | Ok(Err(_))));

    // Round 0 ends at t=1120. Alice is first in rotation.
    f.env.ledger().set_timestamp(1_000 + ROUND_SECS + 1);
    let p0 = client.payout(&id);
    assert_eq!(p0.round, 0);
    assert_eq!(p0.recipient, f.alice);
    assert_eq!(p0.amount, 3 * CONTRIBUTION);
    assert_eq!(client.get_payouts_done(&id), 1);

    // Round 1: everyone contributes again.
    client.contribute(&id, &f.alice);
    client.contribute(&id, &f.bob);
    client.contribute(&id, &f.carol);
    f.env.ledger().set_timestamp(1_000 + 2 * ROUND_SECS + 1);
    let p1 = client.payout(&id);
    assert_eq!(p1.round, 1);
    assert_eq!(p1.recipient, f.bob);
    assert_eq!(p1.amount, 3 * CONTRIBUTION);

    // Round 2: only Alice and Carol contribute; Bob is skipped in rotation.
    client.contribute(&id, &f.alice);
    client.contribute(&id, &f.carol);
    f.env.ledger().set_timestamp(1_000 + 3 * ROUND_SECS + 1);
    let p2 = client.payout(&id);
    assert_eq!(p2.round, 2);
    assert_eq!(p2.recipient, f.carol); // rotation index 2 = Carol; Bob skipped
    assert_eq!(p2.amount, 2 * CONTRIBUTION);
    assert_eq!(client.get_payouts_done(&id), 3);

    // Full cycle done: admin can close.
    let closed = client.try_close_circle(&id);
    assert!(closed.is_ok());
    assert!(client.get_circle(&id).closed);
}

#[test]
fn empty_round_is_skipped_not_bricked() {
    let f = setup();
    let client = ArisanContractClient::new(&f.env, &f.contract_id);
    f.env.ledger().set_timestamp(1_000);

    let id = client.create_circle(
        &f.admin,
        &String::from_str(&f.env, "Arisan Telat"),
        &f.token_id,
        &CONTRIBUTION,
        &2,
        &ROUND_SECS,
    );
    // Nobody joins during round 0. Members join in round 1 instead.
    f.env.ledger().set_timestamp(1_000 + ROUND_SECS + 1);
    client.join(&id, &f.alice);
    client.join(&id, &f.bob);
    assert_eq!(client.get_contributors(&id, &0).len(), 0);
    assert_eq!(client.get_contributors(&id, &1).len(), 2);

    // Payout skips empty round 0 and pays round 1. Rotation follows the
    // round number, so round 1 goes to Bob (index 1).
    f.env.ledger().set_timestamp(1_000 + 2 * ROUND_SECS + 1);
    let p = client.payout(&id);
    assert_eq!(p.round, 1);
    assert_eq!(p.recipient, f.bob);
    assert_eq!(p.amount, 2 * CONTRIBUTION);
    assert_eq!(client.get_payouts_done(&id), 2);
    assert_eq!(client.get_payout(&id, &1).round, 1);
}

#[test]
fn validation_and_double_contribution() {
    let f = setup();
    let client = ArisanContractClient::new(&f.env, &f.contract_id);
    f.env.ledger().set_timestamp(5_000);

    // Invalid params rejected.
    assert!(matches!(
        client.try_create_circle(
            &f.alice,
            &String::from_str(&f.env, "x"),
            &f.token_id,
            &0,
            &3,
            &ROUND_SECS
        ),
        Err(_) | Ok(Err(_))
    ));
    assert!(matches!(
        client.try_create_circle(
            &f.alice,
            &String::from_str(&f.env, "x"),
            &f.token_id,
            &CONTRIBUTION,
            &1,
            &ROUND_SECS
        ),
        Err(_) | Ok(Err(_))
    ));
    assert!(matches!(
        client.try_create_circle(
            &f.alice,
            &String::from_str(&f.env, "x"),
            &f.token_id,
            &CONTRIBUTION,
            &3,
            &10
        ),
        Err(_) | Ok(Err(_))
    ));

    let id = client.create_circle(
        &f.alice,
        &String::from_str(&f.env, "Arisan Kecil"),
        &f.token_id,
        &CONTRIBUTION,
        &2,
        &ROUND_SECS,
    );
    client.join(&id, &f.alice);
    // Second join by same member fails.
    assert!(matches!(
        client.try_join(&id, &f.alice),
        Err(_) | Ok(Err(_))
    ));
    // Double contribution in the same round fails.
    assert!(matches!(
        client.try_contribute(&id, &f.alice),
        Err(_) | Ok(Err(_))
    ));
    // Non-member cannot contribute.
    assert!(matches!(
        client.try_contribute(&id, &f.bob),
        Err(_) | Ok(Err(_))
    ));
    // Next recipient preview: round 0 rotation starts at Alice.
    assert_eq!(client.get_next_recipient(&id), f.alice);
    // Current round and deadline views work.
    assert_eq!(client.get_current_round(&id), 0);
    assert_eq!(client.get_next_deadline(&id), 5_000 + ROUND_SECS);
    assert_eq!(client.circle_count(), 1);
}
