import { describe, expect, it } from 'vitest';
import { pathForRoute, routeFromPath } from './route';

describe('dashboard routes', () => {
  it('opens Sales for the root and the old /store path', () => {
    expect(routeFromPath('/')).toEqual({ place: 'sales' });
    expect(routeFromPath('/sales')).toEqual({ place: 'sales' });
    expect(routeFromPath('/store')).toEqual({ place: 'sales' });
  });

  it('reads the three offer views', () => {
    expect(routeFromPath('/offers')).toEqual({
      place: 'offers',
      view: { kind: 'index' },
    });
    expect(routeFromPath('/offers/plans')).toEqual({
      place: 'offers',
      view: { kind: 'plans' },
    });
    expect(routeFromPath('/offers/offer%201')).toEqual({
      place: 'offers',
      view: { kind: 'offer', id: 'offer 1' },
    });
  });

  it('reads every Setup page the function map names', () => {
    expect(routeFromPath('/setup')).toEqual({
      place: 'setup',
      view: 'index',
    });
    for (const view of [
      'project',
      'your-service',
      'payments',
      'server-keys',
      'activity',
    ]) {
      expect(routeFromPath(`/setup/${view}`)).toEqual({
        place: 'setup',
        view,
      });
    }
  });

  it('round-trips every route to a path', () => {
    for (const path of [
      '/sales',
      '/offers',
      '/offers/plans',
      '/offers/offer%201',
      '/setup',
      '/setup/project',
      '/setup/your-service',
      '/setup/payments',
      '/setup/server-keys',
      '/setup/activity',
    ]) {
      expect(pathForRoute(routeFromPath(path))).toBe(path);
    }
  });

  it('lands an unknown path on Sales without inventing a page', () => {
    expect(routeFromPath('/projects')).toEqual({ place: 'sales' });
    expect(routeFromPath('/setup/unknown')).toEqual({ place: 'sales' });
  });
});
