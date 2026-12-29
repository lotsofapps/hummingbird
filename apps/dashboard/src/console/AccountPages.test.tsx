import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { NotificationView, ServicePlanView } from '@hummingbird/contracts';
import {
  AccountIdentityPage,
  AccountIndexPage,
  AccountNotificationsPage,
  AccountPlanPage,
  shortAccountId,
} from './AccountPages';

const noop = () => undefined;

function plan(overrides: Partial<ServicePlanView> = {}): ServicePlanView {
  return {
    status: 'active',
    tier: 'free',
    studio_extra_blocks: 0,
    price_minor: 0,
    currency: 'USD',
    live_service_limit: 0,
    live_services: 0,
    available_live_services: 0,
    sandbox_limit: 1,
    sandbox_projects: 1,
    restricted_service_count: 0,
    restricted_services: [],
    pending_change: null,
    notices: [],
    ...overrides,
  };
}

const studio = plan({
  status: 'active',
  tier: 'studio',
  studio_extra_blocks: 1,
  price_minor: 2500,
  live_service_limit: 15,
  live_services: 1,
  available_live_services: 14,
  sandbox_limit: 7,
  sandbox_projects: 0,
  waffo_order_id: 'sub_1',
  current_period_end: '2027-01-01T00:00:00.000Z',
});

function renderPlan(overrides: Partial<ServicePlanView> = {}, value = studio) {
  return renderToStaticMarkup(
    <AccountPlanPage
      plan={{ ...value, ...overrides }}
      loadError={null}
      onChanged={noop}
      navigate={noop}
    />,
  );
}

describe('Account pages', () => {
  it('lists each topic with its live state on the Account index', () => {
    const html = renderToStaticMarkup(
      <AccountIndexPage
        plan={studio}
        planError={null}
        notification={{ email: 'y***@northline.dev' }}
        notificationError={null}
        creatorId="creator_7e2f4c1a-9b3d-4e6a-8f10-2c5d6a7b8e9f"
        navigate={noop}
      />,
    );
    expect(html).toContain('<h2>Account</h2>');
    expect(html).toContain('Back');
    expect(html).toMatch(/class="trail-back"[^>]*disabled/);
    expect(html).toContain('href="/account/plan"');
    expect(html).toContain('href="/account/notifications"');
    expect(html).toContain('href="/account/identity"');
    expect(html).toContain('Studio · $25.00/month · Active');
    expect(html).toContain('Email set · y***@northline.dev');
    expect(html).toContain('Account ID creator_7e2f4c1a…');
    expect(html).toContain('#i-plan');
    expect(html).toContain('#i-bell');
    expect(html).toContain('#i-id');
  });

  it('reads clear summaries while Account data loads or fails', () => {
    const loading = renderToStaticMarkup(
      <AccountIndexPage
        plan={null}
        planError={null}
        notification={null}
        notificationError={null}
        creatorId="creator_1"
        navigate={noop}
      />,
    );
    expect(loading).toContain('Reading plan…');
    expect(loading).toContain('Reading notifications…');

    const failed = renderToStaticMarkup(
      <AccountIndexPage
        plan={null}
        planError="network down"
        notification={null}
        notificationError="network down"
        creatorId="creator_1"
        navigate={noop}
      />,
    );
    expect(failed).toContain('Plan unavailable');
    expect(failed).toContain('Notifications unavailable');

    const noEmail = renderToStaticMarkup(
      <AccountIndexPage
        plan={plan({ status: 'active', tier: 'free', price_minor: 0 })}
        planError={null}
        notification={{ email: null }}
        notificationError={null}
        creatorId="creator_7e2f4c1a-9b3d-4e6a-8f10-2c5d6a7b8e9f"
        navigate={noop}
      />,
    );
    expect(noEmail).toContain('Free · $0.00/month · No subscription');
    expect(noEmail).toContain('No email set');
  });

  it('shows the current plan facts and what it covers without plan notices', () => {
    const html = renderPlan({
      notices: [{ code: 'launch_grace', message: 'Launch grace ends soon.' }],
    });
    expect(html).toContain('<h2>Plan</h2>');
    expect(html).toContain('Back');
    expect(html).toContain('/account');
    expect(html).not.toMatch(/class="trail-back"[^>]*disabled/);
    expect(html).toContain('<b>Studio</b> · $25.00/month');
    expect(html).toContain('Active');
    expect(html).toContain('Renews');
    expect(html).toContain('1 January 2027');
    expect(html).toContain('What it covers');
    expect(html).toContain('1 of 15 used');
    expect(html).toContain('· 14 available');
    expect(html).toContain('0 of 7 used');
    expect(html).toContain('1 Studio block');
    expect(html).toContain('adds 5 live services and 1 sandbox project');
    expect(html).toContain('Change plan');
    expect(html).toContain('Studio');
    expect(html).toContain('Current plan');
    expect(html).toContain('Selected');
    expect(html).toContain('Studio with 1 extra block');
    expect(html).toContain('$25.00/month');
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Current plan<\/button>/);
    expect(html).toContain('Extra blocks');
    expect(html).toContain(
      '$5.00/month each · adds 5 live services and 1 sandbox project',
    );
    expect(html).not.toContain('Launch grace ends soon.');
  });

  it('shows past-due grace instead of a renewal date', () => {
    const html = renderPlan({
      status: 'past_due',
      grace_ends_at: '2027-01-05T00:00:00.000Z',
    });
    expect(html).toContain('Past due');
    expect(html).toContain('Grace ends');
    expect(html).toContain('5 January 2027');
    expect(html).toContain('live services keep running until then');
    expect(html).not.toContain('>Renews<');
  });

  it('shows a scheduled change after the renewal date', () => {
    const html = renderPlan({
      pending_change: {
        tier: 'builder',
        studio_extra_blocks: 0,
        effective_at: '2027-01-01T00:00:00.000Z',
      },
    });
    expect(html).toContain('Renews');
    expect(html).toContain('· then Builder · $10.00/month');
  });

  it('disables plan changes and lists paused services when restricted', () => {
    const html = renderPlan({
      status: 'restricted',
      restricted_service_count: 2,
      restricted_services: [
        {
          id: 'service-1',
          name: 'Booking page',
          project_id: 'project-1',
          project_name: 'Northline',
        },
        {
          id: 'service-2',
          name: 'Order form',
          project_id: 'project-2',
          project_name: 'Field Notes',
        },
      ],
    });
    expect(html).toContain('Restricted');
    expect(html).toContain('Paused services');
    expect(html).toContain('2 live services:');
    expect(html).toContain(
      'Booking page (Northline), Order form (Field Notes)',
    );
    expect(html).toContain('they return when the plan covers them');
    expect(html).toMatch(/<fieldset[^>]*disabled/);
    expect(html).toMatch(/<input[^>]*type="radio"[^>]*disabled/);
    expect(html).toContain(
      'The service plan is restricted. The plan cannot be changed right now.',
    );
  });

  it('offers to start a plan when there is no subscription', () => {
    const html = renderPlan({}, plan());
    expect(html).toContain('No subscription');
    expect(html).toContain('Free');
    expect(html).toContain(
      'Choose a plan to publish live services and sandbox projects.',
    );
    expect(html).toContain('Choose a plan');
    expect(html).not.toContain('What it covers');
    expect(html).not.toContain('>Renews<');
    expect(html).toContain('Selected');
    expect(html).toContain('Starter');
    expect(html).toContain('$5.00/month');
    expect(html).toMatch(/<button[^>]*>Start Starter<\/button>/);
    expect(html).toContain(
      'You will go to a hosted payment page to start the plan. Nothing is charged until you pay there.',
    );
  });

  it('shows plan loading and read errors', () => {
    const loading = renderToStaticMarkup(
      <AccountPlanPage
        plan={null}
        loadError={null}
        onChanged={noop}
        navigate={noop}
      />,
    );
    expect(loading).toContain('Reading your service plan…');

    const failed = renderToStaticMarkup(
      <AccountPlanPage
        plan={null}
        loadError={new Error('network down')}
        onChanged={noop}
        navigate={noop}
      />,
    );
    expect(failed).toContain('Could not read your service plan');
    expect(failed).toContain('network down');
  });

  it('shows the masked email and both notification actions', () => {
    const html = renderToStaticMarkup(
      <AccountNotificationsPage
        notification={{ email: 'y***@northline.dev' }}
        loadError={null}
        onSaved={noop}
        navigate={noop}
      />,
    );
    expect(html).toContain('<h2>Notifications</h2>');
    expect(html).toContain('y***@northline.dev');
    expect(html).toContain(
      'Platform alerts for this account go here. Buyers never see this address.',
    );
    expect(html).toContain('Change email');
    expect(html).toContain('Remove email');
  });

  it('shows the off state when no email is set', () => {
    const value: NotificationView = { email: null };
    const html = renderToStaticMarkup(
      <AccountNotificationsPage
        notification={value}
        loadError={null}
        onSaved={noop}
        navigate={noop}
      />,
    );
    expect(html).toContain('No email set');
    expect(html).toContain(
      'Platform alerts are off. Add an email to receive them.',
    );
    expect(html).toContain('Add email');
    expect(html).not.toContain('Remove email');
  });

  it('shows notification loading and read errors', () => {
    const loading = renderToStaticMarkup(
      <AccountNotificationsPage
        notification={null}
        loadError={null}
        onSaved={noop}
        navigate={noop}
      />,
    );
    expect(loading).toContain('Reading your notification email…');

    const failed = renderToStaticMarkup(
      <AccountNotificationsPage
        notification={null}
        loadError={new Error('network down')}
        onSaved={noop}
        navigate={noop}
      />,
    );
    expect(failed).toContain('Could not read your notification email');
    expect(failed).toContain('network down');
  });

  it('shows the identity facts and sign out with their helper sentences', () => {
    const html = renderToStaticMarkup(
      <AccountIdentityPage
        creatorId="creator_7e2f4c1a-9b3d-4e6a-8f10-2c5d6a7b8e9f"
        navigate={noop}
        onSignOut={noop}
      />,
    );
    expect(html).toContain('<h2>Identity</h2>');
    expect(html).toContain('creator_7e2f4c1a-9b3d-4e6a-8f10-2c5d6a7b8e9f');
    expect(html).toContain(
      'The platform operator uses this ID for your account.',
    );
    expect(html).toContain('Managed by the platform operator.');
    expect(html).toContain('The console does not list your sign-in methods.');
    expect(html).toContain(
      'Sign out of the creator console. You will need to sign in again.',
    );
    expect(html).toMatch(/<button[^>]*>Sign out<\/button>/);
  });

  it('shortens only long account IDs', () => {
    expect(shortAccountId('creator_7e2f4c1a-9b3d-4e6a')).toBe(
      'creator_7e2f4c1a…',
    );
    expect(shortAccountId('creator_12345678')).toBe('creator_12345678');
  });
});
