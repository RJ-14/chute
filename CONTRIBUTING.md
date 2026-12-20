# Contributing to Freefall

Contributions, bug reports, native OS driver improvements, and provider adapters are welcome!

## Development Setup

```bash
git clone https://github.com/RJ-14/freefall.git
cd freefall
pnpm install
pnpm dev
```

## Verification Before Opening a PR

```bash
pnpm typecheck
pnpm test
pnpm build
```

## Areas Where Help Is Most Impactful

- **Native OS Drivers**: Faster native screen capture (`DXGI` / `ScreenCaptureKit` / `PipeWire`) and accessibility tree adapters in `src/main/os/`.
- **Realtime Audio/Video Streaming**: Native WebSocket audio/video pipelines for Gemini Live and OpenAI Realtime.
- **Linux Wayland & macOS Testing**: Improving permissions flows and Wayland portal integration.
