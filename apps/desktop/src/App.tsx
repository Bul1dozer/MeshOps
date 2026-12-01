import { Route, Routes } from 'react-router-dom';
import { Shell } from './components/Shell';
import { NAV_ITEMS } from './nav';
import { Diagnostics } from './pages/Diagnostics';
import { Discovery } from './pages/Discovery';
import { Overview } from './pages/Overview';
import { Placeholder } from './pages/Placeholder';
import { Settings } from './pages/Settings';
import { SpeedLab } from './pages/SpeedLab';
import { Topology } from './pages/Topology';
import { RunsProvider } from './state/runs';
import { BackendProvider, type BackendProviderProps } from './state/backend';
import { UiProvider } from './state/ui';

export function AppProviders({
  children,
  ...backend
}: Omit<BackendProviderProps, 'children'> & { children: React.ReactNode }) {
  return (
    <UiProvider>
      <BackendProvider {...backend}>
        <RunsProvider>{children}</RunsProvider>
      </BackendProvider>
    </UiProvider>
  );
}

export function App() {
  return (
    <Routes>
      <Route element={<Shell />}>
        <Route path="/" element={<Overview />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/diagnostics" element={<Diagnostics />} />
        <Route path="/speed-lab" element={<SpeedLab />} />
        <Route path="/discovery" element={<Discovery />} />
        <Route path="/topology" element={<Topology />} />
        {NAV_ITEMS.filter(
          (n) =>
            !['/', '/settings', '/diagnostics', '/speed-lab', '/discovery', '/topology'].includes(
              n.path,
            ),
        ).map((n) => (
          <Route key={n.path} path={n.path} element={<Placeholder path={n.path} />} />
        ))}
        <Route path="*" element={<Overview />} />
      </Route>
    </Routes>
  );
}
