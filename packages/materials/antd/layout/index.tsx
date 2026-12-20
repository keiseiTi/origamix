import { AppstoreOutlined, LeftOutlined, RightOutlined } from '@ant-design/icons';
import { useState, type ReactNode } from 'react';
import { Button, ConfigProvider, Layout, Menu, Typography, theme, type MenuProps } from 'antd';
import { LayoutIcon } from './layout-icon';
import { isProjectLogo, type ProjectShell } from '@origamix/shared';

export { LayoutIcon } from './layout-icon';
export { RuntimeProvider } from '../runtime-provider';

type ShellPage = { pageId: string; name: string; href?: string };
type MenuEntry = NonNullable<MenuProps['items']>[number];

export interface ApplicationShellProps {
  config: ProjectShell;
  title: string;
  enabled: boolean;
  variant: 'side' | 'top' | 'mix';
  pages: readonly ShellPage[];
  currentPageId?: string;
  minHeight?: string;
  showFooter?: boolean;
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
  minHeight = '100vh',
  showFooter = false,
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
    if (!currentPageId || item.hidden || item.pageId !== currentPageId) return false;
    let parent = item.parentId;
    const seen = new Set([item.id]);
    while (parent) {
      if (seen.has(parent)) return false;
      seen.add(parent);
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
      const link = page?.href ? (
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
      ) : (
        <span aria-current={page?.pageId && page.pageId === currentPageId ? 'page' : undefined}>
          {label}
        </span>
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
      style={{
        ...(variant === 'top' && { minWidth: 0, flex: 1 }),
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
    <div style={{ display: 'flex', minWidth: 0, alignItems: 'center', gap: 8 }}>
      {config.logo && isProjectLogo(config.logo) ? (
        <img
          src={config.logo}
          alt=''
          style={{ width: 28, height: 28, objectFit: 'contain', flexShrink: 0 }}
        />
      ) : (
        <span
          style={{
            display: 'grid',
            placeItems: 'center',
            width: 28,
            height: 28,
            flexShrink: 0,
            borderRadius: 6,
            background: token.colorPrimaryBg,
            color: token.colorPrimary,
          }}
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
      <Layout style={{ minHeight, background: token.colorFillQuaternary }}>
        {variant !== 'side' && (
          <Layout.Header
            style={{
              display: 'flex',
              minWidth: 0,
              alignItems: 'center',
              gap: 16,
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
              style={{
                position: 'relative',
                zIndex: 10,
                background: token.colorBgContainer,
                borderInlineEnd: `1px solid ${token.colorBorderSecondary}`,
              }}
            >
              {variant === 'side' && !collapsed && (
                <div
                  style={{
                    display: 'flex',
                    height: 56,
                    alignItems: 'center',
                    paddingInline: 16,
                    borderBottom: `1px solid ${token.colorBorderSecondary}`,
                  }}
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
              <div style={{ paddingTop: collapsed ? 40 : variant === 'mix' ? 28 : 8 }}>
                {navigation}
              </div>
            </Layout.Sider>
          )}
          <Layout style={{ minWidth: 0, background: 'transparent' }}>
            <Layout.Content style={{ minWidth: 0 }}>{children}</Layout.Content>
            {showFooter && (
              <Layout.Footer
                style={{
                  display: 'flex',
                  minHeight: 40,
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 12,
                  padding: '0 16px',
                  background: 'transparent',
                  color: token.colorTextSecondary,
                  borderTop: `1px solid ${token.colorBorderSecondary}`,
                }}
              >
                {config.title || title}
              </Layout.Footer>
            )}
          </Layout>
        </Layout>
      </Layout>
    </ConfigProvider>
  );
};
