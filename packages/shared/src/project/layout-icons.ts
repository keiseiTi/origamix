import { Type } from '@sinclair/typebox';

/** Supported application navigation icons; renderers must implement this exact catalog. */
export const layoutIconNames = [
  'HomeOutlined',
  'DashboardOutlined',
  'AppstoreOutlined',
  'UserOutlined',
  'TeamOutlined',
  'SettingOutlined',
  'FileOutlined',
  'FolderOutlined',
  'UnorderedListOutlined',
  'TableOutlined',
  'BarChartOutlined',
  'ShoppingCartOutlined',
  'ShopOutlined',
  'CalendarOutlined',
  'BellOutlined',
  'MailOutlined',
  'SearchOutlined',
  'QuestionCircleOutlined',
  'InfoCircleOutlined',
  'SafetyOutlined',
  'LockOutlined',
  'GlobalOutlined',
  'LinkOutlined',
  'HeartOutlined',
  'StarOutlined',
  'ToolOutlined',
  'DatabaseOutlined',
  'CloudOutlined',
  'MenuFoldOutlined',
  'MenuUnfoldOutlined',
] as const;

export type LayoutIconName = (typeof layoutIconNames)[number];

export const LayoutIconNameSchema = Type.Union(layoutIconNames.map((name) => Type.Literal(name)));
