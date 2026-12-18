/**
 * SQL forms of the service-plan rules in @hummingbird/domain/service-plan.
 * Keep these expressions aligned with the domain helpers.
 */

export function planActiveSql(plan = 'service_plan'): string {
  return `(COALESCE(${plan}.status, 'active') = 'active' OR (
    COALESCE(${plan}.status, 'active') = 'past_due'
    AND (${plan}.grace_ends_at IS NULL OR ${plan}.grace_ends_at > now())
  ))`;
}

export function planPaidSql(plan = 'service_plan'): string {
  return `(COALESCE(${plan}.launch_grace_ends_at, '-infinity'::timestamptz) > now()
    OR ${planActiveSql(plan)})`;
}

export function planLaunchGraceSql(plan = 'service_plan'): string {
  return `(COALESCE(${plan}.launch_grace_ends_at, '-infinity'::timestamptz) > now())`;
}

export function planTierLiveLimitSql(plan = 'service_plan'): string {
  return `(CASE COALESCE(${plan}.tier, 'free')
    WHEN 'starter' THEN 1
    WHEN 'builder' THEN 3
    WHEN 'studio' THEN 10 + 5 * COALESCE(${plan}.studio_extra_blocks, 0)
    ELSE 0
  END)`;
}

export function planLiveLimitSql(plan = 'service_plan'): string {
  return `(CASE WHEN ${planActiveSql(plan)} THEN ${planTierLiveLimitSql(plan)} ELSE 0 END)`;
}

export function planSandboxLimitSql(plan = 'service_plan'): string {
  return `(CASE WHEN ${planActiveSql(plan)} THEN
    (CASE COALESCE(${plan}.tier, 'free')
      WHEN 'starter' THEN 2
      WHEN 'builder' THEN 4
      WHEN 'studio' THEN 6 + COALESCE(${plan}.studio_extra_blocks, 0)
      ELSE 1
    END)
  ELSE 1 END)`;
}

export function liveServiceCountSql(creatorExpr: string): string {
  return `(SELECT count(*)::int
    FROM project_service AS count_service
    JOIN project AS count_project
      ON count_project.creator_id = count_service.creator_id
     AND count_project.id = count_service.project_id
    WHERE count_service.creator_id = ${creatorExpr}
      AND count_project.environment = 'live'
      AND count_project.stage <> 'archived')`;
}

export function allowedLiveServicesSql(
  creatorExpr: string,
  plan = 'service_plan',
): string {
  return `(CASE
    WHEN ${planLaunchGraceSql(plan)} THEN ${liveServiceCountSql(creatorExpr)}
    WHEN ${planActiveSql(plan)} THEN ${planTierLiveLimitSql(plan)}
    ELSE 0
  END)`;
}

/**
 * True when the referenced project_service row is a live service beyond the
 * account's allowed live-service count. Oldest services serve first.
 */
export function serviceRestrictedSql(
  serviceAlias: string,
  projectAlias: string,
  plan = 'service_plan',
): string {
  const liveSince = `GREATEST(COALESCE(${projectAlias}.made_live_at, ${projectAlias}.created_at), ${serviceAlias}.created_at)`;
  const rankedLiveSince = `GREATEST(COALESCE(ranked_project.made_live_at, ranked_project.created_at), ranked_service.created_at)`;
  return `(
    ${serviceAlias}.id IS NOT NULL
    AND ${projectAlias}.environment = 'live'
    AND ${projectAlias}.stage <> 'archived'
    AND (
      (SELECT count(*)::int
       FROM project_service AS ranked_service
       JOIN project AS ranked_project
         ON ranked_project.creator_id = ranked_service.creator_id
        AND ranked_project.id = ranked_service.project_id
       WHERE ranked_service.creator_id = ${serviceAlias}.creator_id
         AND ranked_project.environment = 'live'
         AND ranked_project.stage <> 'archived'
         AND (${rankedLiveSince}, ranked_service.id)
           <= (${liveSince}, ${serviceAlias}.id)
      ) > ${allowedLiveServicesSql(`${serviceAlias}.creator_id`, plan)}
    )
  )`;
}

/** A live project is within capacity when at least one of its live services serves. */
export function projectWithinLiveServicesSql(
  projectAlias: string,
  plan = 'service_plan',
): string {
  return `(
    ${projectAlias}.environment <> 'live'
    OR ${projectAlias}.stage = 'archived'
    OR NOT EXISTS (
      SELECT 1 FROM project_service AS project_service_check
      WHERE project_service_check.creator_id = ${projectAlias}.creator_id
        AND project_service_check.project_id = ${projectAlias}.id
        AND ${serviceRestrictedSql('project_service_check', projectAlias, plan)}
    )
    OR EXISTS (
      SELECT 1 FROM project_service AS project_service_check
      WHERE project_service_check.creator_id = ${projectAlias}.creator_id
        AND project_service_check.project_id = ${projectAlias}.id
        AND NOT ${serviceRestrictedSql('project_service_check', projectAlias, plan)}
    )
  )`;
}

/** An offer follows its linked service; legacy offers with no service stay within capacity. */
export function offerWithinLiveServicesSql(
  serviceIdExpr: string,
  serviceAlias: string,
  projectAlias: string,
  plan = 'service_plan',
): string {
  return `(${serviceIdExpr} IS NULL OR NOT ${serviceRestrictedSql(serviceAlias, projectAlias, plan)})`;
}
