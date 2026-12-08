import type { ComponentProps, ReactNode } from 'react';
import { Button, Tooltip, TooltipContent, TooltipTrigger } from '@origamix/ui';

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

  return (
    <Tooltip>
      {disabled ? (
        <TooltipTrigger render={<span className='inline-flex shrink-0' />}>{button}</TooltipTrigger>
      ) : (
        <TooltipTrigger render={button} />
      )}
      <TooltipContent side='bottom'>{tooltip}</TooltipContent>
    </Tooltip>
  );
};
