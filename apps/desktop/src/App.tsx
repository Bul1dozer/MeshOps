import { Route, Routes } from 'react-router-dom';
import { Shell } from './components/Shell';
import { NAV_ITEMS } from './nav';
import { Overview } from './pages/Overview';
import { Placeholder } from './pages/Placeholder';
import { Settings } from './pages/Settings';
import { BackendProvider, type BackendProviderProps } from './state/backend';
import { UiProvider } from './state/ui';

export function AppProviders({
  children,
  ...backend
}: Omit<BackendProviderProps, 'children'> & { children: React.ReactNode }) {
  return (
    <UiProvider>
      <BackendProvider {...backend}>{children}</BackendProvider>
    </UiProvider>
  );
}

export function App() {
  return (
    <Routes>
      <Route element={<Shell />}>
        <Route path="/" element={<Overview />} />
        <Route path="/settings" element={<Settings />} />
        {NAV_ITEMS.filter((n) => n.path !== '/' && n.path !== '/settings').map((n) => (
          <Route key={n.path} path={n.path} element={<Placeholder path={n.path} />} />
        ))}
        <Route path="*" element={<Overview />} />
      </Route>
    </Routes>
  );
}
