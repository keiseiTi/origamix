import * as React from 'react';
import * as ReactDOM from 'react-dom';
import dayjs from 'dayjs';
import { codeManifest, materialKey, type MaterialPackage } from '@origamix/shared';
import type { RuntimeMaterialProps } from '../../src/runtime-material';
import { umdManifest } from '../generated/manifests';
import { registerRuntimeMaterial } from '../register-material';
import { useRuntimeValue } from '../runtime-state';
import CodePlaceholder from './index';

type Package = Extract<MaterialPackage, { kind: 'umd' }>;
type Props = Record<string, unknown>;
type View = React.ComponentType<Props>;
export type ProjectSources = Record<string, () => Promise<{ default: View }>>;

// Only used in the application after explicit review. This is native code, not a sandbox.
export const loadReactAdapter = async (item: Package): Promise<{ default: View }> => {
  if (item.adapter !== 'react') throw Error('缺少 React register 适配入口');
  const script =
    'const module={exports:{}};const exports=module.exports;\n' +
    item.source +
    '\nexport default module.exports;';
  const url = URL.createObjectURL(new Blob([script], { type: 'text/javascript' }));
  try {
    const adapter = (await import(/* @vite-ignore */ url)).default;
    if (typeof adapter?.register !== 'function') throw Error('需要 register 入口，不能使用 mount');
    const Component = adapter.register({ React, ReactDOM, dayjs });
    if (typeof Component !== 'function') throw Error('register 必须返回 React 组件');
    return { default: Component };
  } finally {
    URL.revokeObjectURL(url);
  }
};

const createView = (item: Package, source?: ProjectSources[string]) => {
  const contract = item.contract;
  const View = React.lazy(source ?? (() => loadReactAdapter(item)));
  const defaults = JSON.parse(item.settings);
  const Content = (props: RuntimeMaterialProps) => {
    const settings = React.useMemo(
      () => ({ ...defaults, ...JSON.parse(String(props.settings ?? '{}')) }),
      [props.settings],
    );
    const [value, change] = useRuntimeValue(
      'value',
      props.value,
      settings.value ?? '',
      contract?.state.includes('value') ? props.om_setRuntimeState : undefined,
    );
    const actions = React.useRef<Props>({});
    const publishState = React.useCallback(
      (patch: Props) => {
        const allowed = Object.fromEntries(
          Object.entries(patch).filter(([k]) => contract?.state.includes(k)),
        );
        props.om_setRuntimeState?.(allowed);
      },
      [props.om_setRuntimeState],
    );
    const registerActions = React.useCallback((entries: Props) => {
      actions.current = entries;
      return () => {
        if (actions.current === entries) actions.current = {};
      };
    }, []);
    const changeValue = React.useCallback(
      (next: unknown) => {
        change(next);
        if (typeof props.onChange === 'function') props.onChange({ value: next });
      },
      [change, props.onChange],
    );
    React.useLayoutEffect(() => {
      const registered = Object.fromEntries(
        (contract?.actions ?? []).map((key) => [
          key,
          (...args: unknown[]) => {
            const action = actions.current[key];
            if (typeof action === 'function') return action(...args);
            if (key === 'reset' && contract?.state.includes('value'))
              return changeValue(settings.value ?? '');
            throw Error('组件未注册动作 ' + key);
          },
        ]),
      );
      props.om_setContextActions?.(registered);
      return () =>
        props.om_setContextActions?.(
          Object.fromEntries(Object.keys(registered).map((k) => [k, undefined])),
        );
    }, [props.om_setContextActions, changeValue, settings]);
    // A parent render must not overwrite state published by the component.
    const previousInputs = React.useRef<Props>({});
    React.useLayoutEffect(() => {
      for (const key of contract?.state ?? []) {
        if (key === 'value') continue;
        const next = props[key] ?? settings[key];
        if (!Object.is(previousInputs.current[key], next)) {
          previousInputs.current[key] = next;
          publishState({ [key]: next });
        }
      }
    }, [props, publishState, settings]);
    const input: Props = { ...settings, publishState, registerActions };
    for (const key of Object.keys(contract?.props ?? {}))
      if (Object.hasOwn(props, key)) input[key] = props[key];
    if (contract?.state.includes('value')) input.value = value;
    for (const key of contract?.events ?? []) {
      input[key] =
        key === 'onChange' && contract?.state.includes('value')
          ? changeValue
          : (payload: unknown) => {
              const callback = props[key];
              if (typeof callback === 'function') return callback(structuredClone(payload));
            };
    }
    return (
      <div style={{ minHeight: props.height as number }}>
        {!source && item.css && <style>{item.css}</style>}
        <React.Suspense fallback={<span>正在加载组件…</span>}>
          <View {...input} />
        </React.Suspense>
      </div>
    );
  };
  // Approval is scoped to this exact immutable package registration. Replacing it resets consent.
  const Reviewed = (props: RuntimeMaterialProps) => {
    const [approved, allow] = React.useState(false);
    if (props.om_mode !== 'render') return <CodePlaceholder {...props} />;
    if (item.adapter !== 'react')
      return (
        <div role='alert'>{materialKey(item)} 缺少 React register 适配入口，不支持独立 mount。</div>
      );
    if (!source && !approved)
      return (
        <section className='rounded border p-3'>
          <strong>
            {item.title} · {materialKey(item)}
          </strong>
          <p>代码将拥有当前应用的访问权限。请先审查代码与样式。</p>
          <details>
            <summary>查看实际代码</summary>
            <pre className='max-h-60 overflow-auto'>
              {item.source}
              {'\n'}
              {item.css}
            </pre>
          </details>
          <button type='button' className='rounded border px-3 py-1' onClick={() => allow(true)}>
            信任并运行本次预览
          </button>
        </section>
      );
    return <Content {...props} />;
  };
  return Reviewed;
};

export const registeredCode = (items: readonly MaterialPackage[], sources: ProjectSources = {}) => {
  const entries = items.flatMap((item) => {
    if (item.kind !== 'umd') return [];
    const manifest = codeManifest(umdManifest, item);
    const key = materialKey(item);
    const source = item.tsx ? sources[key] : undefined;
    return [[manifest.type, registerRuntimeMaterial(createView(item, source), manifest)] as const];
  });
  return Object.fromEntries(entries);
};
