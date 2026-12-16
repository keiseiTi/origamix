import { Image, Typography } from 'antd';
import { assetURL } from '../utils/asset-url';

type Props = {
  src?: string;
  alt?: string;
  fit?: 'contain' | 'cover' | 'fill';
  height?: number;
  onClick?: (payload: { action: 'click' }) => void;
};
const Picture = ({ src, alt = '图片', height = 96, fit = 'contain', onClick }: Props) => {
  const url = assetURL(src);
  if (!url) return <Typography.Text type='secondary'>{alt || '请配置图片地址'}</Typography.Text>;
  const picture = (
    <Image
      src={url}
      alt={alt}
      height={height}
      width='100%'
      preview={false}
      style={{ objectFit: fit }}
      referrerPolicy='no-referrer'
    />
  );
  return onClick ? (
    <button
      type='button'
      className='w-full cursor-pointer border-0 bg-transparent p-0'
      aria-label={alt || '图片'}
      onClick={() => onClick({ action: 'click' })}
    >
      {picture}
    </button>
  ) : (
    picture
  );
};
export default Picture;
