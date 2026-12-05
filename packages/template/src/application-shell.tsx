import { AppstoreOutlined, LeftOutlined, RightOutlined } from '@ant-design/icons';
import { useState, type ReactNode } from 'react';
import { Button, ConfigProvider, Layout, Menu, Typography, theme, type MenuProps } from 'antd';
import { LayoutIcon } from './layout-icon';
import type { ProjectShell } from '@origamix/runtime';

type ShellPage = { pageId: string; name: string; href: string };
type MenuEntry = NonNullable<MenuProps['items']>[number];

interface ApplicationShellProps {
  config: ProjectShell;
  title: string;
  enabled: boolean;
  variant: 'side' | 'top' | 'mix';
  pages: readonly ShellPage[];
  currentPageId: string;
  onNavigate: (pageId: string) => void;
  children: ReactNode;
}

export const ApplicationShell = ({
  config,
  title,
  enabled,
  variant,
  pages,
  currentPageId,
  onNavigate,
  children,
}: ApplicationShellProps): React.JSX.Element => {
  const [collapsed, setCollapsed] = useState(false);
  const { token } = theme.useToken();
  if (!enabled) return <>{children}</>;

  const entries = new Map((config.navigation ?? []).map((item) => [item.id, item]));
  const pagesById = new Map(pages.map((page) => [page.pageId, page]));
  const menu = new Map<string | undefined, NonNullable<ProjectShell['navigation']>>();
  for (const item of entries.values()) {
    if (item.hidden) continue;
    const siblings = menu.get(item.parentId) ?? [];
    siblings.push(item);
    menu.set(item.parentId, siblings);
  }
  const activeItem = [...entries.values()].find((item) => {
    if (item.hidden || item.pageId !== currentPageId) return false;
    let parent = item.parentId;
    while (parent) {
      const ancestor = entries.get(parent);
      if (!ancestor || ancestor.hidden) return false;
      parent = ancestor.parentId;
    }
    return true;
  });
  const activeParents: string[] = [];
  let parent = activeItem?.parentId;
  while (parent) {
    activeParents.unshift(parent);
    parent = entries.get(parent)?.parentId;
  }
  const renderItems = (parentId?: string): MenuEntry[] =>
    (menu.get(parentId) ?? []).map((item) => {
      const page = item.pageId ? pagesById.get(item.pageId) : undefined;
      const label = item.title || page?.name || '未选择页面';
      const link = page && (
        <a
          href={page.href}
          aria-current={page.pageId === currentPageId ? 'page' : undefined}
          onClick={(event) => {
            if (
              event.button !== 0 ||
              event.metaKey ||
              event.ctrlKey ||
              event.shiftKey ||
              event.altKey
            )
              return;
            event.preventDefault();
            onNavigate(page.pageId);
          }}
        >
          {label}
        </a>
      );
      const children = renderItems(item.id);
      if (children.length)
        return {
          key: item.id,
          icon: <LayoutIcon name={item.icon ?? 'FileOutlined'} />,
          label,
          children: page ? [{ key: `page:${item.id}`, label: link }, ...children] : children,
        };
      return {
        key: item.id,
        icon: <LayoutIcon name={item.icon ?? 'FileOutlined'} />,
        label: link ?? label,
        disabled: !page,
      };
    });
  const activeKey =
    activeItem && menu.has(activeItem.id) ? `page:${activeItem.id}` : activeItem?.id;
  const navigation = (
    <Menu
      aria-label='应用菜单'
      mode={variant === 'top' ? 'horizontal' : 'inline'}
      items={renderItems()}
      selectedKeys={activeKey ? [activeKey] : []}
      defaultOpenKeys={activeParents}
      className={variant === 'top' ? 'min-w-0 flex-1' : undefined}
      style={{
        background: 'transparent',
        border: 0,
        lineHeight: variant === 'top' ? '54px' : undefined,
      }}
      onClick={({ key, domEvent }) => {
        if (domEvent.target instanceof Element && domEvent.target.closest('a')) return;
        const pageId = entries.get(key.replace(/^page:/, ''))?.pageId;
        if (pageId) onNavigate(pageId);
      }}
    />
  );
  const brand = (
    <div className='flex min-w-0 shrink-0 items-center gap-2'>
      {config.logo ? (
        <img src={config.logo} alt='' className='size-7 object-contain' />
      ) : (
        <span
          className='grid size-7 shrink-0 place-items-center rounded-md'
          style={{ background: token.colorPrimaryBg, color: token.colorPrimary }}
        >
          <AppstoreOutlined />
        </span>
      )}
      <Typography.Text strong ellipsis>
        {config.title || title}
      </Typography.Text>
    </div>
  );
  return (
    <ConfigProvider
      theme={{
        components: {
          Menu: {
            itemHeight: 36,
            itemBorderRadius: 6,
            itemMarginInline: 8,
            subMenuItemBg: 'transparent',
          },
        },
      }}
    >
      <Layout style={{ minHeight: '100vh', background: token.colorFillQuaternary }}>
        {variant !== 'side' && (
          <Layout.Header
            className='flex min-w-0 items-center gap-4'
            style={{
              height: 56,
              paddingInline: 16,
              background: token.colorBgContainer,
              borderBottom: `1px solid ${token.colorBorderSecondary}`,
            }}
          >
            {brand}
            {variant === 'top' && navigation}
          </Layout.Header>
        )}
        <Layout hasSider={variant !== 'top'} style={{ background: 'transparent' }}>
          {variant !== 'top' && (
            <Layout.Sider
              theme='light'
              width={192}
              collapsedWidth={56}
              collapsed={collapsed}
              className='relative z-10'
              style={{
                background: token.colorBgContainer,
                borderInlineEnd: `1px solid ${token.colorBorderSecondary}`,
              }}
            >
              {variant === 'side' && !collapsed && (
                <div
                  className='flex h-14 items-center px-4'
                  style={{ borderBottom: `1px solid ${token.colorBorderSecondary}` }}
                >
                  {brand}
                </div>
              )}
              <Button
                shape='circle'
                size='small'
                icon={collapsed ? <RightOutlined /> : <LeftOutlined />}
                aria-label={collapsed ? '展开菜单' : '收起菜单'}
                aria-expanded={!collapsed}
                onClick={() => setCollapsed((value) => !value)}
                style={{
                  position: 'absolute',
                  top: 12,
                  right: 0,
                  transform: 'translateX(50%)',
                  zIndex: 1,
                }}
              />
              <div className={collapsed ? 'pt-10' : variant === 'mix' ? 'pt-7' : 'pt-2'}>
                {navigation}
              </div>
            </Layout.Sider>
          )}
          <Layout className='min-w-0' style={{ background: 'transparent' }}>
            <Layout.Content className='min-w-0'>{children}</Layout.Content>
            <Layout.Footer
              className='flex h-10 items-center justify-center text-xs'
              style={{
                padding: '0 16px',
                background: 'transparent',
                color: token.colorTextSecondary,
                borderTop: `1px solid ${token.colorBorderSecondary}`,
              }}
            >
              {config.title || title}
            </Layout.Footer>
          </Layout>
        </Layout>
      </Layout>
    </ConfigProvider>
  );
};
