import { ErrorToast } from '@/components/error-toast';
import { useState } from 'react';
import { nanoid } from 'nanoid';
import type { LayoutIconName, ProjectMenuItem, ProjectSettings } from '@origamix/shared';
import { ArrowUp, ArrowDown, ChevronDown, ChevronRight, EyeOff, Plus, Trash2 } from 'lucide-react';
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
import { LayoutIcon } from '@/preview/layout-icon';
import { LayoutIconPicker } from './layout-icon-picker';
import { SettingsChoice } from './settings-choice';

const AddMenuDialog = ({
  pages,
  parents,
  onAdd,
}: {
  pages: { value: string; label: string }[];
  parents: { value: string; label: string }[];
  onAdd: (item: ProjectMenuItem) => void;
}) => {
  const [open, setOpen] = useState(false);
  const [pageId, setPageId] = useState('');
  const [title, setTitle] = useState('');
  const [parentId, setParentId] = useState('');
  const [icon, setIcon] = useState<LayoutIconName>();
  const [hidden, setHidden] = useState(false);
  const validPage = !pageId || pages.some((page) => page.value === pageId);
  const validParent = !parentId || parents.some((parent) => parent.value === parentId);
  const canAdd = validPage && validParent && Boolean(pageId || title.trim());

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) {
          setPageId('');
          setTitle('');
          setParentId('');
          setHidden(false);
          setIcon(undefined);
        }
        setOpen(next);
      }}
    >
      <DialogTrigger render={<Button size='sm' type='button' variant='outline' />}>
        <Plus size={14} />
        添加菜单
      </DialogTrigger>
      <DialogContent className='sm:max-w-md'>
        <form
          className='grid gap-4'
          onSubmit={(event) => {
            event.preventDefault();
            if (!canAdd) return;
            onAdd({
              id: nanoid(),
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
            <DialogTitle>添加菜单</DialogTitle>
          </DialogHeader>
          <SettingsChoice
            label='关联页面'
            value={pageId}
            items={[{ value: '', label: '仅作为分组' }, ...pages]}
            onChange={setPageId}
          />
          <Field>
            <FieldLabel htmlFor='new-menu-title'>菜单标题</FieldLabel>
            <Input
              id='new-menu-title'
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
            <Switch id='new-menu-hidden' checked={hidden} onCheckedChange={setHidden} />
            <FieldLabel htmlFor='new-menu-hidden'>隐藏菜单及子菜单</FieldLabel>
          </Field>
          {(!validPage || !validParent) && (
            <ErrorToast message='页面或父级菜单已变化，请重新选择。' />
          )}
          <DialogFooter>
            <DialogClose render={<Button type='button' variant='outline' />}>取消</DialogClose>
            <Button type='submit' disabled={!canAdd}>
              添加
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
}: {
  navigation: ProjectMenuItem[] | undefined;
  pages: ProjectSettings['pages'];
  onChange: (navigation: ProjectMenuItem[]) => void;
}) => {
  const [selectedId, setSelectedId] = useState<string>();
  const menu = navigation ?? [];
  const pages = projectPages.map((page) => ({ value: page.pageId, label: page.name }));
  const pageNames = new Map(pages.map(({ value, label }) => [value, label]));
  const labelOf = (item: ProjectMenuItem) =>
    item.title || pageNames.get(item.pageId ?? '') || '未命名';
  const parents = menu.map((item) => ({ value: item.id, label: labelOf(item) }));
  const updateItem = (id: string, change: Partial<ProjectMenuItem>) =>
    onChange(menu.map((item) => (item.id === id ? { ...item, ...change } : item)));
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
          const open = selectedId === item.id;
          const hidden = parentHidden || item.hidden;
          const label = labelOf(item);
          const subtree = open ? descendantsOf(item.id, menu) : undefined;
          return (
            <li key={item.id} className='min-w-0'>
              <div className='flex min-w-0 items-center gap-1 rounded-md border border-transparent focus-within:border-border hover:bg-muted/60 has-aria-expanded:bg-muted'>
                <Button
                  type='button'
                  size='sm'
                  variant='ghost'
                  aria-expanded={open}
                  className='min-w-0 flex-1 justify-start gap-1.5 px-2'
                  onClick={() => setSelectedId(open ? undefined : item.id)}
                >
                  {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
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
                </Button>
                <Button
                  size='icon-xs'
                  variant='ghost'
                  type='button'
                  aria-label={`上移 ${label}`}
                  disabled={index === 0}
                  onClick={() => move(item, siblings[index - 1])}
                >
                  <ArrowUp size={14} />
                </Button>
                <Button
                  size='icon-xs'
                  variant='ghost'
                  type='button'
                  aria-label={`下移 ${label}`}
                  disabled={index === siblings.length - 1}
                  onClick={() => move(item, siblings[index + 1])}
                >
                  <ArrowDown size={14} />
                </Button>
              </div>
              {subtree && (
                <div className='my-2 grid gap-3 rounded-md border border-border bg-background p-3'>
                  <SettingsChoice
                    label='关联页面'
                    value={item.pageId ?? ''}
                    items={[{ value: '', label: '仅作为分组' }, ...pages]}
                    onChange={(pageId) => updateItem(item.id, { pageId: pageId || undefined })}
                  />
                  <Field>
                    <FieldLabel htmlFor={`menu-title-${item.id}`}>菜单标题</FieldLabel>
                    <Input
                      id={`menu-title-${item.id}`}
                      value={item.title}
                      maxLength={80}
                      placeholder={item.pageId ? '留空跟随页面名称' : '输入分组名称'}
                      onChange={(event) => updateItem(item.id, { title: event.target.value })}
                    />
                  </Field>
                  <SettingsChoice
                    label='父级菜单'
                    value={item.parentId ?? ''}
                    items={[
                      { value: '', label: '顶级菜单' },
                      ...parents.filter((parent) => !subtree.has(parent.value)),
                    ]}
                    onChange={(parentId) =>
                      updateItem(item.id, { parentId: parentId || undefined })
                    }
                  />
                  <LayoutIconPicker
                    value={item.icon}
                    onChange={(icon) => updateItem(item.id, { icon })}
                  />
                  <Field orientation='horizontal'>
                    <Switch
                      id={`menu-hidden-${item.id}`}
                      checked={item.hidden}
                      onCheckedChange={(hidden) => updateItem(item.id, { hidden })}
                    />
                    <FieldLabel htmlFor={`menu-hidden-${item.id}`}>隐藏菜单及子菜单</FieldLabel>
                  </Field>
                  <Button
                    size='sm'
                    variant='outline'
                    type='button'
                    className='justify-self-start text-destructive'
                    onClick={() => {
                      setSelectedId(undefined);
                      onChange(menu.filter((candidate) => !subtree.has(candidate.id)));
                    }}
                  >
                    <Trash2 size={14} />
                    {subtree.size > 1 ? '删除菜单及其子菜单' : '删除菜单'}
                  </Button>
                </div>
              )}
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
        <AddMenuDialog
          pages={pages}
          parents={parents}
          onAdd={(item) => {
            onChange([...menu, item]);
            setSelectedId(item.id);
          }}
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
