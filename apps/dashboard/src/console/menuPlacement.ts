/**
 * Places an absolutely positioned top-bar menu beside its trigger inside the
 * nearest console `.frame` (or the viewport when there is no frame), keeping a
 * 16px margin on both sides. The frame clips overflow, so the window edge is
 * not the limit on wide windows.
 */
export function placeTopBarMenu(
  panel: HTMLElement,
  root: HTMLElement,
  trigger: HTMLElement,
) {
  const margin = 16;
  const frame = root.closest('.frame');
  const frameRect = frame?.getBoundingClientRect();
  const leftEdge = frameRect ? frameRect.left : 0;
  const rightEdge = frameRect
    ? frameRect.right
    : document.documentElement.clientWidth;
  const available = Math.max(0, rightEdge - leftEdge - margin * 2);
  panel.style.maxWidth = `${available}px`;
  const width = panel.getBoundingClientRect().width;
  const maxLeft = Math.max(leftEdge + margin, rightEdge - margin - width);
  const left = Math.min(
    Math.max(leftEdge + margin, trigger.getBoundingClientRect().left),
    maxLeft,
  );
  panel.style.left = `${left - root.getBoundingClientRect().left}px`;
  panel.style.right = 'auto';
}
