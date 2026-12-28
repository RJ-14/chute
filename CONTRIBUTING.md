# Contributing to Chute

Contributions, bug reports, native OS driver improvements, and provider adapters are welcome!

## Development Setup

```bash
git clone https://github.com/RJ-14/chute.git
cd chute
pnpm install
pnpm dev
```

## Verification Before Opening a PR

```bash
pnpm typecheck
pnpm test
pnpm build
```

## Keep the Guide Right

A change that adds, alters or removes a feature or setting changes [docs/guide.md](docs/guide.md) too. The tests check that every setting, page, action and tool is in it. `node scripts/whats-new.mjs 0.8.0` lists what a version brings.

## Areas Where Help Is Most Impactful

- **Native OS Drivers**: Faster native screen capture (`DXGI` / `ScreenCaptureKit` / `PipeWire`) and accessibility tree adapters in `src/main/os/`.
- **Realtime Audio/Video Streaming**: Native WebSocket audio/video pipelines for Gemini Live and OpenAI Realtime.
- **Linux Wayland & macOS Testing**: Improving permissions flows and Wayland portal integration.
