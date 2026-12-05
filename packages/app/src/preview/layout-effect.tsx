import { useState, type ReactNode } from 'react';
import { LayoutIcon } from '@/preview/layout-icon';
import { ChevronDown, ChevronLeft, ChevronRight, Layers } from 'lucide-react';
import { Button } from '@origamix/ui';
import { isProjectLogo } from '@origamix/shared';
import type { ApplicationLayoutProps } from '@/preview/application-layout';

/** Layout shell shared by configuration feedback and application preview. */
export const LayoutEffect = ({
  config,
  title,
  enabled,
  variant,
  pages,
  currentPageId,
  onNavigate,
  children,
}: ApplicationLayoutProps): React.JSX.Element => {
  const [collapsed, setCollapsed] = useState(false);
  const items = config.navigation ?? [];
  const roots = items.filter((item) => !item.parentId && !item.hidden);

  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const activeGroups = new Set<string>();
  let parent = items.find((item) => !item.hidden && item.pageId === currentPageId)?.parentId;
  while (parent && !activeGroups.has(parent)) {
    activeGroups.add(parent);
    parent = items.find((item) => item.id === parent)?.parentId;
  }

  const renderItems = (parentId?: string): ReactNode =>
    items
      .filter((item) => item.parentId === parentId && !item.hidden)
      .map((item) => {
        const page = pages.find((page) => page.pageId === item.pageId);
        const active = Boolean(page && page.pageId === currentPageId);
        const hasChildren = items.some((child) => child.parentId === item.id && !child.hidden);
        const horizontal = variant === 'top' && !parentId;
        const row =
          'flex h-9 w-full min-w-0 items-center gap-2 rounded-md px-2.5 text-left text-sm font-medium focus-visible:outline-2 focus-visible:outline-ring';
        const label = (
          <>
            <span className='flex size-4 shrink-0 items-center justify-center text-muted-foreground'>
              <LayoutIcon name={item.icon ?? 'FileOutlined'} />
            </span>
            <span className='truncate'>{item.title || page?.name || '未选择页面'}</span>
          </>
        );
        const content = (
          <button
            type='button'
            disabled={!page}
            aria-current={active ? 'page' : undefined}
            className={`${row} ${active ? 'bg-primary/10 text-primary' : 'hover:bg-accent disabled:opacity-50'}`}
            onClick={(event) => {
              if (!page) return;
              const navigation = event.currentTarget.closest('nav');
              if (variant === 'top')
                navigation
                  ?.querySelectorAll('details[open]')
                  .forEach((group) => group.removeAttribute('open'));
              onNavigate(page.pageId);
            }}
          >
            {label}
          </button>
        );
        return (
          <li key={item.id} className='min-w-0'>
            {hasChildren ? (
              <details
                open={
                  variant === 'top' ? undefined : (openGroups[item.id] ?? activeGroups.has(item.id))
                }
                onToggle={
                  variant === 'top'
                    ? undefined
                    : (event) => {
                        const open = event.currentTarget.open;
                        if (open !== (openGroups[item.id] ?? activeGroups.has(item.id)))
                          setOpenGroups((groups) => ({ ...groups, [item.id]: open }));
                      }
                }
                className='group/menu relative'
              >
                <summary
                  className={`${row} cursor-pointer list-none hover:bg-accent [&::-webkit-details-marker]:hidden ${activeGroups.has(item.id) ? 'text-primary' : ''}`}
                >
                  {label}
                  <ChevronDown className='ml-auto size-3.5 shrink-0 text-muted-foreground transition-transform group-open/menu:rotate-180' />
                </summary>
                <ul
                  className={
                    horizontal
                      ? 'absolute top-full left-0 z-30 mt-1 grid min-w-48 gap-1 rounded-lg border border-border bg-popover p-1.5 text-popover-foreground shadow-md'
                      : 'mt-1 grid gap-1 pl-4'
                  }
                >
                  {page && <li>{content}</li>}
                  {renderItems(item.id)}
                </ul>
              </details>
            ) : (
              content
            )}
          </li>
        );
      });
  if (!enabled) return <>{children}</>;
  const brand = (
    <div className='flex h-14 min-w-0 items-center gap-2.5 px-4 text-sm font-semibold'>
      {config.logo && isProjectLogo(config.logo) && (
        <img src={config.logo} alt='' className='size-7 shrink-0 object-contain' />
      )}
      {!(config.logo && isProjectLogo(config.logo)) && (
        <span className='grid size-7 shrink-0 place-items-center rounded-md bg-primary/10 text-primary'>
          <Layers className='size-4' />
        </span>
      )}
      <span className='truncate'>{config.title || title}</span>
    </div>
  );
  const navigation = (
    <nav
      aria-label='应用菜单'
      className={variant === 'top' ? 'min-w-0 flex-1 px-2 py-1.5' : 'px-2 py-2'}
    >
      <ul className={variant === 'top' ? 'flex flex-wrap items-center gap-1' : 'grid gap-1'}>
        {renderItems()}
      </ul>
      {!roots.length && (
        <p className='px-3 py-2 text-xs text-zinc-500 dark:text-zinc-400'>暂无菜单</p>
      )}
    </nav>
  );
  return (
    <div className='flex h-full min-h-96 flex-col bg-background text-foreground'>
      {variant !== 'side' && (
        <header className='flex shrink-0 flex-wrap items-center border-b border-border bg-card'>
          {brand}
          {variant === 'top' && navigation}
        </header>
      )}
      <div className='flex min-h-0 flex-1'>
        {variant !== 'top' && (
          <aside
            className={`relative flex shrink-0 flex-col border-r border-border bg-card ${collapsed ? 'w-14' : 'w-48'}`}
          >
            {variant === 'side' && !collapsed && (
              <div className='border-b border-border'>{brand}</div>
            )}
            <Button
              size='icon-sm'
              variant='outline'
              type='button'
              aria-label={collapsed ? '展开菜单' : '收起菜单'}
              aria-expanded={!collapsed}
              onClick={() => setCollapsed((value) => !value)}
              className='absolute top-3 right-0 z-20 size-6 translate-x-1/2 rounded-full bg-card shadow-sm'
            >
              {collapsed ? <ChevronRight /> : <ChevronLeft />}
            </Button>
            {collapsed ? (
              <nav aria-label='应用菜单' className='grid gap-1 overflow-auto px-1 pt-10'>
                {roots.map((item) => {
                  const page = pages.find((page) => page.pageId === item.pageId);
                  const label = item.title || page?.name || '未命名';
                  const hasChildren = items.some(
                    (child) => child.parentId === item.id && !child.hidden,
                  );
                  return (
                    <Button
                      key={item.id}
                      type='button'
                      size='sm'
                      variant={page && page.pageId === currentPageId ? 'secondary' : 'ghost'}
                      aria-label={label}
                      title={label}
                      aria-current={page && page.pageId === currentPageId ? 'page' : undefined}
                      disabled={!page && !hasChildren}
                      onClick={() => {
                        if (hasChildren) setCollapsed(false);
                        else if (page) onNavigate(page.pageId);
                      }}
                    >
                      <LayoutIcon name={item.icon ?? 'FileOutlined'} />
                    </Button>
                  );
                })}
              </nav>
            ) : (
              <div className={`min-h-0 overflow-auto ${variant === 'mix' ? 'pt-7' : ''}`}>
                {navigation}
              </div>
            )}
          </aside>
        )}
        <div className='flex min-w-0 flex-1 flex-col bg-muted/25'>
          <main className='min-w-0 flex-1 overflow-auto'>{children}</main>
          <footer className='flex h-10 shrink-0 items-center justify-center border-t border-border px-4 text-xs text-muted-foreground'>
            {config.title || title}
          </footer>
        </div>
      </div>
    </div>
  );
};
