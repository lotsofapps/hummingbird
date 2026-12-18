import type {
  OrderView,
  ProjectMode,
  ProjectView,
} from '@hummingbird/contracts';

export const CONSOLE_VIEW_STORAGE_KEY = 'hb.view';

export function isConsoleView(value: unknown): value is ProjectMode {
  return value === 'sandbox' || value === 'live';
}

/** Live when the account has any live project, otherwise Sandbox. */
export function defaultConsoleView(
  projects: readonly ProjectView[],
): ProjectMode {
  return projects.some((project) => project.mode === 'live')
    ? 'live'
    : 'sandbox';
}

export function viewLabel(view: ProjectMode): string {
  return view === 'live' ? 'Live' : 'Sandbox';
}

export function projectsInView(
  projects: readonly ProjectView[],
  view: ProjectMode,
): ProjectView[] {
  return projects.filter((project) => project.mode === view);
}

/**
 * The project to show in a view: the selected project when it belongs to the
 * view, otherwise the first active project in the view, then an archived one.
 */
export function pickProjectForView(
  projects: readonly ProjectView[],
  view: ProjectMode,
  selectedId: string | null,
): ProjectView | null {
  const inView = projectsInView(projects, view);
  const selected = inView.find((project) => project.id === selectedId) ?? null;
  if (selected && selected.stage !== 'archived') return selected;
  const active = inView.find((project) => project.stage !== 'archived');
  if (active) return active;
  return selected ?? inView[0] ?? null;
}

/** Orders belong to the view that matches their stored mode. */
export function ordersInView(
  orders: readonly OrderView[],
  view: ProjectMode,
): OrderView[] {
  return orders.filter((order) => order.mode === view);
}
