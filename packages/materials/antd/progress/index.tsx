import { Progress as AntdProgress, type ProgressProps } from 'antd';

type Props = Pick<ProgressProps, 'percent' | 'type' | 'status' | 'showInfo'>;

const Progress = ({ percent, type = 'line', status, showInfo }: Props) => (
  <AntdProgress
    percent={percent}
    type={type}
    status={type !== 'line' && status === 'active' ? undefined : status}
    showInfo={showInfo}
  />
);

export default Progress;
