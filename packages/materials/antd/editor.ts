import SchemaReference from './schema-reference/material-config';
import Umd from './umd/material-config';
import type { EditorPlugin } from '@origamix/editor';
import BasicPage from './basic-page/material-config';
import { basicPageManifest } from './manifest';
import Button from './button/material-config';
import Image from './image/material-config';
import Input from './input/material-config';
import Select from './select/material-config';
import Checkbox from './checkbox/material-config';
import Radio from './radio/material-config';
import Switch from './switch/material-config';
import Form from './form/material-config';
import Progress from './progress/material-config';
import RecordList from './list/material-config';
import Table from './table/material-config';
import Tabs from './tabs/material-config';
import Modal from './modal/material-config';
import Drawer from './drawer/material-config';
import Upload from './upload/material-config';
import DatePicker from './date-picker/material-config';
import TimePicker from './time-picker/material-config';
import Tree from './tree/material-config';
import TreeSelect from './tree-select/material-config';
import Cascader from './cascader/material-config';
import Number from './number/material-config';
import Container from './container/material-config';
import Text from './text/material-config';
import Textarea from './textarea/material-config';
import DatePickerRange from './date-picker-range/material-config';
import Slider from './slider/material-config';

export const materialGroups = [
  { title: '已安装组件', hidden: true, children: [Umd, SchemaReference] },
  {
    title: '布局容器',
    children: [Container, Form, Modal, Drawer],
  },
  {
    title: '原子物料',
    children: [
      Input,
      Number,
      Checkbox,
      Radio,
      Select,
      Textarea,
      DatePicker,
      DatePickerRange,
      TimePicker,
      Switch,
      TreeSelect,
      Cascader,
      Slider,
      Upload,
    ],
  },
  {
    title: '展示物料',
    children: [Button, Text, Image, Table, Progress, RecordList, Tree, Tabs],
  },
];

export { antdMaterialManifest } from './manifest';

export default materialGroups;

export const rootMaterials = [BasicPage] as const;
export const rootManifests = [basicPageManifest] as const;

export { createAntdFormPlugin } from './plugins/form-plugin';
import { createAntdFormPlugin } from './plugins/form-plugin';
export const editorPlugins: readonly EditorPlugin[] = [createAntdFormPlugin()];

import { antdBlocks as staticBlocks } from './blocks';
import { loginBlocks } from './blocks/login-builder';
export const antdBlocks: readonly import('@origamix/editor').EditorBlock[] = [
  ...loginBlocks,
  ...staticBlocks,
];

import { codeManifest, type MaterialPackage } from '@origamix/shared';
import { createEditorMaterial } from '../src/origamix-material';
import type { AttributeConfig } from '../src/material';
import CodePlaceholder from './umd/index';
export const projectEditorMaterials = (items: readonly MaterialPackage[]) =>
  items.flatMap((item) => {
    if (item.kind !== 'umd') return [];
    const manifest = codeManifest(Umd.manifest, item);
    const fields: AttributeConfig[] = (item.contract?.editorConfig ?? []).map(
      ({ field, label }) => {
        const type = item.contract?.props[field];
        return {
          field,
          label,
          uiType: type === 'number' ? 'number' : type === 'boolean' ? 'switch' : 'input',
        };
      },
    );
    const editorConfig = {
      panels: [
        {
          title: '组件配置',
          configs: [
            ...fields,
            { field: 'settings', label: '参数 JSON', uiType: 'input' as const },
            { field: 'height', label: '高度', uiType: 'number' as const },
          ],
        },
      ],
    };
    return [
      {
        ...createEditorMaterial({ Component: CodePlaceholder, editorConfig }, manifest),
        formField: item.contract?.formField ?? false,
      },
    ];
  });
