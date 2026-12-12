import React, { FormEvent, useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import toast from 'react-hot-toast';
import { Check, ClipboardList, LoaderCircle, Plus, Send, Trash2, UserRound } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { AssignedTask, UserProfile } from '../types';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { assignTask, deleteAssignedTask } from '../lib/assignedTasksService';

interface AdminTaskAssignmentsProps {
  employees: UserProfile[];
}

export const AdminTaskAssignments: React.FC<AdminTaskAssignmentsProps> = ({ employees }) => {
  const { userProfile } = useAuth();
  const activeEmployees = useMemo(
    () => employees.filter((employee) => employee.role === 'employee' && employee.accountStatus === 'active'),
    [employees]
  );
  const [employeeUid, setEmployeeUid] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [tasks, setTasks] = useState<AssignedTask[]>([]);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    if (!employeeUid) {
      setTasks([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    return onSnapshot(
      query(collection(db, 'assignedTasks'), where('employeeUid', '==', employeeUid)),
      (snapshot) => {
        setTasks(snapshot.docs.map((item) => ({ id: item.id, ...item.data() }) as AssignedTask));
        setLoading(false);
      },
      (error) => {
        setLoading(false);
        handleFirestoreError(error, OperationType.LIST, 'assignedTasks');
      }
    );
  }, [employeeUid]);

  const selectedEmployee = activeEmployees.find((employee) => employee.uid === employeeUid);
  const sortedTasks = [...tasks].sort((a, b) => Number(a.completed) - Number(b.completed) ||
    (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedEmployee || !userProfile) return;
    if (!title.trim()) {
      toast.error('Add a task title first.');
      return;
    }
    setSending(true);
    try {
      await assignTask({ employee: selectedEmployee, title, description, assignedBy: userProfile });
      setTitle('');
      setDescription('');
      toast.success(`Task sent to ${selectedEmployee.fullName}.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not assign the task.');
    } finally {
      setSending(false);
    }
  };

  const handleDelete = async (task: AssignedTask) => {
    setDeletingId(task.id);
    try {
      await deleteAssignedTask(task.id);
      toast.success('Assigned task removed.');
    } catch {
      toast.error('Could not remove the task. Please try again.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[.16em] text-slate-500">Super admin workspace</p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">Employee task assignments</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">Send a clear to-do to an employee. It appears on their dashboard, where they can check it off when it is done.</p>
      </header>

      <section className="grid gap-6 lg:grid-cols-[minmax(0,.85fr)_minmax(0,1.15fr)]">
        <form onSubmit={handleSubmit} className="h-fit space-y-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-emerald-50 text-emerald-700"><Send className="h-5 w-5" /></span>
            <div><h2 className="font-semibold text-slate-900">Send a task</h2><p className="text-xs text-slate-500">It will show on their dashboard.</p></div>
          </div>

          <label className="block space-y-1.5 text-sm font-medium text-slate-700">
            <span>Employee</span>
            <select required value={employeeUid} onChange={(event) => setEmployeeUid(event.target.value)} className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15">
              <option value="">Select an employee</option>
              {activeEmployees.map((employee) => <option key={employee.uid} value={employee.uid}>{employee.fullName} · {employee.employeeId}</option>)}
            </select>
          </label>

          <label className="block space-y-1.5 text-sm font-medium text-slate-700">
            <span>Task</span>
            <input required maxLength={200} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="e.g. Review the onboarding flow" className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15" />
          </label>

          <label className="block space-y-1.5 text-sm font-medium text-slate-700">
            <span>Details <span className="font-normal text-slate-400">(optional)</span></span>
            <textarea rows={4} maxLength={1000} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Add context, a link, or what done looks like." className="w-full resize-y rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm leading-5 text-slate-900 outline-none placeholder:text-slate-400 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15" />
          </label>

          <button type="submit" disabled={!selectedEmployee || sending} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50">
            {sending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            {sending ? 'Sending…' : 'Send task'}
          </button>
        </form>

        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 sm:px-6">
            <div className="flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl bg-slate-100 text-slate-700"><ClipboardList className="h-5 w-5" /></span><div><h2 className="font-semibold text-slate-900">Assigned tasks</h2><p className="text-xs text-slate-500">{selectedEmployee ? `For ${selectedEmployee.fullName}` : 'Choose an employee to view tasks'}</p></div></div>
            {selectedEmployee && <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">{tasks.filter((task) => task.completed).length}/{tasks.length} done</span>}
          </div>

          {!selectedEmployee ? (
            <div className="flex min-h-64 flex-col items-center justify-center px-6 text-center"><UserRound className="h-8 w-8 text-slate-300" /><p className="mt-3 text-sm font-medium text-slate-700">Select an employee</p><p className="mt-1 text-xs text-slate-500">Their assigned checklist will appear here.</p></div>
          ) : loading ? (
            <div className="flex min-h-64 items-center justify-center"><LoaderCircle className="h-6 w-6 animate-spin text-slate-400" /></div>
          ) : tasks.length === 0 ? (
            <div className="flex min-h-64 flex-col items-center justify-center px-6 text-center"><ClipboardList className="h-8 w-8 text-slate-300" /><p className="mt-3 text-sm font-medium text-slate-700">No tasks assigned yet</p><p className="mt-1 text-xs text-slate-500">Create the first task using the form.</p></div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {sortedTasks.map((task) => (
                <li key={task.id} className="flex items-start gap-3 px-5 py-4 sm:px-6">
                  <span className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded border ${task.completed ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-slate-300 text-transparent'}`}><Check className="h-3.5 w-3.5" /></span>
                  <span className="min-w-0 flex-1"><span className={`block text-sm font-medium ${task.completed ? 'text-slate-500 line-through' : 'text-slate-900'}`}>{task.title}</span>{task.description && <span className="mt-1 block whitespace-pre-wrap text-sm leading-5 text-slate-600">{task.description}</span>}<span className="mt-1.5 block text-xs text-slate-400">{task.completed ? 'Completed' : 'Waiting on employee'}</span></span>
                  <button type="button" title={`Remove ${task.title}`} aria-label={`Remove ${task.title}`} disabled={deletingId === task.id} onClick={() => void handleDelete(task)} className="rounded-lg p-2 text-slate-400 transition hover:bg-red-50 hover:text-red-700 disabled:opacity-50">{deletingId === task.id ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}</button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </section>
    </div>
  );
};
