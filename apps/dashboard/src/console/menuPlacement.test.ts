import { afterEach, describe, expect, it, vi } from 'vitest';
import { placeTopBarMenu } from './menuPlacement.js';

type Rect = { left: number; right: number };

function makeElement(
  rect: Rect,
  frame: HTMLElement | null = null,
): HTMLElement {
  const style = { left: '', right: '', maxWidth: '' };
  return {
    style,
    getBoundingClientRect: () => ({
      left: rect.left,
      right: rect.right,
      width: rect.right - rect.left,
      top: 0,
      bottom: 0,
      height: 0,
      x: rect.left,
      y: 0,
      toJSON: () => ({}),
    }),
    closest: () => frame,
  } as unknown as HTMLElement;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('placeTopBarMenu', () => {
  it('stays inside the frame with a 16px margin', () => {
    const frame = makeElement({ left: 100, right: 900 });
    const root = makeElement({ left: 100, right: 900 }, frame);
    const panel = makeElement({ left: 0, right: 200 });
    const trigger = makeElement({ left: 50, right: 150 });

    placeTopBarMenu(panel, root, trigger);

    expect(panel.style.maxWidth).toBe('768px');
    expect(panel.style.left).toBe('16px');
    expect(panel.style.right).toBe('auto');
  });

  it('clamps a trigger near the right edge', () => {
    const frame = makeElement({ left: 100, right: 900 });
    const root = makeElement({ left: 100, right: 900 }, frame);
    const panel = makeElement({ left: 0, right: 200 });
    const trigger = makeElement({ left: 850, right: 950 });

    placeTopBarMenu(panel, root, trigger);

    expect(panel.style.left).toBe('584px');
  });

  it('uses the viewport when there is no frame', () => {
    vi.stubGlobal('document', {
      documentElement: { clientWidth: 1000 },
    });
    const root = makeElement({ left: 0, right: 1000 });
    const panel = makeElement({ left: 0, right: 200 });
    const trigger = makeElement({ left: 990, right: 1000 });

    placeTopBarMenu(panel, root, trigger);

    expect(panel.style.maxWidth).toBe('968px');
    expect(panel.style.left).toBe('784px');
  });

  it('does not let maxWidth go below zero for a narrow frame', () => {
    const frame = makeElement({ left: 10, right: 20 });
    const root = makeElement({ left: 10, right: 20 }, frame);
    const panel = makeElement({ left: 0, right: 0 });
    const trigger = makeElement({ left: 10, right: 20 });

    placeTopBarMenu(panel, root, trigger);

    expect(panel.style.maxWidth).toBe('0px');
  });
});
