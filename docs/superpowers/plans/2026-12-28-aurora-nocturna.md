# Aurora Nocturna — scoped optional dark appearance
Baseline production source 0e6a2980. Research: [Apple HIG Dark Mode](https://developer.apple.com/design/human-interface-guidelines/dark-mode), [Materials](https://developer.apple.com/design/human-interface-guidelines/materials), [Color](https://developer.apple.com/design/human-interface-guidelines/color/), [WWDC25 Liquid Glass](https://developer.apple.com/videos/play/wwdc2025/219/). Adapt elevated neutral night surfaces and semantic contrast to our existing optical glass; no Apple assets/native shader.

## Phase A: domain and user preference
- Add `scheme: light | dark | system` to local, verified-owner v2 preferences. Parse missing/invalid to light: current default and v1 material fallback unchanged. Explicit system following is live, including uncommitted draft; cancel, reset, route change/logout, account switch restore correct state. No Profile DB, export payload, service or external network.
- Preserve independent mode (automatic/glass/solid), palette, custom hex seed, shape/density/film.
- Nocturnal palette uses base, raised panel, input/tint, optical hue clouds and lightened semantic accent. Test action/foreground/muted/destructive contrast ≥4.6, controls ≥3, worst-case 84% chrome over white using conservative max-channel ceiling; 4096-grid seed sweep. No inversion of images.

## Phase B: scoped rendering audit
- `nocturna.css` loaded after Prisma, only `html[data-ne-scheme=dark]` activated by verified account. Current light styling remains untouched. Theme tokens plus explicit responsibility for older hardcoded navigation/hero/section/input/calendar/chat/select/menu/notification/dialog/toast styles. Keep glass filters bounded to chrome; content elevated, not nested blur. Preserve intentional art (album paper, book covers, media) in its authored colors.
- OS reduced transparency and solid material must override light legacy important rules; forced colors remain system Canvas/Highlight; printable output uses light paper.
- Previously audited hardcodes in prisma.css/styles.css include hub art, hero clock, focus/disabled native fields, gold text, calendar selected day, legacy solid backgrounds, segmented state; test actual routes because specificity and unknown fixed color components can still leave light islands.
- Risks: CSS legacy selectors, local artwork with their own fixed ink, gradients and opacity cannot be fully inferred from static palette math; browser computed style + actual screenshot audit is required. Existing light regressions are release gates. Dark appearance is not considered production-ready just because phase A tests pass.

## Phase C: actual browser acceptance
- `qa/browser-nocturna.cjs` with loopback mock; old v2 account light even OS dark, draft/cancel/apply/reload, opted-in system live changes, explicit dark on OS light, solid/reduced mode, custom seeds, cross-account/logout/reset.
- Dark matrix for all 41 real routes at 390 / 1366. Collect hardcoded pale surface diagnostics, actual opaque button contrast; no overflow/pageerrors/backend writes/unknown network. Use actual 280 DIP DPR4 text200 native context on menu, calendar form, controls and close; inspect mobile and desktop captures. Bright/light art exceptions only when intentional and legible.
- Run existing light 15/15 suite + integral/DPI/text/touch regression. No partial dark release; if broad audit identifies issues, complete fixes before publishing.
