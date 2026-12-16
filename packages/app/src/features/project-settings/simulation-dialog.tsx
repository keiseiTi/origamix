import { useState } from 'react';
import { matchesAppType, type ApplicationConfig } from '@origamix/shared';
import {
  Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  Textarea,
} from '@origamix/ui';

export const SimulationDialog = ({
  config,
  active,
  onStart,
}: {
  config: ApplicationConfig;
  active: boolean;
  onStart: (values: Record<string, unknown>) => void;
}) => {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('{}');
  const [error, setError] = useState('');
  const start = () => {
    try {
      const values: unknown = JSON.parse(text);
      if (!values || typeof values !== 'object' || Array.isArray(values)) throw new Error();
      for (const [name, value] of Object.entries(values)) {
        const entry = config.variables.find((item) => item.name === name);
        if (!entry || !matchesAppType(entry.type, value)) throw new Error();
      }
      setOpen(false);
      onStart(values as Record<string, unknown>);
    } catch {
      setError('请输入 JSON 对象，变量名和类型需与项目声明一致。');
    }
  };
  return (
    <>
      <Button variant='outline' size='sm' onClick={() => setOpen(true)}>
        {active ? '模拟登录模式' : '模拟登录'}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>模拟登录</DialogTitle>
            <DialogDescription>
              重启预览并执行初始化，然后模拟已登录状态。不会生成凭证。可填写模拟用户等应用变量，请勿输入真实敏感数据。
            </DialogDescription>
          </DialogHeader>
          <p className='text-sm text-muted-foreground break-words'>
            {config.variables.map((v) => v.name + ' (' + v.type + ')').join('、') ||
              '未声明应用变量，保留空对象即可。'}
          </p>
          <Textarea
            aria-label='模拟应用变量 JSON'
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setError('');
            }}
          />
          {error && (
            <p role='alert' className='text-destructive text-sm'>
              {error}
            </p>
          )}
          <DialogFooter>
            <Button variant='outline' onClick={() => setOpen(false)}>
              取消
            </Button>
            <Button onClick={start}>开始模拟</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};
