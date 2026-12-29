import { describe, expect, it } from 'vitest';
import { linkedActualDateFields } from '../../src/project/work-actual-dates';

const day='2026-12-28';
describe('状态与实际日期的表单联动',()=>{
  it('状态变更填充缺失日期并保留手动日期',()=>{
    expect(linkedActualDateFields('project',{project_status:'in_progress'},'project_status',day)).toEqual({actual_start_date:day});
    expect(linkedActualDateFields('task',{task_status:'completed',actual_start_date:'2026-12-25'},'task_status',day)).toEqual({completed_date:day});
  });
  it('手动日期联动状态，完成时补齐开始日期并更新项目进度',()=>{
    expect(linkedActualDateFields('task',{task_status:'todo',actual_start_date:'2026-12-25'},'actual_start_date',day)).toEqual({task_status:'in_progress'});
    expect(linkedActualDateFields('project',{project_status:'todo',actual_end_date:'2026-12-23'},'actual_end_date',day)).toEqual({project_status:'completed',actual_start_date:'2026-12-23',project_progress:100});
  });
  it('退回待开始清空日期，已完成任务可修正但清空结束时间不自动重开',()=>{
    expect(linkedActualDateFields('project',{project_status:'todo',actual_start_date:'2026-12-25'},'project_status',day)).toEqual({actual_start_date:''});
    expect(linkedActualDateFields('task',{task_status:'completed',actual_start_date:'2026-12-25',completed_date:''},'completed_date',day,true)).toEqual({});
    expect(linkedActualDateFields('task',{task_status:'cancelled',actual_start_date:'2026-12-25'},'task_status',day)).toEqual({});
  });
});
