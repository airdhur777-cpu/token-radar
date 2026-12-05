# Token Radar

[![make.fun token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/c/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/airdhur777-cpu/token-radar/rank.svg)](https://make.fun/c/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/airdhur777-cpu/token-radar/reward.svg)](https://make.fun/c/token-radar-01)

A token launch radar for the [make.fun token-radar-01 bounty](https://make.fun/c/token-radar-01):
it reads the sealed DefiLlama snapshot, finds the protocols that record no token yet, ranks
them by the value a launch would carry if their record stayed as it is, and gives every one a
concrete farm plan.

## The model

No name is ever special-cased; one function prices every row from the snapshot's own figures:

```
implied_value_usd = round(TVL x category multiple x growth factor x maturity factor)
```

- **Category multiple** — protocols whose token already trades reveal what the market pays
  for a dollar of TVL in their category (`mcap_usd / tvl_usd`). Each category's multiple is
  the median ratio of its traded protocols, shrunk toward the snapshot-wide median with a
  prior weight of 8 phantom comparables and clamped to [0.03, 2.00]. A category with no
  traded protocol is priced on the global median.
- **Growth factor** — `1 + 0.30 x clamp(change_7d, -50, +100) / 100`; unreported is neutral.
- **Maturity factor** — ramps from 0.80 for a brand-new listing to 1.00 at four years of
  tokenless operation; an unknown listing day assumes two years.

The board covers every protocol on the snapshot's watchlist and adds the pre-token protocols
below the floor that are not wrapped, staked, bridged or exchange products of a tokenised
one. Protocols that already trade are never ranked; the dashboard shows them apart, at
market value, as the comparables the multiples rest on.

## Run it

Node 22.18 or later, standard library only:

```
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <dir holding snapshot.json>
```

It writes `board.json`, `data.js`, `dashboard/`, `screenshots/` and `dossier.json` (built
with `vendor/makefun-board.ts`) into the output directory. The dashboard is a static page —
open `dashboard/index.html` with `data.js` beside its parent directory; it needs no network.

## Layout

- `main.ts` — the program: snapshot in, board and dashboard out.
- `lib/model.ts` — the value model, the board builder and the farm plans.
- `vendor/makefun-board.ts` — the vendored make.fun dossier library.
- `dashboard/` — the static page (board, detail views, filters, method).
- `screenshots/` — the board, a protocol detail view and a filtered view.

## License

MIT — see `LICENSE`.
