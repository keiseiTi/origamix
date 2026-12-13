import { Alert, Empty, Progress, Typography } from 'antd';

interface ChartProps {
  title?: string;
  mode?: 'bar' | 'share';
  items?: { label: string; value: number }[];
  unit?: string;
}
const Chart = ({ title, mode = 'bar', items = [], unit = '' }: ChartProps) => {
  if (
    !Array.isArray(items) ||
    items.length > 100 ||
    items.some(
      (item) =>
        !item ||
        typeof item.label !== 'string' ||
        !item.label.trim() ||
        !Number.isFinite(item.value) ||
        item.value < 0,
    )
  )
    return <Alert type='warning' title='请提供最多 100 个包含名称和非负数值的数据项' />;
  if (!items.length) return <Empty description='暂无图表数据' />;
  const max = Math.max(...items.map((item) => item.value));
  const total = items.reduce((sum, item) => sum + (max ? item.value / max : 0), 0);
  const share = mode === 'share';
  return (
    <section aria-label={title || '分类统计'} className='w-full min-w-0 space-y-3'>
      {title && <Typography.Text strong>{title}</Typography.Text>}
      <p className='text-xs opacity-70'>
        {share ? '占全部分类的比例' : '各分类数值对比'}
        {unit ? ' · ' + unit : ''}
      </p>
      <ul className={share ? 'flex flex-wrap gap-5' : 'space-y-3'}>
        {items.map(({ label, value }, index) => {
          const percent = max ? (100 * (value / max)) / (share ? total : 1) : 0;
          return (
            <li
              key={index}
              className={share ? 'flex max-w-full flex-col items-center gap-1' : 'min-w-0'}
            >
              <div className='flex flex-wrap justify-between gap-2 text-sm'>
                <span className='wrap-anywhere'>{label}</span>
                <strong className='tabular-nums'>
                  {value.toLocaleString()}
                  {unit}
                </strong>
              </div>
              <Progress
                type={share ? 'circle' : 'line'}
                size={share ? 88 : 'small'}
                percent={percent}
                showInfo={share}
                status='normal'
                format={(n) => (n ?? 0).toFixed(1) + '%'}
              />
            </li>
          );
        })}
      </ul>
    </section>
  );
};
export default Chart;
