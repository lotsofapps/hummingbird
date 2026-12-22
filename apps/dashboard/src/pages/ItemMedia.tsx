/** The bundled images a creator can pick without hosting one. */
export const defaultImages = [
  { id: 'aurora', label: 'Aurora', path: '/defaults/aurora.svg' },
  { id: 'ember', label: 'Ember', path: '/defaults/ember.svg' },
  { id: 'tide', label: 'Tide', path: '/defaults/tide.svg' },
  { id: 'grove', label: 'Grove', path: '/defaults/grove.svg' },
] as const;

export function defaultImageUrl(path: string): string {
  return new URL(path, window.location.origin).toString();
}
