import { createFileRoute } from '@tanstack/react-router';
import { ReviewView } from '@/components/ReviewView';

export const Route = createFileRoute('/review')({
  head: () => ({
    meta: [
      { title: 'Review & Closeout · Focus' },
      { name: 'description', content: 'Close out today in 90 seconds, browse your review history, and track weekly progress across your North Stars.' },
      { property: 'og:title', content: 'Review & Closeout · Focus' },
      { property: 'og:description', content: 'Close out today in 90 seconds, browse your review history, and track weekly progress across your North Stars.' },
      { property: 'og:type', content: 'website' },
      { name: 'twitter:card', content: 'summary_large_image' },
    ],
  }),
  component: () => <ReviewView />,
});
