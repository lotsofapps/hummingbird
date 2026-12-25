import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { ItemView, PlanView, ProjectView } from '@hummingbird/contracts';
import { ApiError } from '../api';
import { ProjectSheet } from './Console';
import { ProjectLifecycle, ProjectStatus } from './SetupPage';
import { NewOfferAction, OfferList } from './OffersPage';
import { OfferActions, OfferStateLabel, ServiceUrlNotice } from './OfferPage';
import { ErrorNote } from './ui';

const time = '2026-11-18T08:00:00.000Z';

function project(status: ProjectView['status']): ProjectView {
  const config: ProjectView['config']['sandbox'] = {
    service_url: null,
    payment_paths: ['provider_checkout'],
    checkout_url: 'https://creator.example/checkout',
    params: {},
  };
  return {
    id: 'project_1',
    name: 'Default',
    public_id: 'pub_project_1',
    theme: 'slip',
    accent: 'rust',
    mark_url: null,
    cover_url: null,
    intro_video_url: null,
    list_layout: null,
    cover_style: null,
    status,
    config: { sandbox: config, live: config },
    on_sale:
      status === 'live'
        ? { on_sale: true }
        : status === 'archived'
          ? {
              on_sale: false,
              reason_code: 'project_archived',
              reason: 'The project is archived.',
              fix_url: '/setup/project',
            }
          : {
              on_sale: false,
              reason_code: 'project_sandbox',
              reason: 'This project is in Sandbox, so it cannot sell.',
              fix_url: '/setup/project',
            },
    endpoint_count: 1,
    plan_count: 1,
    item_count: 1,
    created_at: time,
    updated_at: time,
  };
}

const plan: PlanView = {
  id: 'plan_version_1',
  project_id: 'project_1',
  name: 'Starter',
  version: 1,
  price_minor: 2000,
  currency: 'USD',
  quota: 100,
  quota_unit: 'requests',
  validity_seconds: 2_592_000,
  operations: { generate: 1 },
  created_at: time,
  current: true,
  items: 1,
};

const publishedItem: ItemView = {
  id: 'item_1',
  project_id: 'project_1',
  slug: 'demo-item',
  link_id: 'demoLink1234',
  plan_version_id: plan.id,
  product_ref: 'prod_demo_1',
  endpoint_url: 'https://creator.example/metadata',
  service_id: null,
  service_name: null,
  service_url: null,
  creator_connection_id: 'connection_1',
  display_metadata: {
    name: 'Demo item',
    description: 'A sellable item.',
    image_url: 'https://creator.example/image.png',
  },
  cover_url: null,
  video_url: null,
  gallery_urls: [],
  gallery_layout: null,
  stage: 'published' as const,
  on_sale: { on_sale: true } as const,
  published_at: time,
  created_at: time,
};

const draftItem: ItemView = {
  ...publishedItem,
  stage: 'draft' as const,
  on_sale: {
    on_sale: false,
    reason_code: 'offer_draft',
    reason: 'This offer is a draft. Publish it before it can sell.',
    fix_url: '/offers',
  },
  published_at: null,
};

const noop = () => undefined;

describe('archived project console', () => {
  it('marks an archived project in the Projects list', () => {
    const html = renderToStaticMarkup(
      <ProjectSheet
        projects={[project('live'), { ...project('archived'), name: 'Old' }]}
        view="live"
        selectedId="project_1"
        onSelect={noop}
        onClose={noop}
        onCreated={noop}
      />,
    );
    expect(html).toContain('Default');
    expect(html).toContain('Archived');
    expect(html).toContain('1 project');
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('Old');
  });

  it('shows Archived on the project Setup page and offers Unarchive', () => {
    const archived = project('archived');
    const status = renderToStaticMarkup(<ProjectStatus project={archived} />);
    expect(status).toContain('Archived');
    expect(status).toContain('selling is stopped');
    const lifecycle = renderToStaticMarkup(
      <ProjectLifecycle
        project={archived}
        navigate={noop}
        onProjectsChanged={noop}
        onChanged={noop}
      />,
    );
    expect(lifecycle).toContain('Unarchive project');
    expect(lifecycle).not.toContain('Archive project');
    const live = renderToStaticMarkup(
      <ProjectLifecycle
        project={project('live')}
        navigate={noop}
        onProjectsChanged={noop}
        onChanged={noop}
      />,
    );
    expect(live).toContain('Archive project');
  });

  it('shows archived instead of live in the offer list and disables New offer', () => {
    const archived = project('archived');
    const list = renderToStaticMarkup(
      <OfferList
        project={archived}
        items={[publishedItem]}
        plans={[plan]}
        onOpen={noop}
      />,
    );
    expect(list).toContain('demo-item');
    expect(list).toContain('>archived<');
    expect(list).not.toContain('>live<');
    const action = renderToStaticMarkup(
      <NewOfferAction project={archived} onNew={noop} />,
    );
    expect(action).toMatch(/<button[^>]*disabled[^>]*>New offer<\/button>/);
    expect(action).toContain('The project is archived.');
    const live = renderToStaticMarkup(
      <NewOfferAction project={project('live')} onNew={noop} />,
    );
    expect(live).toContain('href="#"');
    expect(live).not.toContain('disabled');
  });

  it('shows archived on an item detail and disables edit, duplicate and publish', () => {
    const archived = project('archived');
    const state = renderToStaticMarkup(
      <OfferStateLabel project={archived} item={publishedItem} />,
    );
    expect(state).toContain('archived');
    expect(state).not.toContain('live');
    const actions = renderToStaticMarkup(
      <OfferActions
        project={archived}
        item={draftItem}
        busy={false}
        claimRefusal="The project is archived."
        onEdit={noop}
        onDuplicate={noop}
        onClaimCode={noop}
        onPublish={noop}
      />,
    );
    expect(actions).toMatch(/<button[^>]*disabled[^>]*>Edit<\/button>/);
    expect(actions).toMatch(/<button[^>]*disabled[^>]*>Duplicate<\/button>/);
    expect(actions).toMatch(/<button[^>]*disabled[^>]*>Publish<\/button>/);
    expect(actions).not.toContain('href="#"');
    expect(actions).toContain('The project is archived.');
    const live = renderToStaticMarkup(
      <OfferActions
        project={project('live')}
        item={draftItem}
        busy={false}
        claimRefusal={null}
        onEdit={noop}
        onDuplicate={noop}
        onClaimCode={noop}
        onPublish={noop}
      />,
    );
    expect(live).toContain('>Edit</a>');
    expect(live).toContain('>Duplicate</a>');
    expect(live).not.toMatch(/<button[^>]*disabled[^>]*>Publish<\/button>/);
  });

  it('prompts for a service when an offer has none', () => {
    const draft = renderToStaticMarkup(<ServiceUrlNotice item={draftItem} />);
    expect(draft).toContain('data-service-url-required');
    expect(draft).toContain('Service required.');
    expect(draft).toContain('before publishing');
    const legacy = renderToStaticMarkup(
      <ServiceUrlNotice item={publishedItem} />,
    );
    expect(legacy).toContain('no linked service yet');
    expect(legacy).toContain('no direct use link');
    const complete = renderToStaticMarkup(
      <ServiceUrlNotice
        item={{ ...publishedItem, service_url: 'https://creator.example/use' }}
      />,
    );
    expect(complete).toBe('');
  });

  it('renders an API project_archived refusal in the console error style', () => {
    const html = renderToStaticMarkup(
      <ErrorNote
        error={
          new ApiError({
            status: 409,
            code: 'project_archived',
            message: 'The project is archived.',
          })
        }
      />,
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain('error-note');
    expect(html).toContain('The project is archived.');
  });
});
