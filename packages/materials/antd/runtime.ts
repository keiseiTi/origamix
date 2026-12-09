import { registerRuntimeMaterial } from './runtime-state';
import { antdMaterialManifest } from './manifest';
import { basicPageManifest } from './manifest';
export { RuntimeProvider } from './runtime-provider';
export { materialSet } from './material-set';
import { Button } from './button';
import { Input } from './input';
import { Select } from './select';
import { Checkbox } from './checkbox';
import { Radio } from './radio';
import { Switch } from './switch';
import { Form } from './form';
import { RecordList } from './list';
import { Table } from './table';
import { Tabs } from './tabs';
import { Modal } from './modal';
import { Drawer } from './drawer';
import { Upload } from './upload';
import { DatePicker } from './date-picker';
import { TimePicker } from './time-picker';
import { Tree } from './tree';
import { TreeSelect } from './tree-select';
import { Cascader } from './cascader';
import { Number } from './number';
import { BasicPage } from './basic-page';
import { Container } from './container';
import { Text } from './text';
import { Textarea } from './textarea';
import { DatePickerRange } from './date-picker-range';
import { Slider } from './slider';

const components = {
  button: Button,
  input: Input,
  select: Select,
  checkbox: Checkbox,
  radio: Radio,
  switch: Switch,
  textarea: Textarea,
  form: Form,
  table: Table,
  list: RecordList,
  tabs: Tabs,
  modal: Modal,
  drawer: Drawer,
  upload: Upload,
  datePicker: DatePicker,
  datePickerRange: DatePickerRange,
  timePicker: TimePicker,
  tree: Tree,
  treeSelect: TreeSelect,
  cascader: Cascader,
  number: Number,
  basicPage: BasicPage,
  container: Container,
  text: Text,
  slider: Slider,
} as const;

export const materialComponents = Object.fromEntries(
  Object.entries(components).map(([type, Component]) => [
    type,
    registerRuntimeMaterial(
      Component,
      type === 'basicPage'
        ? basicPageManifest
        : antdMaterialManifest.materials.find((material) => material.type === type)!,
    ),
  ]),
);

export default materialComponents;
