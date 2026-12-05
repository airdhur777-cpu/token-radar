// Token Radar's model: one sealed DefiLlama snapshot in, one ranked board out.
//
// The board ranks protocols that record no token by the value a launch would carry if the
// protocol's record stayed as it is. The value is anchored to the snapshot itself, never to a
// hand-written list of names:
//
//   1. Category multiple. Protocols whose token already trades reveal what the market pays for
//      a dollar of TVL in their category: ratio = mcap_usd / tvl_usd. Each category's multiple
//      is the median ratio of its tokenised protocols, shrunk toward the snapshot-wide median
//      with a prior weight of 8 comparables, then clamped to [0.03, 2.00]. A category with one
//      wild comparable barely moves; a category with fifteen speaks for itself.
//   2. Growth. change_7d, clamped to [-50, +100] percent, scales the anchor by
//      1 + 0.30 x growth / 100: a protocol adding TVL is worth more than one bleeding it,
//      but one week never doubles a launch value. Unreported growth is neutral.
//   3. Maturity. A protocol that has run longer with no token has a record a launch can be
//      priced on: the factor ramps from 0.80 for a brand-new listing to 1.00 at four years.
//
//   implied_value_usd = round(tvl_usd x category_multiple x growth_factor x maturity_factor)
//
// Coverage: every watchlist slug is ranked (the floor), plus every other protocol that records
// no token and is not a wrapped, staked, bridged or exchange product of a tokenised one and not
// a versioned pool of another protocol (the early radar). Protocols whose token already trades
// are never ranked; they are shown apart, at the market's own values, as the comparables.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's version label: the dashboard names it and the board's rows carry its inputs. */
export const MODEL_VERSION = 'radar-2';

/** Prior weight, in phantom comparables, pulling a category's median toward the global one. */
export const PRIOR_WEIGHT = 8;
/** A category multiple never leaves this band, however the comparables trade. */
export const MULTIPLE_MIN = 0.03;
export const MULTIPLE_MAX = 2.0;
/** How much one week of TVL growth may move a launch value. */
export const GROWTH_WEIGHT = 0.3;
export const GROWTH_FLOOR = -50;
export const GROWTH_CAP = 100;
/** Maturity ramps from MATURITY_BASE to 1.00 over MATURITY_DAYS of tokenless operation. */
export const MATURITY_BASE = 0.8;
export const MATURITY_DAYS = 1460;
/** Age assumed when DefiLlama names no listing day: two years, the ramp's midpoint. */
export const UNKNOWN_AGE_DAYS = 730;

/** One category's anchor: the multiple, the comparables behind it, and its raw median. */
export interface CategoryAnchor {
  category: string;
  multiple: number;
  raw_median: number;
  comps: number;
}

/** A comparable that already trades: the evidence a category's multiple rests on. */
export interface Comparable {
  slug: string;
  name: string;
  symbol: string | null;
  mcap_usd: number;
  tvl_usd: number;
  ratio: number;
}

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  watchlist: boolean;
  age_days: number | null;
  implied_value_usd: number;
  model: {
    category_multiple: number;
    category_comps: number;
    growth_pct: number | null;
    growth_multiplier: number;
    maturity_multiplier: number;
  };
  farm_steps: string[];
}

/** The dashboard's view of one ranked row: the board row plus its rationale and comparables. */
export interface RadarRow extends BoardRow {
  rationale: string;
}

/** A protocol whose token already trades, shown apart at the market's own value. */
export interface LiveRow {
  slug: string;
  name: string;
  symbol: string | null;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number;
  change_7d: number | null;
}

/** Everything the dashboard renders, from the snapshot. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  model: {
    prior_weight: number;
    multiple_min: number;
    multiple_max: number;
    growth_weight: number;
    growth_floor: number;
    growth_cap: number;
    maturity_base: number;
    maturity_days: number;
    global_multiple: number;
    global_comps: number;
  };
  anchors: CategoryAnchor[];
  comparables: Record<string, Comparable[]>;
  counts: {
    protocols: number;
    watchlist: number;
    board: number;
    early: number;
    live: number;
  };
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const bySlugAsc = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** A whole day count from listed_at to as_of, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Whether a protocol records no token at all: no market cap, no CoinGecko id, no symbol. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Categories that are products of a tokenised parent, not launches of their own. */
const PRODUCT_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
/** Exchange names a product may not begin with. */
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
const PRODUCT_WORD = /\b(wrapped|staked|staking)\b/i;

/**
 * Whether a pre-token protocol is a wrapped, staked, bridged or exchange product of a protocol
 * whose token already trades: the same exclusions the house's watchlist rule states, applied to
 * the board's early rows so a product is never ranked as a launch of its own.
 */
export function isProduct(p: SnapshotProtocol): boolean {
  if (p.category !== null && PRODUCT_CATEGORIES.has(p.category)) return true;
  if (PRODUCT_WORD.test(p.name)) return true;
  return EXCHANGE_PREFIXES.some((e) => p.name.startsWith(e));
}

/** Whether the board may rank a protocol: pre-token, not a product, not a versioned pool. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && !isProduct(p) && !VERSIONED.test(p.name);
}

/** The median of a non-empty list of numbers. */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** The snapshot-wide anchor: the median mcap/TVL ratio over every protocol that trades. */
export function globalAnchor(snapshot: Snapshot): { multiple: number; comps: number } {
  const ratios: number[] = [];
  for (const p of snapshot.protocols) {
    if (!isPreToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0) ratios.push(p.mcap_usd / p.tvl_usd);
  }
  return { multiple: ratios.length > 0 ? median(ratios) : 0.2, comps: ratios.length };
}

/**
 * Every category's anchor: the median ratio of its tokenised protocols, shrunk toward the
 * global median by PRIOR_WEIGHT phantom comparables and clamped to the model's band.
 */
export function categoryAnchors(snapshot: Snapshot): Map<string, CategoryAnchor> {
  const global = globalAnchor(snapshot);
  const ratiosByCategory = new Map<string, number[]>();
  for (const p of snapshot.protocols) {
    if (isPreToken(p) || p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    const key = p.category ?? 'Uncategorised';
    const list = ratiosByCategory.get(key) ?? [];
    list.push(p.mcap_usd / p.tvl_usd);
    ratiosByCategory.set(key, list);
  }
  const anchors = new Map<string, CategoryAnchor>();
  for (const [category, ratios] of ratiosByCategory) {
    const raw = median(ratios);
    const shrunk = (ratios.length * raw + PRIOR_WEIGHT * global.multiple) / (ratios.length + PRIOR_WEIGHT);
    anchors.set(category, {
      category,
      multiple: Math.min(MULTIPLE_MAX, Math.max(MULTIPLE_MIN, shrunk)),
      raw_median: raw,
      comps: ratios.length,
    });
  }
  return anchors;
}

/** The anchor a protocol is priced on: its category's, or the global one when its category has no tokenised comparable. */
export function anchorFor(p: SnapshotProtocol, anchors: Map<string, CategoryAnchor>, global: { multiple: number; comps: number }): CategoryAnchor {
  const found = anchors.get(p.category ?? 'Uncategorised');
  if (found !== undefined) return found;
  return { category: p.category ?? 'Uncategorised', multiple: global.multiple, raw_median: global.multiple, comps: 0 };
}

/** The three factors and the implied value one protocol gets. */
export function impliedValue(
  p: SnapshotProtocol,
  asOf: string,
  anchor: CategoryAnchor,
): { implied: number; growthPct: number | null; growthMult: number; maturityMult: number; age: number | null } {
  const age = ageDays(asOf, p.listed_at);
  const growthPct = p.change_7d === null ? null : Math.min(GROWTH_CAP, Math.max(GROWTH_FLOOR, p.change_7d));
  const growthMult = growthPct === null ? 1 : 1 + (growthPct / 100) * GROWTH_WEIGHT;
  const ageForModel = age ?? UNKNOWN_AGE_DAYS;
  const maturityMult = MATURITY_BASE + (Math.min(Math.max(ageForModel, 0), MATURITY_DAYS) / MATURITY_DAYS) * (1 - MATURITY_BASE);
  const implied = Math.max(1, Math.round(p.tvl_usd * anchor.multiple * growthMult * maturityMult));
  return { implied, growthPct, growthMult, maturityMult, age };
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** What one transaction costs in gas on a chain, in plain words. */
function gasFor(chain: string): string {
  if (chain === 'Ethereum') return 'about $3 to $10 of ETH for gas';
  if (chain === 'Solana') return 'under $0.10 of SOL for fees';
  if (['Base', 'Arbitrum', 'Optimism', 'BNB Chain', 'Polygon', 'Avalanche', 'Linea', 'Scroll', 'zkSync Era', 'Mantle'].includes(chain)) {
    return 'under $0.50 of gas';
  }
  return 'about $1 of gas';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 1_000_000_000) return 500;
  if (p.tvl_usd >= 250_000_000) return 250;
  if (p.tvl_usd >= 50_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's core action and its follow-up, in words a farmer can follow. */
function actionsFor(p: SnapshotProtocol, capital: number, chain: string): { core: string; deepen: string; weekly: string } {
  const c = (p.category ?? '').toLowerCase();
  const n = p.name;
  if (c.includes('dex')) {
    return {
      core: `Swap $${capital} of USDC for ETH and back in ${n}'s main pool on ${chain}, then leave $${Math.round(capital / 2)} of the pair as liquidity.`,
      deepen: `Add the liquidity position's second leg so the pair stays balanced, and keep the LP position open rather than farming in and out.`,
      weekly: `Make two swaps of about $${Math.max(10, Math.round(capital / 10))} each through ${n} so the wallet shows recurring volume, not one spike.`,
    };
  }
  if (c.includes('lend') || c.includes('collateral')) {
    return {
      core: `Supply $${capital} of USDC to ${n} on ${chain} as collateral and leave the deposit earning.`,
      deepen: `Borrow about $${Math.round(capital / 4)} of USDC against the deposit, hold it a week, then repay in full so the wallet shows a complete borrow cycle.`,
      weekly: `Top the supply up by about $${Math.max(10, Math.round(capital / 10))} or adjust the borrow once, so the position is touched every week.`,
    };
  }
  if (c.includes('cdp')) {
    return {
      core: `Open a vault in ${n} on ${chain} with $${capital} of collateral and mint a small amount of its stablecoin against it.`,
      deepen: `Deposit the minted stablecoin into ${n}'s own stability or savings module if it offers one, and keep the vault's collateral ratio comfortably above liquidation.`,
      weekly: `Check the vault's collateral ratio once a week and add collateral if the ratio drifts toward the minimum.`,
    };
  }
  if (c.includes('curator') || c.includes('allocator') || c.includes('liquidity manager')) {
    return {
      core: `Deposit $${capital} of USDC into one of ${n}'s curated vaults on ${chain} and keep the vault shares in the wallet.`,
      deepen: `Split a second $${Math.round(capital / 2)} across a different ${n} vault, so the wallet holds two of the curator's allocations, not one.`,
      weekly: `Review the vaults' allocation page once a week and note any reallocation the curator makes; move only if a vault is wound down.`,
    };
  }
  if (c.includes('derivative') || c.includes('perpetual') || c.includes('options') || c.includes('interest rate')) {
    return {
      core: `Deposit $${capital} of USDC as margin on ${n} and open one small hedged position, long and short the same asset in equal size.`,
      deepen: `Roll the hedge once so the wallet shows a second trade, keeping the position delta-neutral throughout.`,
      weekly: `Trade about $${Math.max(25, Math.round(capital / 5))} of notional a week in small hedged orders to build a steady volume record.`,
    };
  }
  if (c.includes('basis')) {
    return {
      core: `Deposit $${capital} of USDC into ${n}'s basis vault on ${chain} and hold the vault shares.`,
      deepen: `Add a second deposit of $${Math.round(capital / 2)} after two weeks, so the wallet's history shows the position being built, not placed once.`,
      weekly: `Check the vault's reported yield and share price once a week and record them in the farm log.`,
    };
  }
  if (c.includes('rwa')) {
    return {
      core: `Subscribe $${capital} to ${n}'s tokenised real-world asset on ${chain}, completing any allowlist step it asks for first.`,
      deepen: `Hold the asset through one full yield or coupon period rather than redeeming early.`,
      weekly: `Check the asset's reporting page once a week and record the yield paid in the farm log.`,
    };
  }
  if (c.includes('chain')) {
    return {
      core: `Bridge $${capital} of USDC to ${n} and hold a working balance of its gas asset.`,
      deepen: `Use two of the chain's native applications, a swap and a lending deposit, so the wallet is active beyond the bridge.`,
      weekly: `Make one transaction a week on the chain, a swap or a transfer between your own wallets, to keep the address active.`,
    };
  }
  if (c.includes('prediction')) {
    return {
      core: `Fund the account with $${capital} and place one position of about $${Math.round(capital / 5)} on a liquid, near-dated market on ${n}.`,
      deepen: `Let the first market settle, then place a second position so the account shows a settled track record.`,
      weekly: `Place one small position a week on a high-volume market rather than many on thin ones.`,
    };
  }
  if (c.includes('insurance')) {
    return {
      core: `Buy $${capital} of cover from ${n} on ${chain} for a position you actually hold, and keep the policy to expiry.`,
      deepen: `Renew or extend the cover once, so the wallet shows a second policy period.`,
      weekly: `Check the policy's status once a week; no transaction is needed while it runs.`,
    };
  }
  if (c.includes('staking') || c.includes('restak')) {
    return {
      core: `Stake $${capital} of the chain's staking asset through ${n} on ${chain} and keep the receipt token in the wallet.`,
      deepen: `Add a second stake of $${Math.round(capital / 2)} two weeks later rather than staking everything on day one.`,
      weekly: `Claim or compound any staking reward once a week, whichever ${n} offers, and record it in the farm log.`,
    };
  }
  if (c.includes('payment')) {
    return {
      core: `Register with ${n}, fund $${capital}, and make one real payment or transfer through it.`,
      deepen: `Make a second payment to a different counterparty so the account shows ordinary use, not a single test.`,
      weekly: `Route one ordinary payment a week through ${n} instead of your usual rail.`,
    };
  }
  if (c.includes('leveraged farm') || c === 'farm') {
    return {
      core: `Open a small leveraged farm in ${n} on ${chain} with $${capital} of equity, at the lowest leverage it offers.`,
      deepen: `Rebalance the position once so its health factor stays well above the liquidation line.`,
      weekly: `Check the position's health factor twice a week; leveraged positions are the ones that die quietly.`,
    };
  }
  if (c.includes('index')) {
    return {
      core: `Mint $${capital} of ${n}'s index set on ${chain} and hold the index token.`,
      deepen: `Hold through one rebalance so the wallet's history spans the set's own cycle.`,
      weekly: `Check the set's composition page once a week; no transaction is needed while you hold.`,
    };
  }
  if (c.includes('privacy')) {
    return {
      core: `Deposit $${capital} into ${n}'s private pool on ${chain} and keep the note or credential it issues.`,
      deepen: `Make one private transfer to a second wallet you control, following ${n}'s own guide for the amounts it supports.`,
      weekly: `Make one small shielded transaction a week so the wallet shows steady, ordinary use.`,
    };
  }
  return {
    core: `Deposit $${capital} of USDC into ${n}'s main product on ${chain} and keep the position open.`,
    deepen: `Add a second, smaller deposit of $${Math.round(capital / 2)} two weeks later, so the wallet's history shows the position being built.`,
    weekly: `Use ${n}'s core product once a week, a deposit, a swap or a vote, in the way its own documentation describes.`,
  };
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/**
 * A protocol's farm plan: six steps, each an action with a cost and a time, derived from the
 * protocol's own record (category, chains, TVL, age), never from a hand-written list of names.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const gas = gasFor(chain);
  const { core, deepen, weekly } = actionsFor(p, capital, chain);
  return [
    {
      text: `Set up one fresh wallet for ${p.name} alone, fund it from your main wallet, and keep its seed phrase offline and never reused elsewhere.`,
      cost: gas,
      time: '5 minutes',
    },
    { text: core, cost: `$${capital} of capital plus ${gas}`, time: '15 minutes to set up' },
    { text: deepen, cost: 'the added capital stated, plus gas under $2 on most chains', time: '10 minutes' },
    { text: weekly, cost: 'about $2 of gas a week, less on layer-2 chains', time: '10 minutes a week' },
    {
      text: `Hold the position for at least ${hold} days so the activity spans more than one weekly snapshot, and do not empty the wallet in between.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Each week, check ${p.name}'s own site and governance forum for a points or rewards programme, claim only from links the protocol itself publishes, and log every transaction with its date in a farm log.`,
      cost: 'nothing to check, and never pay a third party to claim',
      time: '10 minutes a week',
    },
  ];
}

const fmtUsd = (n: number): string => {
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `$${Math.round(n / 1e3)}K`;
  return `$${n}`;
};

/** Why a protocol sits where it sits: two sentences built from its own figures and its anchor. */
export function rationale(p: SnapshotProtocol, anchor: CategoryAnchor, v: { growthPct: number | null; age: number | null }): string {
  const cat = p.category ?? 'Uncategorised';
  const chainText = p.chains.length === 0 ? 'no chain named' : p.chains.length === 1 ? `on ${p.chains[0]}` : `across ${p.chains.length} chains`;
  const anchorText =
    anchor.comps > 0
      ? `${cat} protocols that already trade change hands at a median of ${anchor.raw_median.toFixed(2)}x TVL across ${anchor.comps} comparable token${anchor.comps === 1 ? '' : 's'} in this snapshot, shrunk to ${anchor.multiple.toFixed(2)}x against the snapshot-wide median`
      : `no ${cat} protocol in this snapshot trades yet, so it is priced on the snapshot-wide median of token values to TVL`;
  const growthText =
    v.growthPct === null
      ? 'DefiLlama reports no seven-day TVL change for it, so growth is neutral in the model'
      : `its TVL ${v.growthPct >= 0 ? 'grew' : 'fell'} ${Math.abs(v.growthPct).toFixed(1)}% in the seven days to the snapshot`;
  const ageText =
    v.age === null
      ? 'DefiLlama names no listing day for it, so the model assumes a two-year record'
      : `it has run ${v.age} days with no token recorded`;
  return `${p.name} records no token and holds ${fmtUsd(p.tvl_usd)} of TVL ${chainText}; ${anchorText}. ${growthText[0]!.toUpperCase()}${growthText.slice(1)}, and ${ageText}.`;
}

/** The top tokenised protocols of each category, by market cap: the detail view's evidence. */
export function comparablesByCategory(snapshot: Snapshot): Record<string, Comparable[]> {
  const byCategory = new Map<string, Comparable[]>();
  for (const p of snapshot.protocols) {
    if (isPreToken(p) || p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    const key = p.category ?? 'Uncategorised';
    const list = byCategory.get(key) ?? [];
    list.push({ slug: p.slug, name: p.name, symbol: p.symbol, mcap_usd: p.mcap_usd, tvl_usd: p.tvl_usd, ratio: round4(p.mcap_usd / p.tvl_usd) });
    byCategory.set(key, list);
  }
  const out: Record<string, Comparable[]> = {};
  for (const key of [...byCategory.keys()].sort(bySlugAsc)) {
    out[key] = byCategory.get(key)!.sort((a, b) => b.mcap_usd - a.mcap_usd || bySlugAsc(a.slug, b.slug)).slice(0, 3);
  }
  return out;
}

/** The protocols whose token already trades, by market cap: shown apart, never ranked. */
export function liveRows(snapshot: Snapshot, limit = 30): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.mcap_usd !== null && p.mcap_usd > 0)
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || bySlugAsc(a.slug, b.slug))
    .slice(0, limit)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      symbol: p.symbol,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd!,
      change_7d: p.change_7d,
    }));
}

/** The ranked board: every watchlist slug, plus the early radar below and beside the floor. */
export function buildBoard(snapshot: Snapshot): BoardRow[] {
  const anchors = categoryAnchors(snapshot);
  const global = globalAnchor(snapshot);
  const watch = new Set(snapshot.watchlist);
  const chosen = snapshot.protocols.filter((p) => watch.has(p.slug) || isRankable(p));
  const scored = chosen.map((p) => {
    const anchor = anchorFor(p, anchors, global);
    const v = impliedValue(p, snapshot.as_of, anchor);
    return { p, anchor, v };
  });
  scored.sort((a, b) => b.v.implied - a.v.implied || bySlugAsc(a.p.slug, b.p.slug));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token' as const,
    watchlist: watch.has(s.p.slug),
    age_days: s.v.age,
    implied_value_usd: s.v.implied,
    model: {
      category_multiple: round4(s.anchor.multiple),
      category_comps: s.anchor.comps,
      growth_pct: s.v.growthPct === null ? null : round4(s.v.growthPct),
      growth_multiplier: round4(s.v.growthMult),
      maturity_multiplier: round4(s.v.maturityMult),
    },
    farm_steps: farmSteps(s.p, s.v.age).map(stepText),
  }));
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot);
  const anchors = categoryAnchors(snapshot);
  const global = globalAnchor(snapshot);
  const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const rows: RadarRow[] = board.map((row) => {
    const p = bySlug.get(row.slug)!;
    const anchor = anchorFor(p, anchors, global);
    return { ...row, rationale: rationale(p, anchor, { growthPct: row.model.growth_pct, age: row.age_days }) };
  });
  const anchorList = [...anchors.values()].sort((a, b) => b.comps - a.comps || bySlugAsc(a.category, b.category));
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    model: {
      prior_weight: PRIOR_WEIGHT,
      multiple_min: MULTIPLE_MIN,
      multiple_max: MULTIPLE_MAX,
      growth_weight: GROWTH_WEIGHT,
      growth_floor: GROWTH_FLOOR,
      growth_cap: GROWTH_CAP,
      maturity_base: MATURITY_BASE,
      maturity_days: MATURITY_DAYS,
      global_multiple: round4(global.multiple),
      global_comps: global.comps,
    },
    anchors: anchorList.map((a) => ({ ...a, multiple: round4(a.multiple), raw_median: round4(a.raw_median) })),
    comparables: comparablesByCategory(snapshot),
    counts: {
      protocols: snapshot.protocols.length,
      watchlist: snapshot.watchlist.length,
      board: board.length,
      early: board.filter((r) => !r.watchlist).length,
      live: snapshot.protocols.filter((p) => !isPreToken(p)).length,
    },
    rows,
    live: liveRows(snapshot),
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  if (board.length < 100 || board.length > 4000) return `the board holds ${board.length} rows, outside 100..4000`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value: a board that ranks nothing by value is not a ranking`;
  }
  const known = new Set(snapshot.protocols.map((p) => p.slug));
  for (const r of board) {
    if (!known.has(r.slug)) return `${r.slug} is not one of the snapshot's protocols`;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `${r.slug} has a farm step of ${t.length} characters`;
    }
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 100_000_000_000_000) {
      return `${r.slug} has implied value ${r.implied_value_usd}`;
    }
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
