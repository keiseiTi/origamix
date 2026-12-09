import { Col, Row } from 'antd';
import { Children, type ReactNode } from 'react';
import type { gridColumnCounts } from './config';

export type GridColumns = (typeof gridColumnCounts)[number];

interface MaterialGridProps {
  columns: GridColumns;
  children?: ReactNode;
  placeholder?: ReactNode;
}

export const MaterialGrid = ({ columns, children, placeholder }: MaterialGridProps) =>
  columns === 'auto' ? (
    <div
      className='grid w-full min-w-0 gap-x-4'
      style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 14rem), 1fr))' }}
    >
      {children ?? placeholder}
    </div>
  ) : (
    <Row gutter={[16, 16]} style={{ flex: '1 1 100%' }}>
      <style href='origamix-antd-material-grid' precedence='default'>
        {'[data-origamix-grid-cell]:empty { display: none; }'}
      </style>
      {Children.count(children) ? (
        Children.map(children, (child) =>
          child == null ? null : (
            <Col span={24 / Number(columns)} data-origamix-grid-cell=''>
              {child}
            </Col>
          ),
        )
      ) : (
        <Col span={24}>{placeholder}</Col>
      )}
    </Row>
  );
