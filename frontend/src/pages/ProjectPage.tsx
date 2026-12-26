import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar as CalendarIcon, CheckCircle2, CheckSquare, ChevronLeft, ChevronRight, Download, Layers, MessageSquare, Paperclip, Pencil, Play, Plus, Save, Search, Sparkles, Trash2, X, Zap } from 'lucide-react';
import { useApp } from '../store/AppContext';
import { useIsMobile } from '../lib/useMedia';
import { go, href } from '../store/router';
import type { Component, IssueType, Project, ProjectFilterQuery, ProjectVersion, ProjectView, SavedFilter, SavedFilterViewType, Sprint, Swimlane, Task, TaskStatus } from '../types';
import { Avatar, Empty, IssueTypeIcon, Modal, Pill, PriorityIcon, PriorityText, Progress, StatusPill } from '../components/ui';
import { PROJECT_VIEWS } from '../components/AppShell';
import { ISSUE_TYPE, ISSUE_TYPE_ORDER, PRIORITY, SPRINT_STATUS, STATUS, STATUS_ORDER, SWIMLANES, VERSION_STATUS } from '../lib/meta';
import { epicDescendantIds, epicOptions, epicPathOf } from '../lib/epic';
import { BULAN_PANJANG, HARI, addDays, diffDays, exportCsv, fmtDue, fmtDate, isOverdue, parseISODate, pct, todayISO, toISODate, errMsg } from '../lib/format';
import { api, AiSummarizeResult } from '../lib/api';
import { Select } from '../components/Select';
import { ProjectSettingsDialog } from '../components/ProjectSettingsDialog';
import { confirmDialog } from '../components/Confirm';


const subDone = (t: Task) => t.subtasks.filter((s) => s.completed).length;
const taskPct = (t: Task) => (t.status === 'done' ? 100 : pct(subDone(t), t.subtasks.length));

/* ---------------- Kanban ---------------- */
const Card: React.FC<{ t: Task; onDragStart: (id: string) => void; canDrag?: boolean }> = ({ t, onDragStart, canDrag = true }) => {
  const { comments, taskKey, tasks, components, versions } = useApp();
  const late = isOverdue(t.dueDate, t.status === 'done');
  const commentCount = comments.filter((c) => c.taskId === t.id).length;
  const key = taskKey(t.id);
  const epic = t.epicId ? tasks.find((x) => x.id === t.epicId) : undefined;
  const component = t.componentId ? components.find((c) => c.id === t.componentId) : undefined;
  const version = t.fixVersionId ? versions.find((v) => v.id === t.fixVersionId) : undefined;
  const points = typeof t.storyPoints === 'number';

  return (
    <a
      href={href.tugas(t.id)}
      draggable={canDrag}
      onDragStart={(e) => { if (!canDrag) return; e.dataTransfer.setData('text/plain', t.id); onDragStart(t.id); }}
      className={`group flex flex-col gap-2.5 rounded-lg border border-line bg-white p-3 text-arang shadow-card transition-all duration-150 hover:border-line-strong hover:shadow-lift ${canDrag ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'}`}
      style={{ color: '#1F2933' }}
    >
      <span className="line-clamp-3 text-[13.5px] font-medium leading-snug">{t.title}</span>

      {(t.isMilestone || t.type !== 'task' || epic || component || version || points) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {t.isMilestone && <span className="rounded-md bg-kunyit-soft px-1.5 py-[2px] text-[11px] font-bold" style={{ color: '#6B4A00' }}>Milestone</span>}
          {t.type !== 'task' && <span className="rounded-md px-1.5 py-[2px] text-[11px] font-bold" style={{ background: ISSUE_TYPE[t.type].bg, color: ISSUE_TYPE[t.type].fg }}>{ISSUE_TYPE[t.type].label}</span>}
          {epic && <span className="max-w-full truncate rounded-md bg-[#F0EBFB] px-1.5 py-[2px] text-[11px] font-bold" style={{ color: '#5B3AA8' }} title={`Epic: ${epicPathOf(tasks, epic.id)}`}>{epic.title}</span>}
          {component && <span className="max-w-full truncate rounded-md bg-canvas px-1.5 py-[2px] text-[11px] font-semibold text-arang-body" title={`Komponen: ${component.name}`}>{component.name}</span>}
          {version && <span className="max-w-full truncate rounded-md bg-[#E6EFFA] px-1.5 py-[2px] text-[11px] font-semibold" style={{ color: '#1D5FA8' }} title={`Versi rilis: ${version.name}`}>{version.name}</span>}
          {points && <span className="rounded-md bg-canvas px-1.5 py-[2px] text-[11px] font-bold text-arang-body" title="Story point">{t.storyPoints} SP</span>}
        </div>
      )}

      {t.subtasks.length > 0 && <Progress value={taskPct(t)} h={3} />}

      <div className="flex items-center justify-between gap-2 text-xs text-arang-muted">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className="inline-flex items-center gap-1.5"><IssueTypeIcon milestone={t.isMilestone} type={t.type} /><span className="text-[12px] font-semibold tracking-tight text-arang-muted group-hover:text-brand">{key}</span></span>
          <span className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${t.status === 'done' ? 'bg-brand-soft text-brand-ink' : late ? 'bg-danger-soft text-danger' : 'bg-canvas text-arang-muted'}`}>
            <CalendarIcon size={11} />{fmtDue(t.dueDate, t.status === 'done')}
          </span>
          {t.subtasks.length > 0 && <span className={`inline-flex items-center gap-1 text-[11px] ${subDone(t) === t.subtasks.length ? 'font-bold text-brand' : ''}`} title="Subtask selesai"><CheckSquare size={12} />{subDone(t)}/{t.subtasks.length}</span>}
          {t.attachments.length > 0 && <span className="inline-flex items-center gap-0.5 text-[11px]" title="Lampiran"><Paperclip size={12} />{t.attachments.length}</span>}
          {commentCount > 0 && <span className="inline-flex items-center gap-0.5 text-[11px]" title="Komentar"><MessageSquare size={12} />{commentCount}</span>}
        </div>
        <div className="flex shrink-0 items-center gap-2"><PriorityIcon priority={t.priority} /><Avatar userId={t.assigneeId} size={24} /></div>
      </div>
    </a>
  );
};

const InlineCreateCard: React.FC<{ projectId: string; status: TaskStatus; onDone: () => void; extra?: Partial<Task> }> = ({ projectId, status, onDone, extra }) => {
  const { createTask } = useApp();
  const [title, setTitle] = useState('');

  const submit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!title.trim()) return;
    createTask({ projectId, title: title.trim(), status, ...extra });
    setTitle('');
    onDone();
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-2 rounded-[10px] border border-brand bg-white p-2.5 shadow-sm">
      <textarea
        autoFocus
        placeholder="Ketik judul kartu / tugas baru..."
        className="input min-h-[60px] p-2 text-xs resize-none"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            submit();
          } else if (e.key === 'Escape') {
            onDone();
          }
        }}
      />
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <button type="submit" disabled={!title.trim()} className="btn btn-primary btn-sm py-1 px-3 text-xs">
            Tambah
          </button>
          <button type="button" onClick={onDone} className="btn btn-outline btn-sm py-1 px-2 text-xs">
            <X size={14} />
          </button>
        </div>
        <span className="text-[10px] text-arang-muted">Enter untuk simpan</span>
      </div>
    </form>
  );
};

const MobileBoard: React.FC<{ tasks: Task[]; projectId: string; canWork: boolean }> = ({ tasks, projectId, canWork }) => {
  const [col, setCol] = useState<TaskStatus>('in_progress');
  const [adding, setAdding] = useState(false);
  const list = tasks.filter((t) => t.status === col);
  return (
    <div className="flex flex-col gap-3 px-4 pb-6 pt-4">
      <div role="tablist" aria-label="Kolom board" className="-mx-4 flex gap-2 overflow-x-auto px-4">
        {STATUS_ORDER.map((s) => {
          const on = s === col;
          return (
            <button key={s} type="button" role="tab" aria-selected={on} onClick={() => { setCol(s); setAdding(false); }} className="h-10 shrink-0 cursor-pointer rounded-full px-3.5 text-sm font-semibold" style={{ border: `1px solid ${on ? '#1F2933' : '#E2E5E1'}`, background: on ? '#1F2933' : '#fff', color: on ? '#fff' : '#1F2933' }}>
              {STATUS[s].label} · {tasks.filter((t) => t.status === s).length}
            </button>
          );
        })}
      </div>
      {list.map((t) => (
        <Card key={t.id} t={t} onDragStart={() => undefined} canDrag={false} />
      ))}
      {!list.length && <Empty title="Kolom kosong" text="Belum ada tugas di kolom ini." />}
      {canWork && (adding ? (
        <InlineCreateCard projectId={projectId} status={col} onDone={() => setAdding(false)} />
      ) : (
        <button type="button" onClick={() => setAdding(true)} className="h-12 cursor-pointer rounded-card border border-dashed border-line-strong bg-transparent text-sm text-arang-muted">+ Tambah kartu ke kolom ini</button>
      ))}
    </div>
  );
};

type KanbanLane = { key: string; label: string; tasks: Task[]; extra: Partial<Task> };

const Kanban: React.FC<{ tasks: Task[]; allTasks: Task[]; project: Project; canWork: boolean; swimlane?: Swimlane | null }> = ({ tasks, allTasks, project, canWork, swimlane: swimlaneOverride }) => {
  const { moveTask, notify, user, me, tasks: workspaceTasks } = useApp();
  const mobile = useIsMobile();
  const [over, setOver] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const swimlane: Swimlane = swimlaneOverride ?? project.boardSwimlane ?? 'none';

  const lanes = useMemo<KanbanLane[]>(() => {
    if (swimlane === 'none') return [{ key: 'all', label: '', tasks, extra: {} }];
    if (swimlane === 'assignee') {
      const ids = Array.from(new Set(tasks.map((t) => t.assigneeId).filter(Boolean)));
      const out: KanbanLane[] = ids.map((id) => ({
        key: id, label: user(id).name, tasks: tasks.filter((t) => t.assigneeId === id), extra: { assigneeId: id },
      }));
      const none = tasks.filter((t) => !t.assigneeId);
      if (none.length) out.push({ key: '__none', label: 'Tanpa penanggung jawab', tasks: none, extra: { assigneeId: me.id } });
      if (!out.length) out.push({ key: 'all', label: 'Belum ada tugas', tasks, extra: {} });
      return out;
    }
    if (swimlane === 'priority') {
      return (['high', 'medium', 'low'] as const).map((pr) => ({
        key: pr, label: PRIORITY[pr].label, tasks: tasks.filter((t) => t.priority === pr), extra: { priority: pr },
      }));
    }
    if (swimlane === 'epic') {
      const epics = workspaceTasks.filter((t) => t.projectId === project.id && t.type === 'epic');
      const out: KanbanLane[] = epics.map((e) => ({
        key: e.id, label: epicPathOf(workspaceTasks, e.id), tasks: tasks.filter((t) => t.epicId === e.id), extra: { epicId: e.id },
      }));
      const none = tasks.filter((t) => !t.epicId || !epics.some((e) => e.id === t.epicId));
      if (none.length || !out.length) out.push({ key: '__none', label: 'Tanpa Epic', tasks: none, extra: { epicId: '' } });
      return out;
    }
    const labels = Array.from(new Set(tasks.map((t) => t.label).filter(Boolean)));
    const out: KanbanLane[] = labels.map((l) => ({
      key: l, label: l, tasks: tasks.filter((t) => t.label === l), extra: { label: l },
    }));
    const none = tasks.filter((t) => !t.label);
    if (none.length || !out.length) out.push({ key: '__none', label: 'Tanpa label', tasks: none, extra: { label: '' } });
    return out;
  }, [swimlane, tasks, project.id, workspaceTasks, user, me.id]);

  const wipCount = (st: TaskStatus) => allTasks.filter((t) => t.status === st).length;
  const limitOf = (st: TaskStatus) => {
    const n = project.wipLimits?.[st];
    return typeof n === 'number' && n > 0 ? n : undefined;
  };

  const dropOn = (e: React.DragEvent, st: TaskStatus) => {
    e.preventDefault();
    if (!canWork) return;
    const id = e.dataTransfer.getData('text/plain') || dragId;
    setOver(null);
    setDragId(null);
    if (!id) return;
    const cur = allTasks.find((t) => t.id === id) ?? tasks.find((t) => t.id === id);
    const limit = limitOf(st);
    if (cur && cur.status !== st && limit && wipCount(st) >= limit) {
      notify('Batas WIP tercapai', `Status ${STATUS[st].label} dibatasi ${limit} tugas.`);
      return;
    }
    moveTask(id, st);
  };

  if (mobile) return <MobileBoard tasks={tasks} projectId={project.id} canWork={canWork} />;

  return (
    <div className="flex flex-col gap-5 overflow-x-auto px-4 pb-8 pt-4 sm:px-8">
      {lanes.map((lane) => (
        <div key={lane.key} className="flex flex-col gap-2">
          {lane.label && (
            <div className="flex items-center gap-2">
              <h3 className="m-0 text-[12.5px] font-bold text-arang">{lane.label}</h3>
              <span className="text-[11.5px] text-arang-muted">{lane.tasks.length} tugas</span>
            </div>
          )}
          <div className="flex items-start gap-3">
            {STATUS_ORDER.map((st) => {
              const list = lane.tasks.filter((t) => t.status === st);
              const overKey = `${lane.key}::${st}`;
              const limit = limitOf(st);
              const count = wipCount(st);
              const full = !!limit && count >= limit;
              const addKey = `${lane.key}::${st}`;
              return (
                <section
                  key={st}
                  aria-label={`${lane.label ? `${lane.label} · ` : ''}${STATUS[st].label}`}
                  onDragOver={(e) => { if (!canWork) return; e.preventDefault(); setOver(overKey); }}
                  onDragLeave={() => setOver((cur) => (cur === overKey ? null : cur))}
                  onDrop={(e) => dropOn(e, st)}
                  className="flex w-[266px] shrink-0 flex-col gap-2 rounded-xl bg-[#F0F2EE] p-2 transition-shadow"
                  style={over === overKey ? { boxShadow: 'inset 0 0 0 2px #0F9D8A', background: '#E6F4F1' } : undefined}
                >
                  <div className="flex items-center justify-between px-2 pb-1 pt-1.5">
                    <div className="flex items-center gap-2">
                      <h2 className="m-0 text-[11.5px] font-bold uppercase tracking-[0.07em] text-arang-muted">{STATUS[st].label}</h2>
                      <span
                        className={`rounded-full px-1.5 text-[11px] font-bold ${full ? 'bg-danger-soft text-danger' : 'bg-white/80 text-arang-muted'}`}
                        title={limit ? `Batas WIP ${limit}` : 'Jumlah tugas di status ini'}
                      >
                        {limit ? `${count}/${limit}` : count}
                      </span>
                    </div>
                    {canWork && !full && <button type="button" aria-label={`Tambah tugas di ${STATUS[st].label}`} onClick={() => setAdding(addKey)} className="btn-icon h-7 w-7 border-0 bg-transparent hover:bg-white"><Plus size={15} /></button>}
                  </div>
                  {list.map((t) => <Card key={t.id} t={t} onDragStart={setDragId} canDrag={canWork} />)}
                  {canWork && (adding === addKey ? (
                    <InlineCreateCard projectId={project.id} status={st} extra={lane.extra} onDone={() => setAdding(null)} />
                  ) : (
                    <button type="button" disabled={full} onClick={() => setAdding(addKey)} title={full ? 'Batas WIP tercapai' : undefined} className="flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border-0 bg-transparent px-2 text-[13px] text-arang-muted hover:bg-white hover:text-arang disabled:cursor-not-allowed disabled:opacity-50"><Plus size={14} />Tambah tugas</button>
                  ))}
                </section>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
};

/* ---------------- List (gaya daftar Jira) ---------------- */
type SortKey = 'key' | 'title' | 'status' | 'assignee' | 'priority' | 'due' | 'created';
const PRIO_RANK: Record<Task['priority'], number> = { high: 0, medium: 1, low: 2 };
/** Kontrol pilih yang tampil seperti teks sampai disorot (gaya sunting di tempat Jira). */
const ghostSel = 'h-8 max-w-full cursor-pointer rounded-md border border-transparent bg-transparent px-1.5 text-[13px] text-arang outline-none hover:border-line hover:bg-white focus:border-brand-bright focus:bg-white';

/** Pilihan baris pada tabel/daftar; id yang tidak lagi tampil otomatis dibuang. */
function useSelection(tasks: Task[]) {
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    setSelected((prev) => {
      if (!prev.size) return prev;
      const visible = new Set(tasks.map((t) => t.id));
      const next = new Set<string>();
      let changed = false;
      prev.forEach((id) => { if (visible.has(id)) next.add(id); else changed = true; });
      return changed ? next : prev;
    });
  }, [tasks]);
  const toggle = (id: string) => setSelected((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const toggleAll = () => setSelected((prev) => (tasks.length > 0 && tasks.every((t) => prev.has(t.id)) ? new Set() : new Set(tasks.map((t) => t.id))));
  const clear = () => setSelected(new Set());
  return { selected, toggle, toggleAll, clear };
}

const SELECT_PICK = '__pick__';

/** Bilah aksi massal untuk tugas terpilih (Daftar & Tabel); menghormati peran proyek & WIP. */
const BulkToolbar: React.FC<{ project: Project; selectedIds: string[]; canWork: boolean; onClear: () => void }> = ({ project, selectedIds, canWork, onClear }) => {
  const { users, tasks, sprints, bulkUpdateTasks, bulkDeleteTasks, canDeleteTask, canWorkProject } = useApp();
  const [status, setStatus] = useState(SELECT_PICK);
  const [priority, setPriority] = useState(SELECT_PICK);
  const [assignee, setAssignee] = useState(SELECT_PICK);
  const [sprint, setSprint] = useState(SELECT_PICK);
  const [epic, setEpic] = useState(SELECT_PICK);
  if (!canWork || selectedIds.length === 0) return null;
  const selectedSet = new Set(selectedIds);
  const deletable = tasks.filter((t) => selectedSet.has(t.id) && canWorkProject(t.projectId) && canDeleteTask(t));
  const epicChoices = epicOptions(tasks, project.id);
  const sprintOptions = sprints.filter((s) => s.projectId === project.id && s.status !== 'completed');
  const apply = (patch: Partial<Task>) => { if (selectedIds.length) bulkUpdateTasks(selectedIds, patch); };

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-white px-3 py-2 shadow-sm" role="region" aria-label="Aksi massal tugas terpilih">
      <span className="text-[13px] font-semibold text-arang">{selectedIds.length} dipilih</span>
      <Select aria-label="Ubah status massal" className="input input-sm w-[142px]" value={status} onChange={(e) => {
        const v = e.target.value; setStatus(SELECT_PICK);
        if (v !== SELECT_PICK) apply({ status: v as TaskStatus });
      }}>
        <option value={SELECT_PICK}>Ubah status…</option>
        {STATUS_ORDER.map((s) => <option key={s} value={s}>{STATUS[s].label}</option>)}
      </Select>
      <Select aria-label="Ubah prioritas massal" className="input input-sm w-[142px]" value={priority} onChange={(e) => {
        const v = e.target.value; setPriority(SELECT_PICK);
        if (v !== SELECT_PICK) apply({ priority: v as Task['priority'] });
      }}>
        <option value={SELECT_PICK}>Ubah prioritas…</option>
        {(Object.keys(PRIORITY) as Task['priority'][]).map((p) => <option key={p} value={p}>{PRIORITY[p].label}</option>)}
      </Select>
      <Select aria-label="Ubah penanggung jawab massal" className="input input-sm w-[164px]" value={assignee} onChange={(e) => {
        const v = e.target.value; setAssignee(SELECT_PICK);
        if (v !== SELECT_PICK) apply({ assigneeId: v });
      }}>
        <option value={SELECT_PICK}>Ubah penanggung jawab…</option>
        {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
      </Select>
      {project.enableSprints && (
        <Select aria-label="Ubah sprint massal" className="input input-sm w-[150px]" value={sprint} onChange={(e) => {
          const v = e.target.value; setSprint(SELECT_PICK);
          if (v === SELECT_PICK) return;
          apply({ sprintId: v === '__none__' ? '' : v });
        }}>
          <option value={SELECT_PICK}>Pindah sprint…</option>
          <option value="__none__">Backlog (tanpa sprint)</option>
          {sprintOptions.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </Select>
      )}
      {project.enableEpics && (
        <Select aria-label="Ubah epic massal" className="input input-sm w-[150px]" value={epic} onChange={(e) => {
          const v = e.target.value; setEpic(SELECT_PICK);
          if (v === SELECT_PICK) return;
          apply({ epicId: v === '__none__' ? '' : v });
        }}>
          <option value={SELECT_PICK}>Tautkan Epic…</option>
          <option value="__none__">Tanpa Epic</option>
          {epicChoices.map((e) => <option key={e.task.id} value={e.task.id}>{e.label}</option>)}
        </Select>
      )}
      <button
        type="button"
        disabled={!deletable.length}
        onClick={async () => {
          const ok = await confirmDialog(`Hapus ${deletable.length} tugas terpilih? Tugas yang boleh Anda hapus akan dihapus permanen.`);
          if (!ok) return;
          const n = bulkDeleteTasks(selectedIds);
          if (n > 0) onClear();
        }}
        className="btn btn-outline btn-sm text-danger disabled:cursor-not-allowed disabled:opacity-50"
        title={deletable.length ? 'Hapus tugas terpilih' : 'Tidak ada tugas terpilih yang boleh Anda hapus'}
      >
        <Trash2 size={14} />Hapus
      </button>
      <button type="button" onClick={onClear} className="ml-auto inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent px-1.5 text-[13px] font-semibold text-arang-muted hover:text-arang">
        <X size={14} />Batal pilih
      </button>
    </div>
  );
};

const ListView: React.FC<{ tasks: Task[]; project: Project; canWork: boolean }> = ({ tasks, project, canWork }) => {
  const projectId = project.id;
  const selection = useSelection(tasks);
  const { users, user, taskKey, moveTask, updateTask, createTask, components, versions } = useApp();
  const projectComponents = components.filter((c) => c.projectId === projectId);
  const projectVersions = versions.filter((v) => v.projectId === projectId);
  const [group, setGroup] = useState<'none' | 'status' | 'orang'>('none');
  const [sort, setSort] = useState<{ k: SortKey; dir: 1 | -1 }>({ k: 'key', dir: -1 });
  const [title, setTitle] = useState('');
  const num = (t: Task) => Number(taskKey(t.id).split('-').pop()) || 0;
  const cmp = (x: Task, y: Task) => {
    const v = (() => {
      switch (sort.k) {
        case 'title': return x.title.localeCompare(y.title);
        case 'status': return STATUS_ORDER.indexOf(x.status) - STATUS_ORDER.indexOf(y.status);
        case 'assignee': return user(x.assigneeId).name.localeCompare(user(y.assigneeId).name);
        case 'priority': return PRIO_RANK[x.priority] - PRIO_RANK[y.priority];
        case 'due': return x.dueDate.localeCompare(y.dueDate);
        case 'created': return x.createdAt.localeCompare(y.createdAt);
        default: return num(x) - num(y);
      }
    })();
    return v * sort.dir;
  };
  const sorted = [...tasks].sort(cmp);
  const groups = group === 'none'
    ? [{ key: 'all', name: '', rows: sorted }]
    : group === 'status'
      ? STATUS_ORDER.map((s) => ({ key: s, name: STATUS[s].label, rows: sorted.filter((t) => t.status === s) }))
      : users.map((u) => ({ key: u.id, name: u.name, rows: sorted.filter((t) => t.assigneeId === u.id) }));

  const Th: React.FC<{ k?: SortKey; children: React.ReactNode; className?: string }> = ({ k, children, className = '' }) => (
    <th scope="col" aria-sort={k && sort.k === k ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined} className={`whitespace-nowrap px-3 py-2.5 text-left text-[12px] font-semibold text-arang-muted ${className}`}>
      {k ? (
        <button type="button" onClick={() => setSort((cur) => ({ k, dir: cur.k === k ? (cur.dir === 1 ? -1 : 1) : 1 }))} className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 font-semibold text-arang-muted hover:text-arang">
          {children}<span aria-hidden="true" className="text-[10px]">{sort.k === k ? (sort.dir === 1 ? '▲' : '▼') : ''}</span>
        </button>
      ) : children}
    </th>
  );

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    createTask({ projectId, title: title.trim() });
    setTitle('');
  };

  return (
    <div className="flex flex-col gap-3 px-4 pb-8 pt-4 sm:px-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[13px] text-arang-muted">{tasks.length} tugas</span>
        <label className="flex items-center gap-2 text-[13px] text-arang-body">Kelompokkan
          <Select className="input input-sm w-auto" value={group} onChange={(e) => setGroup(e.target.value as typeof group)}>
            <option value="none">Tidak ada</option><option value="status">Status</option><option value="orang">Penanggung jawab</option>
          </Select>
        </label>
      </div>
      <BulkToolbar project={project} selectedIds={[...selection.selected]} canWork={canWork} onClear={selection.clear} />
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[1340px] border-collapse text-[13.5px]">
          <thead className="sticky top-0 z-[1] border-b border-line bg-canvas-subtle">
            <tr>
              <th scope="col" className="w-[38px] pl-4">
                {canWork ? <input type="checkbox" aria-label="Pilih semua tugas" checked={tasks.length > 0 && tasks.every((t) => selection.selected.has(t.id))} onChange={selection.toggleAll} className="h-4 w-4 cursor-pointer" style={{ accentColor: '#0B7A6B' }} /> : null}
              </th>
              <Th className="w-[56px]">Jenis</Th>
              <Th k="key" className="w-[90px]">Kunci</Th>
              <Th k="title">Ringkasan</Th>
              <Th k="status" className="w-[130px]">Status</Th>
              <Th k="assignee" className="w-[170px]">Penanggung jawab</Th>
              <Th k="priority" className="w-[104px]">Prioritas</Th>
              <Th className="w-[86px]">SP</Th>
              <Th className="w-[150px]">Komponen</Th>
              <Th className="w-[140px]">Versi</Th>
              <Th k="due" className="w-[92px]">Tenggat</Th>
              <Th k="created" className="w-[96px] pr-4">Dibuat</Th>
            </tr>
          </thead>
          {groups.filter((g) => group === 'none' || g.rows.length).map((g) => (
            <tbody key={g.key}>
              {g.name && (
                <tr className="border-t border-line bg-white"><td colSpan={12} className="px-4 py-2 text-[12.5px] font-bold">{g.name} <span className="font-normal text-arang-muted">· {g.rows.length} tugas</span></td></tr>
              )}
              {g.rows.map((t) => {
                const late = isOverdue(t.dueDate, t.status === 'done');
                return (
                  <tr key={t.id} className={`border-t border-line-soft hover:bg-canvas-subtle ${selection.selected.has(t.id) ? 'bg-brand-soft/40' : ''}`}>
                    <td className="py-1.5 pl-4 pr-1">
                      {canWork && <input type="checkbox" aria-label={`Pilih ${t.title}`} checked={selection.selected.has(t.id)} onChange={() => selection.toggle(t.id)} className="h-4 w-4 cursor-pointer" style={{ accentColor: '#0B7A6B' }} />}
                    </td>
                    <td className="py-1.5 pr-3"><IssueTypeIcon milestone={t.isMilestone} type={t.type} /></td>
                    <td className="px-3 py-1.5"><a href={href.tugas(t.id)} className="whitespace-nowrap text-[12.5px] font-semibold">{taskKey(t.id)}</a></td>
                    <td className="px-3 py-1.5"><a href={href.tugas(t.id)} className="block truncate font-medium" style={{ color: '#1F2933' }} title={t.title}>{t.title}</a></td>
                    <td className="px-3 py-1.5">
                      <label className="sr-only" htmlFor={`ls-${t.id}`}>Status {t.title}</label>
                      <Select id={`ls-${t.id}`} value={t.status} disabled={!canWork} onChange={(e) => moveTask(t.id, e.target.value as TaskStatus)} className="h-7 cursor-pointer rounded-[4px] border-0 px-1.5 text-[11px] font-bold uppercase tracking-[0.04em] outline-none disabled:cursor-default" style={{ background: STATUS[t.status].bg, color: STATUS[t.status].fg }}>
                        {STATUS_ORDER.map((s) => <option key={s} value={s}>{STATUS[s].label}</option>)}
                      </Select>
                    </td>
                    <td className="px-3 py-1.5">
                      <span className="flex items-center gap-1.5"><Avatar userId={t.assigneeId} size={22} />
                        <label className="sr-only" htmlFor={`la-${t.id}`}>Penanggung jawab {t.title}</label>
                        <Select id={`la-${t.id}`} className={ghostSel} disabled={!canWork} value={t.assigneeId} onChange={(e) => updateTask(t.id, { assigneeId: e.target.value })}>{users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select>
                      </span>
                    </td>
                    <td className="px-3 py-1.5"><span className="flex items-center gap-1.5"><PriorityIcon priority={t.priority} /><PriorityText priority={t.priority} /></span></td>
                    <td className="px-3 py-1.5">
                      <label className="sr-only" htmlFor={`lsp-${t.id}`}>Story point {t.title}</label>
                      <input
                        id={`lsp-${t.id}`} type="number" min={0} max={9999.99} step={0.25} placeholder="–"
                        className={`${ghostSel} w-16 tabular`} disabled={!canWork} value={t.storyPoints ?? ''}
                        onChange={(e) => {
                          const raw = e.target.value;
                          if (raw === '') { updateTask(t.id, { storyPoints: null }); return; }
                          const n = Number(raw);
                          if (Number.isFinite(n)) updateTask(t.id, { storyPoints: n });
                        }}
                      />
                    </td>
                    <td className="px-3 py-1.5">
                      <label className="sr-only" htmlFor={`lc-${t.id}`}>Komponen {t.title}</label>
                      <Select id={`lc-${t.id}`} className={`${ghostSel} w-full`} disabled={!canWork} value={t.componentId || ''} onChange={(e) => updateTask(t.id, { componentId: e.target.value })}>
                        <option value="">–</option>
                        {projectComponents.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                      </Select>
                    </td>
                    <td className="px-3 py-1.5">
                      <label className="sr-only" htmlFor={`lv-${t.id}`}>Versi rilis {t.title}</label>
                      <Select id={`lv-${t.id}`} className={`${ghostSel} w-full`} disabled={!canWork} value={t.fixVersionId || ''} onChange={(e) => updateTask(t.id, { fixVersionId: e.target.value })}>
                        <option value="">–</option>
                        {projectVersions.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                      </Select>
                    </td>
                    <td className="whitespace-nowrap px-3 py-1.5 text-[13px] font-medium" style={{ color: late ? '#B42318' : '#3D4750' }}>{fmtDate(t.dueDate)}</td>
                    <td className="whitespace-nowrap py-1.5 pl-3 pr-4 text-[13px] text-arang-muted">{fmtDate(t.createdAt.slice(0, 10))}</td>
                  </tr>
                );
              })}
            </tbody>
          ))}
          {canWork && (
            <tbody>
              <tr className="border-t border-line">
                <td colSpan={12} className="px-3 py-1.5">
                  <form onSubmit={add} className="flex items-center gap-2">
                    <Plus size={15} className="ml-1 text-arang-muted" />
                    <label htmlFor="list-new" className="sr-only">Buat tugas baru</label>
                    <input id="list-new" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Buat tugas — ketik ringkasan lalu Enter" className="h-8 flex-1 rounded-md border border-transparent bg-transparent px-2 text-[13.5px] outline-none hover:border-line focus:border-brand-bright focus:bg-white" />
                    {title.trim() && <button type="submit" className="btn btn-primary btn-sm">Buat</button>}
                  </form>
                </td>
              </tr>
            </tbody>
          )}
        </table>
        {!tasks.length && <Empty title="Belum ada tugas" text={canWork ? 'Ketik ringkasan di baris paling bawah untuk membuat tugas pertama.' : 'Belum ada tugas di proyek ini.'} />}
      </div>
    </div>
  );
};

/* ---------------- Kalender ---------------- */
const Calendar: React.FC<{ tasks: Task[] }> = ({ tasks }) => {
  const [cursor, setCursor] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const first = new Date(cursor);
  const startOffset = (first.getDay() + 6) % 7; // Senin pertama
  const start = new Date(first.getFullYear(), first.getMonth(), 1 - startOffset);
  const cells = Array.from({ length: 42 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
  const today = todayISO();
  const evStyle = (t: Task) => (t.isMilestone ? ['#1F2933', '#FFFFFF'] : isOverdue(t.dueDate, t.status === 'done') ? ['#FDECEA', '#B42318'] : t.status === 'done' ? ['#E3F3F0', '#0B5F54'] : t.status === 'review' ? ['#FDF3DC', '#6B4A00'] : t.status === 'in_progress' ? ['#E6EFFA', '#1D5FA8'] : ['#ECEEEA', '#3D4750']);
  return (
    <div className="flex flex-col gap-4 px-4 pb-8 pt-6 sm:px-8">
      <div className="flex items-center gap-2">
        <button type="button" aria-label="Bulan sebelumnya" className="btn-icon" onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))}><ChevronLeft size={18} /></button>
        <span className="min-w-[150px] text-center text-base font-bold">{BULAN_PANJANG[cursor.getMonth()]} {cursor.getFullYear()}</span>
        <button type="button" aria-label="Bulan berikutnya" className="btn-icon" onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))}><ChevronRight size={18} /></button>
        <button type="button" className="btn btn-outline btn-sm" onClick={() => { const d = new Date(); setCursor(new Date(d.getFullYear(), d.getMonth(), 1)); }}>Hari ini</button>
      </div>
      <div className="card overflow-x-auto">
        <div className="grid min-w-[840px] grid-cols-7">
          {['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].map((w) => <div key={w} className="border-b border-line px-3 py-2.5 text-xs font-bold text-arang-muted">{w}</div>)}
          {cells.map((d) => {
            const iso = toISODate(d);
            const inMonth = d.getMonth() === cursor.getMonth();
            const ev = tasks.filter((t) => t.dueDate === iso);
            return (
              <div key={iso} className="flex min-h-[112px] flex-col gap-1 border-b border-r border-line-soft p-2" style={{ background: inMonth ? '#fff' : '#F7F8F6' }}>
                <span className="inline-flex h-[26px] min-w-[26px] items-center justify-center self-start rounded-full px-1.5 text-[13px]" style={{ fontWeight: iso === today ? 700 : 500, color: iso === today ? '#fff' : inMonth ? '#1F2933' : '#8A949B', background: iso === today ? '#0B7A6B' : 'transparent' }}>{d.getDate()}</span>
                {ev.map((t) => { const [bg, fg] = evStyle(t); return <a key={t.id} href={href.tugas(t.id)} className="truncate rounded-md px-1.5 py-1 text-xs font-semibold leading-tight" style={{ background: bg, color: fg }} title={t.title}>{t.title}</a>; })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

/* ---------------- Timeline ---------------- */
const Timeline: React.FC<{ tasks: Task[] }> = ({ tasks }) => {
  const rows = [...tasks].sort((a, b) => a.startDate.localeCompare(b.startDate));
  const today = todayISO();
  const min = rows.length ? rows.map((t) => t.startDate).reduce((a, b) => (a < b ? a : b)) : today;
  const max = rows.length ? rows.map((t) => t.dueDate).reduce((a, b) => (a > b ? a : b)) : addDays(today, 30);
  const from = addDays(min < today ? min : today, -2);
  const days = Math.max(14, diffDays(from, max) + 3);
  const px = 34;
  const pos = (iso: string) => diffDays(from, iso) * px;
  const color = (t: Task) => (isOverdue(t.dueDate, t.status === 'done') ? '#B42318' : STATUS[t.status].bar);
  const legend: [string, string][] = [['#0F9D8A', 'Rampung'], ['#F2B33D', 'Review'], ['#1D5FA8', 'Dikerjakan'], ['#9AA39C', 'Belum mulai'], ['#B42318', 'Terlambat']];
  return (
    <div className="flex flex-col gap-4 px-4 pb-8 pt-6 sm:px-8">
      <div className="flex flex-wrap gap-4 text-[13px] text-arang-body">{legend.map(([c, l]) => <span key={l} className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-[3px]" style={{ background: c }} />{l}</span>)}</div>
      <div className="card overflow-x-auto">
        <div style={{ minWidth: 260 + days * px }}>
          <div className="flex border-b border-line">
            <div className="sticky left-0 z-10 w-[260px] shrink-0 bg-white px-[18px] py-3 text-xs font-bold text-arang-muted">TUGAS</div>
            <div className="flex">{Array.from({ length: days }, (_, i) => { const iso = addDays(from, i); const d = parseISODate(iso); const isT = iso === today; return <div key={iso} className="shrink-0 py-1.5 text-center text-[11px]" style={{ width: px, background: isT ? '#E3F3F0' : d.getDay() === 0 || d.getDay() === 6 ? '#F7F8F6' : 'transparent', color: isT ? '#0B5F54' : '#5B6670', fontWeight: isT ? 800 : 500 }}>{d.getDate() === 1 || i === 0 ? <div className="text-[10px] font-bold">{HARI[d.getDay()].slice(0, 1)}{' '}{fmtDate(iso).split(' ')[1]}</div> : <div className="text-[10px]">{HARI[d.getDay()].slice(0, 1)}</div>}{d.getDate()}</div>; })}</div>
          </div>
          {rows.map((t) => {
            const left = pos(t.startDate);
            const width = Math.max(px, (diffDays(t.startDate, t.dueDate) + 1) * px);
            return (
              <div key={t.id} className="flex border-b border-line-soft">
                <a href={href.tugas(t.id)} className="sticky left-0 z-10 flex h-11 w-[260px] shrink-0 items-center justify-between gap-2 bg-white px-[18px] text-[13px] font-semibold" style={{ color: '#1F2933' }}><span className="truncate">{t.title}</span><Avatar userId={t.assigneeId} size={22} /></a>
                <div className="relative h-11 shrink-0" style={{ width: days * px, background: `repeating-linear-gradient(90deg,transparent 0,transparent ${px - 1}px,#F1F2F0 ${px - 1}px,#F1F2F0 ${px}px)` }}>
                  <div className="absolute inset-y-0 w-0.5 bg-brand" style={{ left: pos(today) + px / 2 }} />
                  {t.isMilestone
                    ? <div className="absolute top-[13px] h-[18px] w-[18px] rotate-45 rounded-[3px] bg-arang" style={{ left: left + px / 2 - 9 }} title={t.title} />
                    : <div className="absolute top-3 h-5 overflow-hidden rounded-md" style={{ left, width, background: color(t) }} title={`${t.title} · ${fmtDate(t.startDate)} – ${fmtDate(t.dueDate)}`}><div className="h-full bg-white/25" style={{ width: `${100 - taskPct(t)}%`, marginLeft: `${taskPct(t)}%` }} /></div>}
                </div>
              </div>
            );
          })}
          <div className="flex justify-between px-[18px] py-3 text-xs text-arang-muted"><span>Garis hijau = hari ini</span><span>Belah ketupat = milestone</span></div>
        </div>
      </div>
    </div>
  );
};

/* ---------------- Tabel ---------------- */
const TableView: React.FC<{ tasks: Task[]; project: Project; canWork: boolean }> = ({ tasks, project, canWork }) => {
  const { updateTask, moveTask, users, taskKey, components, versions } = useApp();
  const selection = useSelection(tasks);
  const projectComponents = components.filter((c) => c.projectId === project.id);
  const projectVersions = versions.filter((v) => v.projectId === project.id);
  return (
    <div className="flex flex-col gap-3 px-4 pb-8 pt-4 sm:px-8">
      <BulkToolbar project={project} selectedIds={[...selection.selected]} canWork={canWork} onClear={selection.clear} />
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[1340px] border-collapse text-sm">
          <thead className="border-b border-line bg-canvas-subtle">
            <tr className="text-left text-[12px] text-arang-muted">
              <th scope="col" className="w-[38px] py-2.5 pl-5">
                {canWork ? <input type="checkbox" aria-label="Pilih semua tugas" checked={tasks.length > 0 && tasks.every((t) => selection.selected.has(t.id))} onChange={selection.toggleAll} className="h-4 w-4 cursor-pointer" style={{ accentColor: '#0B7A6B' }} /> : null}
              </th>
              {['Kode', 'Tugas', 'Status', 'Penanggung jawab', 'Prioritas', 'Story point', 'Komponen', 'Versi', 'Mulai', 'Tenggat', 'Estimasi'].map((h) => <th key={h} className="px-3 py-2.5 font-semibold">{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {tasks.map((t) => (
              <tr key={t.id} className={`border-t border-line-soft hover:bg-canvas-subtle ${selection.selected.has(t.id) ? 'bg-brand-soft/40' : ''}`}>
                <td className="py-1.5 pl-5 pr-1">
                  {canWork && <input type="checkbox" aria-label={`Pilih ${t.title}`} checked={selection.selected.has(t.id)} onChange={() => selection.toggle(t.id)} className="h-4 w-4 cursor-pointer" style={{ accentColor: '#0B7A6B' }} />}
                </td>
                <td className="whitespace-nowrap py-1.5 pr-3"><span className="inline-flex items-center gap-1.5"><IssueTypeIcon size={15} milestone={t.isMilestone} type={t.type} /><a href={href.tugas(t.id)} className="text-[12.5px] font-semibold">{taskKey(t.id)}</a></span></td>
                <td className="py-2 px-3 font-semibold"><a href={href.tugas(t.id)} style={{ color: '#1F2933' }}>{t.title}</a></td>
                <td className="px-3 py-2"><label className="sr-only" htmlFor={`s-${t.id}`}>Status</label><Select id={`s-${t.id}`} className={ghostSel} disabled={!canWork} value={t.status} onChange={(e) => moveTask(t.id, e.target.value as TaskStatus)}>{STATUS_ORDER.map((s) => <option key={s} value={s}>{STATUS[s].label}</option>)}</Select></td>
                <td className="px-3 py-2"><label className="sr-only" htmlFor={`a-${t.id}`}>Penanggung jawab</label><Select id={`a-${t.id}`} className={ghostSel} disabled={!canWork} value={t.assigneeId} onChange={(e) => updateTask(t.id, { assigneeId: e.target.value })}>{users.map((u) => <option key={u.id} value={u.id}>{u.shortName}</option>)}</Select></td>
                <td className="px-3 py-2"><label className="sr-only" htmlFor={`p-${t.id}`}>Prioritas</label><Select id={`p-${t.id}`} className={ghostSel} disabled={!canWork} value={t.priority} onChange={(e) => updateTask(t.id, { priority: e.target.value as Task['priority'] })}>{(Object.keys(PRIORITY) as Task['priority'][]).map((p) => <option key={p} value={p}>{PRIORITY[p].label}</option>)}</Select></td>
                <td className="px-3 py-2"><label className="sr-only" htmlFor={`tsp-${t.id}`}>Story point</label><input id={`tsp-${t.id}`} type="number" min={0} max={9999.99} step={0.25} placeholder="–" className={`${ghostSel} w-16 tabular`} disabled={!canWork} value={t.storyPoints ?? ''} onChange={(e) => { const raw = e.target.value; if (raw === '') { updateTask(t.id, { storyPoints: null }); return; } const n = Number(raw); if (Number.isFinite(n)) updateTask(t.id, { storyPoints: n }); }} /></td>
                <td className="px-3 py-2"><label className="sr-only" htmlFor={`tc-${t.id}`}>Komponen</label><Select id={`tc-${t.id}`} className={ghostSel} disabled={!canWork} value={t.componentId || ''} onChange={(e) => updateTask(t.id, { componentId: e.target.value })}><option value="">–</option>{projectComponents.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></td>
                <td className="px-3 py-2"><label className="sr-only" htmlFor={`tv-${t.id}`}>Versi rilis</label><Select id={`tv-${t.id}`} className={ghostSel} disabled={!canWork} value={t.fixVersionId || ''} onChange={(e) => updateTask(t.id, { fixVersionId: e.target.value })}><option value="">–</option>{projectVersions.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</Select></td>
                <td className="px-3 py-2"><label className="sr-only" htmlFor={`m-${t.id}`}>Mulai</label><input id={`m-${t.id}`} type="date" className={ghostSel} disabled={!canWork} value={t.startDate} onChange={(e) => e.target.value && updateTask(t.id, { startDate: e.target.value })} /></td>
                <td className="px-3 py-2"><label className="sr-only" htmlFor={`d-${t.id}`}>Tenggat</label><input id={`d-${t.id}`} type="date" className={ghostSel} disabled={!canWork} value={t.dueDate} onChange={(e) => e.target.value && updateTask(t.id, { dueDate: e.target.value })} /></td>
                <td className="px-3 py-2 text-arang-muted">{t.estimatedHours ? `${t.estimatedHours} j` : '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

/* ---------------- Docs ---------------- */
const Docs: React.FC<{ projectId: string; canEdit: boolean }> = ({ projectId, canEdit }) => {
  const { projects, updateProject, notify } = useApp();
  const p = projects.find((x) => x.id === projectId)!;
  const [text, setText] = useState(p.docsContent);
  const [edit, setEdit] = useState(false);
  const render = (src: string) => src.split('\n').map((l, i) => {
    if (l.startsWith('# ')) return <h2 key={i} className="mb-2 mt-0 text-2xl font-extrabold">{l.slice(2)}</h2>;
    if (l.startsWith('## ')) return <h3 key={i} className="mb-1 mt-5 text-base font-bold">{l.slice(3)}</h3>;
    if (l.startsWith('- ')) return <li key={i} className="ml-5 list-disc leading-relaxed text-arang-body">{l.slice(2)}</li>;
    if (!l.trim()) return <div key={i} className="h-2" />;
    return <p key={i} className="m-0 leading-relaxed text-arang-body">{l}</p>;
  });
  return (
    <div className="px-4 pb-8 pt-6 sm:px-8">
      <div className="card flex flex-col gap-4 p-6">
        <div className="flex items-center justify-between"><h2 className="card-title">Docs proyek</h2>
          {canEdit && (edit ? <div className="flex gap-2"><button type="button" className="btn btn-outline btn-sm" onClick={() => { setText(p.docsContent); setEdit(false); }}>Batal</button><button type="button" className="btn btn-primary btn-sm" onClick={() => { updateProject(p.id, { docsContent: text }); setEdit(false); notify('Docs disimpan', undefined, 'success'); }}>Simpan</button></div>
            : <button type="button" className="btn btn-outline btn-sm" onClick={() => setEdit(true)}>Ubah</button>)}
        </div>
        {canEdit && edit ? <><label htmlFor="docs" className="sr-only">Isi docs</label><textarea id="docs" className="input min-h-[320px] font-mono text-sm" value={text} onChange={(e) => setText(e.target.value)} /><span className="text-xs text-arang-muted">Gunakan # judul, ## subjudul, dan - untuk poin.</span></> : <div className="text-[15px]">{render(p.docsContent)}</div>}
      </div>
    </div>
  );
};

/* ---------------- Hapus proyek ---------------- */
const DeleteProjectDialog: React.FC<{ projectId: string; onClose: () => void }> = ({ projectId, onClose }) => {
  const { projects, tasks, comments, deleteProject } = useApp();
  const [text, setText] = useState('');
  const p = projects.find((x) => x.id === projectId);
  if (!p) return null;
  const own = tasks.filter((t) => t.projectId === projectId);
  const ids = new Set(own.map((t) => t.id));
  const losses: [number, string][] = [
    [own.length, 'tugas'],
    [comments.filter((c) => ids.has(c.taskId)).length, 'komentar'],
    [own.reduce((n, t) => n + t.attachments.length, 0), 'lampiran'],
  ];
  const match = text.trim() === p.name.trim();
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (match && deleteProject(p.id)) go(href.beranda);
  };
  return (
    <Modal open onClose={onClose} title="Hapus proyek" footer={<><button type="button" className="btn btn-outline" onClick={onClose}>Batal</button><button type="submit" form="hapus-proyek" disabled={!match} className="btn btn-danger">Hapus permanen</button></>}>
      <form id="hapus-proyek" onSubmit={submit} className="flex flex-col gap-4 text-sm">
        <p className="m-0 leading-relaxed text-arang-body">Proyek <strong className="text-arang">{p.name}</strong> akan dihapus untuk seluruh tim dan <strong className="text-arang">tidak bisa dikembalikan</strong>.</p>
        <div className="grid grid-cols-3 gap-2">
          {losses.map(([n, label]) => <div key={label} className="flex flex-col rounded-lg bg-danger-soft px-3 py-2.5"><span className="tabular text-lg font-bold text-danger">{n}</span><span className="text-xs text-arang-body">{label} dihapus</span></div>)}
        </div>
        <p className="m-0 text-[13px] leading-relaxed text-arang-muted">Dokumen proyek dan tautan portal kliennya ikut hilang. Catatan jam kerja, pengeluaran, dan invoice tetap tersimpan sebagai riwayat.</p>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="nama-hapus" className="text-[13px] font-semibold">Ketik <span className="select-all rounded bg-line-soft px-1.5 py-0.5">{p.name}</span> untuk melanjutkan</label>
          <input id="nama-hapus" className="input" autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} />
        </div>
      </form>
    </Modal>
  );
};

/* ---------------- Sprint & Backlog ---------------- */
const SprintDialog: React.FC<{ projectId: string; sprint?: Sprint; onClose: () => void }> = ({ projectId, sprint, onClose }) => {
  const { createSprint, updateSprint } = useApp();
  const [name, setName] = useState(sprint?.name ?? '');
  const [goal, setGoal] = useState(sprint?.goal ?? '');
  const [startDate, setStartDate] = useState(sprint?.startDate ?? '');
  const [endDate, setEndDate] = useState(sprint?.endDate ?? '');
  const [tried, setTried] = useState(false);
  const trimmed = name.trim();
  const problem = !trimmed
    ? 'Nama sprint wajib diisi.'
    : startDate && endDate && endDate < startDate
      ? 'Tanggal selesai tidak boleh sebelum tanggal mulai.'
      : '';
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (problem) return;
    if (sprint) {
      updateSprint(sprint.id, { name: trimmed, goal: goal.trim(), startDate, endDate });
      onClose();
    } else {
      const created = createSprint({ projectId, name: trimmed, goal: goal.trim(), startDate, endDate });
      if (created) onClose();
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={sprint ? `Ubah sprint: ${sprint.name}` : 'Sprint baru'}
      footer={<><button type="button" className="btn btn-outline" onClick={onClose}>Batal</button><button type="submit" form="sprint-form" className="btn btn-primary">{sprint ? 'Simpan perubahan' : 'Buat sprint'}</button></>}
    >
      <form id="sprint-form" onSubmit={submit} className="flex flex-col gap-3.5">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="sp-name" className="text-[13px] font-semibold">Nama sprint</label>
          <input id="sp-name" className="input" autoFocus maxLength={120} value={name} onChange={(e) => setName(e.target.value)} placeholder="mis. Sprint 1" />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="sp-goal" className="text-[13px] font-semibold">Tujuan sprint <span className="font-normal text-arang-muted">(opsional)</span></label>
          <textarea id="sp-goal" className="input min-h-[72px]" value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="Hasil yang ingin dicapai pada sprint ini" />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="sp-start" className="text-[13px] font-semibold">Tanggal mulai</label>
            <input id="sp-start" type="date" className="input" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="sp-end" className="text-[13px] font-semibold">Tanggal selesai</label>
            <input id="sp-end" type="date" className="input" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </div>
        </div>
        {tried && problem && <p className="m-0 text-[13px] font-semibold text-danger" role="alert">{problem}</p>}
        {!sprint && <p className="m-0 text-xs leading-relaxed text-arang-muted">Sprint baru dibuat berstatus Direncanakan. Mulai sprint dari tampilan Backlog; hanya satu sprint aktif per proyek.</p>}
      </form>
    </Modal>
  );
};

const BacklogTaskRow: React.FC<{ t: Task; project: Project; canWork: boolean; sprints: Sprint[] }> = ({ t, project, canWork, sprints }) => {
  const { taskKey, moveTask, updateTask, tasks: allTasks, components, versions } = useApp();
  const epic = t.epicId ? allTasks.find((x) => x.id === t.epicId) : undefined;
  const component = t.componentId ? components.find((c) => c.id === t.componentId) : undefined;
  const version = t.fixVersionId ? versions.find((v) => v.id === t.fixVersionId) : undefined;
  const sprintOptions = sprints.filter((s) => s.status !== 'completed' || s.id === t.sprintId);
  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-line-soft px-3 py-2 first:border-t-0 hover:bg-canvas-subtle">
      <IssueTypeIcon size={15} milestone={t.isMilestone} type={t.type} />
      <a href={href.tugas(t.id)} className="whitespace-nowrap text-[12.5px] font-semibold">{taskKey(t.id)}</a>
      <a href={href.tugas(t.id)} className="min-w-[160px] flex-1 truncate text-[13.5px] font-medium" style={{ color: '#1F2933' }} title={t.title}>{t.title}</a>
      {t.type !== 'task' && <span className="rounded-md px-1.5 py-[2px] text-[11px] font-bold" style={{ background: ISSUE_TYPE[t.type].bg, color: ISSUE_TYPE[t.type].fg }}>{ISSUE_TYPE[t.type].label}</span>}
      {epic && <span className="max-w-[180px] truncate rounded-md bg-[#F0EBFB] px-1.5 py-[2px] text-[11px] font-bold" style={{ color: '#5B3AA8' }} title={`Epic: ${epicPathOf(allTasks, epic.id)}`}>{epic.title}</span>}
      {component && <span className="max-w-[140px] truncate rounded-md bg-canvas px-1.5 py-[2px] text-[11px] font-semibold text-arang-body" title={`Komponen: ${component.name}`}>{component.name}</span>}
      {version && <span className="max-w-[130px] truncate rounded-md bg-[#E6EFFA] px-1.5 py-[2px] text-[11px] font-semibold" style={{ color: '#1D5FA8' }} title={`Versi rilis: ${version.name}`}>{version.name}</span>}
      {typeof t.storyPoints === 'number' && <span className="rounded-md bg-canvas px-1.5 py-[2px] text-[11px] font-bold text-arang-body" title="Story point">{t.storyPoints} SP</span>}
      <PriorityIcon priority={t.priority} />
      <Select aria-label={`Status ${t.title}`} className="input input-sm w-[120px]" value={t.status} disabled={!canWork} onChange={(e) => moveTask(t.id, e.target.value as TaskStatus)}>
        {STATUS_ORDER.map((s) => <option key={s} value={s}>{STATUS[s].label}</option>)}
      </Select>
      {project.enableSprints && (
        <Select aria-label={`Sprint ${t.title}`} className="input input-sm w-[150px]" value={t.sprintId || ''} disabled={!canWork} onChange={(e) => updateTask(t.id, { sprintId: e.target.value })}>
          <option value="">Backlog</option>
          {sprintOptions.map((s) => <option key={s.id} value={s.id}>{s.name}{s.status === 'completed' ? ' (selesai)' : ''}</option>)}
        </Select>
      )}
      <Avatar userId={t.assigneeId} size={22} />
    </div>
  );
};

const BacklogView: React.FC<{ tasks: Task[]; project: Project; canWork: boolean; canManage: boolean }> = ({ tasks, project, canWork, canManage }) => {
  const { sprints, startSprint, completeSprint, deleteSprint } = useApp();
  const [dialog, setDialog] = useState<{ sprint?: Sprint } | null>(null);
  const [adding, setAdding] = useState(false);
  const order: Record<Sprint['status'], number> = { active: 0, planned: 1, completed: 2 };
  const projectSprints = useMemo(
    () => sprints.filter((s) => s.projectId === project.id).sort((a, b) => order[a.status] - order[b.status] || (a.startDate || '').localeCompare(b.startDate || '') || a.name.localeCompare(b.name)),
    [sprints, project.id], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const hasActive = projectSprints.some((s) => s.status === 'active');
  const backlogTasks = tasks.filter((t) => !t.sprintId);
  const rangeText = (s: Sprint) => [s.startDate, s.endDate].filter(Boolean).map((d) => fmtDate(d)).join(' – ');

  return (
    <div className="flex flex-col gap-4 px-4 pb-8 pt-4 sm:px-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Layers size={16} className="text-arang-muted" />
          <span className="text-[13px] text-arang-muted">{projectSprints.length} sprint · {backlogTasks.length} tugas backlog</span>
        </div>
        {canManage && <button type="button" className="btn btn-primary btn-sm" onClick={() => setDialog({})}><Plus size={14} />Sprint baru</button>}
      </div>

      <section className="card" aria-label="Backlog">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="card-title m-0">Backlog</h2>
            <Pill bg="#ECEEEA" fg="#3D4750" className="font-bold">{backlogTasks.length} tugas</Pill>
            <span className="hidden text-xs text-arang-muted sm:inline">Tugas tanpa sprint</span>
          </div>
          {canWork && !adding && <button type="button" className="btn btn-outline btn-sm" onClick={() => setAdding(true)}><Plus size={14} />Tugas backlog</button>}
        </div>
        {canWork && adding && (
          <div className="border-b border-line-soft p-3">
            <InlineCreateCard projectId={project.id} status="todo" extra={{ sprintId: '' }} onDone={() => setAdding(false)} />
          </div>
        )}
        {backlogTasks.length ? backlogTasks.map((t) => <BacklogTaskRow key={t.id} t={t} project={project} canWork={canWork} sprints={projectSprints} />) : (
          <div className="px-4 py-6 text-center text-[13px] text-arang-muted">{canWork ? 'Backlog kosong. Pindahkan tugas ke backlog atau tambahkan tugas backlog baru.' : 'Belum ada tugas di backlog.'}</div>
        )}
      </section>

      {projectSprints.map((s) => {
        const rows = tasks.filter((t) => t.sprintId === s.id);
        const doneCount = rows.filter((t) => t.status === 'done').length;
        const meta = SPRINT_STATUS[s.status];
        const dates = rangeText(s);
        return (
          <section key={s.id} className="card" aria-label={`Sprint ${s.name}`}>
            <div className="flex flex-wrap items-start justify-between gap-2 border-b border-line px-4 py-3">
              <div className="flex min-w-0 flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="card-title m-0 truncate">{s.name}</h2>
                  <Pill bg={meta.bg} fg={meta.fg} className="font-bold">{meta.label}</Pill>
                  <span className="text-xs text-arang-muted">{doneCount}/{rows.length} rampung</span>
                  {dates && <span className="text-xs text-arang-muted">· {dates}</span>}
                </div>
                {s.goal && <span className="text-[13px] text-arang-body">Tujuan: {s.goal}</span>}
              </div>
              {canManage && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {s.status === 'planned' && (
                    <button type="button" disabled={hasActive} title={hasActive ? 'Selesaikan sprint aktif terlebih dahulu' : 'Mulai sprint'} className="btn btn-outline btn-sm disabled:cursor-not-allowed disabled:opacity-50" onClick={() => startSprint(s.id)}>
                      <Play size={14} />Mulai
                    </button>
                  )}
                  {s.status === 'active' && (
                    <button type="button" className="btn btn-outline btn-sm" onClick={async () => {
                      const ok = await confirmDialog(`Selesaikan sprint "${s.name}"? Tugas yang belum rampung akan dikembalikan ke Backlog, tugas rampung tetap tersimpan sebagai riwayat sprint.`);
                      if (ok) completeSprint(s.id);
                    }}>
                      <CheckCircle2 size={14} />Selesaikan
                    </button>
                  )}
                  <button type="button" aria-label={`Ubah sprint ${s.name}`} title="Ubah sprint" className="btn-icon h-8 w-8" onClick={() => setDialog({ sprint: s })}><Pencil size={14} /></button>
                  <button type="button" aria-label={`Hapus sprint ${s.name}`} title="Hapus sprint" className="btn-icon h-8 w-8 text-danger" onClick={async () => {
                    const ok = await confirmDialog(`Hapus sprint "${s.name}"? Tugas di dalamnya dipindahkan ke Backlog.`);
                    if (ok) deleteSprint(s.id);
                  }}>
                    <Trash2 size={14} />
                  </button>
                </div>
              )}
            </div>
            {rows.length ? rows.map((t) => <BacklogTaskRow key={t.id} t={t} project={project} canWork={canWork} sprints={projectSprints} />) : (
              <div className="px-4 py-5 text-center text-[13px] text-arang-muted">{s.status === 'completed' ? 'Sprint selesai tanpa tugas rampung.' : 'Belum ada tugas di sprint ini.'}</div>
            )}
          </section>
        );
      })}

      {dialog && <SprintDialog projectId={project.id} sprint={dialog.sprint} onClose={() => setDialog(null)} />}
    </div>
  );
};

/* ---------------- Filter tersimpan ---------------- */
const SaveFilterDialog: React.FC<{ projectId: string; query: ProjectFilterQuery; filter?: SavedFilter; onClose: () => void }> = ({ projectId, query, filter, onClose }) => {
  const { createSavedFilter, updateSavedFilter } = useApp();
  const [name, setName] = useState(filter?.name ?? '');
  const [shared, setShared] = useState(filter?.isShared ?? true);
  const [viewType, setViewType] = useState<SavedFilterViewType>(filter?.viewType ?? 'board');
  const [swimlane, setSwimlane] = useState<string>(filter?.swimlane ?? '');
  const [tried, setTried] = useState(false);
  const trimmed = name.trim();
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (!trimmed) return;
    const lane = swimlane ? (swimlane as Swimlane) : null;
    if (filter) {
      updateSavedFilter(filter.id, { name: trimmed, isShared: shared, query, viewType, swimlane: lane });
      onClose();
    } else {
      const created = createSavedFilter({ projectId, name: trimmed, query, isShared: shared, viewType, swimlane: lane });
      if (created) onClose();
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={filter ? `Ubah filter: ${filter.name}` : 'Simpan filter'}
      footer={<><button type="button" className="btn btn-outline" onClick={onClose}>Batal</button><button type="submit" form="filter-form" className="btn btn-primary">{filter ? 'Simpan perubahan' : 'Simpan filter'}</button></>}
    >
      <form id="filter-form" onSubmit={submit} className="flex flex-col gap-3.5">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="sf-name" className="text-[13px] font-semibold">Nama filter</label>
          <input id="sf-name" className="input" autoFocus maxLength={120} value={name} onChange={(e) => setName(e.target.value)} placeholder="mis. Tugas saya yang terlambat" />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="sf-view" className="text-[13px] font-semibold">Tampilan bawaan</label>
            <Select id="sf-view" className="input" value={viewType} onChange={(e) => setViewType(e.target.value as SavedFilterViewType)}>
              <option value="board">Papan</option>
              <option value="list">Daftar</option>
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="sf-swimlane" className="text-[13px] font-semibold">Swimlane papan</label>
            <Select id="sf-swimlane" className="input" value={swimlane} onChange={(e) => setSwimlane(e.target.value)}>
              <option value="">Ikuti pengaturan proyek</option>
              {SWIMLANES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </Select>
          </div>
        </div>
        <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-line bg-white px-3 py-2.5">
          <input type="checkbox" className="mt-0.5 h-4 w-4" checked={shared} onChange={(e) => setShared(e.target.checked)} style={{ accentColor: '#0B7A6B' }} />
          <span className="flex flex-col gap-0.5">
            <span className="text-[13.5px] font-semibold">Bagikan ke anggota proyek</span>
            <span className="text-xs text-arang-muted">Filter pribadi hanya terlihat oleh pembuat dan Manajer proyek.</span>
          </span>
        </label>
        {tried && !trimmed && <p className="m-0 text-[13px] font-semibold text-danger" role="alert">Nama filter wajib diisi.</p>}
      </form>
    </Modal>
  );
};

function sameFilterQuery(a: ProjectFilterQuery, b: ProjectFilterQuery): boolean {
  return (a.q ?? '') === (b.q ?? '')
    && (a.who ?? 'all') === (b.who ?? 'all')
    && (a.prio ?? 'all') === (b.prio ?? 'all')
    && (a.type ?? 'all') === (b.type ?? 'all')
    && (a.status ?? 'all') === (b.status ?? 'all')
    && (a.epicId ?? 'all') === (b.epicId ?? 'all')
    && (a.componentId ?? 'all') === (b.componentId ?? 'all')
    && (a.fixVersionId ?? 'all') === (b.fixVersionId ?? 'all')
    && !!a.hasPoints === !!b.hasPoints
    && !!a.onlyMine === !!b.onlyMine
    && !!a.onlyHigh === !!b.onlyHigh
    && !!a.onlyDueSoon === !!b.onlyDueSoon
    && !!a.onlyAttach === !!b.onlyAttach
    && (a.sprintScope ?? 'all') === (b.sprintScope ?? 'all');
}

/* ---------------- Halaman ---------------- */
export const ProjectWorkspace: React.FC<{ projectId: string; view: ProjectView }> = ({ projectId, view }) => {
  const {
    projects, tasks, sprints, components, versions, savedFilters, users, me, openCreateTask, setModal, workspace, automations, clients, notify, mode, taskKey, can,
    canWorkProject, canManageProject, isProjectViewer, deleteSavedFilter, updateSavedFilter,
  } = useApp();
  const canWork = canWorkProject(projectId);
  const canManage = canManageProject(projectId);
  const viewer = isProjectViewer(projectId);
  const canDeleteProject = can('proyek.delete') && canManage;
  const canOpenAutomation = can('otomasi.view');
  const [removing, setRemoving] = useState(false);
  const [editing, setEditing] = useState(false);
  const [q, setQ] = useState('');
  const [who, setWho] = useState('all');
  const [prio, setPrio] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [epicFilter, setEpicFilter] = useState('all');
  const [componentFilter, setComponentFilter] = useState('all');
  const [versionFilter, setVersionFilter] = useState('all');
  const [sprintScope, setSprintScope] = useState<'all' | 'active'>('all');
  const [savedFilterId, setSavedFilterId] = useState('');
  const [filterDialog, setFilterDialog] = useState<{ filter?: SavedFilter } | null>(null);
  const [onlyMine, setOnlyMine] = useState(false);
  const [onlyHigh, setOnlyHigh] = useState(false);
  const [onlyDueSoon, setOnlyDueSoon] = useState(false);
  const [onlyAttach, setOnlyAttach] = useState(false);
  const [onlyPoints, setOnlyPoints] = useState(false);
  const [aiSummary, setAiSummary] = useState<AiSummarizeResult | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiModal, setAiModal] = useState(false);
  const restoredFor = useRef<string | null>(null);
  const rememberedFor = useRef<string | null>(null);
  const p = projects.find((x) => x.id === projectId);
  const all = useMemo(() => tasks.filter((t) => t.projectId === projectId), [tasks, projectId]);
  const baseFiltered = useMemo(() => {
    const epicIds = epicFilter !== 'all' && epicFilter !== '' ? new Set([epicFilter, ...epicDescendantIds(all, epicFilter)]) : null;
    return all.filter((t) => {
      if (q && !t.title.toLowerCase().includes(q.toLowerCase())) return false;
      if (who !== 'all' && t.assigneeId !== who) return false;
      if (prio !== 'all' && t.priority !== prio) return false;
      if (typeFilter !== 'all' && t.type !== typeFilter) return false;
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (epicFilter !== 'all') {
        if (epicFilter === '') { if (t.epicId) return false; }
        else if (!t.epicId || !epicIds?.has(t.epicId)) return false;
      }
      if (componentFilter !== 'all' && (componentFilter === '' ? !!t.componentId : t.componentId !== componentFilter)) return false;
      if (versionFilter !== 'all' && (versionFilter === '' ? !!t.fixVersionId : t.fixVersionId !== versionFilter)) return false;
      if (onlyMine && t.assigneeId !== me.id) return false;
      if (onlyHigh && t.priority !== 'high') return false;
      if (onlyDueSoon && (t.status === 'done' || diffDays(todayISO(), t.dueDate) > 3)) return false;
      if (onlyAttach && t.attachments.length === 0) return false;
      if (onlyPoints && typeof t.storyPoints !== 'number') return false;
      return true;
    });
  }, [all, q, who, prio, typeFilter, statusFilter, epicFilter, componentFilter, versionFilter, onlyMine, onlyHigh, onlyDueSoon, onlyAttach, onlyPoints, me.id]);
  const activeSprint = useMemo(() => sprints.find((s) => s.projectId === projectId && s.status === 'active'), [sprints, projectId]);
  const list = useMemo(() => {
    if (view === 'backlog') return baseFiltered;
    if (sprintScope === 'active' && activeSprint) return baseFiltered.filter((t) => t.sprintId === activeSprint.id);
    return baseFiltered;
  }, [baseFiltered, view, sprintScope, activeSprint]);

  const currentQuery = useMemo<ProjectFilterQuery>(() => {
    const query: ProjectFilterQuery = {};
    if (q) query.q = q;
    if (who !== 'all') query.who = who;
    if (prio !== 'all') query.prio = prio;
    if (typeFilter !== 'all') query.type = typeFilter;
    if (statusFilter !== 'all') query.status = statusFilter;
    if (epicFilter !== 'all') query.epicId = epicFilter;
    if (componentFilter !== 'all') query.componentId = componentFilter;
    if (versionFilter !== 'all') query.fixVersionId = versionFilter;
    if (onlyMine) query.onlyMine = true;
    if (onlyHigh) query.onlyHigh = true;
    if (onlyDueSoon) query.onlyDueSoon = true;
    if (onlyAttach) query.onlyAttach = true;
    if (onlyPoints) query.hasPoints = true;
    if (sprintScope !== 'all') query.sprintScope = sprintScope;
    return query;
  }, [q, who, prio, typeFilter, statusFilter, epicFilter, componentFilter, versionFilter, onlyMine, onlyHigh, onlyDueSoon, onlyAttach, onlyPoints, sprintScope]);

  // Lepas pilihan filter tersimpan bila pengguna mengubah filter secara manual.
  useEffect(() => {
    if (!savedFilterId) return;
    const f = savedFilters.find((x) => x.id === savedFilterId);
    if (!f || !sameFilterQuery(f.query, currentQuery)) setSavedFilterId('');
  }, [savedFilterId, savedFilters, currentQuery]);

  // Pulihkan tampilan & filter terakhir proyek dari server (sekali per proyek).
  useEffect(() => {
    if (mode !== 'server' || restoredFor.current === projectId) return;
    restoredFor.current = projectId;
    api.projectViews(projectId).then((r) => {
      const last = r.views[0];
      if (!last) return;
      const cfg = (last.config ?? {}) as Record<string, unknown>;
      if (typeof cfg.q === 'string') setQ(cfg.q);
      if (typeof cfg.who === 'string') setWho(cfg.who);
      if (typeof cfg.prio === 'string') setPrio(cfg.prio);
      if (typeof cfg.typeFilter === 'string') setTypeFilter(cfg.typeFilter);
      if (typeof cfg.statusFilter === 'string') setStatusFilter(cfg.statusFilter);
      if (typeof cfg.epicFilter === 'string') setEpicFilter(cfg.epicFilter);
      if (typeof cfg.componentFilter === 'string') setComponentFilter(cfg.componentFilter);
      if (typeof cfg.versionFilter === 'string') setVersionFilter(cfg.versionFilter);
      if (cfg.sprintScope === 'active' || cfg.sprintScope === 'all') setSprintScope(cfg.sprintScope);
      if (typeof cfg.savedFilterId === 'string') setSavedFilterId(cfg.savedFilterId);
      if (typeof cfg.onlyMine === 'boolean') setOnlyMine(cfg.onlyMine);
      if (typeof cfg.onlyHigh === 'boolean') setOnlyHigh(cfg.onlyHigh);
      if (typeof cfg.onlyDueSoon === 'boolean') setOnlyDueSoon(cfg.onlyDueSoon);
      if (typeof cfg.onlyAttach === 'boolean') setOnlyAttach(cfg.onlyAttach);
      if (typeof cfg.onlyPoints === 'boolean') setOnlyPoints(cfg.onlyPoints);
      // Tautan proyek default membuka papan; bila tampilan terakhir berbeda, lanjutkan ke sana.
      if (view === 'kanban' && last.type !== 'kanban') go(href.dashboard(projectId, last.type as ProjectView));
    }).catch(() => undefined);
    // Sengaja hanya berjalan saat proyek berganti; nilai `view` yang dibaca adalah nilai saat tiba.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, mode]);

  // Ingat tampilan yang sedang dibuka beserta filternya (lewati pemanggilan pertama per proyek
  // agar konfigurasi tersimpan tidak tertimpa nilai awal kosong sebelum pulih).
  useEffect(() => {
    if (mode !== 'server') return;
    if (rememberedFor.current !== projectId) { rememberedFor.current = projectId; return; }
    api.rememberProjectView(projectId, view, {
      q, who, prio, typeFilter, statusFilter, epicFilter, componentFilter, versionFilter, sprintScope, savedFilterId,
      onlyMine, onlyHigh, onlyDueSoon, onlyAttach, onlyPoints,
    }).catch(() => undefined);
    // Konfigurasi filter dibaca apa adanya saat tampilan berganti, bukan setiap ketikan.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, view, mode]);

  if (!p) return <Empty title="Proyek tidak ditemukan" text="Proyek ini mungkin sudah dihapus."><a className="btn btn-primary" href={href.dashboard()}>Ke dashboard</a></Empty>;
  const done = all.filter((t) => t.status === 'done').length;
  const client = clients.find((c) => c.id === p.clientId);
  const memberIds = p.members?.length ? p.members.map((m) => m.userId) : (p.memberIds ?? []);
  const projectSavedFilters = savedFilters.filter((f) => f.projectId === p.id && (f.isShared || f.createdBy === me.id || canManage));
  const selectedSavedFilter = savedFilterId ? projectSavedFilters.find((f) => f.id === savedFilterId) : undefined;
  const canTouchSelectedFilter = !!selectedSavedFilter && canWork && (selectedSavedFilter.isShared || selectedSavedFilter.createdBy === me.id || canManage);
  const canSaveFilter = can('proyek.manage') && canWork;
  const epicChoices = epicOptions(all, p.id);
  const projectComponents = components.filter((c) => c.projectId === p.id);
  const projectVersions = versions.filter((v) => v.projectId === p.id);

  const applyQuery = (query: ProjectFilterQuery) => {
    setQ(query.q ?? '');
    setWho(query.who ?? 'all');
    setPrio(query.prio ?? 'all');
    setTypeFilter(query.type ?? 'all');
    setStatusFilter(query.status ?? 'all');
    setEpicFilter(query.epicId ?? 'all');
    setComponentFilter(query.componentId ?? 'all');
    setVersionFilter(query.fixVersionId ?? 'all');
    setOnlyMine(!!query.onlyMine);
    setOnlyHigh(!!query.onlyHigh);
    setOnlyDueSoon(!!query.onlyDueSoon);
    setOnlyAttach(!!query.onlyAttach);
    setOnlyPoints(!!query.hasPoints);
    setSprintScope(query.sprintScope === 'active' ? 'active' : 'all');
  };

  const deleteSelectedFilter = async () => {
    if (!selectedSavedFilter) return;
    const ok = await confirmDialog(`Hapus filter tersimpan "${selectedSavedFilter.name}"?`);
    if (!ok) return;
    deleteSavedFilter(selectedSavedFilter.id);
    setSavedFilterId('');
  };

  const handleAiSummary = async () => {
    setAiLoading(true);
    setAiModal(true);
    try {
      // Server menghitung dari data proyek yang tersimpan, bukan dari kiriman klien.
      setAiSummary(await api.aiSummarize({ projectId: p.id }));
    } catch (e) {
      setAiModal(false);
      notify('Gagal menganalisis proyek', mode === 'server' ? errMsg(e) : 'Analisis proyek hanya tersedia setelah masuk dengan akun.');
    } finally {
      setAiLoading(false);
    }
  };

  const resetFiltersAndView = async () => {
    setOnlyMine(false); setOnlyHigh(false); setOnlyDueSoon(false); setOnlyAttach(false); setOnlyPoints(false);
    setQ(''); setWho('all'); setPrio('all');
    setTypeFilter('all'); setStatusFilter('all'); setEpicFilter('all'); setComponentFilter('all'); setVersionFilter('all'); setSprintScope('all');
    setSavedFilterId('');
    if (mode !== 'server') return;
    try {
      const r = await api.projectViews(p!.id);
      await Promise.all(r.views.map((v) => api.deleteProjectView(p!.id, v.id)));
      notify('Tampilan tersimpan direset', 'Proyek akan dibuka dari papan dengan filter kosong.', 'success');
    } catch { /* reset lokal sudah terjadi */ }
  };

  const handleExportCsv = () => {
    const rows = [
      [
        'Kode Tiket',
        'Judul Tugas',
        'Jenis',
        'Status',
        'Prioritas',
        'Story Point',
        'Komponen',
        'Versi Rilis',
        'Epic',
        'Penanggung Jawab',
        'Tanggal Mulai',
        'Tenggat Waktu',
        'Subtask Selesai',
        'Total Subtask',
        'Deskripsi',
      ],
      ...all.map((t) => [
        taskKey(t.id),
        t.title,
        ISSUE_TYPE[t.type]?.label || t.type,
        STATUS[t.status]?.label || t.status,
        PRIORITY[t.priority]?.label || t.priority,
        typeof t.storyPoints === 'number' ? t.storyPoints : '',
        components.find((c) => c.id === t.componentId)?.name || '',
        versions.find((v) => v.id === t.fixVersionId)?.name || '',
        t.epicId ? (epicChoices.find((e) => e.task.id === t.epicId)?.path || '') : '',
        users.find((u) => u.id === t.assigneeId)?.name || 'Belum ditugaskan',
        t.startDate || '',
        t.dueDate,
        subDone(t),
        t.subtasks.length,
        t.description || '',
      ]),
    ];
    exportCsv(`${p.shortName}_Daftar_Tugas_${todayISO()}.csv`, rows);
    notify('Berhasil mengekspor tugas', `${all.length} tugas berhasil diekspor ke file CSV/Excel.`, 'success');
  };

  return (
    <div className="flex flex-col">
      <header className="flex flex-col gap-3 px-4 pt-5 sm:px-8">
        <nav aria-label="Jejak halaman" className="flex items-center gap-1.5 text-[13px] text-arang-muted">
          <a href={href.dashboard()} className="hover:text-brand" style={{ color: '#5B6670' }}>Proyek</a><span aria-hidden="true">/</span>
          <span className="truncate font-medium" style={{ color: '#3D4750' }}>{p.name}</span>
        </nav>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-1">
            <div className="group flex min-w-0 flex-wrap items-center gap-2">
              <h1 className="page-title min-w-0">{PROJECT_VIEWS.find((v) => v.key === view)?.label ?? 'Papan'} · {p.name}</h1>
              {viewer && <Pill bg="#ECEEEA" fg="#3D4750" className="font-bold">Hanya baca</Pill>}
              {canManage && <button type="button" aria-label="Ubah nama proyek" title="Ubah nama & detail proyek" onClick={() => setEditing(true)} className="btn-icon h-8 w-8 shrink-0 border-0 text-arang-muted opacity-60 transition-opacity hover:text-brand group-hover:opacity-100 focus-visible:opacity-100"><Pencil size={15} /></button>}
            </div>
            <span className="eyebrow">{client ? client.company : 'Proyek internal'} · tenggat {fmtDate(p.dueDate)} · {pct(done, all.length)}% rampung ({done}/{all.length})</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="mr-1 flex" aria-label="Anggota proyek">{memberIds.map((id, i) => <span key={id} style={{ marginLeft: i ? -6 : 0 }}><Avatar userId={id} size={30} ring /></span>)}</div>
            <button type="button" className="btn btn-outline btn-sm" onClick={handleExportCsv} title="Ekspor daftar tugas ke CSV/Excel"><Download size={14} />Ekspor CSV</button>
            <button type="button" className="btn btn-outline btn-sm" onClick={handleAiSummary}><Sparkles size={14} />Ringkas AI</button>
            {canOpenAutomation && workspace.plan !== 'gratis' && <a className="btn btn-outline btn-sm" href={href.otomasi}><Zap size={14} />Otomasi · {automations.filter((a) => a.isActive).length}</a>}
            {canDeleteProject && <button type="button" className="btn btn-outline btn-sm text-danger" onClick={() => setRemoving(true)}><Trash2 size={14} />Hapus proyek</button>}
            {canWork && <button type="button" className="btn btn-primary btn-sm" onClick={() => openCreateTask({ projectId })}><Plus size={15} />Tugas baru</button>}
          </div>
        </div>
      </header>

      <div className="mt-3 flex flex-col gap-2.5 border-b border-line px-4 pb-3 sm:px-8">
        {view !== 'docs' && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-auto"><Search size={14} className="pointer-events-none absolute left-2.5 top-[9px] text-arang-muted" /><label htmlFor="cari" className="sr-only">Cari tugas</label><input id="cari" type="search" placeholder="Cari tugas…" value={q} onChange={(e) => setQ(e.target.value)} className="input input-sm w-full pl-8 sm:w-[200px]" /></div>

            <div role="group" aria-label="Filter penanggung jawab" className="flex items-center">
              {memberIds.map((id, i) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={who === id}
                  aria-label={`Filter tugas ${users.find((u) => u.id === id)?.name ?? ''}`}
                  title={users.find((u) => u.id === id)?.name}
                  onClick={() => setWho(who === id ? 'all' : id)}
                  className="cursor-pointer rounded-full border-0 bg-transparent p-0 transition-transform hover:-translate-y-0.5"
                  style={{ marginLeft: i ? -6 : 0, boxShadow: who === id ? '0 0 0 2px #fff, 0 0 0 4px #0F9D8A' : undefined, zIndex: who === id ? 2 : 1 }}
                >
                  <Avatar userId={id} size={28} ring />
                </button>
              ))}
            </div>

            <label htmlFor="f-prio" className="sr-only">Prioritas</label>
            <Select id="f-prio" className="input input-sm w-auto" value={prio} onChange={(e) => setPrio(e.target.value)}><option value="all">Semua prioritas</option>{(Object.keys(PRIORITY) as Task['priority'][]).map((x) => <option key={x} value={x}>{PRIORITY[x].label}</option>)}</Select>

            <label htmlFor="f-type" className="sr-only">Jenis tiket</label>
            <Select id="f-type" className="input input-sm w-auto" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
              <option value="all">Semua jenis</option>
              {ISSUE_TYPE_ORDER.filter((ty) => ty !== 'epic' || p.enableEpics).map((ty) => <option key={ty} value={ty}>{ISSUE_TYPE[ty].label}</option>)}
            </Select>

            <label htmlFor="f-status" className="sr-only">Status</label>
            <Select id="f-status" className="input input-sm w-auto" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="all">Semua status</option>
              {STATUS_ORDER.map((s) => <option key={s} value={s}>{STATUS[s].label}</option>)}
            </Select>

            {p.enableEpics && (
              <>
                <label htmlFor="f-epic" className="sr-only">Epic</label>
                <Select id="f-epic" className="input input-sm w-auto" value={epicFilter} onChange={(e) => setEpicFilter(e.target.value)}>
                  <option value="all">Semua Epic</option>
                  <option value="">Tanpa Epic</option>
                  {epicChoices.map((e) => <option key={e.task.id} value={e.task.id}>{e.label}</option>)}
                </Select>
              </>
            )}

            {projectComponents.length > 0 && (
              <>
                <label htmlFor="f-comp" className="sr-only">Komponen</label>
                <Select id="f-comp" className="input input-sm w-auto" value={componentFilter} onChange={(e) => setComponentFilter(e.target.value)}>
                  <option value="all">Semua komponen</option>
                  <option value="">Tanpa komponen</option>
                  {projectComponents.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
              </>
            )}

            {projectVersions.length > 0 && (
              <>
                <label htmlFor="f-ver" className="sr-only">Versi rilis</label>
                <Select id="f-ver" className="input input-sm w-auto" value={versionFilter} onChange={(e) => setVersionFilter(e.target.value)}>
                  <option value="all">Semua versi</option>
                  <option value="">Tanpa versi</option>
                  {projectVersions.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                </Select>
              </>
            )}

            {p.enableSprints && view !== 'backlog' && activeSprint && (
              <>
                <label htmlFor="f-sprint" className="sr-only">Lingkup sprint</label>
                <Select id="f-sprint" className="input input-sm w-auto" value={sprintScope} onChange={(e) => setSprintScope(e.target.value === 'active' ? 'active' : 'all')}>
                  <option value="all">Sprint: Semua</option>
                  <option value="active">Sprint aktif · {activeSprint.name}</option>
                </Select>
              </>
            )}

            <span className="mx-1 hidden h-5 w-px bg-line sm:block" aria-hidden="true" />
            {([
              ['Hanya tugas saya', onlyMine, setOnlyMine],
              ['Prioritas tinggi', onlyHigh, setOnlyHigh],
              ['Tenggat ≤ 3 hari', onlyDueSoon, setOnlyDueSoon],
              ['Ada lampiran', onlyAttach, setOnlyAttach],
              ['Ada story point', onlyPoints, setOnlyPoints],
            ] as const).map(([label, on, set]) => (
              <button key={label} type="button" aria-pressed={on} onClick={() => set(!on)} className={`h-8 cursor-pointer rounded-lg border px-2.5 text-[13px] font-semibold transition-colors ${on ? 'border-brand-bright bg-brand-soft text-brand-ink' : 'border-line bg-white text-arang-body hover:border-line-strong hover:bg-canvas-subtle'}`}>{label}</button>
            ))}

            {projectSavedFilters.length > 0 && (
              <>
                <label htmlFor="f-saved" className="sr-only">Filter tersimpan</label>
                <Select id="f-saved" className="input input-sm w-auto" value={savedFilterId} onChange={(e) => {
                  const id = e.target.value;
                  setSavedFilterId(id);
                  const f = projectSavedFilters.find((x) => x.id === id);
                  if (!f) return;
                  applyQuery(f.query);
                  const target: ProjectView = f.viewType === 'list' ? 'list' : 'kanban';
                  if (view !== target) go(href.dashboard(p.id, target));
                }}>
                  <option value="">Filter tersimpan…</option>
                  {projectSavedFilters.map((f) => <option key={f.id} value={f.id}>{f.name}{f.isShared ? '' : ' (pribadi)'}</option>)}
                </Select>
                {selectedSavedFilter && canTouchSelectedFilter && (
                  <>
                    <button type="button" aria-label="Ubah filter tersimpan" title="Ubah filter tersimpan" className="btn-icon h-8 w-8" onClick={() => setFilterDialog({ filter: selectedSavedFilter })}><Pencil size={14} /></button>
                    <button type="button" aria-label="Hapus filter tersimpan" title="Hapus filter tersimpan" className="btn-icon h-8 w-8 text-danger" onClick={deleteSelectedFilter}><Trash2 size={14} /></button>
                  </>
                )}
              </>
            )}
            {canSaveFilter && (
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setFilterDialog({})} title="Simpan filter saat ini"><Save size={14} />Simpan filter</button>
            )}

            {(mode === 'server' || onlyMine || onlyHigh || onlyDueSoon || onlyAttach || onlyPoints || q || who !== 'all' || prio !== 'all' || typeFilter !== 'all' || statusFilter !== 'all' || epicFilter !== 'all' || componentFilter !== 'all' || versionFilter !== 'all' || sprintScope !== 'all' || !!savedFilterId) && (
              <button type="button" onClick={resetFiltersAndView} className="cursor-pointer border-0 bg-transparent px-1.5 text-[13px] font-semibold text-arang-muted underline hover:text-danger">Atur ulang</button>
            )}
          </div>
        )}
      </div>

      {(view === 'kanban' || view === 'list' || (view === 'backlog' && p.enableSprints)) && (
        <div className="flex items-center gap-2 px-4 pt-3 sm:px-8">
          <span className="text-[13px] font-semibold text-arang-muted">Mode:</span>
          <div className="inline-flex rounded-lg border border-line bg-canvas p-0.5">
            <a href={href.dashboard(p.id, 'kanban')} className={`rounded-md px-3 py-1.5 text-[13px] font-semibold ${view === 'kanban' ? 'bg-white text-brand-ink shadow-sm' : 'text-arang-muted hover:text-arang'}`}>Papan</a>
            <a href={href.dashboard(p.id, 'list')} className={`rounded-md px-3 py-1.5 text-[13px] font-semibold ${view === 'list' ? 'bg-white text-brand-ink shadow-sm' : 'text-arang-muted hover:text-arang'}`}>Daftar</a>
            {p.enableSprints && <a href={href.dashboard(p.id, 'backlog')} className={`rounded-md px-3 py-1.5 text-[13px] font-semibold ${view === 'backlog' ? 'bg-white text-brand-ink shadow-sm' : 'text-arang-muted hover:text-arang'}`}>Backlog</a>}
          </div>
        </div>
      )}
      {selectedSavedFilter && (view === 'kanban' || view === 'list') && (
        <div className="flex flex-wrap items-center gap-2 px-4 pt-3 sm:px-8">
          <span className="text-[13px] text-arang-muted">Tampilan filter <strong className="text-arang">{selectedSavedFilter.name}</strong>:</span>
          <div role="tablist" aria-label="Tampilan filter tersimpan" className="inline-flex rounded-lg border border-line bg-canvas p-0.5">
            {(['board', 'list'] as const).map((vt) => {
              const active = view === (vt === 'list' ? 'list' : 'kanban');
              return (
                <button
                  key={vt} type="button" role="tab" aria-selected={active}
                  onClick={() => {
                    if (active) return;
                    updateSavedFilter(selectedSavedFilter.id, { viewType: vt });
                    go(href.dashboard(p.id, vt === 'list' ? 'list' : 'kanban'));
                  }}
                  className={`cursor-pointer rounded-md border-0 px-3 py-1.5 text-[13px] font-semibold ${active ? 'bg-white text-brand-ink shadow-sm' : 'bg-transparent text-arang-muted hover:text-arang'}`}
                >
                  {vt === 'board' ? 'Papan' : 'Daftar'}
                </button>
              );
            })}
          </div>
          {selectedSavedFilter.swimlane && (
            <Pill bg="#E3F3F0" fg="#0B5F54" className="font-bold">
              Swimlane: {SWIMLANES.find((s) => s.key === selectedSavedFilter.swimlane)?.label ?? selectedSavedFilter.swimlane}
            </Pill>
          )}
        </div>
      )}
      {view === 'kanban' && <Kanban tasks={list} allTasks={all} project={p} canWork={canWork} swimlane={selectedSavedFilter?.swimlane ?? undefined} />}
      {view === 'list' && <ListView tasks={list} project={p} canWork={canWork} />}
      {view === 'kalender' && <Calendar tasks={list} />}
      {view === 'timeline' && <Timeline tasks={list} />}
      {view === 'tabel' && <TableView tasks={list} project={p} canWork={canWork} />}
      {view === 'backlog' && (p.enableSprints
        ? <BacklogView tasks={list} project={p} canWork={canWork} canManage={canManage} />
        : (
          <div className="px-4 pt-4 sm:px-8">
            <div className="card">
              <Empty title="Fitur Sprint & Backlog nonaktif" text="Aktifkan Epic/Sprint di pengaturan proyek untuk memakai Backlog dan Sprint.">
                {canManage && <button type="button" className="btn btn-primary btn-sm mt-2" onClick={() => setEditing(true)}>Buka pengaturan proyek</button>}
              </Empty>
            </div>
          </div>
        ))}
      {view === 'docs' && <Docs key={p.id} projectId={p.id} canEdit={canManage} />}

      {editing && canManage && <ProjectSettingsDialog projectId={p.id} onClose={() => setEditing(false)} onDelete={() => { setEditing(false); setRemoving(true); }} />}
      {removing && canDeleteProject && <DeleteProjectDialog projectId={p.id} onClose={() => setRemoving(false)} />}
      {filterDialog && <SaveFilterDialog key={filterDialog.filter?.id ?? 'new'} projectId={p.id} query={currentQuery} filter={filterDialog.filter} onClose={() => setFilterDialog(null)} />}

      <Modal open={aiModal} onClose={() => setAiModal(false)} title={`Analisis & Ringkasan AI: ${p.name}`} footer={<button type="button" className="btn btn-primary" onClick={() => setAiModal(false)}>Tutup</button>}>
        {aiLoading ? (
          <div className="py-8 text-center text-sm text-arang-muted">Asisten AI sedang menganalisis kesehatan proyek...</div>
        ) : aiSummary ? (
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between rounded-xl bg-canvas p-3 border border-line-soft">
              <span className="text-sm font-bold">Tingkat Penyelesaian: {aiSummary.completionRate}</span>
              <Pill bg={aiSummary.healthStatus === 'on_track' ? '#E3F3F0' : '#FDECEA'} fg={aiSummary.healthStatus === 'on_track' ? '#0B5F54' : '#B42318'} className="font-bold">
                {aiSummary.healthStatus === 'on_track' ? 'Sesuai Jadwal' : 'Perlu Perhatian'}
              </Pill>
            </div>
            <p className="m-0 text-sm leading-relaxed text-arang-body">{aiSummary.summary}</p>
            <div className="rounded-xl bg-brand-soft p-3.5 text-xs text-primary font-medium leading-relaxed">
              💡 <strong>Rekomendasi AI:</strong> {aiSummary.recommendation}
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
};

export { StatusPill };

// Alias kompatibilitas.
export const ProjectPage = ProjectWorkspace;

