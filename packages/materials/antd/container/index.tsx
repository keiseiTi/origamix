import { assetURL } from '../utils/asset-url';
import { theme } from 'antd';
import { spacingToCss, type Spacing } from '../utils/spacing';
import { getContainerStyle, type ContainerLayoutProps } from '../utils/container-layout';
import { MaterialGrid, type GridColumns } from '../grid';
import React from 'react';
import type { RuntimeMaterialProps as MaterialComponentProps } from '@';

export interface IProps extends MaterialComponentProps, ContainerLayoutProps {
  ref?: React.Ref<HTMLDivElement>;
  children?: React.ReactNode;
  margin?: Spacing | string;
  padding?: Spacing | string;
  heightConfig?: 'fixed' | 'auto';
  height?: number | string;
  gridColumns?: GridColumns;
  viewport?: boolean;
  shadow?: boolean;
  radius?: number;
  backgroundImage?: string;
  surface?: 'layout' | 'content';
}

// Ref remains available to component consumers; Editor targets the shared layout frame.
export const Container = (props: IProps) => {
  const {
    ref,
    children,
    margin,
    padding,
    heightConfig,
    height,
    om_dropPlaceholder,
    om_setContextActions,
    om_setRuntimeState,
    om_mode,
    om_readonly,
    layoutMode,
    display,
    gridColumns = '2',
    surface,
    viewport,
    shadow,
    radius,
    backgroundImage,
    flexDirection,
    gap,
    flexWrap,
    alignItems,
    justifyContent,
    ...rest
  } = props;

  const { token } = theme.useToken();
  const background = assetURL(backgroundImage);
  const style: React.CSSProperties = {
    ...getContainerStyle({
      layoutMode,
      display,
      flexDirection,
      gap,
      flexWrap,
      alignItems,
      justifyContent,
    }),
    margin: spacingToCss(margin),
    padding: spacingToCss(padding),
    overflow: 'auto',
    backgroundColor:
      surface === 'layout'
        ? token.colorBgLayout
        : surface === 'content'
          ? token.colorBgContainer
          : undefined,
    borderRadius: radius ?? (surface === 'content' ? token.borderRadiusLG : undefined),
    ...(viewport ? { minHeight: '100dvh' } : {}),
    boxShadow: shadow ? token.boxShadowSecondary : undefined,
    ...(background
      ? {
          backgroundImage: 'url("' + background + '")',
          backgroundPosition: 'center',
          backgroundSize: 'cover',
        }
      : {}),
  };

  if (heightConfig === 'auto') {
    style.height = 'auto';
  } else {
    style.height = height ?? 200;
  }

  return (
    <div ref={ref} style={style} {...rest}>
      {display === 'grid' && layoutMode !== 'absolute' ? (
        <MaterialGrid columns={gridColumns} placeholder={om_dropPlaceholder}>
          {children}
        </MaterialGrid>
      ) : (
        (children ?? om_dropPlaceholder)
      )}
    </div>
  );
};

Container.displayName = 'Container';

export default Container;
