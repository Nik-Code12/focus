import { createFileRoute } from '@tanstack/react-router';
import { WeeklyReviewView } from '@/components/WeeklyReviewView';

export const Route = createFileRoute('/review')({
  head: () => ({
    meta: [
      { title: 'Weekly review · Focus' },
      { name: 'description', content: 'Review how much of each week moved your categories forward.' },
      { property: 'og:title', content: 'Weekly review · Focus' },
      { property: 'og:description', content: 'Review how much of each week moved your categories forward.' },
      { property: 'og:type', content: 'website' },
      { name: 'twitter:card', content: 'summary_large_image' },
    ],
  }),
  component: WeeklyReviewView,
});
