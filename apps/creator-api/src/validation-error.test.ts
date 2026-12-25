import { describe, expect, it } from 'vitest';
import {
  attachCreatorEndpointRequest,
  couponQuoteRequest,
  createCouponRequest,
  createOfferRequest,
  createPlanRequest,
  createProjectRequest,
  createProjectServiceRequest,
  mintTicketRequest,
  paidNoticeRequest,
  recoveryVerify,
  saveCreatorEndpointRequest,
  saveProjectMarketplaceRequest,
  saveOfferOptionsRequest,
  saveProjectConfigRequest,
  servicePlanCheckoutRequest,
  updateItemRequest,
  updateNotificationRequest,
} from '@hummingbird/contracts';
import { validationMessage } from './validation-error.js';
import type { ValidationContext, ValidationIssue } from './validation-error.js';

type SchemaLike = {
  safeParse: (
    value: unknown,
  ) =>
    | { success: true }
    | { success: false; error: { issues: readonly ValidationIssue[] } };
};

function messageFor(
  schema: SchemaLike,
  value: unknown,
  context?: ValidationContext,
): string {
  const parsed = schema.safeParse(value);
  if (parsed.success) throw new Error('expected the payload to be invalid');
  return validationMessage(parsed.error.issues, context);
}

const projectId = '11111111-1111-4111-8111-111111111111';
const serviceId = '33333333-3333-4333-8333-333333333333';

describe('validationMessage', () => {
  it('has a fallback when there is no issue', () => {
    expect(validationMessage([])).toBe('The request is not valid.');
  });

  it('names a required or wrongly typed field', () => {
    expect(
      validationMessage([
        {
          code: 'invalid_type',
          expected: 'string',
          path: ['project_id'],
          message: 'Invalid input: expected string, received undefined',
        },
      ]),
    ).toBe('Project id is required.');
    expect(
      validationMessage([
        { code: 'invalid_type', expected: 'string', path: ['name'] },
      ]),
    ).toBe('Name must be text.');
    expect(
      validationMessage([
        { code: 'invalid_type', expected: 'int', path: ['quota'] },
      ]),
    ).toBe('Quota must be a whole number.');
    expect(
      validationMessage([
        { code: 'invalid_type', expected: 'number', path: ['limit'] },
      ]),
    ).toBe('Limit must be a number.');
    expect(
      validationMessage([
        { code: 'invalid_type', expected: 'array', path: ['gallery_urls'] },
      ]),
    ).toBe('Gallery image URL must be a list.');
    expect(
      validationMessage([
        {
          code: 'invalid_type',
          expected: 'object',
          path: ['display_metadata'],
        },
      ]),
    ).toBe('Display details must be an object.');
    expect(
      validationMessage([
        { code: 'invalid_type', expected: 'date', path: ['starts_at'] },
      ]),
    ).toBe('Start date must be a valid date.');
    expect(
      validationMessage([
        { code: 'invalid_type', expected: 'boolean', path: ['flag'] },
      ]),
    ).toBe('Flag must be true or false.');
    expect(
      validationMessage([
        { code: 'invalid_type', expected: 'something', path: ['flag'] },
      ]),
    ).toBe('Flag is not valid.');
  });

  it('describes a missing or non-object request body', () => {
    expect(
      validationMessage([
        {
          code: 'invalid_type',
          expected: 'object',
          path: [],
          message: 'Invalid input: expected object, received undefined',
        },
      ]),
    ).toBe('The request body is required.');
    expect(
      validationMessage([
        {
          code: 'invalid_type',
          expected: 'object',
          path: [],
          message: 'Invalid input: expected object, received string',
        },
      ]),
    ).toBe('The request body must be a JSON object.');
    expect(
      validationMessage([
        { code: 'invalid_type', expected: 'string', path: [], message: '' },
      ]),
    ).toBe('The request body is not valid.');
  });

  it('describes minimum and maximum limits for strings, numbers and lists', () => {
    expect(
      validationMessage([
        {
          code: 'too_small',
          origin: 'string',
          minimum: 1,
          inclusive: true,
          path: ['code'],
        },
      ]),
    ).toBe('Code is required.');
    expect(
      validationMessage([
        {
          code: 'too_small',
          origin: 'string',
          minimum: 16,
          inclusive: true,
          path: ['checkout_key'],
        },
      ]),
    ).toBe('Checkout key must be at least 16 characters.');
    expect(
      validationMessage([
        {
          code: 'too_small',
          origin: 'string',
          minimum: 5,
          inclusive: false,
          path: ['checkout_key'],
        },
      ]),
    ).toBe('Checkout key must be longer than 5 characters.');
    expect(
      validationMessage([
        {
          code: 'too_small',
          origin: 'string',
          path: ['checkout_key'],
        },
      ]),
    ).toBe('Checkout key is required.');
    expect(
      validationMessage([
        {
          code: 'too_small',
          origin: 'number',
          minimum: 0,
          inclusive: false,
          path: ['amount_minor'],
        },
      ]),
    ).toBe('Amount must be greater than 0.');
    expect(
      validationMessage([
        {
          code: 'too_small',
          origin: 'number',
          minimum: 1,
          inclusive: true,
          path: ['percent'],
        },
      ]),
    ).toBe('Percent must be at least 1.');
    expect(
      validationMessage([
        { code: 'too_small', origin: 'number', path: ['percent'] },
      ]),
    ).toBe('Percent is too small.');
    expect(
      validationMessage([
        {
          code: 'too_small',
          origin: 'array',
          minimum: 1,
          path: ['currencies'],
        },
      ]),
    ).toBe('Currency must include at least 1 item.');
    expect(
      validationMessage([
        {
          code: 'too_small',
          origin: 'array',
          minimum: 2,
          path: ['currencies'],
        },
      ]),
    ).toBe('Currency must include at least 2 items.');
    expect(
      validationMessage([
        { code: 'too_small', origin: 'array', path: ['currencies'] },
      ]),
    ).toBe('Currency is too short.');
    expect(
      validationMessage([
        { code: 'too_small', origin: 'bigint', minimum: 1n, path: ['quota'] },
      ]),
    ).toBe('Quota must be at least 1.');
    expect(
      validationMessage([
        { code: 'too_small', origin: 'other', path: ['quota'] },
      ]),
    ).toBe('Quota is too small.');
    expect(
      validationMessage([
        {
          code: 'too_big',
          origin: 'string',
          maximum: 64,
          inclusive: true,
          path: ['code'],
        },
      ]),
    ).toBe('Code must be 64 characters or fewer.');
    expect(
      validationMessage([
        {
          code: 'too_big',
          origin: 'number',
          maximum: 99,
          inclusive: true,
          path: ['percent'],
        },
      ]),
    ).toBe('Percent must be 99 or less.');
    expect(
      validationMessage([
        {
          code: 'too_big',
          origin: 'number',
          maximum: 99,
          inclusive: false,
          path: ['percent'],
        },
      ]),
    ).toBe('Percent must be less than 99.');
    expect(
      validationMessage([
        {
          code: 'too_big',
          origin: 'array',
          maximum: 6,
          path: ['gallery_urls'],
        },
      ]),
    ).toBe('Gallery image URL can include at most 6 items.');
    expect(
      validationMessage([
        {
          code: 'too_big',
          origin: 'array',
          maximum: 1,
          path: ['currencies'],
        },
      ]),
    ).toBe('Currency can include at most 1 item.');
    expect(
      validationMessage([
        { code: 'too_big', origin: 'string', path: ['code'] },
      ]),
    ).toBe('Code is too large.');
    expect(
      validationMessage([
        { code: 'too_big', origin: 'string', maximum: 64, path: [] },
      ]),
    ).toBe('Field must be 64 characters or fewer.');
    expect(
      validationMessage([
        { code: 'too_big', origin: 'array', path: ['currencies'] },
      ]),
    ).toBe('Currency is too long.');
    expect(
      validationMessage([
        { code: 'too_big', origin: 'other', maximum: 5, path: ['currencies'] },
      ]),
    ).toBe('Currency is too large.');
  });

  it('names URL, email, id and pattern formats', () => {
    expect(
      validationMessage([
        {
          code: 'invalid_format',
          format: 'email',
          path: ['email'],
        },
      ]),
    ).toBe('Email must be a valid email address.');
    expect(
      validationMessage([
        {
          code: 'invalid_format',
          format: 'url',
          path: ['endpoint_url'],
        },
      ]),
    ).toBe('Endpoint URL must be a full URL.');
    expect(
      validationMessage([
        {
          code: 'invalid_format',
          format: 'uuid',
          path: ['project_id'],
        },
      ]),
    ).toBe('Project id must be a valid id.');
    expect(
      validationMessage([
        {
          code: 'invalid_format',
          format: 'regex',
          path: ['item', 'slug'],
        },
      ]),
    ).toBe(
      'Offer name can use only lowercase letters, numbers, and hyphens, and must start with a letter or number.',
    );
    expect(
      validationMessage([
        {
          code: 'invalid_format',
          format: 'regex',
          path: ['currencies', 0],
        },
      ]),
    ).toBe('Currency must be a 3-letter uppercase currency code, like USD.');
    expect(
      validationMessage([
        {
          code: 'invalid_format',
          format: 'regex',
          path: ['payment_code'],
        },
      ]),
    ).toBe('Payment code can use only printable characters.');
    expect(
      validationMessage([
        {
          code: 'invalid_format',
          format: 'regex',
          path: ['idempotency_key'],
        },
      ]),
    ).toBe('Idempotency key can use only printable characters.');
    expect(
      validationMessage([
        {
          code: 'invalid_format',
          format: 'regex',
          path: ['code'],
        },
      ]),
    ).toBe('Code is not valid.');
    expect(
      validationMessage([
        {
          code: 'invalid_format',
          format: 'other',
          path: ['code'],
        },
      ]),
    ).toBe('Code is not valid.');
  });

  it('names allowed values and unknown fields', () => {
    expect(
      validationMessage([
        {
          code: 'invalid_value',
          values: ['provider_checkout', 'direct_sale'],
          path: ['payment_paths', 0],
        },
      ]),
    ).toBe('Payment path must be one of: provider checkout, direct sale.');
    expect(
      validationMessage([
        {
          code: 'invalid_value',
          values: ['slip', 'exhibit', 'index'],
          path: ['theme'],
        },
      ]),
    ).toBe('Theme must be one of: slip, exhibit, index.');
    expect(
      validationMessage([
        { code: 'invalid_value', values: [], path: ['theme'] },
      ]),
    ).toBe('Theme is not valid.');
    expect(
      validationMessage([
        {
          code: 'unrecognized_keys',
          keys: ['extra'],
          path: [],
        },
      ]),
    ).toBe('The request includes an unknown field: extra. Remove it.');
    expect(
      validationMessage([
        {
          code: 'unrecognized_keys',
          keys: ['extra', 'more'],
          path: [],
        },
      ]),
    ).toBe('The request includes unknown fields: extra, more. Remove them.');
    expect(
      validationMessage([{ code: 'unrecognized_keys', keys: [], path: [] }]),
    ).toBe('The request includes an unknown field. Remove it.');
  });

  it('names record keys and custom rules', () => {
    expect(
      validationMessage([
        {
          code: 'invalid_key',
          path: ['operations', ''],
        },
      ]),
    ).toBe('Operation name must be 1 to 64 characters and cannot be empty.');
    expect(
      validationMessage([
        {
          code: 'invalid_key',
          path: ['plan', 'operations', ''],
        },
      ]),
    ).toBe(
      'Plan operation name must be 1 to 64 characters and cannot be empty.',
    );
    expect(
      validationMessage([
        {
          code: 'invalid_key',
          path: ['params', ''],
        },
      ]),
    ).toBe('Param name must be 1 to 64 characters and cannot be empty.');
    expect(
      validationMessage([
        {
          code: 'invalid_key',
          path: ['other', ''],
        },
      ]),
    ).toBe('Other name must be 1 to 64 characters and cannot be empty.');
    expect(
      validationMessage([
        {
          code: 'custom',
          path: ['service_url'],
          message: 'https without credentials or fragment',
        },
      ]),
    ).toBe(
      'Service URL must be an HTTPS URL with no username, password, or fragment.',
    );
    expect(
      validationMessage([
        { code: 'custom', path: ['checkout_url'], message: 'https only' },
      ]),
    ).toBe('Checkout URL must be an HTTPS URL.');
    expect(
      validationMessage([
        {
          code: 'custom',
          path: ['cover_url'],
          message: 'Enter an HTTPS URL.',
        },
      ]),
    ).toBe('Enter an HTTPS URL.');
    expect(
      validationMessage([
        {
          code: 'custom',
          path: ['video_url'],
          message: 'Enter an HTTPS URL.',
        },
      ]),
    ).toBe('Enter an HTTPS URL.');
    expect(
      validationMessage([
        {
          code: 'custom',
          path: ['gallery_urls', 0],
          message: 'Enter an HTTPS URL.',
        },
      ]),
    ).toBe('Enter an HTTPS URL.');
    expect(
      validationMessage([
        {
          code: 'custom',
          path: ['mark_url'],
          message: 'Enter an HTTPS URL.',
        },
      ]),
    ).toBe('Enter an HTTPS URL.');
    expect(
      validationMessage([
        {
          code: 'custom',
          path: ['intro_video_url'],
          message: 'Enter an HTTPS URL.',
        },
      ]),
    ).toBe('Enter an HTTPS URL.');
    expect(
      validationMessage([
        { code: 'custom', path: ['path'], message: 'path only' },
      ]),
    ).toBe(
      'Service path must start with /, stay on the endpoint host, and have no spaces, fragment, or backslash.',
    );
    expect(
      validationMessage([
        {
          code: 'custom',
          path: ['studio_extra_blocks'],
          message: 'studio_extra_blocks is only allowed with the studio tier',
        },
      ]),
    ).toBe('Studio extra blocks can be used only with the Studio plan.');
    expect(
      validationMessage([
        { code: 'custom', path: ['reason'], message: 'other' },
      ]),
    ).toBe('Reason is not valid.');
  });

  it('uses a noun for an ambiguous top-level field', () => {
    expect(
      validationMessage(
        [
          {
            code: 'too_small',
            origin: 'string',
            minimum: 1,
            inclusive: true,
            path: ['name'],
          },
        ],
        { noun: 'Project' },
      ),
    ).toBe('Project name is required.');
    expect(
      validationMessage(
        [{ code: 'invalid_type', expected: 'string', path: ['code'] }],
        { noun: 'Coupon' },
      ),
    ).toBe('Coupon code must be text.');
    expect(
      validationMessage(
        [{ code: 'invalid_type', expected: 'string', path: ['url'] }],
        { noun: 'Endpoint' },
      ),
    ).toBe('Endpoint URL must be text.');
  });

  it('handles an unknown issue code and an empty path', () => {
    expect(validationMessage([{ code: 'unknown', path: ['name'] }])).toBe(
      'Name is not valid.',
    );
    expect(validationMessage([{ code: 'unknown', path: [] }])).toBe(
      'The request is not valid.',
    );
  });
});

describe('schema messages', () => {
  it('explains an invalid offer name edit', () => {
    expect(
      messageFor(updateItemRequest, {
        project_id: projectId,
        slug: 'Bad Slug',
      }),
    ).toBe(
      'Offer name can use only lowercase letters, numbers, and hyphens, and must start with a letter or number.',
    );
  });

  it('explains offer create fields', () => {
    const base = {
      project_id: projectId,
      plan: {
        name: 'Starter',
        price_minor: 500,
        currency: 'USD',
        quota: 100,
        quota_unit: 'credits',
        validity_seconds: 86_400,
        operations: {},
      },
      item: {
        slug: 'offer-one',
        service_id: serviceId,
        product_ref: 'product-1',
        display_metadata: {
          description: 'A useful offer',
          image_url: 'https://cdn.example/offer.png',
        },
      },
    };
    expect(
      messageFor(createOfferRequest, {
        ...base,
        plan: { ...base.plan, name: '' },
      }),
    ).toBe('Plan name is required.');
    expect(
      messageFor(createOfferRequest, {
        ...base,
        plan: { ...base.plan, currency: 'usd' },
      }),
    ).toBe(
      'Plan currency must be a 3-letter uppercase currency code, like USD.',
    );
    expect(
      messageFor(createOfferRequest, {
        ...base,
        plan: { ...base.plan, quota: 1.5 },
      }),
    ).toBe('Plan quota must be a whole number.');
    expect(
      messageFor(createOfferRequest, {
        ...base,
        plan: { ...base.plan, price_minor: 0 },
      }),
    ).toBe('Plan price must be greater than 0.');
    expect(
      messageFor(createOfferRequest, {
        ...base,
        plan: { ...base.plan, operations: { '': 1 } },
      }),
    ).toBe(
      'Plan operation name must be 1 to 64 characters and cannot be empty.',
    );
    expect(
      messageFor(createOfferRequest, {
        ...base,
        item: {
          ...base.item,
          display_metadata: {
            ...base.item.display_metadata,
            name: 5,
          },
        },
      }),
    ).toBe('Display name must be text.');
    expect(
      messageFor(createOfferRequest, {
        ...base,
        item: {
          ...base.item,
          display_metadata: {
            ...base.item.display_metadata,
            image_url: 'not-a-url',
          },
        },
      }),
    ).toBe('Image URL must be a full URL.');
  });

  it('explains offer media fields', () => {
    expect(
      messageFor(updateItemRequest, {
        project_id: projectId,
        cover_url: 'http://cdn.example/cover.png',
      }),
    ).toBe('Enter an HTTPS URL.');
    expect(
      messageFor(updateItemRequest, {
        project_id: projectId,
        video_url: 'ftp://cdn.example/offer.mp4',
      }),
    ).toBe('Enter an HTTPS URL.');
    expect(
      messageFor(updateItemRequest, {
        project_id: projectId,
        gallery_urls: [
          'https://cdn.example/1.png',
          'https://cdn.example/2.png',
          'https://cdn.example/3.png',
          'https://cdn.example/4.png',
          'https://cdn.example/5.png',
          'https://cdn.example/6.png',
          'https://cdn.example/7.png',
        ],
      }),
    ).toBe('Gallery image URL can include at most 6 items.');
    expect(
      messageFor(updateItemRequest, {
        project_id: projectId,
        plan_version_id: 'not-an-id',
      }),
    ).toBe('Plan version id must be a valid id.');
    expect(
      messageFor(updateItemRequest, {
        project_id: projectId,
        gallery_layout: 'masonry',
      }),
    ).toBe('Gallery layout must be one of: grid, large.');
  });

  it('explains project marketplace fields', () => {
    expect(
      messageFor(saveProjectMarketplaceRequest, {
        theme: 'slip',
        accent: 'rust',
        mark_url: 'http://cdn.example/mark.png',
        cover_url: null,
        intro_video_url: null,
      }),
    ).toBe('Enter an HTTPS URL.');
    expect(
      messageFor(saveProjectMarketplaceRequest, {
        theme: 'weird',
        accent: 'rust',
        mark_url: null,
        cover_url: null,
        intro_video_url: null,
      }),
    ).toBe(
      'Theme must be one of: slip, exhibit, index, pillow, prompt, stamp.',
    );
    expect(
      messageFor(saveProjectMarketplaceRequest, {
        theme: 'slip',
        accent: 'rust',
        mark_url: null,
        cover_url: null,
        intro_video_url: null,
        list_layout: 'grid',
      }),
    ).toBe('Offer list must be one of: cards, rows.');
    expect(
      messageFor(saveProjectMarketplaceRequest, {
        theme: 'slip',
        accent: 'rust',
        mark_url: null,
        cover_url: null,
        intro_video_url: null,
        cover_style: 'video',
      }),
    ).toBe('Cover style must be one of: image, art, type.');
  });

  it('explains project config fields', () => {
    expect(
      messageFor(saveProjectConfigRequest, {
        service_url: 'http://creator.example/api',
        payment_paths: [],
        checkout_url: null,
        params: {},
      }),
    ).toBe(
      'Service URL must be an HTTPS URL with no username, password, or fragment.',
    );
    expect(
      messageFor(saveProjectConfigRequest, {
        service_url: null,
        payment_paths: ['bogus'],
        checkout_url: null,
        params: {},
      }),
    ).toBe('Payment path must be one of: provider checkout, direct sale.');
    expect(
      messageFor(saveProjectConfigRequest, {
        service_url: null,
        payment_paths: [],
        checkout_url: 'http://checkout.example/pay',
        params: {},
      }),
    ).toBe('Checkout URL must be an HTTPS URL.');
    expect(
      messageFor(saveProjectConfigRequest, {
        service_url: null,
        payment_paths: [],
        checkout_url: null,
        params: { '': 'value' },
      }),
    ).toBe('Param name must be 1 to 64 characters and cannot be empty.');
  });

  it('explains project, service and endpoint fields', () => {
    expect(
      messageFor(createProjectRequest, { name: '   ' }, { noun: 'Project' }),
    ).toBe('Project name is required.');
    expect(
      messageFor(
        createProjectRequest,
        { name: 'x'.repeat(201) },
        { noun: 'Project' },
      ),
    ).toBe('Project name must be 200 characters or fewer.');
    expect(
      messageFor(
        createProjectServiceRequest,
        { project_id: projectId, name: '', path: '/api/chat' },
        { noun: 'Service' },
      ),
    ).toBe('Service name is required.');
    expect(
      messageFor(createProjectServiceRequest, {
        project_id: projectId,
        name: 'Chat',
        path: 'https://other.example/api',
      }),
    ).toBe(
      'Service path must start with /, stay on the endpoint host, and have no spaces, fragment, or backslash.',
    );
    expect(
      messageFor(saveCreatorEndpointRequest, {
        project_id: projectId,
        endpoint_url: 'not a url',
      }),
    ).toBe('Endpoint URL must be a full URL.');
    expect(
      messageFor(
        attachCreatorEndpointRequest,
        { project_id: projectId, url: 'not a url', bearer_token: 'secret' },
        { noun: 'Endpoint' },
      ),
    ).toBe('Endpoint URL must be a full URL.');
    expect(
      messageFor(attachCreatorEndpointRequest, {
        project_id: projectId,
        url: 'https://creator.example/api',
        bearer_token: '',
      }),
    ).toBe('Bearer token is required.');
  });

  it('explains plan, coupon, offer option and account fields', () => {
    expect(
      messageFor(
        createPlanRequest,
        {
          project_id: projectId,
          name: '',
          price_minor: 500,
          currency: 'USD',
          quota: 100,
          quota_unit: 'credits',
          validity_seconds: 86_400,
          operations: {},
        },
        { noun: 'Plan' },
      ),
    ).toBe('Plan name is required.');
    expect(
      messageFor(
        createCouponRequest,
        {
          sellable_item_id: projectId,
          code: '',
          discount_type: 'bogus',
        },
        { noun: 'Coupon' },
      ),
    ).toBe('Coupon code is required.');
    expect(
      messageFor(
        createCouponRequest,
        {
          sellable_item_id: projectId,
          code: 'SAVE10',
          discount_type: 'bogus',
        },
        { noun: 'Coupon' },
      ),
    ).toBe('Discount type must be one of: percent, fixed.');
    expect(
      messageFor(
        createCouponRequest,
        {
          sellable_item_id: projectId,
          code: 'SAVE10',
          discount_type: 'percent',
          percent: 0,
        },
        { noun: 'Coupon' },
      ),
    ).toBe('Percent must be at least 1.');
    expect(
      messageFor(
        createCouponRequest,
        {
          sellable_item_id: projectId,
          code: 'SAVE10',
          discount_type: 'percent',
          percent: 10,
          starts_at: 'not-a-date',
        },
        { noun: 'Coupon' },
      ),
    ).toBe('Start date must be a valid date.');
    expect(
      messageFor(
        createCouponRequest,
        {
          sellable_item_id: projectId,
          code: 'SAVE10',
          discount_type: 'fixed',
          amount_minor: 100,
          max_redemptions: 0,
        },
        { noun: 'Coupon' },
      ),
    ).toBe('Maximum redemptions must be greater than 0.');
    expect(
      messageFor(
        couponQuoteRequest,
        {
          sellable_item_link_id: 'link-1',
          code: '',
        },
        { noun: 'Coupon' },
      ),
    ).toBe('Coupon code is required.');
    expect(
      messageFor(saveOfferOptionsRequest, {
        currencies: ['USD'],
        quota_units: [''],
        validity_presets: [1],
        operation_names: ['call'],
      }),
    ).toBe('Quota unit is required.');
    expect(
      messageFor(saveOfferOptionsRequest, {
        currencies: ['usd'],
        quota_units: ['credits'],
        validity_presets: [1],
        operation_names: ['call'],
      }),
    ).toBe('Currency must be a 3-letter uppercase currency code, like USD.');
    expect(
      messageFor(saveOfferOptionsRequest, {
        currencies: ['USD'],
        quota_units: ['credits'],
        validity_presets: [0],
        operation_names: [''],
      }),
    ).toBe('Validity preset must be greater than 0.');
    expect(
      messageFor(saveOfferOptionsRequest, {
        currencies: ['USD'],
        quota_units: ['credits'],
        validity_presets: [1],
        operation_names: [''],
      }),
    ).toBe('Operation name is required.');
    expect(messageFor(updateNotificationRequest, { email: 'bad' })).toBe(
      'Email must be a valid email address.',
    );
  });

  it('explains commerce and service plan fields', () => {
    expect(
      messageFor(mintTicketRequest, {
        project_id: projectId,
        sellable_item_id: serviceId,
        idempotency_key: '44444444-4444-4444-8444-444444444444',
        extra: true,
      }),
    ).toBe('The request includes an unknown field: extra. Remove it.');
    expect(
      messageFor(mintTicketRequest, {
        project_id: projectId,
        sellable_item_id: serviceId,
        idempotency_key: '44444444-4444-4444-8444-444444444444',
        payment_code: 'bad\ncode',
      }),
    ).toBe('Payment code can use only printable characters.');
    expect(
      messageFor(paidNoticeRequest, {
        amount_minor: 500,
        currency: 'usd',
      }),
    ).toBe('Currency must be a 3-letter uppercase currency code, like USD.');
    expect(
      messageFor(paidNoticeRequest, {
        checkout_key: 'short',
        amount_minor: 500,
        currency: 'USD',
      }),
    ).toBe('Checkout key must be at least 16 characters.');
    expect(
      messageFor(
        recoveryVerify,
        { email: 'bad', code: '12' },
        { noun: 'Recovery' },
      ),
    ).toBe('Email must be a valid email address.');
    expect(
      messageFor(
        recoveryVerify,
        { email: 'buyer@example.com', code: '12' },
        { noun: 'Recovery' },
      ),
    ).toBe('Recovery code must be 6 digits.');
    expect(messageFor(servicePlanCheckoutRequest, { tier: 'bogus' })).toBe(
      'Plan tier must be one of: starter, builder, studio.',
    );
    expect(
      messageFor(servicePlanCheckoutRequest, {
        tier: 'starter',
        studio_extra_blocks: 1,
      }),
    ).toBe('Studio extra blocks can be used only with the Studio plan.');
  });
});
