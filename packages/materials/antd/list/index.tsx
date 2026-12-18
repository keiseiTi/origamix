import { Button, Empty, Tag } from 'antd';

type ListItem = {
  id: string;
  title: string;
  description?: string;
  status?: string;
};

export const RecordList = ({
  items = [],
  emptyText = '暂无记录',
  actionText,
  onItemAction,
}: {
  items?: ListItem[];
  emptyText?: string;
  actionText?: string;
  onItemAction?: (payload: { id: string; item: ListItem }) => void;
}) => {
  if (!items.length) return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={emptyText} />;
  return (
    <ul className='m-0 list-none divide-y divide-current/10 p-0'>
      {items.map((item) => (
        <li key={item.id} className='flex flex-wrap items-center justify-between gap-2 py-3'>
          <div className='min-w-0 flex-1 space-y-1'>
            <div className='flex flex-wrap items-center gap-2'>
              <span className='wrap-anywhere font-medium'>{item.title}</span>
              {item.status && <Tag>{item.status}</Tag>}
            </div>
            {item.description && (
              <p className='m-0 wrap-anywhere text-sm opacity-75'>{item.description}</p>
            )}
          </div>
          {actionText && (
            <Button
              type='link'
              disabled={!onItemAction}
              onClick={() => onItemAction?.({ id: item.id, item })}
            >
              {actionText}
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
};

export default RecordList;
