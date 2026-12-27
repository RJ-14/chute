# One look: README and website follow the app

**Why:** someone who goes from GitHub to the website to the app should feel they are in the same place. The app and the website set the style; the README and the logo are behind.

**Approaches**
- *README follows the website, pictures drawn by the app's own components (chosen).* They can be taken again after every change of the interface.
- *Screenshots by hand.* Less to build, but that is how the README came to show v0.6.0.
- *Only colours and badges.* Leaves the sales language and the old pictures.

**Design**
- The Chute Pilot orb is the logo of the README and the website (browser tab, home screen). The app and installer icon stay as they are.
- The README opens with the sky, the orb, "Tell your computer what to do." and the bar. No badges, no emoji.
- Its order is that of the website: What it does, How it listens, Who decides, What it learns, Download, Before you jump. Models, keys, building and scripts come after that. No facts are lost.
- Pictures show the real components with made-up data, on the sky of the website.
- The website keeps its layout, sky and text. Only small details in the demo cards change to what the app draws.

**Not part of this:** the app itself, its icon, new pages, putting the website live.

## Plan

- [x] `website/build.mjs` writes `assets/logo.svg` (also to `docs/assets/`) from `ChuteOrb`; `tests/website.test.ts` checks both are that orb and not the old logo.
- [x] `website/src/site.css`: the mark of a running step has a dot, as in `RunCard`; "Once more" is a quiet button.
- [x] `website/pictures/`: scenes with `HudApp` and `OverlayApp`; `pnpm pictures` takes them with Electron and writes `docs/assets/*.png`, `apple-touch-icon.png` and `favicon.ico`.
- [x] `README.md` rewritten; a test checks that its pictures and headings exist.
- [x] `pnpm typecheck`, `pnpm test`, and a look at every picture, the website and the README as GitHub draws it.
