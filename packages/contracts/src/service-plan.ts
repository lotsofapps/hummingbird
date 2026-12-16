import { z } from 'zod';

export const servicePlanCheckoutRequest = z.object({
  live_slots: z.number().int().positive().safe(),
});

export type ServicePlanCheckoutRequest = z.infer<
  typeof servicePlanCheckoutRequest
>;

export type ServicePlanStatus =
  'active' | 'past_due' | 'restricted' | 'canceled';

export type ServicePlanNotice = {
  code: 'launch_grace' | 'slot_drop' | 'past_due' | 'restricted' | 'restored';
  message: string;
};

export type ServicePlanView = {
  status: ServicePlanStatus;
  paid_live_slots: number;
  live_projects: number;
  available_live_slots: number;
  sandbox_limit: number;
  sandbox_projects: number;
  locked_projects: number;
  notices: ServicePlanNotice[];
  paddle_subscription_id?: string | null;
  current_period_end?: string | null;
  grace_ends_at?: string | null;
  launch_grace_ends_at?: string | null;
};

export type ServicePlanCheckoutView = {
  checkout_url: string;
};
