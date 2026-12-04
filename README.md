[![make.fun](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4.svg)](https://make.fun/c/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)
[![Rank](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/oy-builds/undervisited-radar-20261204/rank.svg)](https://make.fun/c/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)
[![Reward](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/oy-builds/undervisited-radar-20261204/reward.svg)](https://make.fun/c/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)

# Undervisited Radar — Rank the Next Roblox Breakout

A forecaster that reads one snapshot of Roblox game records and writes a
ranked shortlist (at most 10) of the eligible games (under 25,000 visits)
most likely to pass 100,000 visits within the next 30 days.

## How it works

Each eligible game gets a breakout log-odds score from a small logistic
model fitted on the 12 public practice snapshots (leave-one-case-out
cross-validated: 7.96 / 12 total DCG on practice, 3.00 / 3 on the
no-breakout weeks). All features are spike-robust: daily visit counts are
winsorized at 3× the median nonzero day before any level or trend is read
off them, so a one-day spike cannot inflate a game's level or growth.

Features per game:

- **recent level** — trimmed mean of the last 3 days, capped at 2× the
  median of the last 7 for older games; mean of the nonzero days for very
  young launches
- **growth slope** — winsorized log-linear daily growth rate, shrunk when
  only a few nonzero days exist, clamped to [-0.15, 0.35]
- **trend ratio** — recent nonzero days vs earliest nonzero days
- **favorites share** and **average session length** — staying power
- **days since release** and a young-launch flag

Games scoring above the gate are ranked best-first, at most 10.

A **no-breakout gate** empties the list when the week looks dead: the
median established game (≥ 25,000 visits) is shrinking and the whole
platform is flat or down. On a no-breakout week an empty list scores 1
and any pick scores 0, so guessing there is worse than saying nothing.

## Run

```sh
node main.ts /input/<id>.in /output/<id>.out
```

With no arguments it finds the single `*.in` file under `/input` (or
`./input`) and writes `/output/<id>.out`. Pure computation, no network,
no randomness — two runs write byte-identical output. Runs in well under
the 2-second cap per case.

## License

MIT — see `LICENSE`.
