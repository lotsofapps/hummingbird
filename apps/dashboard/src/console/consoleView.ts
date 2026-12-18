import type {
  OrderView,
  ProjectMode,
  ProjectStatus,
  ProjectView,
} from '@hummingbird/contracts';

export const CONSOLE_VIEW_STORAGE_KEY = 'hb.view';

export function isConsoleView(value: unknown): value is ProjectMode {
  return value === 'sandbox' || value === 'live';
}

export function statusLabel(status: ProjectStatus): string {
  return status === 'live'
    ? 'Live'
    : status === 'archived'
      ? 'Archived'
      : 'Sandbox';
}

/** Live when the account has any live project, otherwise Sandbox. */
export function defaultConsoleView(
  projects: readonly ProjectView[],
): ProjectMode {
  return projects.some((project) => project.status === 'live')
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
  return projects.filter((project) => project.status === view);
}

/** Archived projects keep no old mode, so they show in either view. */
export function archivedProjects(
  projects: readonly ProjectView[],
): ProjectView[] {
  return projects.filter((project) => project.status === 'archived');
}

/**
 * The project to show in a view: the selected project when it is active in
 * the view, otherwise the first active project in the view, then a selected
 * archived project, then any archived project.
 */
export function pickProjectForView(
  projects: readonly ProjectView[],
  view: ProjectMode,
  selectedId: string | null,
): ProjectView | null {
  const inView = projectsInView(projects, view);
  const selected = inView.find((project) => project.id === selectedId) ?? null;
  if (selected) return selected;
  if (inView[0]) return inView[0];
  const archived = archivedProjects(projects);
  return (
    archived.find((project) => project.id === selectedId) ?? archived[0] ?? null
  );
}

/** Orders belong to the view that matches their stored mode. */
export function ordersInView(
  orders: readonly OrderView[],
  view: ProjectMode,
): OrderView[] {
  return orders.filter((order) => order.mode === view);
}
