import crypto from 'crypto';
import type { Prisma } from '@prisma/client';
import { prisma } from '../db';
import { broadcastSync } from '../socket';
import { atLeast } from './plans';
import { planOf } from './workspacePlan';

const TIMEZONE = process.env.APP_TIMEZONE || 'Asia/Jakarta';
const START_HOUR = 7;

type Json = Record<string, any>;
const parse = (s: unknown): Json | null => {
  if (!s || typeof s !== 'string') return null;
  try { const v = JSON.parse(s); return v && typeof v === 'object' ? v : null; } catch { return null; }
};

function localNow(now: Date): { date: string; hour: number } {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const get = (t: string) => p.find((x) => x.type === t)?.value ?? '';
  return { date: `${get('year')}-${get('month')}-${get('day')}`, hour: Number(get('hour')) };
}

const runId = (rule: string, task: string, due: string) =>
  crypto.createHash('sha256').update(`${rule}|${task}|${due}`).digest('hex').slice(0, 40);

interface Rule { rid: string; action: string; }

export async function runDueReminders(now = new Date()): Promise<number> {
  const local = localNow(now);
  if (local.hour < START_HOUR) return 0;
  const tomorrow = new Date(`${local.date}T00:00:00Z`);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  const due = tomorrow.toISOString().slice(0, 10);

  const ruleRows = await prisma.automation_rules.findMany({
    where: { trigger_type: 'due_soon', is_active: true },
    select: { workspace_id: true, rid: true, action_json: true },
  });
  const byWorkspace = new Map<bigint, Rule[]>();
  for (const r of ruleRows) {
    const action = parse(r.action_json)?.action;
    if (action !== 'notify_assignee' && action !== 'set_priority_high') continue;
    if (!r.rid) continue;
    byWorkspace.set(r.workspace_id, [...(byWorkspace.get(r.workspace_id) ?? []), { rid: r.rid, action }]);
  }

  let total = 0;
  for (const [wsId, rules] of byWorkspace) {
    try {
      if (!atLeast((await planOf(wsId)).plan, 'pro')) continue;
      total += await runWorkspace(wsId, rules, due, now);
    } catch (e) {
      console.error(`[PENGINGAT] workspace ${wsId} gagal:`, e);
    }
  }
  return total;
}

async function runWorkspace(wsId: bigint, rules: Rule[], due: string, now: Date): Promise<number> {
  const candidates = async (tx: Prisma.TransactionClient | typeof prisma) => {
    const rows = await tx.tasks.findMany({
      where: { workspace_id: wsId, due_date: due, status: { not: 'done' }, deleted_at: null, parent_task_id: null },
      select: { id: true, rid: true, assignee_id: true, title: true },
    });
    const tasks = rows.filter((r) => !!r.rid).map((r) => ({ id: r.id, rid: r.rid!, assignee: r.assignee_id, title: r.title }));
    const pairs = tasks.flatMap((t) => rules.map((rule) => ({ ...t, rule, run: runId(rule.rid, t.rid, due) })));
    if (!pairs.length) return [];
    const ran = new Set(
      (await tx.automation_runs.findMany({ where: { workspace_id: wsId, run_key: { in: pairs.map((p) => p.run) } }, select: { run_key: true } })).map((r) => r.run_key),
    );
    return pairs.filter((p) => !ran.has(p.run));
  };

  if (!(await candidates(prisma)).length) return 0;

  const done = await prisma.$transaction(async (tx) => {
    const ws = await tx.workspaces.update({ where: { id: wsId }, data: { rev: { increment: 1 } } });
    const todo = await candidates(tx);
    const runs = new Map<string, number>();
    const priorityTasks = new Set<string>();
    for (const p of todo) {
      await tx.automation_runs.create({ data: { workspace_id: wsId, run_key: p.run, created_at: now } });
      if (p.rule.action === 'set_priority_high') {
        priorityTasks.add(p.rid);
      } else if (p.assignee) {
        const id = `n-due-${p.run}`;
        await tx.notifications.create({
          data: {
            workspace_id: wsId, user_id: p.assignee, actor_id: null, type: 'due', object_type: 'task',
            object_id: p.id, task_rid: p.rid, message: `mengingatkan: "${p.title}" jatuh tempo besok`,
            read_at: null, rid: id, created_at: now,
          },
        });
      }
      runs.set(p.rule.rid, (runs.get(p.rule.rid) ?? 0) + 1);
    }
    for (const rid of priorityTasks) {
      await tx.tasks.updateMany({ where: { workspace_id: wsId, rid }, data: { priority: 'high', updated_at: now } });
    }
    for (const [rid, n] of runs) {
      const rule = await tx.automation_rules.findFirst({ where: { workspace_id: wsId, rid } });
      if (rule) await tx.automation_rules.update({ where: { id: rule.id }, data: { run_count: { increment: n } } });
    }
    return { count: [...runs.values()].reduce((a, b) => a + b, 0), rev: Number(ws.rev) };
  }, { timeout: 30_000 });

  broadcastSync(Number(wsId), { rev: done.rev, senderId: 0, applied: done.count });
  return done.count;
}

export function startDueReminders(everyMs = 15 * 60_000): void {
  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      const n = await runDueReminders();
      if (n) console.log(`[PENGINGAT] ${n} aksi "Tenggat besok" dijalankan.`);
      await prisma.automation_runs.deleteMany({ where: { created_at: { lt: new Date(Date.now() - 30 * 864e5) } } });
    } catch (e) {
      console.error('[PENGINGAT] gagal:', e);
    } finally {
      busy = false;
    }
  };
  setTimeout(tick, 15_000);
  setInterval(tick, everyMs);
}