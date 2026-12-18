use anchor_lang::prelude::*;
use ephemeral_rollups_sdk::{
    anchor::{vrf, vrf_callback},
    vrf::{
        self,
        consts::program_identity_pubkey,
        instructions::{create_request_randomness_ix_const, RequestRandomnessParams},
        types::SerializableAccountMeta,
    },
};

declare_id!("3XWY9gE5SN1DjJ8WesX5Ln2E3E5Y4KewxzTxkKMhoP6K");

pub const ARENA: &[u8] = b"arena";
const PROGRAM_IDENTITY: Pubkey = program_identity_pubkey(&crate::ID);

// Shock kinds stored on-chain; the frontend renders names/effects.
pub const SHOCK_NONE: u8 = 0;
pub const SHOCK_BULL_SURGE: u8 = 1; // UP wins pay double
pub const SHOCK_BEAR_TRAP: u8 = 2; // DOWN wins pay double
pub const SHOCK_VOLATILITY: u8 = 3; // any win pays 1.5x, loss costs extra
pub const SHOCK_SHIELD: u8 = 4; // losing stake refunded
pub const SHOCK_GOLDEN: u8 = 5; // any win pays 3x (rare)

#[program]
pub mod blitz_arena {
    use super::*;

    pub fn initialize(ctx: Context<Initialize>) -> Result<()> {
        let arena = &mut ctx.accounts.arena;
        arena.authority = ctx.accounts.payer.key();
        arena.round_id = 0;
        arena.pending_round = 0;
        arena.shock = SHOCK_NONE;
        arena.multiplier_bps = 10_000;
        arena.request_count = 0;
        arena.last_seed = 0;
        arena.last_randomness = [0u8; 32];
        msg!("Blitz Arena initialized: {:?}", ctx.accounts.arena.key());
        Ok(())
    }

    /// Ask MagicBlock VRF to decide the Market Shock card for a round.
    /// Only the arena authority (the demo backend burner) can request, so
    /// players never need a wallet; the randomness itself is proven on-chain
    /// by the VRF program before the callback runs.
    pub fn request_shock(
        ctx: Context<RequestShockCtx>,
        client_seed: u8,
        round_id: u64,
    ) -> Result<()> {
        let arena = &mut ctx.accounts.arena;
        require_keys_eq!(arena.authority, ctx.accounts.payer.key(), ArenaError::Unauthorized);
        arena.pending_round = round_id;
        arena.shock = SHOCK_NONE;
        arena.last_seed = client_seed;

        let params = RequestRandomnessParams {
            payer: ctx.accounts.payer.key(),
            oracle_queue: ctx.accounts.oracle_queue.key(),
            callback_program_id: ID,
            callback_discriminator: instruction::CallbackShock::DISCRIMINATOR.to_vec(),
            caller_seed: [client_seed; 32],
            accounts_metas: Some(vec![SerializableAccountMeta {
                pubkey: ctx.accounts.arena.key(),
                is_signer: false,
                is_writable: true,
            }]),
            callback_args: Some(vec![client_seed]),
            ..Default::default()
        };
        let ix = create_request_randomness_ix_const(params, PROGRAM_IDENTITY);
        ctx.accounts
            .invoke_signed_vrf(&ctx.accounts.payer.to_account_info(), &ix)?;
        msg!("Shock requested round={} seed={}", round_id, client_seed);
        Ok(())
    }

    /// Consume verified randomness. `#[vrf_callback]` guarantees only the
    /// MagicBlock VRF program (scoped identity PDA) can call this.
    pub fn callback_shock(
        ctx: Context<CallbackShockCtx>,
        randomness: [u8; 32],
        client_seed: u8,
    ) -> Result<()> {
        let arena = &mut ctx.accounts.arena;
        // Ignore stale callbacks for rounds that are no longer pending.
        if arena.pending_round == 0 || arena.last_seed != client_seed {
            msg!("Ignoring stale shock callback seed={}", client_seed);
            return Ok(());
        }
        let roll = vrf::rnd::random_u8_with_range(&randomness, 1, 100);
        let (shock, multiplier_bps): (u8, u16) = match roll {
            1..=30 => (SHOCK_BULL_SURGE, 20_000),
            31..=60 => (SHOCK_BEAR_TRAP, 20_000),
            61..=80 => (SHOCK_VOLATILITY, 15_000),
            81..=95 => (SHOCK_SHIELD, 10_000),
            _ => (SHOCK_GOLDEN, 30_000),
        };
        arena.round_id = arena.pending_round;
        arena.pending_round = 0;
        arena.shock = shock;
        arena.multiplier_bps = multiplier_bps;
        arena.request_count = arena.request_count.saturating_add(1);
        arena.last_randomness = randomness;
        msg!(
            "Shock decided round={} roll={} shock={} multiplier_bps={}",
            arena.round_id,
            roll,
            shock,
            multiplier_bps
        );
        Ok(())
    }
}

#[derive(Accounts)]
pub struct Initialize<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(
        init_if_needed,
        payer = payer,
        space = 8 + Arena::INIT_SPACE,
        seeds = [ARENA],
        bump
    )]
    pub arena: Account<'info, Arena>,
    pub system_program: Program<'info, System>,
}

#[vrf]
#[derive(Accounts)]
pub struct RequestShockCtx<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(mut, seeds = [ARENA], bump)]
    pub arena: Account<'info, Arena>,
    /// CHECK: MagicBlock VRF oracle queue, constrained to known queues.
    #[account(
        mut,
        constraint =
            oracle_queue.key() == vrf::consts::DEFAULT_QUEUE ||
            oracle_queue.key() == vrf::consts::DEFAULT_TEST_QUEUE ||
            oracle_queue.key() == vrf::consts::DEFAULT_EPHEMERAL_QUEUE ||
            oracle_queue.key() == vrf::consts::DEFAULT_EPHEMERAL_TEST_QUEUE
    )]
    pub oracle_queue: UncheckedAccount<'info>,
}

#[vrf_callback]
#[derive(Accounts)]
pub struct CallbackShockCtx<'info> {
    #[account(mut, seeds = [ARENA], bump)]
    pub arena: Account<'info, Arena>,
}

#[account]
#[derive(InitSpace)]
pub struct Arena {
    pub authority: Pubkey,
    pub round_id: u64,
    pub pending_round: u64,
    pub shock: u8,
    pub multiplier_bps: u16,
    pub request_count: u64,
    pub last_seed: u8,
    pub last_randomness: [u8; 32],
}

#[error_code]
pub enum ArenaError {
    #[msg("Only the arena authority can request a shock")]
    Unauthorized,
}
