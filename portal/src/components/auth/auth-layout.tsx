import type { PropsWithChildren, ReactNode } from 'react';
import { Boxes, Layers, ListTodo, CheckCheck } from 'lucide-react';
export function AuthLayout({
  title,
  description,
  footer,
  children,
}: PropsWithChildren<{
  title: string;
  description: string;
  footer?: ReactNode;
}>) {
  return (
    <div className="grid min-h-svh md:grid-cols-[minmax(420px,46%)_1fr]">
      <main className="grid place-items-center bg-card px-6 py-10 sm:px-12">
        <div className="w-full max-w-sm">
          <div className="mb-12 flex items-center gap-3">
            <span className="grid size-10 place-items-center rounded-xl bg-primary text-primary-foreground">
              <Boxes size={23} />
            </span>
            <strong className="text-lg">PME 设备项目管理</strong>
          </div>
          <h1 className="text-2xl font-semibold">{title}</h1>
          <p className="mt-3 mb-8 text-sm text-muted-foreground">{description}</p>
          {children}
          {footer && <div className="mt-8">{footer}</div>}
        </div>
      </main>
      <section className="hidden flex-col justify-center bg-slate-950 px-16 text-slate-100 md:flex">
        <span className="mb-7 text-sm text-slate-400">PME 设备部 · 项目协作</span>
        <h2 className="text-4xl leading-relaxed font-medium">
          让每一次试制
          <br />
          都有清晰的交付路径
        </h2>
        <div className="mt-14 space-y-9">
          {[
            [Layers, '项目进度', '集中查看目标、排期与卡点。'],
            [ListTodo, '负责人协作', '按项目分配负责人，再安排到人。'],
            [CheckCheck, '验收', '以实际确认完成项目交付。'],
          ].map(([Icon, title, text]) => {
            const Symbol = Icon as typeof Layers;
            return (
              <div className="flex items-start gap-5" key={String(title)}>
                <Symbol className="mt-1 size-5 text-indigo-300" />
                <div>
                  <h3 className="text-sm font-medium">{String(title)}</h3>
                  <p className="mt-2 text-xs text-slate-400">{String(text)}</p>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
