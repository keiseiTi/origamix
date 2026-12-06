import { ApplicationShell, RuntimeProvider } from '@origamix/materials/antd/layout';
import type { ApplicationLayoutProps } from './application-layout';

export const LayoutEffect = ({
  mode,
  ...props
}: ApplicationLayoutProps & { mode: 'light' | 'dark' }) => (
  <RuntimeProvider mode={mode}>
    <ApplicationShell {...props} minHeight='100%' />
  </RuntimeProvider>
);
