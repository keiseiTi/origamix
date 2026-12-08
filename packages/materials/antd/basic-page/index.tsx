import { spacingToCss, type Spacing } from '../utils/spacing';
import { getContainerStyle, type ContainerLayoutProps } from '../utils/container-layout';
import React from 'react';
import type { RuntimeMaterialProps as MaterialComponentProps } from '@';
import { cn } from '@';

interface BasicPageProps extends MaterialComponentProps, ContainerLayoutProps {
  ref?: React.Ref<HTMLDivElement>;
  children?: React.ReactNode;
  margin?: Spacing | string;
  padding?: Spacing | string;
}

export const BasicPage = (props: BasicPageProps) => {
  const {
    ref,
    children,
    margin,
    padding,
    om_dropPlaceholder,
    om_setContextActions,
    om_setRuntimeState,
    om_mode,
    om_readonly,
    display,
    flexDirection,
    gap,
    flexWrap,
    alignItems,
    justifyContent,
    ...rest
  } = props;

  const style: React.CSSProperties = {
    margin: spacingToCss(margin),
    padding: spacingToCss(padding),
    ...getContainerStyle({ display, flexDirection, gap, flexWrap, alignItems, justifyContent }),
    minHeight: '100%',
  };

  return (
    <div ref={ref} className={cn('overflow-auto w-full')} style={style} {...rest}>
      {children || om_dropPlaceholder}
    </div>
  );
};

export default BasicPage;
