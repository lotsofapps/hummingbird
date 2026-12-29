import { z } from 'zod';

export const paidServicePlanTiers = ['starter', 'builder', 'studio'] as const;
export type PaidServicePlanTier = (typeof paidServicePlanTiers)[number];
export type ServicePlanTier = 'free' | PaidServicePlanTier;

const planSelectionFields = {
  tier: z.enum(paidServicePlanTiers),
  studio_extra_blocks: z.number().int().min(0).optional(),
};

function validatePlanSelection(
  value: {
    tier: PaidServicePlanTier;
    studio_extra_blocks?: number | undefined;
  },
  ctx: z.RefinementCtx,
): void {
  if (value.tier !== 'studio' && (value.studio_extra_blocks ?? 0) > 0)
    ctx.addIssue({
      code: 'custom',
      path: ['studio_extra_blocks'],
      message: 'studio_extra_blocks is only allowed with the studio tier',
    });
}

export const servicePlanCheckoutRequest = z
  .object(planSelectionFields)
  .superRefine(validatePlanSelection);

export type ServicePlanCheckoutRequest = z.infer<
  typeof servicePlanCheckoutRequest
>;

export const servicePlanChangeRequest = z
  .object(planSelectionFields)
  .superRefine(validatePlanSelection);

export type ServicePlanChangeRequest = z.infer<typeof servicePlanChangeRequest>;

export type ServicePlanStatus =
  'active' | 'past_due' | 'restricted' | 'canceled';

export type ServicePlanNotice = {
  code: 'launch_grace' | 'slot_drop' | 'past_due' | 'restricted' | 'restored';
  message: string;
};

export type ServicePlanRestrictedService = {
  id: string;
  name: string;
  project_id: string;
  project_name: string;
};

export type ServicePlanPendingChange = {
  tier: PaidServicePlanTier;
  studio_extra_blocks: number;
  effective_at: string;
};

export type ServicePlanView = {
  status: ServicePlanStatus;
  tier: ServicePlanTier;
  studio_extra_blocks: number;
  price_minor: number;
  currency: string;
  live_service_limit: number;
  live_services: number;
  available_live_services: number;
  sandbox_limit: number;
  sandbox_projects: number;
  restricted_service_count: number;
  restricted_services: ServicePlanRestrictedService[];
  pending_change: ServicePlanPendingChange | null;
  notices: ServicePlanNotice[];
  waffo_order_id?: string | null;
  current_period_start?: string | null;
  current_period_end?: string | null;
  grace_ends_at?: string | null;
  launch_grace_ends_at?: string | null;
};

export type ServicePlanCheckoutView = {
  checkout_url: string;
};

export type ServicePlanChangeView = {
  checkout_url: string | null;
};
