import { createFileRoute } from '@tanstack/react-router';
import { QuestsView } from '@/components/quest-workspace';
export const Route = createFileRoute('/quests')({
  head: () => ({ meta: [{ title: 'Your quests · Focus' }, { name: 'description', content: 'See the bigger picture and track progress across the quests that matter to you.' }, { property: 'og:title', content: 'Your quests · Focus' }, { property: 'og:description', content: 'See the bigger picture and track progress across the quests that matter to you.' }, { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary_large_image' }] }),
  component: QuestsView,
});
