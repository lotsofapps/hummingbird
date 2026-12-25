/**
 * Turn schema validation issues into one short, plain English sentence that
 * names the field and the rule it broke. The caller never sees a raw schema
 * dump or a generic "Invalid request" when a field is wrong.
 */
export type ValidationIssue = {
  code: string;
  path?: readonly PropertyKey[];
  message?: string;
  minimum?: number | bigint;
  maximum?: number | bigint;
  inclusive?: boolean;
  origin?: string;
  format?: string;
  values?: readonly unknown[];
  keys?: readonly string[];
  expected?: string;
};

export type ValidationContext = {
  /** Names an ambiguous top-level field, such as a project or plan name. */
  noun?: string;
};

type Field = { key: string; label: string; remainder: string };

const FIELD_LABELS: Record<string, string> = {
  project_id: 'Project id',
  plan_version_id: 'Plan version id',
  service_id: 'Service id',
  sellable_item_id: 'Offer id',
  sellable_item_link_id: 'Offer link id',
  idempotency_key: 'Idempotency key',
  product_ref: 'Product reference',
  display_metadata: 'Display details',
  description: 'Description',
  image_url: 'Image URL',
  cover_url: 'Cover image URL',
  video_url: 'Video URL',
  gallery_urls: 'Gallery image URL',
  mark_url: 'Mark image URL',
  intro_video_url: 'Intro video URL',
  theme: 'Theme',
  accent: 'Accent',
  list_layout: 'Offer list',
  cover_style: 'Cover style',
  gallery_layout: 'Gallery layout',
  price_minor: 'Price',
  currency: 'Currency',
  currencies: 'Currency',
  quota: 'Quota',
  quota_unit: 'Quota unit',
  quota_units: 'Quota unit',
  validity_seconds: 'Validity',
  validity_presets: 'Validity preset',
  operations: 'Operation cost',
  operation_names: 'Operation name',
  version: 'Version',
  display_name: 'Display name',
  endpoint_url: 'Endpoint URL',
  bearer_token: 'Bearer token',
  issuer: 'Issuer',
  subject: 'Subject',
  email: 'Email',
  recovery_email: 'Recovery email',
  coupon_code: 'Coupon code',
  discount_type: 'Discount type',
  percent: 'Percent',
  amount_minor: 'Amount',
  starts_at: 'Start date',
  ends_at: 'End date',
  max_redemptions: 'Maximum redemptions',
  checkout_key: 'Checkout key',
  payment_code: 'Payment code',
  channel: 'Channel',
  claim_code: 'Claim code',
  order_id: 'Order id',
  reason: 'Reason',
  tier: 'Plan tier',
  studio_extra_blocks: 'Studio extra blocks',
  limit: 'Limit',
  service_url: 'Service URL',
  checkout_url: 'Checkout URL',
  payment_paths: 'Payment path',
  params: 'Param',
  path: 'Service path',
  slug: 'Offer name',
};

const VALUE_LABELS: Record<string, string> = {
  provider_checkout: 'provider checkout',
  direct_sale: 'direct sale',
};

const EXPECTED_TYPES: Record<string, string> = {
  int: 'a whole number',
  number: 'a number',
  string: 'text',
  array: 'a list',
  object: 'an object',
  date: 'a valid date',
  boolean: 'true or false',
};

function numeric(value: number | bigint | undefined): number | null {
  if (typeof value === 'number') return value;
  if (typeof value === 'bigint' && value <= BigInt(Number.MAX_SAFE_INTEGER))
    return Number(value);
  return null;
}

function receivedUndefined(issue: ValidationIssue): boolean {
  return issue.message?.endsWith('received undefined') === true;
}

function fieldKey(issue: ValidationIssue, context: ValidationContext): Field {
  const path = (issue.path ?? []).filter(
    (part): part is string => typeof part === 'string',
  );
  const parts = issue.code === 'invalid_key' ? path.slice(0, -1) : path.slice();
  const operationsIndex = parts.findIndex(
    (part) => part === 'operations' || part === 'params',
  );
  const kept =
    operationsIndex >= 0 ? parts.slice(0, operationsIndex + 1) : parts;
  return labelForKey(kept.join('.'), context);
}

function labelForKey(key: string, context: ValidationContext): Field {
  let remainder = key;
  let prefix = '';
  if (remainder.startsWith('plan.')) {
    prefix = 'Plan ';
    remainder = remainder.slice('plan.'.length);
  }
  if (remainder.startsWith('item.'))
    remainder = remainder.slice('item.'.length);
  const displayName = remainder === 'display_metadata.name';
  if (remainder.startsWith('display_metadata.'))
    remainder = remainder.slice('display_metadata.'.length);
  const base = displayName ? 'Display name' : baseLabel(remainder, context);
  if (!prefix) return { key, label: base, remainder };
  const lowered = `${base.charAt(0).toLowerCase()}${base.slice(1)}`;
  return { key, label: `${prefix}${lowered}`, remainder };
}

function baseLabel(remainder: string, context: ValidationContext): string {
  if (remainder === 'name')
    return context.noun ? `${context.noun} name` : 'Name';
  if (remainder === 'slug') return 'Offer name';
  if (remainder === 'url') return context.noun ? `${context.noun} URL` : 'URL';
  if (remainder === 'code')
    return context.noun ? `${context.noun} code` : 'Code';
  const known = FIELD_LABELS[remainder];
  if (known) return known;
  const words = remainder.replaceAll('_', ' ').trim();
  if (!words) return 'Field';
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
}

function stringMessage(
  issue: ValidationIssue,
  label: string,
  minimum: number | null,
): string {
  if (minimum === null) return `${label} is required.`;
  if (issue.inclusive === false)
    return `${label} must be longer than ${minimum} characters.`;
  if (minimum === 1) return `${label} is required.`;
  return `${label} must be at least ${minimum} characters.`;
}

function pluralCount(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

function printableCode(key: string): boolean {
  return (
    key === 'payment_code' ||
    key === 'idempotency_key' ||
    key.endsWith('.payment_code') ||
    key.endsWith('.idempotency_key')
  );
}

function regexMessage(field: Field, context: ValidationContext): string {
  const { key, label, remainder } = field;
  if (key.endsWith('slug'))
    return `${label} can use only lowercase letters, numbers, and hyphens, and must start with a letter or number.`;
  if (key === 'currency' || key === 'currencies' || remainder === 'currency')
    return `${label} must be a 3-letter uppercase currency code, like USD.`;
  if (remainder === 'code' && context.noun === 'Recovery')
    return 'Recovery code must be 6 digits.';
  if (printableCode(key)) return `${label} can use only printable characters.`;
  return `${label} is not valid.`;
}

function formatMessage(
  issue: ValidationIssue,
  field: Field,
  context: ValidationContext,
): string {
  switch (issue.format) {
    case 'email':
      return `${field.label} must be a valid email address.`;
    case 'url':
      return `${field.label} must be a full URL.`;
    case 'uuid':
      return `${field.label} must be a valid id.`;
    case 'regex':
      return regexMessage(field, context);
    default:
      return `${field.label} is not valid.`;
  }
}

function customMessage({ key, label, remainder }: Field): string {
  if (key === 'service_url')
    return 'Service URL must be an HTTPS URL with no username, password, or fragment.';
  if (key === 'checkout_url') return 'Checkout URL must be an HTTPS URL.';
  if (
    remainder === 'cover_url' ||
    remainder === 'video_url' ||
    remainder === 'gallery_urls' ||
    remainder === 'mark_url' ||
    remainder === 'intro_video_url'
  )
    return 'Enter an HTTPS URL.';
  if (key === 'path')
    return 'Service path must start with /, stay on the endpoint host, and have no spaces, fragment, or backslash.';
  if (remainder === 'studio_extra_blocks')
    return 'Studio extra blocks can be used only with the Studio plan.';
  return `${label} is not valid.`;
}

function bodyTypeMessage(issue: ValidationIssue): string {
  if (receivedUndefined(issue)) return 'The request body is required.';
  if (issue.expected === 'object')
    return 'The request body must be a JSON object.';
  return 'The request body is not valid.';
}

function expectedTypeMessage(label: string, expected?: string): string {
  const expectedText = expected ? EXPECTED_TYPES[expected] : undefined;
  return expectedText
    ? `${label} must be ${expectedText}.`
    : `${label} is not valid.`;
}

function invalidTypeMessage(issue: ValidationIssue, field: Field): string {
  if ((issue.path ?? []).length === 0) return bodyTypeMessage(issue);
  if (receivedUndefined(issue)) return `${field.label} is required.`;
  return expectedTypeMessage(field.label, issue.expected);
}

function tooSmallMessage(issue: ValidationIssue, label: string): string {
  const minimum = numeric(issue.minimum);
  if (issue.origin === 'array') {
    if (minimum === null) return `${label} is too short.`;
    return `${label} must include at least ${pluralCount(minimum, 'item', 'items')}.`;
  }
  if (issue.origin === 'number' || issue.origin === 'bigint') {
    if (minimum === null) return `${label} is too small.`;
    if (issue.inclusive === false)
      return `${label} must be greater than ${minimum}.`;
    return `${label} must be at least ${minimum}.`;
  }
  if (issue.origin === 'string') return stringMessage(issue, label, minimum);
  return `${label} is too small.`;
}

function tooBigMessage(issue: ValidationIssue, label: string): string {
  const maximum = numeric(issue.maximum);
  if (issue.origin === 'array') {
    if (maximum === null) return `${label} is too long.`;
    return `${label} can include at most ${pluralCount(maximum, 'item', 'items')}.`;
  }
  if (maximum === null) return `${label} is too large.`;
  if (issue.origin === 'string')
    return `${label} must be ${maximum} characters or fewer.`;
  if (issue.origin === 'number' || issue.origin === 'bigint') {
    if (issue.inclusive === false)
      return `${label} must be less than ${maximum}.`;
    return `${label} must be ${maximum} or less.`;
  }
  return `${label} is too large.`;
}

function invalidValueMessage(issue: ValidationIssue, label: string): string {
  const values = (issue.values ?? []).map((value) =>
    typeof value === 'string' ? (VALUE_LABELS[value] ?? value) : String(value),
  );
  if (values.length === 0) return `${label} is not valid.`;
  return `${label} must be one of: ${values.join(', ')}.`;
}

function invalidKeyMessage({ key, label }: Field): string {
  let recordLabel: string;
  if (key === 'plan.operations') recordLabel = 'Plan operation name';
  else if (key === 'operations') recordLabel = 'Operation name';
  else if (key === 'params') recordLabel = 'Param name';
  else recordLabel = `${label} name`;
  return `${recordLabel} must be 1 to 64 characters and cannot be empty.`;
}

function unrecognizedKeysMessage(issue: ValidationIssue): string {
  const keys = issue.keys ?? [];
  if (keys.length === 1)
    return `The request includes an unknown field: ${keys[0]}. Remove it.`;
  if (keys.length > 1)
    return `The request includes unknown fields: ${keys.join(', ')}. Remove them.`;
  return 'The request includes an unknown field. Remove it.';
}

function messageForIssue(
  issue: ValidationIssue,
  context: ValidationContext,
): string {
  const field = fieldKey(issue, context);
  switch (issue.code) {
    case 'invalid_type':
      return invalidTypeMessage(issue, field);
    case 'too_small':
      return tooSmallMessage(issue, field.label);
    case 'too_big':
      return tooBigMessage(issue, field.label);
    case 'invalid_format':
      return formatMessage(issue, field, context);
    case 'invalid_value':
      return invalidValueMessage(issue, field.label);
    case 'invalid_key':
      return invalidKeyMessage(field);
    case 'custom':
      return customMessage(field);
    default:
      return field.label === 'Field'
        ? 'The request is not valid.'
        : `${field.label} is not valid.`;
  }
}

/**
 * Build one plain message for the first validation issue. Structural typing
 * keeps this module independent of the schema library.
 */
export function validationMessage(
  issues: readonly ValidationIssue[],
  context: ValidationContext = {},
): string {
  const issue = issues[0];
  if (!issue) return 'The request is not valid.';
  if (issue.code === 'unrecognized_keys') return unrecognizedKeysMessage(issue);
  return messageForIssue(issue, context);
}
