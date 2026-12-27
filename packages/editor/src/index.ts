/* eslint-disable @typescript-eslint/triple-slash-reference -- Source exports must include ambient bundler declarations without emitting runtime imports of .d.ts files. */
/// <reference path="./worker-imports.d.ts" />
/// <reference path="./styles.d.ts" />
/* eslint-enable @typescript-eslint/triple-slash-reference */
export { ProjectApiContext } from './flow-editor/api-context';
export { Editor } from './editor';
export { EditorView } from './editor-view';
export { useEditor } from './hooks/use-editor';
export { useEditorContext } from './hooks/use-editor-context';
export { useEditorSelector } from './hooks/use-editor-selector';

export { type EditorPublicState, type EditorInstance } from './interfaces/editor-instance';
export type * from './interfaces/editor';
export type * from './interfaces/property-editor';
export type * from './interfaces/editor-operation';

export { SchemaEditor } from './components/schema-editor';
export { GlobalVariablesEditor } from './components/global-variables-editor';
export { CodeEditor, type CodeEditorProps } from './components/code-editor';

export { defineEditorPlugin } from './plugins/define-editor-plugin';
export type * from './interfaces/plugin';

export type {
  Material,
  MaterialGroup,
  EditorConfig,
  PanelConfig,
  AttributeConfig,
} from './interfaces/material';
export { ApplicationFlowEditor } from './flow-editor/application-flow-editor';
