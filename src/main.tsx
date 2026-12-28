import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';

// Visitors never download the admin, and the admin never downloads the storefront.
const Page = /^\/admin\/?$/.test(location.pathname) ? lazy(() => import('./admin/Admin')) : lazy(() => import('./Store'));

createRoot(document.getElementById('root')!).render(<StrictMode><Suspense><Page /></Suspense></StrictMode>);
