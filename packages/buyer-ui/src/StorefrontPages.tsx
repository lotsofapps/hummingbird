import { useCallback, useEffect, useState } from 'react';
import type { PublicItem, PublicProject } from '@hummingbird/contracts';
import { ApiError, api, errorMessage } from './api';
import { BuyerOffer } from './BuyerOffer';
import { StorefrontPage, StorefrontStatus } from './StorefrontView';
import {
  projectNotAvailableDocument,
  projectPageDocument,
  removedOfferDocument,
  unknownOfferDocument,
  type StorefrontDocument,
} from './storefront';

type Load<T> = {
  data: T | null;
  failure: unknown;
  loading: boolean;
  reload: () => void;
};

function isNotFound(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}

function usePublicLoad<T>(load: () => Promise<T>): Load<T> {
  const [data, setData] = useState<T | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((value) => value + 1), []);

  useEffect(() => {
    let current = true;
    setFailure(null);
    setLoading(true);
    load().then(
      (result) => {
        if (!current) return;
        setData(result);
        setLoading(false);
      },
      (error: unknown) => {
        if (!current) return;
        setData(null);
        setFailure(error);
        setLoading(false);
      },
    );
    return () => {
      current = false;
    };
  }, [load, version]);

  return { data, failure, loading, reload };
}

function failurePage(error: unknown, reload: () => void) {
  return (
    <StorefrontStatus
      state="error"
      message={errorMessage(error)}
      onRetry={reload}
    />
  );
}

/** The client-rendered project page for a loaded public project. */
export function ProjectPage({ project }: { project: PublicProject }) {
  return <StorefrontPage document={projectPageDocument(project)} />;
}

export function ProjectPageView({ publicId }: { publicId: string }) {
  const load = useCallback(() => api.publicProject(publicId), [publicId]);
  const result = usePublicLoad<PublicProject>(load);
  if (result.loading) {
    return <StorefrontStatus state="loading" message="Loading the project…" />;
  }
  if (result.failure) {
    if (isNotFound(result.failure)) {
      return <StorefrontPage document={projectNotAvailableDocument()} />;
    }
    return failurePage(result.failure, result.reload);
  }
  return result.data ? <ProjectPage project={result.data} /> : null;
}

function buyDocument(item: PublicItem): StorefrontDocument | null {
  if (item.project.status !== 'live') {
    return projectNotAvailableDocument(
      item.seller_name,
      item.project.theme,
      item.project.accent,
    );
  }
  if (item.offer_state !== 'published') return removedOfferDocument(item);
  return null;
}

export function BuyPageView({ linkId }: { linkId: string }) {
  const load = useCallback(() => api.publicItem(linkId), [linkId]);
  const result = usePublicLoad<PublicItem>(load);
  if (result.loading) {
    return <StorefrontStatus state="loading" message="Loading the offer…" />;
  }
  if (result.failure) {
    if (isNotFound(result.failure)) {
      return <StorefrontPage document={unknownOfferDocument()} />;
    }
    return failurePage(result.failure, result.reload);
  }
  if (!result.data) return null;
  const stateDocument = buyDocument(result.data);
  if (stateDocument) return <StorefrontPage document={stateDocument} />;
  return <BuyerOffer item={result.data} linkId={linkId} />;
}
