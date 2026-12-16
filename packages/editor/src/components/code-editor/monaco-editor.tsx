import { useEffect, useEffectEvent, useRef } from 'react';
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js';
import 'monaco-editor/esm/vs/language/json/monaco.contribution.js';
import 'monaco-editor/esm/vs/basic-languages/typescript/typescript.contribution.js';
import { configureMonacoWorkers } from './monaco-workers';
import { cn } from '@origamix/ui';
import { useEditorTheme } from '../../session/editor-environment';

import type { CodeEditorProps } from './index';

export const MonacoEditor = ({
  theme: themeOverride,
  value = '',
  onChange,
  className,
  placeholder,
  language = 'json',
  readOnly = false,
  ariaLabel = '代码编辑器',
}: CodeEditorProps): React.JSX.Element => {
  const inheritedTheme = useEditorTheme();
  const theme = themeOverride ?? inheritedTheme;
  const container = useRef<HTMLDivElement>(null);
  const editor = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const syncingValue = useRef(false);
  const notifyChange = useEffectEvent((nextValue: string) => onChange?.(nextValue));

  useEffect(() => {
    if (!container.current) return;
    configureMonacoWorkers();
    const model = monaco.editor.createModel('', 'json');
    const completion = monaco.languages.registerCompletionItemProvider('javascript', {
      triggerCharacters: ['.'],
      provideCompletionItems: (source, position) => {
        if (source !== model) return { suggestions: [] };
        const line = source.getLineContent(position.lineNumber).slice(0, position.column - 1);
        const match = /\bapp\.(?:(store|auth)\.)?\w*$/.exec(line);
        if (!match) return { suggestions: [] };
        const word = source.getWordUntilPosition(position);
        const entries =
          match[1] === 'store'
            ? ['get(name)', 'set(name, value)', 'setMany(values)', 'reset(name)', 'resetAll()']
            : match[1] === 'auth'
              ? ['setToken(token)', 'setAuthenticated(boolean)', 'clear()', 'isAuthenticated()']
              : ['store', 'auth'];
        return {
          suggestions: entries.map((label) => ({
            label,
            kind: monaco.languages.CompletionItemKind.Method,
            insertText: label.split('(')[0]!,
            range: new monaco.Range(
              position.lineNumber,
              word.startColumn,
              position.lineNumber,
              position.column,
            ),
          })),
        };
      },
    });
    const instance = monaco.editor.create(container.current, {
      model,
      automaticLayout: true,
      minimap: { enabled: false },
      fontSize: 12,
      scrollBeyondLastLine: false,
      tabSize: 2,
      wordWrap: 'on',
      padding: { top: 12, bottom: 12 },
    });
    editor.current = instance;
    const subscription = instance.onDidChangeModelContent(() => {
      if (!syncingValue.current) notifyChange(instance.getValue());
    });
    return () => {
      completion.dispose();
      subscription.dispose();
      instance.dispose();
      model.dispose();
      editor.current = null;
    };
  }, []);

  useEffect(() => {
    const instance = editor.current;
    if (!instance || instance.getValue() === value) return;
    syncingValue.current = true;
    try {
      instance.setValue(value);
    } finally {
      syncingValue.current = false;
    }
  }, [value]);

  useEffect(() => {
    const model = editor.current?.getModel();
    if (model) monaco.editor.setModelLanguage(model, language);
  }, [language]);

  useEffect(() => {
    editor.current?.updateOptions({ readOnly, domReadOnly: readOnly, ariaLabel, placeholder });
  }, [readOnly, ariaLabel, placeholder]);

  useEffect(() => {
    monaco.editor.setTheme(theme === 'dark' ? 'vs-dark' : 'vs');
  }, [theme]);

  return (
    <div
      className={cn('h-100 min-h-0 min-w-0 w-full overflow-hidden', className)}
      ref={container}
    />
  );
};
