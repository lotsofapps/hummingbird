import { describe, expect, it } from 'vitest';
import {
  allowedLiveServicesSql,
  liveServiceCountSql,
  offerWithinLiveServicesSql,
  planActiveSql,
  planLaunchGraceSql,
  planLiveLimitSql,
  planPaidSql,
  planSandboxLimitSql,
  planTierLiveLimitSql,
  projectWithinLiveServicesSql,
  serviceRestrictedSql,
} from './service-plan-sql.js';

describe('service-plan SQL forms', () => {
  it('uses the default plan alias and substitutes a custom alias', () => {
    expect(planActiveSql()).toContain('service_plan.status');
    expect(planActiveSql('plan')).toContain('plan.grace_ends_at');
    expect(planPaidSql('plan')).toContain(planActiveSql('plan'));
    expect(planLaunchGraceSql('plan')).toContain('plan.launch_grace_ends_at');
  });

  it('renders the tier and sandbox limits', () => {
    expect(planTierLiveLimitSql('p')).toContain("WHEN 'studio' THEN 10");
    expect(planLiveLimitSql('p')).toContain(planTierLiveLimitSql('p'));
    expect(planSandboxLimitSql('p')).toContain("WHEN 'starter' THEN 2");
  });

  it('counts live services for the given creator expression', () => {
    expect(liveServiceCountSql('c.id')).toContain(
      'count_service.creator_id = c.id',
    );
    expect(allowedLiveServicesSql('c.id', 'p')).toContain(
      liveServiceCountSql('c.id'),
    );
  });

  it('builds the restricted-service and project/offer wrappers', () => {
    expect(serviceRestrictedSql('s', 'pr', 'p')).toContain(
      allowedLiveServicesSql('s.creator_id', 'p'),
    );
    expect(projectWithinLiveServicesSql('pr', 'p')).toContain(
      serviceRestrictedSql('project_service_check', 'pr', 'p'),
    );
    expect(
      offerWithinLiveServicesSql('o.service_id', 's', 'pr', 'p'),
    ).toContain(serviceRestrictedSql('s', 'pr', 'p'));
  });
});
