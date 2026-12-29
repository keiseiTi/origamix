import { Button, DialogTitle } from '@origamix/ui';
import { X } from 'lucide-react';

interface Props {
  title: string;
  onClose: () => void;
  draggable?: boolean;
}

export const WorkbenchPageHeader = ({ title, onClose, draggable = false }: Props) => (
  <header
    className={`grid h-10 shrink-0 grid-cols-[5rem_minmax(0,1fr)_5rem] items-center border-b border-border ${draggable ? 'window-drag-region' : 'window-no-drag-region'}`}
  >
    <DialogTitle className='col-start-2 truncate text-center text-sm font-semibold'>
      {title}
    </DialogTitle>
    <Button
      variant='ghost'
      size='icon'
      className='window-no-drag-region mr-2 size-8 justify-self-end'
      aria-label={`关闭${title}`}
      onClick={onClose}
    >
      <X aria-hidden='true' />
    </Button>
  </header>
);
