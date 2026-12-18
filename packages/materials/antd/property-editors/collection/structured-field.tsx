import type { CollectionEditorProps } from './use-collection-draft';
import { Checkbox } from '@origamix/ui';

export type RecordValue = Record<string, unknown>;
export type StructuredEditorProps = CollectionEditorProps & {
  elementProps?: Readonly<RecordValue>;
  fields?: readonly { name: string; label: string }[];
};

export const Flag = ({
  label,
  checked,
  change,
}: {
  label: string;
  checked: boolean;
  change: (next: boolean) => void;
}) => (
  <label className='flex items-center gap-2 text-xs'>
    <Checkbox checked={checked} onCheckedChange={(next) => change(Boolean(next))} />
    {label}
  </label>
);
