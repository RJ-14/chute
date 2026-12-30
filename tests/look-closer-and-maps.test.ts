// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetWireMemory, sendWireRequest, WireRequest } from '../src/main/ai/wire';
import { SessionOrchestrator } from '../src/main/engine/orchestrator';
import { settleBudget } from '../src/main/engine/settle';
import { resolveTarget } from '../src/main/engine/targeting';
import { makeCloseUp, clampCropBox, pickGridStep } from '../src/main/engine/zoom';
import { Picture } from '../src/main/play/board';
import { SkillManager } from '../src/main/skills/manager';
import { A11ySnapshot, ProviderApiProtocol, ScreenGeometry } from '../src/shared/types';
import { SimDesktop, startSim } from './functional/simDesktop';

beforeEach(() => resetWireMemory());

function solidPicture(width: number, height: number, r: number, g: number, b: number): Picture {
  const pixels = new Uint8Array(width * height * 4);
  for (let i = 0; i < pixels.length; i += 4) {
    pixels[i] = r;
    pixels[i + 1] = g;
    pixels[i + 2] = b;
    pixels[i + 3] = 255;
  }
  return { pixels, width, height };
}

describe('look_closer crop and grid renderer', () => {
  it('clamps boxes to image bounds and picks round grid spacings', () => {
    expect(clampCropBox({ x: -50, y: 900, width: 10, height: 200 }, 1000, 1000)).toEqual({
      x: 0,
      y: 800,
      width: 40,
      height: 200,
    });
    expect(pickGridStep(160, 120)).toBe(20);
    expect(pickGridStep(450, 320)).toBe(50);
    expect(pickGridStep(800, 500)).toBe(100);
  });

  it('crops from a 2x native bitmap and draws grid lines only when grid is enabled', () => {
    // 2x Retina source (1000x600) for a 500x300 standard image geometry.
    const src = solidPicture(1000, 600, 60, 120, 180);
    // Paint a bright marker inside the requested crop region (x=250..450, y=150..270 in image coords -> 500..900, 300..540 in src).
    for (let y = 380; y < 440; y++) {
      for (let x = 660; x < 740; x++) {
        const i = (y * src.width + x) * 4;
        src.pixels[i] = 240;
        src.pixels[i + 1] = 40;
        src.pixels[i + 2] = 40;
      }
    }
    const geom = { imageWidth: 500, imageHeight: 300 };
    const clean = makeCloseUp(src, geom, { x: 250, y: 150, width: 200, height: 120 }, { grid: false });
    expect(clean.grid).toBe(false);
    expect(clean.step).toBe(0);
    expect(clean.box).toEqual({ x: 250, y: 150, width: 200, height: 120 });
    expect(clean.picture.width).toBeGreaterThanOrEqual(400);

    const gridded = makeCloseUp(src, geom, { x: 250, y: 150, width: 200, height: 120 }, { grid: true });
    expect(gridded.grid).toBe(true);
    expect(gridded.step).toBe(25);
    expect(gridded.picture.width).toBe(clean.picture.width);
    expect(gridded.picture.height).toBe(clean.picture.height);
    // The grid and coordinate labels change pixels compared to the ungridded crop.
    let changed = 0;
    for (let i = 0; i < gridded.picture.pixels.length; i += 4) {
      if (
        gridded.picture.pixels[i] !== clean.picture.pixels[i] ||
        gridded.picture.pixels[i + 1] !== clean.picture.pixels[i + 1]
      ) {
        changed++;
      }
    }
    expect(changed).toBeGreaterThan(500);
  });
});

describe('map and canvas click targeting', () => {
  const geom: ScreenGeometry = { screenWidth: 1400, screenHeight: 900, imageWidth: 1400, imageHeight: 900, scaleFactor: 1 };
  const snapshot: A11ySnapshot = {
    platform: 'darwin',
    windowTitle: 'GeoGuessr - Google Chrome',
    processName: 'Google Chrome',
    activeUrl: 'https://www.geoguessr.com/game/123',
    capturedAt: Date.now(),
    captureDurationMs: 5,
    nodes: [
      { id: 'ax-map', role: 'Button', name: 'Map', bounds: { x: 750, y: 400, width: 600, height: 420 }, enabled: true },
      { id: 'ax-guess', role: 'Button', name: 'Guess', bounds: { x: 960, y: 840, width: 180, height: 44 }, enabled: true },
    ],
  };

  it('never snaps an explicit (x, y) click to the center of a large map surface', () => {
    const resolved = resolveTarget(
      { type: 'click', x: 890, y: 510, coordSpace: 'image', label: 'Map' },
      snapshot,
      geom,
    );
    expect(resolved).toMatchObject({ type: 'click', x: 890, y: 510, coordSpace: 'screen' });
  });

  it('still snaps nearby clicks on compact buttons', () => {
    const resolved = resolveTarget(
      { type: 'click', x: 1030, y: 855, coordSpace: 'image', label: 'Guess' },
      snapshot,
      geom,
    );
    expect(resolved).toMatchObject({ type: 'click', x: 1050, y: 862, elementId: 'ax-guess' });
  });

  it('gives hover (move) a settle budget so hover-expanded maps can open', () => {
    expect(settleBudget([{ type: 'move', x: 1200, y: 750, coordSpace: 'image' }])).toBeDefined();
  });
});

describe('multi-image wire requests', () => {
  const protocols: ProviderApiProtocol[] = ['chat-completions', 'messages', 'responses', 'gemini'];
  it.each(protocols)('attaches extraImages with captions for %s', async (protocol) => {
    const bodyFor: Record<ProviderApiProtocol, unknown> = {
      'chat-completions': { choices: [{ message: { content: '{"summary":"ok","done":true,"actions":[]}' } }] },
      messages: { content: [{ type: 'text', text: '{"summary":"ok","done":true,"actions":[]}' }] },
      responses: { output_text: '{"summary":"ok","done":true,"actions":[]}' },
      gemini: { candidates: [{ content: { parts: [{ text: '{"summary":"ok","done":true,"actions":[]}' }] } }] },
    };
    const fetchFn = vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify(bodyFor[protocol]), { headers: { 'content-type': 'application/json' } }));
    const req: WireRequest = {
      protocol,
      baseUrl: 'https://api.test/v1',
      model: 'm',
      name: 'Test',
      apiKey: 'k',
      systemPrompt: 'sys',
      userPrompt: 'usr',
      image: 'MAIN_IMG',
      extraImages: [{ base64: 'CROP_IMG', caption: 'Close-up grid' }],
      maxTokens: 1024,
      jsonMode: true,
      lowEffort: false,
      signal: new AbortController().signal,
      timeouts: { firstByteMs: 500, idleMs: 500, totalMs: 1000 },
    };
    await sendWireRequest(req, fetchFn as unknown as typeof fetch);
    const sent = String(fetchFn.mock.calls[0][1]!.body);
    expect(sent).toContain('MAIN_IMG');
    expect(sent).toContain('CROP_IMG');
    expect(sent).toContain('Close-up grid');
  });
});

describe('GeoGuessr skill and look_closer end-to-end flow', () => {
  it('activates the GeoGuessr skill from activeUrl, keeps thinking on, and attaches the close-up on the next step', async () => {
    const desktop = new SimDesktop([
      {
        app: 'Google Chrome',
        title: 'GeoGuessr',
        url: 'https://www.geoguessr.com/game/abc',
        controls: [{ id: 'ax-map', role: 'Button', name: 'Map', x: 1050, y: 600, width: 500, height: 350 }],
      },
    ]);
    const sim = await startSim({
      desktop,
      settings: { activeProvider: 'opencode-go', activeMode: 'hybrid' },
      hooks: {
        captureScreenshotWithMeta: async () => ({
          base64: 'FULL_SHOT',
          geometry: { screenWidth: 1400, screenHeight: 900, imageWidth: 1400, imageHeight: 900, scaleFactor: 1 },
        }),
        pixelsOf: () => solidPicture(1400, 900, 100, 140, 180),
        encodePicture: (p) => `CROP_${p.width}x${p.height}`,
      },
      plans: [
        {
          summary: 'Inspect the map up close',
          done: false,
          actions: [
            { type: 'move', x: 1200, y: 750, coordSpace: 'image' },
            { type: 'look_closer', x: 800, y: 400, width: 550, height: 420, coordSpace: 'image', grid: true },
          ],
        },
        {
          summary: 'Place pin on the zoomed map',
          done: true,
          answer: 'Placed pin.',
          actions: [{ type: 'click', x: 930, y: 520, coordSpace: 'image', label: 'Map' }],
        },
      ],
    });
    sim.vault.setSecret('apiKey:opencode-go', 'test');
    sim.providers.configureProvider('opencode-go', { model: 'deepseek-v4.1-flash-fast' });
    const skills = new SkillManager(sim.store, desktop, sim.providers);
    const orchestrator = new SessionOrchestrator(
      sim.store,
      desktop,
      sim.providers,
      {
        captureScreenshotWithMeta: async () => ({
          base64: 'FULL_SHOT',
          geometry: { screenWidth: 1400, screenHeight: 900, imageWidth: 1400, imageHeight: 900, scaleFactor: 1 },
        }),
        pixelsOf: () => solidPicture(1400, 900, 100, 140, 180),
        encodePicture: (p) => `CROP_${p.width}x${p.height}`,
      },
      skills,
    );

    const res = await orchestrator.runCommand({ prompt: 'Play a round' });
    expect(res.status).toBe('completed');

    const bodies = sim.fetchFn.mock.calls.filter(([, init]) => init?.body).map(([, init]) => JSON.parse(String(init!.body)));
    // Step 1 activated the GeoGuessr skill from the active URL and kept thinking enabled (not disabled).
    const firstUserText = JSON.stringify(bodies[0].messages[1].content);
    expect(firstUserText).toContain('GeoGuessr & Map Pinning');
    expect(bodies[0].thinking).toBeUndefined();

    // Step 2 received the close-up image with the coordinate-grid caption.
    const secondContent = JSON.stringify(bodies[1].messages[1].content);
    expect(secondContent).toContain('CROP_');
    expect(secondContent).toContain('Close-up of x=800..1350, y=400..820');

    // The click landed at the exact (930, 520) coordinate instead of snapping to the center of the 500x350 Map node.
    const click = desktop.executed.find((a) => a.type === 'click');
    expect(click).toMatchObject({ type: 'click', x: 930, y: 520 });
  });
});
