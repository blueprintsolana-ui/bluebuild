/**
 * The two pump.fun transactions behind a coin launch: creating the coin, then an optional first buy.
 *
 * Wallets warn when they can't predict a transaction, so each one is built only when it can really
 * succeed (the buy once the coin exists), and the wallet always signs before the coin's own key does.
 */
import { ComputeBudgetProgram, Connection, Keypair, PublicKey, SendTransactionError, Transaction, VersionedTransaction, type TransactionInstruction } from "@solana/web3.js";
import { NATIVE_MINT, TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";
import BN from "bn.js";
import { OnlinePumpSdk, PUMP_SDK, getBuyTokenAmountFromSolAmount } from "@pump-fun/pump-sdk";

const LAMPORTS_PER_SOL = 1_000_000_000;
const CREATE_COMPUTE_UNITS = 200_000;
const BUY_COMPUTE_UNITS = 200_000;
const PRIORITY_MICRO_LAMPORTS = 250_000;
/** How far the price may move, in percent, before the first buy is refused. */
const FIRST_BUY_SLIPPAGE_PERCENT = 5;

export type SignTransaction = (transaction: Transaction) => Promise<Transaction>;

/** A launch problem with a message that is safe to show as is. */
export class LaunchStepError extends Error {
  /** True when the network may have received the transaction even though we never heard back. */
  constructor(message: string, readonly maybeSent = false) {
    super(message);
  }
}

function withBudget(units: number, instructions: TransactionInstruction[]) {
  return [
    ComputeBudgetProgram.setComputeUnitLimit({ units }),
    ComputeBudgetProgram.setComputeUnitPrice({ microLamports: PRIORITY_MICRO_LAMPORTS }),
    ...instructions,
  ];
}

export async function createCoinInstructions(details: { mint: PublicKey; user: PublicKey; name: string; symbol: string; uri: string }) {
  const { mint, user, name, symbol, uri } = details;
  return withBudget(CREATE_COMPUTE_UNITS, [
    await PUMP_SDK.createV2Instruction({ mint, name, symbol, uri, creator: user, user, mayhemMode: false }),
  ]);
}

/** Priced from the coin's live state, so it must be called after the coin exists. */
export async function firstBuyInstructions(connection: Connection, details: { mint: PublicKey; user: PublicKey; sol: number }) {
  const { mint, user, sol } = details;
  const online = new OnlinePumpSdk(connection);
  const [global, feeConfig, state] = await Promise.all([
    online.fetchGlobal(),
    online.fetchFeeConfig(),
    online.fetchBuyState(mint, user, TOKEN_2022_PROGRAM_ID),
  ]);
  const solAmount = new BN(Math.round(sol * LAMPORTS_PER_SOL));
  const amount = getBuyTokenAmountFromSolAmount({
    global,
    feeConfig,
    mintSupply: state.bondingCurve.tokenTotalSupply,
    bondingCurve: state.bondingCurve,
    amount: solAmount,
    quoteMint: NATIVE_MINT,
  });
  return withBudget(BUY_COMPUTE_UNITS, await PUMP_SDK.buyInstructions({
    global,
    ...state,
    mint,
    user,
    amount,
    solAmount,
    slippage: FIRST_BUY_SLIPPAGE_PERCENT,
    tokenProgram: TOKEN_2022_PROGRAM_ID,
  }));
}

function explain(problem: string): string {
  if (/TooMuchSolRequired/i.test(problem)) return "The price moved too much while you were approving.";
  if (/insufficient|InvalidAccountForFee|AccountNotFound|0x1\b|"Custom":1\b/i.test(problem)) return "Your wallet doesn't have enough SOL for this.";
  if (/blockhash not found|block height exceeded|expired/i.test(problem)) return "The approval took too long, so the network's time limit ran out. Please try again.";
  return `Solana refused the transaction (${problem.replace(/\s+/g, " ").slice(0, 140)}).`;
}

/** Rehearse on the network before asking the wallet, so nobody is asked to approve something that would fail. */
export async function rehearse(connection: Connection, payer: PublicKey, instructions: TransactionInstruction[]) {
  const { blockhash } = await connection.getLatestBlockhash();
  const transaction = new Transaction({ feePayer: payer, recentBlockhash: blockhash }).add(...instructions);
  const { value } = await connection.simulateTransaction(new VersionedTransaction(transaction.compileMessage()), {
    sigVerify: false,
    replaceRecentBlockhash: true,
  });
  if (value.err) throw new LaunchStepError(explain(`${JSON.stringify(value.err)} ${(value.logs || []).filter((line) => /error|insufficient/i.test(line)).join(" ")}`));
}

/** Rehearse, let the wallet sign first, add any extra signature, then send. */
export async function signAndSend(
  connection: Connection,
  payer: PublicKey,
  instructions: TransactionInstruction[],
  signTransaction: SignTransaction,
  extraSigner?: Keypair,
): Promise<{ signature: string; lastValidBlockHeight: number }> {
  await rehearse(connection, payer, instructions);
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash();
  const signed = await signTransaction(new Transaction({ feePayer: payer, blockhash, lastValidBlockHeight }).add(...instructions));
  // The wallet may add its own safety checks, so this signature has to come after the wallet's.
  if (extraSigner) signed.partialSign(extraSigner);
  const raw = signed.serialize();
  try {
    return { signature: await connection.sendRawTransaction(raw, { maxRetries: 5 }), lastValidBlockHeight };
  } catch (caught) {
    if (!(caught instanceof SendTransactionError)) {
      throw new LaunchStepError("The connection dropped while sending, so it may or may not have gone through.", true);
    }
    throw new LaunchStepError(explain(String((caught as Error)?.message || caught)));
  }
}

export async function waitForConfirmation(connection: Connection, signature: string, lastValidBlockHeight: number, pauseMs = 1500) {
  let missed = 0;
  for (;;) {
    try {
      const { value } = await connection.getSignatureStatuses([signature]);
      const status = value[0];
      if (status?.err) throw new LaunchStepError("The transaction failed on Solana.");
      if (status?.confirmationStatus === "confirmed" || status?.confirmationStatus === "finalized") return;
      if (!status && (await connection.getBlockHeight()) > lastValidBlockHeight) {
        throw new LaunchStepError("The network didn't confirm the transaction in time.");
      }
      missed = 0;
    } catch (caught) {
      // It has already been sent, so one dropped status check must not be reported as a failed launch.
      if (caught instanceof LaunchStepError || (missed += 1) >= 8) throw caught;
    }
    await new Promise((resolve) => setTimeout(resolve, pauseMs));
  }
}
