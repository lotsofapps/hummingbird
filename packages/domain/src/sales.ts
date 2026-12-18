/**
 * Project stages, sales modes, per-mode config and the single on-sale
 * derivation shared by the console, buyer pages and checkout API.
 */

export type ProjectStage = 'draft' | 'published' | 'archived';
export type ProjectMode = 'sandbox' | 'live';
export type PaymentPath = 'provider_checkout' | 'direct_sale';

export type ModeConfig = {
  service_url: string | null;
  payment_paths: PaymentPath[];
  checkout_url: string | null;
  params: Record<string, string>;
};

export type ProjectConfig = {
  sandbox: ModeConfig;
  live: ModeConfig;
};

export type OnSaleReasonCode =
  | 'project_draft'
  | 'project_archived'
  | 'test_mode'
  | 'payment_path_missing'
  | 'plan_unpaid'
  | 'over_live_slots'
  | 'offer_draft'
  | 'offer_archived';

export type OnSaleResult =
  | { on_sale: true }
  | {
      on_sale: false;
      reason_code: OnSaleReasonCode;
      reason: string;
      fix_url: string;
    };

export function emptyModeConfig(): ModeConfig {
  return {
    service_url: null,
    payment_paths: [],
    checkout_url: null,
    params: {},
  };
}

export function emptyProjectConfig(): ProjectConfig {
  return { sandbox: emptyModeConfig(), live: emptyModeConfig() };
}

function normalizeMode(value: unknown): ModeConfig {
  const raw =
    typeof value === 'object' && value !== null
      ? (value as Record<string, unknown>)
      : {};
  const paths = paymentPathList(raw);
  const params: Record<string, string> = {};
  if (typeof raw.params === 'object' && raw.params !== null) {
    for (const [key, entry] of Object.entries(
      raw.params as Record<string, unknown>,
    )) {
      if (typeof entry === 'string') params[key] = entry;
    }
  }
  return {
    service_url: typeof raw.service_url === 'string' ? raw.service_url : null,
    payment_paths: paths,
    checkout_url:
      paths.includes('provider_checkout') &&
      typeof raw.checkout_url === 'string'
        ? raw.checkout_url
        : null,
    params,
  };
}

function paymentPathList(raw: Record<string, unknown>): PaymentPath[] {
  const candidates = Array.isArray(raw.payment_paths)
    ? raw.payment_paths
    : typeof raw.payment_path === 'string'
      ? [raw.payment_path]
      : [];
  const paths: PaymentPath[] = [];
  if (candidates.includes('provider_checkout')) paths.push('provider_checkout');
  if (candidates.includes('direct_sale')) paths.push('direct_sale');
  return paths;
}

export function normalizeProjectConfig(value: unknown): ProjectConfig {
  const raw =
    typeof value === 'object' && value !== null
      ? (value as Record<string, unknown>)
      : {};
  return {
    sandbox: normalizeMode(raw.sandbox),
    live: normalizeMode(raw.live),
  };
}

export type OnSalePlan = {
  /** The account plan is active, in payment grace, or in launch grace. */
  paid: boolean;
  /** The offer's live service is within the account's live-service capacity. */
  within_live_slots: boolean;
};

/**
 * Derive whether a project (and optionally an offer) may sell. Checks run in
 * one fixed order so every caller gets the same single reason code, plain
 * sentence and fix link.
 */
export function deriveOnSale(input: {
  project: {
    stage: ProjectStage;
    mode: ProjectMode;
    config: ProjectConfig;
  };
  plan?: OnSalePlan;
  offer?: { stage: ProjectStage } | null;
}): OnSaleResult {
  const { project } = input;
  if (project.stage === 'draft')
    return {
      on_sale: false,
      reason_code: 'project_draft',
      reason: 'This project is a draft. Publish it before it can sell.',
      fix_url: '/setup/project',
    };
  if (project.stage === 'archived')
    return {
      on_sale: false,
      reason_code: 'project_archived',
      reason: 'This project is archived, so it cannot sell.',
      fix_url: '/setup/project',
    };
  if (project.mode === 'sandbox')
    return {
      on_sale: false,
      reason_code: 'test_mode',
      reason:
        'Sandbox mode is for testing only. Switch this project to live to sell.',
      fix_url: '/setup/project',
    };
  const live = project.config.live;
  if (
    live.payment_paths.length === 0 ||
    (live.payment_paths.includes('provider_checkout') && !live.checkout_url)
  )
    return {
      on_sale: false,
      reason_code: 'payment_path_missing',
      reason: 'Choose how buyers pay in the live config in Settings.',
      fix_url: '/setup/project',
    };
  const plan = input.plan ?? { paid: true, within_live_slots: true };
  if (!plan.paid)
    return {
      on_sale: false,
      reason_code: 'plan_unpaid',
      reason: 'Your service plan is not active. Choose a plan to sell.',
      fix_url: '/setup',
    };
  if (!plan.within_live_slots)
    return {
      on_sale: false,
      reason_code: 'over_live_slots',
      reason:
        "This offer is paused: your live services are over your plan's capacity. Choose a larger plan to resume sales.",
      fix_url: '/setup',
    };
  if (input.offer) {
    if (input.offer.stage === 'draft')
      return {
        on_sale: false,
        reason_code: 'offer_draft',
        reason: 'This offer is a draft. Publish it before it can sell.',
        fix_url: '/offers',
      };
    if (input.offer.stage === 'archived')
      return {
        on_sale: false,
        reason_code: 'offer_archived',
        reason: 'This offer is archived, so it cannot sell.',
        fix_url: '/offers',
      };
  }
  return { on_sale: true };
}
