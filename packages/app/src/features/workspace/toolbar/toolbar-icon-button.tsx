import type { ComponentProps, ReactElement, ReactNode } from 'react';
import { Button, cn, Tooltip, TooltipContent, TooltipTrigger } from '@origamix/ui';

type ToolbarIconButtonProps = Omit<ComponentProps<typeof Button>, 'size' | 'aria-label'> & {
  label: string;
  tooltip?: ReactNode;
};

export const ToolbarIconButton = ({
  label,
  tooltip = label,
  variant = 'ghost',
  children,
  disabled,
  ...props
}: ToolbarIconButtonProps) => {
  const button = (
    <Button {...props} size='icon-sm' variant={variant} aria-label={label} disabled={disabled}>
      {children}
    </Button>
  );

  return <ToolbarTooltip label={tooltip} disabled={disabled} trigger={button} />;
};

export const ToolbarTooltip = ({
  label,
  trigger,
  disabled,
}: {
  label: ReactNode;
  trigger: ReactElement;
  disabled?: boolean;
}) => (
  <Tooltip>
    <TooltipTrigger
      render={
        <span className={cn('inline-flex shrink-0', disabled && '[&>*]:pointer-events-none')} />
      }
    >
      {trigger}
    </TooltipTrigger>
    <TooltipContent side='bottom'>{label}</TooltipContent>
  </Tooltip>
);
