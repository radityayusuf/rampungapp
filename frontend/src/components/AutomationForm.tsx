import React, { useState } from 'react';
import { useApp } from '../store/AppContext';
import type { AutomationAction, AutomationCondition, AutomationRule, AutomationTrigger, IssueType, Priority, TaskStatus } from '../types';
import { Field } from './ui';
import { Select } from './Select';
import {
  AUTOMATION_ACTIONS, AUTOMATION_TRIGGERS, ISSUE_TYPE, ISSUE_TYPE_ORDER, PRIORITY, STATUS, STATUS_ORDER,
  automationActionText, automationTriggerText,
} from '../lib/meta';

const isWa = (a: AutomationAction) => a === 'notify_whatsapp' || a === 'notify_client';

/** Formulir aturan otomasi "jika … maka …" dengan kondisi opsional. */
export const AutomationForm: React.FC = () => {
  const { projects, integrations, addAutomation } = useApp();
  const [trigger, setTrigger] = useState<AutomationTrigger>('status_changed');
  const [triggerValue, setTriggerValue] = useState<TaskStatus>('done');
  const [action, setAction] = useState<AutomationAction>('notify_assignee');
  const [actionValue, setActionValue] = useState<string>('');
  const [projectId, setProjectId] = useState('');
  const [condProjectId, setCondProjectId] = useState('');
  const [condPriority, setCondPriority] = useState('');
  const [condType, setCondType] = useState('');

  const waOff = (t: AutomationTrigger) => !integrations?.whatsapp.configured || t === 'due_soon';
  const actions = AUTOMATION_ACTIONS.filter((k) => !isWa(k) || !waOff(trigger));
  const isStatusAction = action === 'set_status';
  const isPriorityAction = action === 'set_priority';

  const changeTrigger = (t: AutomationTrigger) => {
    setTrigger(t);
    if (isWa(action) && waOff(t)) setAction('notify_assignee');
    if (t !== 'status_changed') setTriggerValue('done');
  };
  const changeAction = (a: AutomationAction) => {
    setAction(a);
    if (a === 'set_status' && !['todo', 'in_progress', 'review', 'done'].includes(actionValue)) setActionValue('review');
    if (a === 'set_priority' && !['low', 'medium', 'high'].includes(actionValue)) setActionValue('high');
    if (a !== 'set_status' && a !== 'set_priority') setActionValue('');
  };

  const condition: AutomationCondition = {
    ...(condProjectId ? { projectId: condProjectId } : {}),
    ...(condPriority ? { priority: condPriority as Priority } : {}),
    ...(condType ? { type: condType as IssueType } : {}),
  };
  const rule: Omit<AutomationRule, 'id' | 'runCount' | 'isActive'> = {
    name: [
      automationTriggerText(trigger, trigger === 'status_changed' ? triggerValue : undefined),
      automationActionText(action, isStatusAction || isPriorityAction ? actionValue : undefined),
    ].join(' → '),
    trigger,
    ...(trigger === 'status_changed' ? { triggerValue } : {}),
    action,
    ...(isStatusAction || isPriorityAction ? { actionValue: (isStatusAction ? actionValue as TaskStatus : actionValue as Priority) } : {}),
    ...(Object.keys(condition).length ? { condition } : {}),
    ...(projectId ? { projectId } : {}),
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Jika" htmlFor="at">
          <Select id="at" className="input input-sm" value={trigger} onChange={(e) => changeTrigger(e.target.value as AutomationTrigger)}>
            {AUTOMATION_TRIGGERS.map((t) => <option key={t} value={t}>{automationTriggerText(t)}</option>)}
          </Select>
        </Field>
        <Field label="Ke status" htmlFor="av">
          <Select id="av" className="input input-sm" disabled={trigger !== 'status_changed'} value={triggerValue} onChange={(e) => setTriggerValue(e.target.value as TaskStatus)}>
            {STATUS_ORDER.map((s) => <option key={s} value={s}>{STATUS[s].label}</option>)}
          </Select>
        </Field>
        <Field label="Maka" htmlFor="aa">
          <Select id="aa" className="input input-sm" value={action} onChange={(e) => changeAction(e.target.value as AutomationAction)}>
            {actions.map((k) => <option key={k} value={k}>{automationActionText(k)}</option>)}
          </Select>
        </Field>
        <Field label={isStatusAction ? 'Status aksi' : isPriorityAction ? 'Prioritas aksi' : 'Nilai aksi'} htmlFor="aav">
          {isStatusAction ? (
            <Select id="aav" className="input input-sm" value={actionValue || 'review'} onChange={(e) => setActionValue(e.target.value)}>
              {STATUS_ORDER.map((s) => <option key={s} value={s}>{STATUS[s].label}</option>)}
            </Select>
          ) : isPriorityAction ? (
            <Select id="aav" className="input input-sm" value={actionValue || 'high'} onChange={(e) => setActionValue(e.target.value)}>
              {(Object.keys(PRIORITY) as Priority[]).map((p) => <option key={p} value={p}>{PRIORITY[p].label}</option>)}
            </Select>
          ) : (
            <input id="aav" className="input input-sm" disabled value="—" readOnly />
          )}
        </Field>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Berlaku di proyek" htmlFor="apj">
          <Select id="apj" className="input input-sm" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            <option value="">Semua proyek</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        </Field>
        <Field label="Syarat: proyek" htmlFor="acj">
          <Select id="acj" className="input input-sm" value={condProjectId} onChange={(e) => setCondProjectId(e.target.value)}>
            <option value="">Tanpa syarat</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        </Field>
        <Field label="Syarat: prioritas" htmlFor="acp">
          <Select id="acp" className="input input-sm" value={condPriority} onChange={(e) => setCondPriority(e.target.value)}>
            <option value="">Semua prioritas</option>
            {(Object.keys(PRIORITY) as Priority[]).map((p) => <option key={p} value={p}>{PRIORITY[p].label}</option>)}
          </Select>
        </Field>
        <Field label="Syarat: jenis tiket" htmlFor="act">
          <Select id="act" className="input input-sm" value={condType} onChange={(e) => setCondType(e.target.value)}>
            <option value="">Semua jenis</option>
            {ISSUE_TYPE_ORDER.map((t) => <option key={t} value={t}>{ISSUE_TYPE[t].label}</option>)}
          </Select>
        </Field>
      </div>

      <button type="button" className="btn btn-primary self-start" onClick={() => addAutomation(rule)}>Simpan aturan</button>
    </div>
  );
};
