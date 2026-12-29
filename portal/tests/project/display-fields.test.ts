import { describe, expect, it } from 'vitest';
import { defaultDisplayFields, displayFieldsStorageKey, normalizeDisplayFields, readLegacyDisplayFields, upgradeDefaultDisplayFields, type DisplayField } from '../../src/project/display-fields';

const fields: DisplayField[] = [
  { key: 'name', label: '名称', locked: true },
  { key: 'owner', label: '负责人', defaultVisible: true },
  { key: 'due', label: '日期', defaultVisible: true },
  { key: 'progress', label: '进度' },
];

describe('个人显示字段偏好', () => {
  it('未设置的账号从当前系统默认字段初始化', () => {
    expect(defaultDisplayFields(fields)).toEqual(['name', 'owner', 'due']);
    expect(normalizeDisplayFields(null, fields)).toEqual(['name', 'owner', 'due']);
  });
  it('不同账号、列表与卡片的存储键分离，未登录不读写偏好', () => {
    const first = displayFieldsStorageKey('1', 'projects-list')!;
    const second = displayFieldsStorageKey('2', 'projects-list')!;
    const card = displayFieldsStorageKey('1', 'projects-grid')!;
    const storage = new Map([[first, JSON.stringify(['name', 'progress', 'due'])]]);
    const store = { getItem: (key: string) => storage.get(key) ?? null };
    expect(readLegacyDisplayFields(store, first)).toEqual(['name', 'progress', 'due']);
    expect(readLegacyDisplayFields(store, second)).toBeNull();
    expect(readLegacyDisplayFields(store, card)).toBeNull();
    expect(displayFieldsStorageKey(undefined, 'projects-list')).toBeUndefined();
  });
  it('只更新沿用原默认字段的视图，保留个性化选择', () => {
    const updated = [
      { key: 'name', label: '项目名称', locked: true },
      { key: 'actualStart', label: '实际开始日期', defaultVisible: true },
      { key: 'actualEnd', label: '实际结束日期', defaultVisible: true },
      { key: 'end', label: '结束日期' },
    ];
    expect(upgradeDefaultDisplayFields(['name','end'], updated, ['name','end'])).toEqual(['name','actualStart','actualEnd']);
    expect(upgradeDefaultDisplayFields(['name','actualStart'], updated, ['name','end'])).toEqual(['name','actualStart']);
  });
  it('保留名称，去重，并移除无权限或已删除的字段', () => {
    expect(normalizeDisplayFields(['progress', 'owner', 'progress', 'budget', 'name'], fields.filter(field => field.key !== 'owner'))).toEqual(['name', 'progress']);
    expect(normalizeDisplayFields([], fields)).toEqual(['name']);
    expect(readLegacyDisplayFields({ getItem: () => '{' }, 'corrupted')).toBeNull();
    expect(readLegacyDisplayFields({ getItem: () => '["name",7]' }, 'corrupted')).toBeNull();
    expect(readLegacyDisplayFields({ getItem: () => JSON.stringify(Array(33).fill('name')) }, 'corrupted')).toBeNull();
  });
});
