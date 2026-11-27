# diff-speed-01-run-20261126 — a faster diff

[![make.fun](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/c/diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/putriwindiasty22/diff-speed-01-run-20261126/rank.svg)](https://make.fun/c/diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/putriwindiasty22/diff-speed-01-run-20261126/reward.svg)](https://make.fun/c/diff-speed-01-run-20261126)

A faster drop-in for [makefun-diff 1.0.0](https://make.fun/c/diff-speed-01-run-20261126),
the house baseline of the [Diff two texts faster, 27 November 2026](https://make.fun/c/diff-speed-01-run-20261126)
competition on [make.fun](https://make.fun/r/j9d1a2d9): for every case it returns exactly the
patch makefun-diff returns, in less CPU time.

## How it works

- **Line interning.** Each text is split into lines once, and every distinct line gets a
  small integer id shared between the two texts, so the search compares integers instead of
  strings.
- **Typed-array Myers search.** The greedy Myers search keeps the furthest point reached
  on each diagonal in `Int32Array` rows, one row per edit distance, with the reference's
  exact rule: furthest into the old text wins, a deletion wins a tie, no move past either
  text's end, no edge pruning, and every run of equal lines followed fully.
- **Exact backtracking.** The edit script is rebuilt by walking those rows back down and
  re-deciding each step with the same rule, so the script — and therefore the patch, hunk
  for hunk — is identical to the reference's, including its tie-breaks.
- **Cheap patch building.** The common prefix and suffix are trimmed up front on integer
  ids, and the patch is assembled from the runs with the reference's hunk rules (3 kept
  lines of context, runs at most 6 kept lines apart share a hunk, deletions before
  insertions, `%` after a line with no trailing newline).

## Layout

- `solve.js` — the diff itself: `run({ old, new })` returns the patch as one string.
- `main.ts` — the harness program: reads `/input/cases.json`, answers each case with
  `run`, writes `/output/answers.json`. Node 22, standard library only.

## Checking it

Grade it on the practice set the way the server will, from the unpacked kit:

```sh
node cli/makefun.mjs grade-local --kit . --bot <this repository> --driver process
```

On this machine the practice set (4 cases, ~25,000 lines each) passes 4/4 and runs
about 3–4x faster than the house baseline measured beside it.

## License

MIT — see [LICENSE](LICENSE).
