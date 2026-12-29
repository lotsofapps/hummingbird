import { ProjectPageView } from '@hummingbird/buyer-ui/StorefrontPages';

export function ProjectPage({ publicId }: { publicId: string }) {
  return <ProjectPageView publicId={publicId} />;
}
