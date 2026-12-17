# YouTube tab data contract

The contract for the Organic Social YouTube tab. It holds the 50 elements of the outline dashboard (the A Place for Mom
YouTube Performance Report in Dash, exported as PDF and xlsx on 2026-12-14) and the Dash answers and drawn values behind
them. Spec: `docs/superpowers/specs/2026-12-14-youtube-tab-design.md`, section 4.8.

- **Source of truth:** `lib/organic-social/youtube/contract.ts`. Every file here except this README is generated from it by
  `npx tsx scripts/gen-youtube-contract.ts`, and `lib/organic-social/youtube/contract-yaml.test.ts` fails if they drift.
- **Enforced at runtime** by `lib/organic-social/youtube/gate.ts` on every answer, before a part draws it. A violation shows
  that part's error card, logs `[organic-social] youtube contract violation` with the element, field and rule, and is never
  locked. contract-core is Python and cannot run in the app, so these files are a copy for linting, not the gate.
- **What is here:** `schemas/youtube/outline` lists the 50 elements in order. The five with `removed` are not drawn. The
  four tiles among them stay in the tiles request, so no stored month's key moves. `schemas/dash/*` are the three raw Dash
  answers (tiles, daily graphs, posts), open on extra keys. `schemas/youtube/*` are the three drawn shapes (a tile, a graph
  day, a video), closed.
- **Rules a JSON schema cannot hold** are in the gate and named in each raw file's note: the brand checked is the brand
  asked for, a graph holds the metric asked for and only days inside the month, dates are real days, and the videos come
  most viewed first.
- **No numbers.** This folder is in a public repo: element names, Dash metric names and rules only, never a client number or
  a brand id.
- **Changing it:** edit `contract.ts`, bump `CONTRACT_VERSION` when a shape changes (it is part of every YouTube lock key,
  so stored months then recapture), run the generator, commit both.
