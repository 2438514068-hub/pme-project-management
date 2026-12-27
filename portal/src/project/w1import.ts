export const IMPORT_HEADERS = [
  '项目名称',
  '项目类型',
  '所属部门',
  '项目负责人',
  '计划开始日期',
  '计划完成日期',
  '预算金额（元）',
  '背景与必要性',
  '项目目标',
  '主要交付物',
] as const;

export interface LookupOption {
  id: string | number;
  name?: string | null;
  code?: string | null;
  title?: string | null;
  parentId?: string | number | null;
  nickname?: string | null;
  username?: string | null;
  email?: string | null;
  node_type?: string | null;
}

export interface ImportLookup {
  types: LookupOption[];
  departments: LookupOption[];
  users: LookupOption[];
}

export interface ImportRecordPreview {
  row: number;
  label: string;
  values: Record<string, unknown>;
  typeName: string;
  deptTitle: string;
  ownerName: string;
  startDate: string | null;
  endDate: string | null;
}

export interface ImportRowError {
  row: number;
  message: string;
}

export interface ImportPlan {
  records: ImportRecordPreview[];
  errors: ImportRowError[];
  total: number;
}

const str = (value: unknown) => (value == null ? '' : String(value).trim());

/** Accepts Date cells and text such as 2027/2/5、2027-02-05、2027年2月5日。 */
export function normalizeDate(value: unknown): string | null {
  if (value == null || value === '') return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    const y = value.getFullYear();
    const m = String(value.getMonth() + 1).padStart(2, '0');
    const d = String(value.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  const text = str(value)
    .replace(/[年月]/g, '-')
    .replace(/日/g, '')
    .replace(/[./]/g, '-');
  const matched = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!matched) return null;
  const month = Number(matched[2]);
  const day = Number(matched[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${matched[1]}-${matched[2].padStart(2, '0')}-${matched[3].padStart(2, '0')}`;
}

export function parseImportRows(rows: Array<Record<string, unknown>>, lookup: ImportLookup): ImportPlan {
  const records: ImportRecordPreview[] = [];
  const errors: ImportRowError[] = [];
  rows.forEach((raw, index) => {
    const row = index + 2; // header is row 1
    const title = str(raw[IMPORT_HEADERS[0]]);
    if (!title) {
      errors.push({ row, message: '项目名称不能为空' });
      return;
    }
    const typeName = str(raw[IMPORT_HEADERS[1]]);
    const deptTitle = str(raw[IMPORT_HEADERS[2]]);
    const ownerName = str(raw[IMPORT_HEADERS[3]]);
    const startRaw = raw[IMPORT_HEADERS[4]];
    const endRaw = raw[IMPORT_HEADERS[5]];
    const startDate = normalizeDate(startRaw);
    const endDate = normalizeDate(endRaw);
    const budgetRaw = str(raw[IMPORT_HEADERS[6]]);
    const messages: string[] = [];
    const type = lookup.types.find((item) => item.name === typeName || item.code === typeName);
    if (!typeName) messages.push('项目类型不能为空');
    else if (!type) messages.push(`项目类型「${typeName}」未在字典中`);
    const dept = lookup.departments.find(
      (item) => item.node_type === 'department' && item.title === deptTitle
    );
    if (!deptTitle) messages.push('所属部门不能为空');
    else if (!dept) messages.push(`所属部门「${deptTitle}」不存在`);
    const owner = lookup.users.find(
      (item) => item.nickname === ownerName || item.username === ownerName || item.email === ownerName
    );
    let budget: number | null = null;
    if (budgetRaw) {
      const parsed = Number(budgetRaw.replace(/[,，¥￥\s]/g, ''));
      if (Number.isNaN(parsed) || parsed < 0) messages.push('预算金额必须是数字');
      else budget = parsed;
    }
    if (startRaw && !startDate) messages.push('计划开始日期格式不正确');
    if (endRaw && !endDate) messages.push('计划完成日期格式不正确');
    if (startDate && endDate && startDate > endDate) messages.push('计划开始日期不能晚于完成日期');
    if (messages.length) {
      errors.push({ row, message: messages.join('；') });
      return;
    }
    records.push({
      row,
      label: title,
      values: {
        title,
        projectTypeId: type?.id ?? null,
        project_type_name: type?.name || typeName,
        departmentId: dept?.id ?? null,
        ownerId: owner?.id ?? null,
        planned_start_date: startDate,
        planned_end_date: endDate,
        budget_estimate: budget,
        background: str(raw[IMPORT_HEADERS[7]]) || null,
        objective: str(raw[IMPORT_HEADERS[8]]) || null,
        deliverable: str(raw[IMPORT_HEADERS[9]]) || null,
      },
      typeName: type?.name || typeName,
      deptTitle,
      ownerName: owner ? owner.nickname || owner.username || ownerName : '',
      startDate,
      endDate,
    });
  });
  return { records, errors, total: rows.length };
}

export function templateRow(): Record<string, string> {
  return {
    项目名称: '示例：注液机计量精度改善',
    项目类型: '设备改善',
    所属部门: 'PME',
    项目负责人: '请替换为实际负责人',
    计划开始日期: '2027/2/1',
    计划完成日期: '2027/8/31',
    '预算金额（元）': '180000',
    背景与必要性: '注液计量偏差需要复核',
    项目目标: '连续三批计量结果符合验收标准',
    主要交付物: '校准记录、参数备份、验证报告',
  };
}
