import { describe, expect, it } from 'vitest';
import {
  assignedTaskFilter,
  buildTaskKeywordFilters,
  buildTaskRuleFilters,
  changeTaskRuleOperator,
  emptyTaskFilter,
  parseTaskFilter,
  serializeTaskFilter,
  taskFilterFields,
  projectFilterFields,
  globalTaskFilterFields,
  type TaskFilterField,
} from '../../src/project/task-query';

const allFields = () => new Set<TaskFilterField>(taskFilterFields.map(field => field.key));
const rule = (field: TaskFilterField, operator: string, value?: unknown) => ({ field, operator, ...(value === undefined ? {} : { value }) });
const raw = (rules: unknown[], match = 'all') => JSON.stringify({ v: 1, match, rules });
const state = (rules: unknown[], match: 'all' | 'any' = 'all') =>
  parseTaskFilter(raw(rules, match), allFields()).state;

describe('项目任务筛选条件的 URL 编解码', () => {
  it('保留且/或关系和安全的规范化条件', () => {
    const value = raw([
      rule('task_name', 'contains', '  试装  '),
      rule('task_status', 'in', ['todo', 'in_progress']),
      rule('task_progress', 'between', [' 10 ', '90']),
      rule('task_owner_id', 'null'),
    ], 'any');
    const parsed = parseTaskFilter(value, allFields());
    expect(parsed.invalid).toBe(false);
    expect(parsed.state.match).toBe('any');
    expect(parsed.state.rules.map(item => [item.field, item.operator, item.value])).toEqual([
      ['task_name', 'contains', '试装'],
      ['task_status', 'in', ['todo', 'in_progress']],
      ['task_progress', 'between', ['10', '90']],
      ['task_owner_id', 'null', undefined],
    ]);
    expect(JSON.parse(serializeTaskFilter(parsed.state, allFields())!)).toEqual({
      v: 1,
      match: 'any',
      rules: [
        { field: 'task_name', operator: 'contains', value: '试装' },
        { field: 'task_status', operator: 'in', value: ['todo', 'in_progress'] },
        { field: 'task_progress', operator: 'between', value: ['10', '90'] },
        { field: 'task_owner_id', operator: 'null' },
      ],
    });
  });

  it.each([
    ['malformed JSON', '{'],
    ['unsupported version', JSON.stringify({ v: 2, match: 'all', rules: [] })],
    ['non-array rules', JSON.stringify({ v: 1, match: 'all', rules: {} })],
    ['unsupported match', raw([], 'none')],
    ['too long', 'x'.repeat(20001)],
  ])('安全拒绝%s，不返回条件', (_, value) => {
    expect(parseTaskFilter(value, allFields())).toEqual({ state: emptyTaskFilter, invalid: true });
  });

  it('丢弃无效、未授权和重复条件，保留有效的同级条件', () => {
    const allowed = new Set<TaskFilterField>(['task_name', 'task_status', 'task_owner_id']);
    const parsed = parseTaskFilter(raw([
      rule('task_name', 'contains', '有效'),
      rule('task_name', 'contains', '有效'),
      rule('task_name', 'contains', '另一个关键词'),
      rule('task_name', 'eq', '不安全操作符'),
      rule('task_status', 'eq', 'not-a-state'),
      rule('task_status', 'eq', '__proto__'),
      rule('description_text', 'contains', '未授权字段'),
      rule('task_owner_id', 'in', []),
      rule('task_owner_id', 'in', ['1', '1']),
      rule('task_owner_id', 'eq', '1 OR 1=1'),
      null,
    ]), allowed);
    expect(parsed.invalid).toBe(true);
    expect(parsed.state.rules.map(item => item.value)).toEqual(['有效', '另一个关键词', '不安全操作符']);
    expect(Object.keys(parsed.state.rules[0]).sort()).toEqual(['field', 'id', 'operator', 'value']);
  });

  it('拒绝无效日期、倒置日期范围、未知枚举和越界进度', () => {
    for (const bad of [
      rule('due_date', 'eq', '2026-02-30'),
      rule('due_date', 'between', ['2026-12-10', '2026-12-01']),
      rule('task_progress', 'eq', '101'),
      rule('task_progress', 'gte', '-1'),
      rule('task_progress', 'between', ['90', '10']),
      rule('task_status', 'eq', 'completed" OR 1=1'),
    ]) {
      expect(parseTaskFilter(raw([bad]), allFields()).state.rules).toEqual([]);
    }
  });

  it('显式清空条件时移除 tf 而不是写入空筛选', () => {
    expect(serializeTaskFilter(emptyTaskFilter, allFields())).toBeNull();
    expect(serializeTaskFilter(state([rule('task_owner_id', 'eq', 'bad id')]), allFields())).toBeNull();
  });

  it('限制条件数量，不让额外条件进入查询', () => {
    const many = Array.from({ length: 21 }, (_, index) => rule('task_name', 'contains', `条件${index}`));
    const parsed = parseTaskFilter(raw(many), allFields());
    expect(parsed.invalid).toBe(true);
    expect(parsed.state.rules).toHaveLength(20);
  });

  it('包含特殊字符的文本可以往返编解码', () => {
    const text = 'A&B <tag> "quote" 100% \\';
    const original = state([rule('task_name', 'contains', text), rule('due_date', 'nnull')], 'any');
    expect(parseTaskFilter(serializeTaskFilter(original, allFields()), allFields()).state).toEqual(original);
  });
});

describe('项目任务筛选请求转换', () => {
  it('正确映射前缀、空值、数值与日期范围', () => {
    const parsed = state([
      rule('task_name', 'startsWith', '试'),
      rule('description_text', 'endsWith', '完成'),
      rule('sample_blocker', 'nnull'),
      rule('task_progress', 'between', ['10', '90']),
      rule('task_progress', 'gte', '50'),
      rule('due_date', 'between', ['2026-12-01', '2026-12-31']),
      rule('priority_level', 'nin', ['urgent', 'high']),
      rule('task_owner_id', 'eq', '3'),
    ]);
    expect(buildTaskRuleFilters(parsed)).toEqual([
      { field: 'task_name', operator: 'startswith', value: '试' },
      { field: 'description_text', operator: 'endswith', value: '完成' },
      { field: 'sample_blocker', operator: 'nnull', value: true },
      { field: 'task_progress', operator: 'between', value: [10, 90] },
      { field: 'task_progress', operator: 'gte', value: 50 },
      { field: 'due_date', operator: 'between', value: ['2026-12-01', '2026-12-31'] },
      { field: 'priority_level', operator: 'nin', value: ['urgent', 'high'] },
      { field: 'task_owner_id', operator: 'eq', value: '3' },
    ]);
  });

  it('任一满足使用 OR 分组，全部满足使用 AND 列表', () => {
    const rules = [
      rule('task_name', 'contains', '光路'),
      rule('task_status', 'eq', 'completed'),
    ];
    expect(buildTaskRuleFilters(state(rules, 'any'))).toEqual([{
      operator: 'or',
      value: [
        { field: 'task_name', operator: 'contains', value: '光路' },
        { field: 'task_status', operator: 'eq', value: 'completed' },
      ],
    }]);
    expect(buildTaskRuleFilters(state(rules, 'all'))).toEqual([
      { field: 'task_name', operator: 'contains', value: '光路' },
      { field: 'task_status', operator: 'eq', value: 'completed' },
    ]);
    expect(buildTaskRuleFilters(state(rules.slice(0, 1), 'any'))).toEqual([
      { field: 'task_name', operator: 'contains', value: '光路' },
    ]);
  });

  it('切换字段运算符时兼容单值、列表和范围', () => {
    const source = { id: 'draft-1', field: 'task_status' as const, operator: 'eq' as const, value: 'todo' };
    const multiple = changeTaskRuleOperator(source, 'in');
    expect(multiple.value).toEqual(['todo']);
    expect(changeTaskRuleOperator({ ...multiple, value: ['todo', 'paused'] }, 'eq').value).toBe('todo');
    expect(changeTaskRuleOperator(source, 'null').value).toBeUndefined();
    expect(changeTaskRuleOperator(source, 'in').value).toEqual(['todo']);
    const numeric = { id: 'draft-2', field: 'task_progress' as const, operator: 'gte' as const, value: '50' };
    expect(changeTaskRuleOperator(numeric, 'between').value).toEqual(['50', '']);
    expect(changeTaskRuleOperator({ ...multiple, value: ['todo', 'paused'] }, 'between').value).toEqual(['todo', '']);
  });
});

describe('跨字段项目任务搜索', () => {
  const permissions = {
    taskFields: new Set(['task_name', 'description_text', 'task_status', 'task_owner_id', 'milestones']),
    related: new Set(['users.nickname', 'users.username', 'spm_project_milestones.milestone_name']),
  };
  it('每个关键词跨允许字段或查询，多个关键词分别与连接', () => {
    const result = buildTaskKeywordFilters('试装 张三', permissions);
    expect(result).toHaveLength(2);
    expect(result[0]).toEqual({
      operator: 'or',
      value: expect.arrayContaining([
        { field: 'task_name', operator: 'contains', value: '试装' },
        { field: 'description_text', operator: 'contains', value: '试装' },
        { field: 'milestones.milestone_name', operator: 'contains', value: '试装' },
      ]),
    });
    expect(result[0].value).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'description_text', value: '张三' }),
    ]));
    expect(result[1].value).toEqual(expect.arrayContaining([
      { field: 'task_owner.nickname', operator: 'contains', value: '张三' },
      { field: 'task_owner.username', operator: 'contains', value: '张三' },
    ]));
    expect(result[1].value).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'deputy_owner.nickname' }),
      expect.objectContaining({ field: 'task_owner.email' }),
    ]));
  });

  it('我的任务同时包括任务负责人和副手', () => {
    expect(assignedTaskFilter('7')).toEqual([{
      operator: 'or',
      value: [
        { field: 'task_owner_id', operator: 'eq', value: '7' },
        { field: 'deputy_owner_id', operator: 'eq', value: '7' },
      ],
    }]);
  });

  it('枚举值可按展示名称搜索', () => {
    expect(buildTaskKeywordFilters('进行中', permissions, '2026-12-21')[0]).toEqual({
      operator: 'or',
      value: expect.arrayContaining([{
        operator: 'and',
        value: [
          { field: 'task_status', operator: 'eq', value: 'in_progress' },
          {
            operator: 'or',
            value: [
              { field: 'due_date', operator: 'gte', value: '2026-12-21' },
              { field: 'due_date', operator: 'eq', value: null },
            ],
          },
        ],
      }]),
    });
  });

  it('逾期和任务范围的搜索只匹配派生后的状态', () => {
    for (const keyword of ['已逾期', 'overdue']) {
      expect(buildTaskKeywordFilters(keyword, permissions, '2026-12-21')[0]).toEqual({
        operator: 'or',
        value: expect.arrayContaining([{
          operator: 'and',
          value: [
            { field: 'task_status', operator: 'nin', value: ['completed', 'cancelled'] },
            { field: 'due_date', operator: 'lt', value: '2026-12-21' },
          ],
        }]),
      });
    }
    const completed = buildTaskKeywordFilters('已完成', permissions, '2026-12-21')[0].value as unknown[];
    expect(completed).toContainEqual({ field: 'task_status', operator: 'eq', value: 'completed' });
  });

  it('无条件或无可读字段时不会生成查询', () => {
    expect(buildTaskKeywordFilters('  ', permissions)).toEqual([]);
    expect(buildTaskKeywordFilters('张三', { taskFields: new Set(), related: new Set() })).toEqual([]);
    expect(buildTaskKeywordFilters('张三', { taskFields: new Set(['task_name']), related: permissions.related })).toEqual([
      { operator: 'or', value: [{ field: 'task_name', operator: 'contains', value: '张三' }] },
    ]);
  });
});

describe('任务状态的五态派生筛选', () => {
  it('显示五态，且状态条件不使用与派生结果不一致的空值运算', () => {
    const status = taskFilterFields.find(field => field.key === 'task_status')!;
    expect(Object.values(status.options || {})).toEqual(['待开始', '进行中', '已逾期', '已完成', '已取消']);
    expect(status.operators).not.toContain('null');
    expect(state([rule('task_status', 'eq', 'overdue')]).rules).toHaveLength(1);
  });

  it('待开始和进行中排除已经到期的任务', () => {
    expect(buildTaskRuleFilters(state([rule('task_status', 'eq', 'todo')]), '2026-12-21')).toEqual([{
      operator: 'and',
      value: [
        { field: 'task_status', operator: 'eq', value: 'todo' },
        {
          operator: 'or',
          value: [
            { field: 'due_date', operator: 'gte', value: '2026-12-21' },
            { field: 'due_date', operator: 'eq', value: null },
          ],
        },
      ],
    }]);
    expect(buildTaskRuleFilters(state([rule('task_status', 'eq', 'in_progress')]), '2026-12-21')).toEqual([{
      operator: 'and',
      value: [
        { field: 'task_status', operator: 'eq', value: 'in_progress' },
        {
          operator: 'or',
          value: [
            { field: 'due_date', operator: 'gte', value: '2026-12-21' },
            { field: 'due_date', operator: 'eq', value: null },
          ],
        },
      ],
    }]);
  });

  it('已逾期只包含未关闭且计划日期早于今天的任务', () => {
    expect(buildTaskRuleFilters(state([rule('task_status', 'eq', 'overdue')]), '2026-12-21')).toEqual([{
      operator: 'and',
      value: [
        { field: 'task_status', operator: 'nin', value: ['completed', 'cancelled'] },
        { field: 'due_date', operator: 'lt', value: '2026-12-21' },
      ],
    }]);
  });

  it('不等于、属于任一、不属于任一都在五态集合内取补集或并集', () => {
    const ne = buildTaskRuleFilters(state([rule('task_status', 'ne', 'cancelled')]), '2026-12-21')[0];
    expect(ne).toHaveProperty('operator', 'or');
    expect((ne as { value: unknown[] }).value).toHaveLength(4);

    const included = buildTaskRuleFilters(state([rule('task_status', 'in', ['todo', 'completed'])]), '2026-12-21')[0];
    expect(included).toHaveProperty('operator', 'or');
    expect((included as { value: { value: unknown[] }[] }).value).toHaveLength(2);
    expect((included as { value: { value: unknown[] }[] }).value[1]).toEqual({ field: 'task_status', operator: 'eq', value: 'completed' });

    const excluded = buildTaskRuleFilters(state([rule('task_status', 'nin', ['completed', 'cancelled'])]), '2026-12-21')[0];
    expect(excluded).toHaveProperty('operator', 'or');
    expect((excluded as { value: unknown[] }).value).toHaveLength(3);
  });
});


describe('逐行高级筛选', () => {
  it('按显示顺序组合 (A 或 B) 且 C，并保留 URL 关系', () => {
    const input = JSON.stringify({v:2,match:'all',rules:[
      {field:'task_name',operator:'contains',value:'A'},
      {field:'task_name',operator:'contains',value:'B',join:'or'},
      {field:'task_progress',operator:'gte',value:'20',join:'and'},
    ]});
    const parsed = parseTaskFilter(input, allFields());
    expect(parsed.invalid).toBe(false);
    expect(JSON.parse(serializeTaskFilter(parsed.state,allFields())!)).toEqual(JSON.parse(input));
    expect(buildTaskRuleFilters(parsed.state)).toEqual([{operator:'and',value:[
      {operator:'or',value:[{field:'task_name',operator:'contains',value:'A'},{field:'task_name',operator:'contains',value:'B'}]},
      {field:'task_progress',operator:'gte',value:20},
    ]}]);
  });
  it('项目筛选正确换算进度比例并支持预算', () => {
    const allowed = new Set(projectFilterFields.map(f=>f.key));
    const parsed = parseTaskFilter(JSON.stringify({v:2,match:'all',rules:[
      {field:'project_progress',operator:'gte',value:'50'},
      {field:'budget_amount',operator:'gt',value:'10000',join:'or'},
    ]}),allowed,projectFilterFields);
    expect(parsed.invalid).toBe(false);
    expect(buildTaskRuleFilters(parsed.state,'2026-12-25',projectFilterFields)).toEqual([{operator:'or',value:[
      {field:'project_progress',operator:'gte',value:0.5},{field:'budget_amount',operator:'gt',value:10000}
    ]}]);
  });
  it('任务中心可过滤所属项目，任务详情字段集保持隔离', () => {
    const input=JSON.stringify({v:1,match:'all',rules:[{field:'project_id',operator:'eq',value:'123'}]});
    const allowed=new Set(globalTaskFilterFields.map(f=>f.key));
    const parsed=parseTaskFilter(input,allowed,globalTaskFilterFields);
    expect(buildTaskRuleFilters(parsed.state,'2026-12-25',globalTaskFilterFields)).toEqual([{field:'project_id',operator:'eq',value:'123'}]);
    expect(parseTaskFilter(input,allFields()).invalid).toBe(true);
  });
  it('不允许任意连接符和非本资源字段', () => {
    const input=JSON.stringify({v:2,match:'all',rules:[{field:'task_name',operator:'contains',value:'A'},{field:'task_name',operator:'contains',value:'B',join:'xor'},{field:'project_name',operator:'eq',value:'C',join:'or'}]});
    const parsed=parseTaskFilter(input,allFields());
    expect(parsed.invalid).toBe(true);
    expect(parsed.state.rules).toHaveLength(1);
  });
});
