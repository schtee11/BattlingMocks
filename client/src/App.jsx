import { lazy, Suspense, useEffect } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import Navbar, { hidesTabbar } from './components/Navbar.jsx';
import Home from './pages/Home.jsx';
import { ErrorBoundary } from './components/ErrorBoundary.jsx';
import { Skeleton } from './components/ui/Skeleton.jsx';
import { trackPageView } from './lib/telemetry.js';

// Code-split every non-landing route so the initial bundle stays small.
const Join = lazy(() => import('./pages/Join.jsx'));
const Admin = lazy(() => import('./pages/Admin.jsx'));
const TeamMock = lazy(() => import('./pages/TeamMock.jsx'));
const AuthCallback = lazy(() => import('./pages/AuthCallback.jsx'));
const NotFound = lazy(() => import('./pages/NotFound.jsx'));
const Settings = lazy(() => import('./pages/Settings.jsx'));
const BigBoard = lazy(() => import('./pages/BigBoard.jsx'));
const Guide = lazy(() => import('./pages/Guide.jsx'));
const About = lazy(() => import('./pages/About.jsx'));
const FrontOffice = lazy(() => import('./pages/FrontOffice.jsx'));
const League = lazy(() => import('./pages/League.jsx'));
const SharedOffseason = lazy(() => import('./pages/SharedOffseason.jsx'));
const Privacy = lazy(() => import('./pages/Privacy.jsx'));
const Terms = lazy(() => import('./pages/Terms.jsx'));

function RouteLoader() {
  return (
    <div className="max-w-3xl mx-auto px-4 py-10 space-y-3">
      <Skeleton className="h-10 w-64" />
      <Skeleton className="h-6 w-48" />
      <div className="mt-6 space-y-2">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-14 w-full" />
        ))}
      </div>
    </div>
  );
}

export default function App() {
  const location = useLocation();
  // Count page views (first-party, no cookies; see lib/telemetry.js).
  useEffect(() => { trackPageView(location.pathname); }, [location.pathname]);
  return (
    <div className="h-full flex flex-col text-text-primary">
      <Navbar />
      <div className={`flex-1 min-h-0 ${hidesTabbar(location) ? '' : 'max-md:pb-[calc(58px+env(safe-area-inset-bottom,0px))]'}`}>
      <ErrorBoundary key={location.pathname}>
        <div className="route-fade h-full">
          <Suspense fallback={<RouteLoader />}>
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/office" element={<FrontOffice />} />
              <Route path="/league" element={<League />} />
              <Route path="/o/:slug" element={<SharedOffseason />} />
              <Route path="/join" element={<Join />} />
              {/* The contest and prediction pages are retired; old links land in the front office. */}
              <Route path="/draft" element={<Navigate to="/office" replace />} />
              <Route path="/leaderboard" element={<Navigate to="/office" replace />} />
              <Route path="/my-mock" element={<Navigate to="/office" replace />} />
              <Route path="/team-mock" element={<TeamMock />} />
              <Route path="/live" element={<Navigate to="/office" replace />} />
              <Route path="/admin" element={<Admin />} />
              <Route path="/settings" element={<Settings />} />
              <Route path="/my-board" element={<BigBoard />} />
              <Route path="/guide" element={<Guide />} />
              <Route path="/about" element={<About />} />
              <Route path="/privacy" element={<Privacy />} />
              <Route path="/terms" element={<Terms />} />
              <Route path="/auth/callback" element={<AuthCallback />} />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
        </div>
      </ErrorBoundary>
      </div>
      <Toaster
        position="top-right"
        // Short default so rapid-fire events (e.g. fast drafting) don't leave
        // a tower of banners covering the Draft/Submit buttons.
        toastOptions={{
          duration: 2000,
          style: {
            background: 'var(--bg-surface)',
            color: 'var(--text-primary)',
            border: '1px solid var(--border-subtle)',
          },
        }}
      />
    </div>
  );
}
