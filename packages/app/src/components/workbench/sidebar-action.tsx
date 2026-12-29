import { Button } from '@origamix/ui';
import { Link } from 'react-router';
import type { ReactNode } from 'react';

type Props = { children: ReactNode; 'aria-label'?: string } & (
  | { to: string; onClick?: never; disabled?: never }
  | { to?: never; onClick: () => void; disabled?: boolean }
);

export const SidebarAction = ({ to, children, ...props }: Props) => (
  <Button
    variant='ghost'
    size='lg'
    className='w-full justify-start gap-2 [font:inherit] hover:bg-white dark:hover:bg-zinc-900'
    {...(to ? { nativeButton: false, render: <Link to={to} /> } : {})}
    {...props}
  >
    {children}
  </Button>
);
