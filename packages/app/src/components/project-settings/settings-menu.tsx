import { ErrorToast } from '@/components/error-toast';
import { useId, useState } from 'react';
import { nanoid } from 'nanoid';
import type { LayoutIconName, ProjectMenuItem, ProjectSettings } from '@origamix/shared';
import { ArrowUp, ArrowDown, EyeOff, Pencil, Plus, Trash2 } from 'lucide-react';
import {
  Button,
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogClose,
  Field,
  FieldLabel,
  Input,
  Switch,
} from '@origamix/ui';
import { LayoutIcon } from '@origamix/materials/antd/layout';
import { LayoutIconPicker } from './layout-icon-picker';
import { SettingsChoice } from './settings-choice';

const MenuDialog = ({
  pages,
  parents,
  item,
  onSubmit,
  onDelete,
  disabled,
}: {
  pages: { value: string; label: string }[];
  parents: { value: string; label: string }[];
  item?: ProjectMenuItem;
  onSubmit: (item: ProjectMenuItem) => void;
  onDelete?: { label: string; action: () => void };
  disabled?: boolean;
}) => {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [pageId, setPageId] = useState('');
  const [title, setTitle] = useState('');
  const [parentId, setParentId] = useState('');
  const [icon, setIcon] = useState<LayoutIconName>();
  const [hidden, setHidden] = useState(false);
  const validPage = !pageId || pages.some((page) => page.value === pageId);
  const validParent = !parentId || parents.some((parent) => parent.value === parentId);
  const canSubmit = !disabled && validPage && validParent && Boolean(pageId || title.trim());

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) {
          setPageId(item?.pageId ?? '');
          setTitle(item?.title ?? '');
          setParentId(item?.parentId ?? '');
          setHidden(item?.hidden ?? false);
          setIcon(item?.icon);
        }
        setOpen(next);
      }}
    >
      <DialogTrigger
        render={
          <Button
            size={item ? 'icon-xs' : 'sm'}
            type='button'
            variant={item ? 'ghost' : 'outline'}
            disabled={disabled}
            aria-label={item ? '编辑菜单' : undefined}
          />
        }
      >
        {item ? (
          <Pencil size={14} />
        ) : (
          <>
            <Plus size={14} />
            添加菜单
          </>
        )}
      </DialogTrigger>
      <DialogContent className='sm:max-w-md'>
        <form
          className='grid gap-4'
          onSubmit={(event) => {
            event.preventDefault();
            if (!canSubmit) return;
            onSubmit({
              id: item?.id ?? nanoid(),
              title: title.trim(),
              pageId: pageId || undefined,
              parentId: parentId || undefined,
              hidden,
              icon,
            });
            setOpen(false);
          }}
        >
          <DialogHeader>
            <DialogTitle>{item ? '编辑菜单' : '添加菜单'}</DialogTitle>
          </DialogHeader>
          <SettingsChoice
            label='关联页面'
            value={pageId}
            items={[{ value: '', label: '仅作为分组' }, ...pages]}
            onChange={setPageId}
          />
          <Field>
            <FieldLabel htmlFor={`${id}-title`}>菜单标题</FieldLabel>
            <Input
              id={`${id}-title`}
              maxLength={80}
              required={!pageId}
              placeholder={pageId ? '留空跟随页面名称' : '输入分组名称'}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </Field>
          <SettingsChoice
            label='父级菜单'
            value={parentId}
            items={[{ value: '', label: '顶级菜单' }, ...parents]}
            onChange={setParentId}
          />
          <LayoutIconPicker value={icon} onChange={setIcon} />
          <Field orientation='horizontal'>
            <Switch id={`${id}-hidden`} checked={hidden} onCheckedChange={setHidden} />
            <FieldLabel htmlFor={`${id}-hidden`}>隐藏菜单及子菜单</FieldLabel>
          </Field>
          {(!validPage || !validParent) && (
            <ErrorToast message='页面或父级菜单已变化，请重新选择。' />
          )}
          {onDelete && (
            <Button
              type='button'
              size='sm'
              variant='outline'
              disabled={disabled}
              className='justify-self-start text-destructive'
              onClick={onDelete.action}
            >
              <Trash2 size={14} />
              {onDelete.label}
            </Button>
          )}
          <DialogFooter>
            <DialogClose render={<Button type='button' variant='outline' />}>取消</DialogClose>
            <Button type='submit' disabled={!canSubmit}>
              {item ? '确定' : '添加'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

const descendantsOf = (id: string, menu: ProjectMenuItem[]) => {
  const descendants = new Set([id]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const item of menu)
      if (item.parentId && descendants.has(item.parentId) && !descendants.has(item.id)) {
        descendants.add(item.id);
        changed = true;
      }
  }
  return descendants;
};

export const SettingsMenu = ({
  navigation,
  pages: projectPages,
  onChange,
  disabled,
}: {
  navigation: ProjectMenuItem[] | undefined;
  pages: ProjectSettings['pages'];
  disabled?: boolean;
  onChange: (navigation: ProjectMenuItem[]) => void;
}) => {
  const menu = navigation ?? [];
  const pages = projectPages.map((page) => ({ value: page.pageId, label: page.name }));
  const pageNames = new Map(pages.map(({ value, label }) => [value, label]));
  const labelOf = (item: ProjectMenuItem) =>
    item.title || pageNames.get(item.pageId ?? '') || '未命名';
  const parents = menu.map((item) => ({ value: item.id, label: labelOf(item) }));
  const move = (item: ProjectMenuItem, sibling: ProjectMenuItem | undefined) => {
    if (!sibling) return;
    const next = [...menu];
    next[menu.indexOf(item)] = sibling;
    next[menu.indexOf(sibling)] = item;
    onChange(next);
  };

  const renderItems = (parentId?: string, parentHidden = false): React.ReactNode => {
    const siblings = menu.filter((item) => item.parentId === parentId);
    if (!siblings.length) return null;
    return (
      <ul className={parentId ? 'ml-3 grid gap-1 border-l border-border pl-2' : 'grid gap-1'}>
        {siblings.map((item, index) => {
          const hidden = parentHidden || item.hidden;
          const label = labelOf(item);
          const subtree = descendantsOf(item.id, menu);
          return (
            <li key={item.id} className='min-w-0'>
              <div className='flex min-w-0 items-center gap-1 rounded-md border border-transparent focus-within:border-border hover:bg-muted/60'>
                <div className='flex min-w-0 flex-1 items-center gap-1.5 px-2 py-1.5 text-sm'>
                  <LayoutIcon name={item.icon} />
                  <span className='truncate'>{label}</span>
                  <span className='min-w-0 truncate text-xs text-muted-foreground'>
                    {item.pageId ? pageNames.get(item.pageId) : '分组'}
                  </span>
                  {hidden && (
                    <span
                      className='flex shrink-0 items-center text-muted-foreground'
                      aria-label={item.hidden ? '已隐藏' : '随父级隐藏'}
                      role='img'
                    >
                      <EyeOff size={14} aria-hidden='true' />
                    </span>
                  )}
                </div>
                <MenuDialog
                  item={item}
                  disabled={disabled}
                  pages={pages}
                  parents={parents.filter((parent) => !subtree.has(parent.value))}
                  onSubmit={(next) =>
                    onChange(menu.map((candidate) => (candidate.id === item.id ? next : candidate)))
                  }
                  onDelete={{
                    label: subtree.size > 1 ? '删除菜单及其子菜单' : '删除菜单',
                    action: () => onChange(menu.filter((candidate) => !subtree.has(candidate.id))),
                  }}
                />
                <Button
                  size='icon-xs'
                  variant='ghost'
                  type='button'
                  aria-label={`上移 ${label}`}
                  disabled={disabled || index === 0}
                  onClick={() => move(item, siblings[index - 1])}
                >
                  <ArrowUp size={14} />
                </Button>
                <Button
                  size='icon-xs'
                  variant='ghost'
                  type='button'
                  aria-label={`下移 ${label}`}
                  disabled={disabled || index === siblings.length - 1}
                  onClick={() => move(item, siblings[index + 1])}
                >
                  <ArrowDown size={14} />
                </Button>
              </div>
              {renderItems(item.id, hidden)}
            </li>
          );
        })}
      </ul>
    );
  };

  return (
    <section className='grid min-w-0 gap-3' aria-label='菜单配置'>
      <div className='flex items-center justify-between gap-2'>
        <h3 className='text-sm font-medium'>菜单结构</h3>
        <MenuDialog
          pages={pages}
          parents={parents}
          disabled={disabled}
          onSubmit={(item) => onChange([...menu, item])}
        />
      </div>
      {navigation === undefined && (
        <p className='text-xs text-muted-foreground'>
          预览正在使用示例菜单。添加菜单后将显示项目菜单。
        </p>
      )}
      {navigation?.length === 0 && (
        <p className='text-xs text-muted-foreground'>暂无菜单，添加后会显示在应用导航中。</p>
      )}
      {renderItems()}
    </section>
  );
};
