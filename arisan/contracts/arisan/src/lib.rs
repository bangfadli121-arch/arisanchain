#![no_std]
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token::TokenClient,
    Address, Env, String, Vec,
};

/// A rotating savings circle (arisan / ROSCA).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Circle {
    pub admin: Address,
    /// Display name of the circle.
    pub name: String,
    /// Token used for contributions (e.g. the native XLM Stellar Asset Contract).
    pub token: Address,
    /// Fixed contribution per member per round, in the token's smallest unit.
    pub contribution: i128,
    /// Maximum number of members.
    pub max_members: u32,
    /// Length of one round in seconds.
    pub round_secs: u64,
    /// Ledger timestamp when the circle was created.
    pub created_at: u64,
    /// True once the full cycle is complete and the admin closed the circle.
    pub closed: bool,
}

/// One completed payout.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Payout {
    pub round: u32,
    pub recipient: Address,
    pub amount: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    NextCircleId,
    Circle(u32),
    Members(u32),
    /// Members who contributed for (circle_id, round).
    Contributed(u32, u32),
    PayoutsDone(u32),
    PayoutRecord(u32, u32),
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    NotFound = 1,
    InvalidContribution = 2,
    InvalidMembers = 3,
    InvalidRoundSecs = 4,
    CircleClosed = 5,
    CircleFull = 6,
    AlreadyMember = 7,
    NotMember = 8,
    AlreadyContributed = 9,
    RoundNotOver = 10,
    NoContributors = 11,
    CycleNotComplete = 12,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct CircleCreated {
    #[topic]
    pub circle_id: u32,
    pub admin: Address,
    pub name: String,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Joined {
    #[topic]
    pub circle_id: u32,
    pub member: Address,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Contributed {
    #[topic]
    pub circle_id: u32,
    pub member: Address,
    pub round: u32,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PaidOut {
    #[topic]
    pub circle_id: u32,
    pub recipient: Address,
    pub amount: i128,
}

/// A round with no contributions was skipped by `payout`.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct RoundSkipped {
    #[topic]
    pub circle_id: u32,
    pub round: u32,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct CircleClosed {
    #[topic]
    pub circle_id: u32,
    pub admin: Address,
}

#[contract]
pub struct ArisanContract;

fn contains(members: &Vec<Address>, who: &Address) -> bool {
    members.iter().any(|m| m == *who)
}

fn member_at(members: &Vec<Address>, idx: u32) -> Address {
    members.iter().nth(idx as usize).unwrap()
}

#[contractimpl]
impl ArisanContract {
    /// Create a new circle. Returns the circle id.
    pub fn create_circle(
        env: Env,
        admin: Address,
        name: String,
        token: Address,
        contribution: i128,
        max_members: u32,
        round_secs: u64,
    ) -> Result<u32, Error> {
        admin.require_auth();
        if contribution <= 0 {
            return Err(Error::InvalidContribution);
        }
        if max_members < 2 {
            return Err(Error::InvalidMembers);
        }
        if round_secs < 30 {
            return Err(Error::InvalidRoundSecs);
        }
        let id: u32 = env
            .storage()
            .persistent()
            .get(&DataKey::NextCircleId)
            .unwrap_or(0);
        let circle = Circle {
            admin: admin.clone(),
            name: name.clone(),
            token,
            contribution,
            max_members,
            round_secs,
            created_at: env.ledger().timestamp(),
            closed: false,
        };
        env.storage()
            .persistent()
            .set(&DataKey::Circle(id), &circle);
        env.storage()
            .persistent()
            .set(&DataKey::Members(id), &Vec::<Address>::new(&env));
        env.storage()
            .persistent()
            .set(&DataKey::PayoutsDone(id), &0u32);
        env.storage()
            .persistent()
            .set(&DataKey::NextCircleId, &(id + 1));
        CircleCreated {
            circle_id: id,
            admin,
            name,
        }
        .publish(&env);
        Ok(id)
    }

    /// Join a circle. The caller pays the first contribution immediately,
    /// counting for the current round.
    pub fn join(env: Env, circle_id: u32, member: Address) -> Result<(), Error> {
        member.require_auth();
        let circle = Self::load_circle(&env, circle_id)?;
        if circle.closed {
            return Err(Error::CircleClosed);
        }
        let mut members: Vec<Address> = env
            .storage()
            .persistent()
            .get(&DataKey::Members(circle_id))
            .unwrap_or(Vec::new(&env));
        if members.len() >= circle.max_members {
            return Err(Error::CircleFull);
        }
        if contains(&members, &member) {
            return Err(Error::AlreadyMember);
        }
        let round = Self::current_round(&env, &circle);
        let token = TokenClient::new(&env, &circle.token);
        token.transfer(
            &member,
            &env.current_contract_address(),
            &circle.contribution,
        );
        members.push_back(member.clone());
        env.storage()
            .persistent()
            .set(&DataKey::Members(circle_id), &members);
        let mut contrib: Vec<Address> = env
            .storage()
            .persistent()
            .get(&DataKey::Contributed(circle_id, round))
            .unwrap_or(Vec::new(&env));
        contrib.push_back(member.clone());
        env.storage()
            .persistent()
            .set(&DataKey::Contributed(circle_id, round), &contrib);
        Joined {
            circle_id,
            member,
        }
        .publish(&env);
        Ok(())
    }

    /// Pay the contribution for the current round.
    pub fn contribute(env: Env, circle_id: u32, member: Address) -> Result<(), Error> {
        member.require_auth();
        let circle = Self::load_circle(&env, circle_id)?;
        if circle.closed {
            return Err(Error::CircleClosed);
        }
        let members: Vec<Address> = env
            .storage()
            .persistent()
            .get(&DataKey::Members(circle_id))
            .unwrap_or(Vec::new(&env));
        if !contains(&members, &member) {
            return Err(Error::NotMember);
        }
        let round = Self::current_round(&env, &circle);
        let mut contrib: Vec<Address> = env
            .storage()
            .persistent()
            .get(&DataKey::Contributed(circle_id, round))
            .unwrap_or(Vec::new(&env));
        if contains(&contrib, &member) {
            return Err(Error::AlreadyContributed);
        }
        let token = TokenClient::new(&env, &circle.token);
        token.transfer(
            &member,
            &env.current_contract_address(),
            &circle.contribution,
        );
        contrib.push_back(member.clone());
        env.storage()
            .persistent()
            .set(&DataKey::Contributed(circle_id, round), &contrib);
        Contributed {
            circle_id,
            member,
            round,
        }
        .publish(&env);
        Ok(())
    }

    /// Pay out the oldest unpaid round. Callable by anyone once that round's
    /// deadline has passed. The pot (contribution x contributors) goes to the
    /// next member in join order who contributed for that round.
    /// Rounds with no contributions are skipped automatically, so a circle
    /// can never get stuck on an empty round.
    pub fn payout(env: Env, circle_id: u32) -> Result<Payout, Error> {
        let circle = Self::load_circle(&env, circle_id)?;
        if circle.closed {
            return Err(Error::CircleClosed);
        }
        let mut done: u32 = env
            .storage()
            .persistent()
            .get(&DataKey::PayoutsDone(circle_id))
            .unwrap_or(0);
        loop {
            let round = done;
            let deadline = circle.created_at + ((round as u64) + 1) * circle.round_secs;
            if env.ledger().timestamp() < deadline {
                return Err(Error::RoundNotOver);
            }
            let contrib: Vec<Address> = env
                .storage()
                .persistent()
                .get(&DataKey::Contributed(circle_id, round))
                .unwrap_or(Vec::new(&env));
            if contrib.is_empty() {
                done += 1;
                env.storage()
                    .persistent()
                    .set(&DataKey::PayoutsDone(circle_id), &done);
                RoundSkipped {
                    circle_id,
                    round,
                }
                .publish(&env);
                continue;
            }
            let members: Vec<Address> = env
                .storage()
                .persistent()
                .get(&DataKey::Members(circle_id))
                .unwrap_or(Vec::new(&env));
            let start = done % members.len();
            let mut recipient = member_at(&members, start);
            for i in 1..members.len() {
                if contains(&contrib, &recipient) {
                    break;
                }
                recipient = member_at(&members, (start + i) % members.len());
            }
            let amount = circle.contribution * (contrib.len() as i128);
            let token = TokenClient::new(&env, &circle.token);
            token.transfer(&env.current_contract_address(), &recipient, &amount);
            let record = Payout {
                round,
                recipient: recipient.clone(),
                amount,
            };
            env.storage()
                .persistent()
                .set(&DataKey::PayoutRecord(circle_id, done), &record);
            env.storage()
                .persistent()
                .set(&DataKey::PayoutsDone(circle_id), &(done + 1));
            PaidOut {
                circle_id,
                recipient,
                amount,
            }
            .publish(&env);
            return Ok(record);
        }
    }

    /// Close a circle. Only the admin, only after every member has been paid
    /// once (full cycle complete).
    pub fn close_circle(env: Env, circle_id: u32) -> Result<(), Error> {
        let mut circle = Self::load_circle(&env, circle_id)?;
        circle.admin.require_auth();
        if circle.closed {
            return Err(Error::CircleClosed);
        }
        let members: Vec<Address> = env
            .storage()
            .persistent()
            .get(&DataKey::Members(circle_id))
            .unwrap_or(Vec::new(&env));
        let done: u32 = env
            .storage()
            .persistent()
            .get(&DataKey::PayoutsDone(circle_id))
            .unwrap_or(0);
        if done < members.len() {
            return Err(Error::CycleNotComplete);
        }
        circle.closed = true;
        env.storage()
            .persistent()
            .set(&DataKey::Circle(circle_id), &circle);
        CircleClosed {
            circle_id,
            admin: circle.admin.clone(),
        }
        .publish(&env);
        Ok(())
    }

    // ---- Views (no auth) ----

    pub fn get_circle(env: Env, circle_id: u32) -> Result<Circle, Error> {
        Self::load_circle(&env, circle_id)
    }

    pub fn get_members(env: Env, circle_id: u32) -> Result<Vec<Address>, Error> {
        Self::load_circle(&env, circle_id)?;
        Ok(env
            .storage()
            .persistent()
            .get(&DataKey::Members(circle_id))
            .unwrap_or(Vec::new(&env)))
    }

    pub fn get_contributors(env: Env, circle_id: u32, round: u32) -> Vec<Address> {
        env.storage()
            .persistent()
            .get(&DataKey::Contributed(circle_id, round))
            .unwrap_or(Vec::new(&env))
    }

    pub fn get_payouts_done(env: Env, circle_id: u32) -> u32 {
        env.storage()
            .persistent()
            .get(&DataKey::PayoutsDone(circle_id))
            .unwrap_or(0)
    }

    pub fn get_payout(env: Env, circle_id: u32, index: u32) -> Result<Payout, Error> {
        env.storage()
            .persistent()
            .get(&DataKey::PayoutRecord(circle_id, index))
            .ok_or(Error::NotFound)
    }

    pub fn get_current_round(env: Env, circle_id: u32) -> Result<u32, Error> {
        let circle = Self::load_circle(&env, circle_id)?;
        Ok(Self::current_round(&env, &circle))
    }

    /// Ledger timestamp when the oldest unpaid round ends.
    pub fn get_next_deadline(env: Env, circle_id: u32) -> Result<u64, Error> {
        let circle = Self::load_circle(&env, circle_id)?;
        let done = Self::get_payouts_done(env.clone(), circle_id);
        Ok(circle.created_at + ((done as u64) + 1) * circle.round_secs)
    }

    /// Who would receive the next payout (rotation preview).
    pub fn get_next_recipient(env: Env, circle_id: u32) -> Result<Address, Error> {
        Self::load_circle(&env, circle_id)?;
        let done = Self::get_payouts_done(env.clone(), circle_id);
        let members: Vec<Address> = env
            .storage()
            .persistent()
            .get(&DataKey::Members(circle_id))
            .unwrap_or(Vec::new(&env));
        if members.is_empty() {
            return Err(Error::NoContributors);
        }
        let contrib: Vec<Address> = env
            .storage()
            .persistent()
            .get(&DataKey::Contributed(circle_id, done))
            .unwrap_or(Vec::new(&env));
        let start = done % members.len();
        let mut recipient = member_at(&members, start);
        for i in 1..members.len() {
            if contrib.is_empty() || contains(&contrib, &recipient) {
                break;
            }
            recipient = member_at(&members, (start + i) % members.len());
        }
        Ok(recipient)
    }

    pub fn circle_count(env: Env) -> u32 {
        env.storage()
            .persistent()
            .get(&DataKey::NextCircleId)
            .unwrap_or(0)
    }

    // ---- Internals ----

    fn load_circle(env: &Env, circle_id: u32) -> Result<Circle, Error> {
        env.storage()
            .persistent()
            .get(&DataKey::Circle(circle_id))
            .ok_or(Error::NotFound)
    }

    fn current_round(env: &Env, circle: &Circle) -> u32 {
        let now = env.ledger().timestamp();
        let elapsed = now.saturating_sub(circle.created_at);
        (elapsed / circle.round_secs) as u32
    }
}

mod test;
