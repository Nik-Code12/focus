import { createFileRoute } from '@tanstack/react-router';
import { OverviewView } from '@/components/OverviewView';
export const Route = createFileRoute('/overview')({
  head: () => ({ meta: [{ title: 'Overview · Focus' }, { name: 'description', content: 'See total and weekly focus hours across your three North Stars.' }, { property: 'og:title', content: 'Overview · Focus' }, { property: 'og:description', content: 'See total and weekly focus hours across your three North Stars.' }, { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary_large_image' }] }),
  component: OverviewView,
});
