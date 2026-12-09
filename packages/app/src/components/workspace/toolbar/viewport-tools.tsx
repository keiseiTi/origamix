import { Monitor, Smartphone } from 'lucide-react';
import { Input } from '@origamix/ui';
import { ToolbarIconButton, ToolbarTooltip } from './toolbar-icon-button';
import { useEditorSelector } from '@origamix/editor';

export const ViewportTools = ({
  width,
  onWidthChange,
}: {
  width: number;
  onWidthChange: (width: number) => void;
}) => {
  const mode = useEditorSelector((state) => state.mode);
  if (mode !== 'view') return null;
  return (
    <>
      <div className='flex rounded-lg bg-muted p-0.5' aria-label='画布设备'>
        <ToolbarIconButton
          label='桌面端画布'
          tooltip='桌面端 · 1440 px'
          aria-pressed={width === 1440}
          variant={width === 1440 ? 'secondary' : 'ghost'}
          onClick={() => onWidthChange(1440)}
        >
          <Monitor />
        </ToolbarIconButton>
        <ToolbarIconButton
          label='移动端画布'
          tooltip='移动端 · 375 px'
          aria-pressed={width === 375}
          variant={width === 375 ? 'secondary' : 'ghost'}
          onClick={() => onWidthChange(375)}
        >
          <Smartphone />
        </ToolbarIconButton>
      </div>
      <label className='flex items-center gap-1 text-muted-foreground'>
        画布宽度
        <ToolbarTooltip
          label='设置画布宽度（px）'
          trigger={
            <Input
              type='number'
              min={240}
              value={width}
              className='h-7 w-20'
              aria-label='画布宽度'
              onChange={(event) => onWidthChange(Math.max(240, Number(event.target.value) || 240))}
            />
          }
        />
        px
      </label>
    </>
  );
};
