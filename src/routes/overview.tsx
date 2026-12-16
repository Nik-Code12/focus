import { createFileRoute, redirect } from '@tanstack/react-router';

// Overview now lives at the top of Review's History tab; keep old links working.
export const Route = createFileRoute('/overview')({
  beforeLoad: () => {
    throw redirect({ to: '/review', search: { tab: 'history' }, replace: true });
  },
});
