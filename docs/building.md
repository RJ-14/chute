# Building Chute

Chute is open source, so you can make the newest version yourself, for free, on Windows, macOS and Linux. It takes some developer tools and some time in a terminal, mostly waiting for downloads.

**Rather skip this?** [Get the newest version ready to install](https://chute.omnisyncfi.nl/get) for **$1.99**, less than a cup of tea. It covers a little of the work, hardware and subscriptions behind Chute.

## What you need

- [Node.js](https://nodejs.org) 24 or 26
- [pnpm](https://pnpm.io/installation) 10 or later
- [Git](https://git-scm.com)
- A few GB of free space
- On macOS 13 or later, the Xcode Command Line Tools: `xcode-select --install`

Build each app on its own system: the Mac app contains a part written in Swift that only a Mac can make.

## Get the code

```bash
git clone https://github.com/RJ-14/chute.git
cd chute
pnpm install
```

This is the newest version, and also what is being worked on. If something is broken, try again a day later or [tell us](https://github.com/RJ-14/chute/issues).

## Windows

```bash
pnpm package:win
```

You find an installer (`-setup.exe`) and a version that needs no installation (`-portable.exe`) in `release/`. They are not signed, so Windows may warn about an unknown publisher on another computer.

## Linux

```bash
pnpm package:linux
```

You find an `.AppImage` and a `.deb` in `release/`. To click, type and read the screen, Chute uses a few tools of your system; the [readme](../README.md#build-it-yourself) lists them.

## macOS

```bash
CSC_IDENTITY_AUTO_DISCOVERY=false pnpm package:mac
```

You find a `.dmg` for Apple silicon (`arm64`) and one for Intel (`x64`) in `release/`. Then:

1. Drag Chute to Applications and open it.
2. Allow **Accessibility** and **Screen Recording** in *System Settings → Privacy & Security*, and start Chute again.
3. On another Mac, macOS may call the app damaged, because Apple has not signed it. Run `xattr -cr /Applications/Chute.app` there once.

macOS sees every build of your own as a new app. After each one, remove Chute from both permission lists and allow it again.

## Keeping it up to date

An app you built does not update itself. Get the new code and build again:

```bash
git pull
pnpm install
```

## When it does not work

- **Electron is missing.** Run `node scripts/ensure-electron.mjs`.
- **`xcrun: error` on a Mac.** The Command Line Tools are missing or older than macOS: run `xcode-select --install`.
- **It opens but does not click.** Chute starts in preview. On a Mac, also check both permissions.
- **Something else.** Run `pnpm typecheck` and `pnpm test`, and [tell us what they say](https://github.com/RJ-14/chute/issues).
