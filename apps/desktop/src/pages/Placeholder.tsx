import { NAV_ITEMS } from '../nav';
import { Notice, PageHeader } from '../components/primitives';

export function Placeholder({ path }: { path: string }) {
  const item = NAV_ITEMS.find((n) => n.path === path);
  return (
    <>
      <PageHeader title={item?.title ?? 'Page'} />
      <Notice tone="neutral" title="Under construction">
        This section is built in a later commit of this change set.
      </Notice>
    </>
  );
}
