import { z } from 'zod';

const planFields = {
  price_minor: z.number().int().positive().safe(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  quota: z.number().int().positive().safe(),
  quota_unit: z.string().min(1).max(64),
  validity_seconds: z.number().int().positive().safe(),
  operations: z
    .record(z.string().min(1).max(64), z.number().int().positive().safe())
    .default({}),
};

export const createPlanRequest = z.object({
  name: z.string().min(1).max(200),
  ...planFields,
});

export const createPlanVersionRequest = z.object(planFields);

const displayMetadata = z.object({
  name: z.string().min(1).max(200),
  description: z.string().max(4000),
  image_url: z.string().url().max(2000),
});

export const createItemRequest = z.object({
  slug: z.string().regex(/^[a-z0-9][a-z0-9-]{0,127}$/),
  plan_version_id: z.string().uuid(),
  provider: z.enum(['stripe', 'paddle', 'paypal']),
  product_ref: z.string().min(1).max(255),
  endpoint_url: z.string().url().max(2000),
  creator_connection_id: z.string().uuid(),
  provider_connection_id: z.string().uuid(),
  display_metadata: displayMetadata,
});

export const updateItemRequest = z
  .object({
    plan_version_id: z.string().uuid(),
    provider: z.enum(['stripe', 'paddle', 'paypal']),
    product_ref: z.string().min(1).max(255),
    endpoint_url: z.string().url().max(2000),
    creator_connection_id: z.string().uuid(),
    provider_connection_id: z.string().uuid(),
    display_metadata: displayMetadata,
  })
  .partial();

export const provisionCreatorRequest = z.object({
  issuer: z.string().url().max(2000),
  subject: z.string().min(1).max(255),
});

export type CreatePlanRequest = z.infer<typeof createPlanRequest>;
export type CreatePlanVersionRequest = z.infer<typeof createPlanVersionRequest>;
export type CreateItemRequest = z.infer<typeof createItemRequest>;
export type UpdateItemRequest = z.infer<typeof updateItemRequest>;
export type ProvisionCreatorRequest = z.infer<typeof provisionCreatorRequest>;

export type PlanView = {
  id: string;
  name: string;
  version: number;
  price_minor: number;
  currency: string;
  quota: number;
  quota_unit: string;
  validity_seconds: number;
  operations: Record<string, number>;
  created_at: string;
};

export type ItemView = {
  id: string;
  slug: string;
  plan_version_id: string;
  provider: 'stripe' | 'paddle' | 'paypal';
  product_ref: string;
  endpoint_url: string;
  creator_connection_id: string | null;
  provider_connection_id: string | null;
  display_metadata: {
    name: string;
    description: string;
    image_url: string;
  };
  published_at: string | null;
  created_at: string;
};

export type ProvisionedCreator = {
  creator_id: string;
  user_id: string;
  api_key: string;
};

export type IssuedCreatorKey = {
  key_id: string;
  api_key: string;
};
