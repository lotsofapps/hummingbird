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
      'project/name',
      'project/payment',
      'project/offer-options',
      'project/marketplace',
      'project/archive',
      'mode',
      'your-service',
      'your-service/endpoint',
      'your-service/services',
      'your-service/guide',
      'api-tokens',
      'activity',
    ]) {
      expect(routeFromPath(`/setup/${view}`)).toEqual({
        place: 'setup',
        view,
      });
    }
  });

  it('reads the Account index and three topic pages', () => {
    expect(routeFromPath('/account')).toEqual({
      place: 'account',
      view: 'index',
    });
    for (const view of ['plan', 'notifications', 'identity'] as const) {
      expect(routeFromPath(`/account/${view}`)).toEqual({
        place: 'account',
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
      '/setup/project/name',
      '/setup/project/payment',
      '/setup/project/offer-options',
      '/setup/project/marketplace',
      '/setup/project/archive',
      '/setup/mode',
      '/setup/your-service',
      '/setup/your-service/endpoint',
      '/setup/your-service/services',
      '/setup/your-service/guide',
      '/setup/api-tokens',
      '/setup/activity',
      '/account',
      '/account/plan',
      '/account/notifications',
      '/account/identity',
    ]) {
      expect(pathForRoute(routeFromPath(path))).toBe(path);
    }
  });

  it('lands an unknown path on Sales without inventing a page', () => {
    expect(routeFromPath('/projects')).toEqual({ place: 'sales' });
    expect(routeFromPath('/setup/unknown')).toEqual({ place: 'sales' });
    expect(routeFromPath('/account/unknown')).toEqual({ place: 'sales' });
  });
});
