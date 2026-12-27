import { useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useGetIdentity } from '@refinedev/core';
import { ArrowLeft, Download, FileSpreadsheet, Upload } from 'lucide-react';
import * as XLSX from 'xlsx';
import { AclPage } from '@/extensions/nocobase-acl';
import { useRecords, useWrite } from './data';
import { RQ, type ProjectType } from './w1';
import { IMPORT_HEADERS, parseImportRows, templateRow, type ImportPlan } from './w1import';
import { Button, PageTitle, State } from './ui';

type DeptRow = {
  id: string | number;
  title?: string | null;
  node_type?: string | null;
  parentId?: string | number | null;
};
type UserRow = { id: string | number; nickname?: string; username?: string; email?: string };

function downloadTemplate() {
  const sheet = XLSX.utils.json_to_sheet([templateRow()], { header: [...IMPORT_HEADERS] });
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, '立项导入');
  XLSX.writeFile(book, '立项申请导入模板.xlsx');
}

function requestNo() {
  const now = new Date();
  const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(
    now.getDate()
  ).padStart(2, '0')}`;
  return `LX-${stamp}-${String(now.getTime()).slice(-3)}`;
}

export default function RequestImport() {
  const navigate = useNavigate();
  const fileRef = useRef<HTMLInputElement>(null);
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [fileName, setFileName] = useState('');
  const [parseError, setParseError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState<{ ok: number; fail: number } | null>(null);
  const identity = useGetIdentity<{ id?: string | number }>();
  const me = identity.data?.id;
  const types = useRecords<ProjectType>('spm_project_types', { size: 100, sort: 'sort' });
  const departments = useRecords<DeptRow>('departments', { size: 300 });
  const users = useRecords<UserRow>('users', {
    size: 200,
    fields: ['id', 'nickname', 'username', 'email'],
  });
  const write = useWrite(RQ.requests);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setResult(null);
    setParseError(null);
    setFileName(file.name);
    try {
      const buffer = await file.arrayBuffer();
      const book = XLSX.read(buffer, { type: 'array', cellDates: true });
      const sheet = book.Sheets[book.SheetNames[0]];
      if (!sheet) throw new Error('文件里没有工作表');
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
      const depts = departments.data?.data || [];
      setPlan(
        parseImportRows(rows, {
          types: types.data?.data || [],
          departments: depts,
          users: users.data?.data || [],
        })
      );
    } catch (error) {
      setPlan(null);
      setParseError(error instanceof Error ? error.message : '文件解析失败');
    }
  };

  const commit = async () => {
    if (!plan) return;
    setImporting(true);
    let ok = 0;
    let fail = 0;
    for (const record of plan.records) {
      try {
        await write.mutateAsync({
          values: {
            ...record.values,
            request_no: requestNo(),
            status: 'draft',
            applicantId: me ?? null,
          },
        });
        ok += 1;
      } catch {
        fail += 1;
      }
    }
    setImporting(false);
    setResult({ ok, fail });
  };

  return (
    <AclPage allOf={[{ resource: RQ.requests, action: 'create' }]}>
      <PageTitle title="导入立项申请" subtitle="下载模板 → 填写 → 上传校验 → 写入。校验不通过的行不会导入。">
        <Button variant="outline" onClick={() => navigate('/requests')}>
          <ArrowLeft size={15} />
          返回列表
        </Button>
      </PageTitle>
      <div className="w1-import-toolbar">
        <Button variant="outline" onClick={downloadTemplate}>
          <Download size={15} />
          下载 Excel 模板
        </Button>
        <Button onClick={() => fileRef.current?.click()}>
          <Upload size={15} />
          选择文件（.xlsx / .csv）
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept=".xlsx,.xls,.csv"
          style={{ display: 'none' }}
          onChange={(event) => handleFile(event.target.files?.[0])}
        />
        <span className="form-help">{fileName || '支持 Excel 或 CSV，首行必须是模板表头'}</span>
      </div>

      <State
        loading={types.isLoading || departments.isLoading}
        error={parseError}
        retry={() => setParseError(null)}
      >
        {plan ? (
          <>
            <div className="w1-import-summary">
              共 {plan.total} 行：可导入 <strong>{plan.records.length}</strong> 行，校验失败{' '}
              <strong>{plan.errors.length}</strong> 行
            </div>
            {plan.errors.length > 0 && (
              <div className="w1-import-errors">
                <h3>需要修正的行</h3>
                <ul>
                  {plan.errors.map((item) => (
                    <li key={item.row}>
                      第 {item.row} 行：{item.message}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {plan.records.length > 0 && (
              <div className="data-table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>行号</th>
                      <th>项目名称</th>
                      <th>类型</th>
                      <th>所属部门</th>
                      <th>负责人</th>
                      <th>计划起止</th>
                    </tr>
                  </thead>
                  <tbody>
                    {plan.records.map((item) => (
                      <tr key={item.row}>
                        <td>{item.row}</td>
                        <td>{item.label}</td>
                        <td>{item.typeName}</td>
                        <td>
                          {item.deptTitle}
                        </td>
                        <td>{item.ownerName || '—'}</td>
                        <td>
                          {item.startDate || '—'} ~ {item.endDate || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="w1-import-actions">
              <Button disabled={!plan.records.length || importing} onClick={commit}>
                <FileSpreadsheet size={15} />
                {importing ? '导入中…' : `导入 ${plan.records.length} 条（草稿）`}
              </Button>
              {result && (
                <span className={result.fail ? 'overdue' : ''}>
                  导入完成：成功 {result.ok} 条{result.fail ? `，失败 ${result.fail} 条` : ''}
                  <Button variant="outline" onClick={() => navigate('/requests')}>
                    查看列表
                  </Button>
                </span>
              )}
            </div>
          </>
        ) : (
          <p className="form-help">
            还没有选择文件。请先下载模板，按模板填写后上传；类型、部门和负责人需与系统字典一致。
          </p>
        )}
      </State>
    </AclPage>
  );
}
