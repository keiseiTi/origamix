import { parseDateValue, parseTimeValue } from './utils/date-value';
import type { OrigamixPageSchema } from '@origamix/shared';

export interface MaterialPropertyIssue {
  code: 'INVALID_MATERIAL_PROPS';
  path: string;
  message: string;
  elementId: string;
  materialType: string;
}

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

export const error = (
  _code: 'INVALID_MATERIAL_PROPS',
  path: string,
  message: string,
  elementId: string,
  materialType: string,
): MaterialPropertyIssue => ({
  code: 'INVALID_MATERIAL_PROPS',
  path,
  message,
  elementId,
  materialType,
});

const canonicalDate = (value: string): string =>
  value.length === 10 ? `${value}T00:00:00` : value.replace(' ', 'T');

type Element = OrigamixPageSchema['elements'][string];
type ReportIssue = (field: string, message: string) => void;
const validateListItems = (items: unknown, issue: ReportIssue) => {
  if (!Array.isArray(items)) {
    issue('items', '列表记录应为数组。');
  } else {
    const ids = new Set<string>();
    items.forEach((item, index) => {
      if (
        !isRecord(item) ||
        typeof item.id !== 'string' ||
        !item.id.trim() ||
        typeof item.title !== 'string' ||
        !item.title.trim() ||
        ids.has(item.id) ||
        [item.description, item.status].some(
          (value) => value !== undefined && typeof value !== 'string',
        ) ||
        Object.keys(item).some((key) => !['id', 'title', 'description', 'status'].includes(key))
      ) {
        issue(`items/${index}`, '每条记录需包含唯一的 id、标题及合法的可选字段。');
        return;
      }
      ids.add(item.id);
    });
  }
};
const validateTree = (props: Element['props'], issue: ReportIssue) => {
  if (!Array.isArray(props.treeData)) return;
  const keys = new Set<unknown>();
  const visit = (nodes: unknown[]): void => {
    for (const node of nodes) {
      if (!isRecord(node)) continue;
      if (keys.has(node.key)) issue('treeData', 'Node keys must be unique');
      keys.add(node.key);
      if (Array.isArray(node.children)) visit(node.children);
    }
  };
  visit(props.treeData);
  for (const field of ['defaultSelectedKeys', 'defaultExpandedKeys', 'defaultCheckedKeys'])
    if (Array.isArray(props[field]) && props[field].some((key: unknown) => !keys.has(key)))
      issue(field, 'Selected keys must refer to existing tree nodes');
};

const validateDates = (element: Element, issue: ReportIssue) => {
  const { props, type } = element;
  const timeOnly = type === 'timePicker';
  const parse = timeOnly ? parseTimeValue : parseDateValue;
  const fields = timeOnly
    ? ['defaultValue']
    : ['defaultValue', 'defaultStart', 'defaultEnd', 'minDate', 'maxDate'];
  for (const field of fields) {
    const value = props[field];
    if (typeof value === 'string' && value && !parse(value))
      issue(
        field,
        'Use a valid canonical date (YYYY-MM-DD or YYYY-MM-DDTHH:mm:ss) or time (HH:mm:ss)',
      );
  }
  if (
    typeof props.minDate === 'string' &&
    typeof props.maxDate === 'string' &&
    canonicalDate(props.minDate) > canonicalDate(props.maxDate)
  )
    issue('minDate', 'Minimum date must not exceed maximum date');
  if (
    props.order !== false &&
    typeof props.defaultStart === 'string' &&
    typeof props.defaultEnd === 'string' &&
    canonicalDate(props.defaultStart) > canonicalDate(props.defaultEnd)
  )
    issue('defaultStart', 'Start date must not exceed end date');
};

// Table columns prefer an explicit key. Nested options share the same key space.
const collections = new Map<string, [string, string]>([
  ['table', ['columns', 'dataIndex']],
  ['select', ['options', 'value']],
  ['radio', ['options', 'value']],
  ['checkbox', ['options', 'value']],
  ['cascader', ['options', 'value']],
  ['treeSelect', ['treeData', 'value']],
  ['tabs', ['items', 'key']],
]);
const validateIdentifiers = (element: Element, issue: ReportIssue) => {
  const collection = collections.get(element.type);
  if (!collection) return;
  const [field, key] = collection;
  const seen = new Set<unknown>();
  const visit = (items: unknown): void => {
    if (!Array.isArray(items)) return;
    for (const item of items) {
      if (!isRecord(item)) continue;
      const identity = field === 'columns' ? (item.key ?? item[key]) : item[key];
      if (identity !== undefined && seen.has(identity)) issue(field, 'Identifiers must be unique');
      seen.add(identity);
      if (element.type === 'cascader' || element.type === 'treeSelect') visit(item.children);
    }
  };
  visit(element.props[field]);
};

export const validateElement = (
  elementId: string,
  element: OrigamixPageSchema['elements'][string],
  errors: MaterialPropertyIssue[],
): void => {
  const props = element.props;
  const issue = (field: string, message: string): void => {
    errors.push(
      error(
        'INVALID_MATERIAL_PROPS',
        `/elements/${elementId}/props/${field}`,
        message,
        elementId,
        element.type,
      ),
    );
  };

  if (element.type === 'list' && props.items !== undefined) validateListItems(props.items, issue);
  if (Array.isArray(props.fieldRules)) {
    props.fieldRules.forEach((rule, index) => {
      if (isRecord(rule) && rule.type === 'pattern' && typeof rule.value === 'string') {
        try {
          new RegExp(rule.value);
        } catch {
          issue(`fieldRules/${index}/value`, 'Invalid field regular expression');
        }
      }
    });
  }
  if (
    ['number', 'slider'].includes(element.type) &&
    typeof props.min === 'number' &&
    typeof props.max === 'number' &&
    props.min > props.max
  )
    issue('min', 'Minimum must not exceed maximum');
  if (element.type === 'textarea') {
    const autoSize = isRecord(props.autoSize) ? props.autoSize : {};
    const minRows = props.minRows ?? autoSize.minRows;
    const maxRows = props.maxRows ?? autoSize.maxRows;
    if (typeof minRows === 'number' && typeof maxRows === 'number' && minRows > maxRows)
      issue('minRows', 'Minimum rows must not exceed maximum rows');
  }

  if (element.type === 'tree') validateTree(props, issue);
  if (
    element.type === 'tabs' &&
    Array.isArray(props.items) &&
    typeof props.defaultActiveKey === 'string' &&
    !props.items.some((item) => isRecord(item) && item.key === props.defaultActiveKey)
  )
    issue('defaultActiveKey', 'Default tab must exist');

  if (['datePicker', 'datePickerRange', 'timePicker'].includes(element.type))
    validateDates(element, issue);
  validateIdentifiers(element, issue);
};

/** Scalar identifiers use strict JSON identity: number 1 and string "1" are distinct. */
export const validateAntdMaterialProps = (
  type: string,
  props: Record<string, unknown>,
): MaterialPropertyIssue[] => {
  const errors: MaterialPropertyIssue[] = [];
  validateElement('', { type, props }, errors);
  return errors;
};
