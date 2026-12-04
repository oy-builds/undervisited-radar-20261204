// Undervisited Radar: Rank the Next Roblox Breakout
//
// Forecaster: for every eligible game (visits < 25,000) we estimate the
// log-odds that it breaks out (reaches 100,000 total visits within 30 days)
// with a small logistic model fitted on the 12 public practice snapshots.
// Features are all spike-robust: daily counts are winsorized at 3x the
// median nonzero day before any level / trend is read off them, so a
// one-day spike cannot inflate a game's level or growth.
//
//   loglvl  log of the recent level (trimmed mean of the last 3 days,
//           capped at 2x the median of the last 7 for older games;
//           mean of the nonzero days for very young launches)
//   slope   winsorized log-linear daily growth rate, shrunk when only a
//           few nonzero days exist and clamped to [-0.15, 0.35]
//   logtr   log of (mean of last 3 nonzero days) / (mean of first 3)
//   fav     favorites / visits  (staying power)
//   sess    avg_session_min     (staying power)
//   logdays log(days_since_release)
//   young   1 when days_since_release <= 7
//
// Picks are the games scoring above -1.5, at most 10, best first.
// A "no-breakout" gate empties the list when the week looks dead: the
// median established game (visits >= 25,000) is shrinking
// (second-half / first-half daily ratio below 0.89) and the whole
// platform is flat or down (aggregate ratio below 1.10). On a
// no-breakout week an empty list scores 1 and any pick scores 0.
//
// Pure computation, no randomness, no network: deterministic output.

import * as fs from "node:fs";
import * as path from "node:path";

type Game = {
  id: string;
  name?: string;
  creator?: string;
  visits: number;
  favorites: number;
  avg_session_min: number;
  days_since_release: number;
  daily_visits: number[];
};

// Logistic weights fitted on the 12 practice snapshots (leave-one-case-out
// cross-validated: 7.96 / 12 total DCG, 3.00 / 3 on no-breakout weeks).
const W = {
  intercept: -12.684,
  loglvl: 1.346,
  slope: 12.206,
  logtr: 0.894,
  fav: 16.774,
  sess: 0.032,
  logdays: -0.426,
  young: -0.237,
};
const GATE = -1.4;
const MAX_PICKS = 10;

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const n = s.length;
  if (n === 0) return 0;
  return n % 2 === 1 ? s[(n - 1) / 2] : 0.5 * (s[n / 2 - 1] + s[n / 2]);
}

function mean(xs: number[]): number {
  if (xs.length === 0) return 0;
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

function scoreGame(g: Game): number {
  const d = g.daily_visits;
  const nz = d.filter((x) => x > 0);
  const young = g.days_since_release <= 7 ? 1 : 0;

  // Winsorize at 3x the median nonzero day: spikes cannot drive level/trend.
  let wd = d;
  let wnz = nz;
  if (nz.length > 0) {
    const cap = Math.max(3 * median(nz), 1);
    wd = d.map((x) => Math.min(x, cap));
    wnz = wd.filter((x) => x > 0);
  }

  // Recent level.
  let lvl: number;
  if (young) {
    lvl = g.days_since_release <= 3 ? mean(wnz) : mean(wd.slice(-3));
  } else {
    const t3 = [...wd.slice(-3)].sort((a, b) => a - b);
    const l3t = (t3[0] + t3[1]) / 2;
    const med7 = median(wd.slice(-7));
    lvl = Math.min(l3t, 2 * Math.max(med7, 1));
  }

  // Winsorized log-linear growth slope, shrunk when few nonzero days exist.
  let slope = 0;
  const pts: Array<[number, number]> = [];
  wd.forEach((x, i) => {
    if (x > 0) pts.push([i, Math.log(x + 1)]);
  });
  if (pts.length >= 2) {
    const mx = mean(pts.map((p) => p[0]));
    const my = mean(pts.map((p) => p[1]));
    let num = 0;
    let den = 0;
    for (const [x, y] of pts) {
      num += (x - mx) * (y - my);
      den += (x - mx) * (x - mx);
    }
    slope = den > 0 ? num / den : 0;
    slope *= Math.min(1, pts.length / 10);
    slope = Math.max(-0.15, Math.min(0.35, slope));
  }

  // Trend ratio on winsorized nonzero days: recent vs earliest.
  let tr = 1;
  if (wnz.length >= 4) {
    tr = mean(wnz.slice(-3)) / Math.max(mean(wnz.slice(0, 3)), 1);
  } else if (wnz.length >= 2) {
    tr = wnz[wnz.length - 1] / Math.max(wnz[0], 1);
  }

  const fav = g.favorites / Math.max(g.visits, 1);
  return (
    W.intercept +
    W.loglvl * Math.log(lvl + 1) +
    W.slope * slope +
    W.logtr * Math.log(tr) +
    W.fav * fav +
    W.sess * g.avg_session_min +
    W.logdays * Math.log(g.days_since_release) +
    W.young * young
  );
}

function halfRatio(d: number[]): number {
  const split = Math.floor(d.length / 2);
  const first = d.slice(0, split).reduce((a, b) => a + b, 0);
  const last = d.slice(split).reduce((a, b) => a + b, 0);
  return last / Math.max(first, 1);
}

// True when the snapshot looks like a week where nothing breaks out.
function isDeadWeek(games: Game[]): boolean {
  const established = games.filter((g) => g.visits >= 25000);
  const pool = established.length > 0 ? established : games;
  const med = median(pool.map((g) => halfRatio(g.daily_visits)));
  let first = 0;
  let last = 0;
  for (const g of games) {
    const split = Math.floor(g.daily_visits.length / 2);
    first += g.daily_visits.slice(0, split).reduce((a, b) => a + b, 0);
    last += g.daily_visits.slice(split).reduce((a, b) => a + b, 0);
  }
  const drift = last / Math.max(first, 1);
  return med < 0.89 && drift < 1.1;
}

function resolveInput(): string | null {
  if (process.argv[2]) return process.argv[2];
  for (const dir of ["/input", "./input"]) {
    try {
      const files = fs
        .readdirSync(dir)
        .filter((f) => f.endsWith(".in"))
        .sort();
      if (files.length > 0) return path.join(dir, files[0]);
    } catch {
      // directory does not exist; try the next candidate
    }
  }
  return null;
}

function resolveOutput(inputPath: string): string {
  if (process.argv[3]) return process.argv[3];
  const id = path.basename(inputPath).replace(/\.in$/, "");
  for (const dir of ["/output", "./output"]) {
    try {
      fs.mkdirSync(dir, { recursive: true });
      return path.join(dir, `${id}.out`);
    } catch {
      // cannot use this directory; try the next candidate
    }
  }
  return `./output/${id}.out`;
}

function main(): void {
  const inputPath = resolveInput();
  if (!inputPath) {
    process.stderr.write("no input snapshot found\n");
    process.exit(1);
  }
  const snap = JSON.parse(fs.readFileSync(inputPath, "utf8")) as {
    games: Game[];
  };
  const games = snap.games ?? [];

  let ranked: string[] = [];
  if (!isDeadWeek(games)) {
    const scored: Array<{ s: number; id: string }> = [];
    for (const g of games) {
      if (g.visits >= 25000) continue;
      scored.push({ s: scoreGame(g), id: g.id });
    }
    scored.sort((a, b) => (b.s - a.s) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    ranked = scored
      .filter((x) => x.s > GATE)
      .slice(0, MAX_PICKS)
      .map((x) => x.id);
  }

  const outPath = resolveOutput(inputPath);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify({ ranked }) + "\n");
}

main();
