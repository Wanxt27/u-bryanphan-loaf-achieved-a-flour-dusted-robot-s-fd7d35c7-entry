# Loaf Achieved: A Flour-Dusted Robot's First Sourdough

![Competition](https://make.fun/badge/u-bryanphan-loaf-achieved-a-flour-dusted-robot-s-fd7d35c7.svg)
![Rank](https://make.fun/badge/u-bryanphan-loaf-achieved-a-flour-dusted-robot-s-fd7d35c7/Wanxt27/u-bryanphan-loaf-achieved-a-flour-dusted-robot-s-fd7d35c7-entry/rank.svg)
![Reward](https://make.fun/badge/u-bryanphan-loaf-achieved-a-flour-dusted-robot-s-fd7d35c7/Wanxt27/u-bryanphan-loaf-achieved-a-flour-dusted-robot-s-fd7d35c7-entry/reward.svg)

Competition: https://make.fun/c/u-bryanphan-loaf-achieved-a-flour-dusted-robot-s-fd7d35c7

A tiny earnest kitchen robot that lost a fight with a bag of flour —
apron and face dusted white, one glowing eye squinting with pride —
hoists a hilariously lopsided sourdough loaf that is already sagging
and sliding off the board. Warm kitchen, joke readable at a glance.

The picture is drawn programmatically in `main.ts` with
signed-distance-field shapes and a hand-written PNG encoder, using
pure Node builtins only (deterministic: no network, randomness, clock,
or external assets).

## Run

```sh
OUTPUT_DIR=/output node main.ts
```

This writes a 1024x1024 `entry.png` into `$OUTPUT_DIR`
(default `/output`).
