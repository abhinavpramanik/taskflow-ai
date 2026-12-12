import React, { useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import toast from 'react-hot-toast';
import { CheckCircle2, ClipboardCheck, LoaderCircle } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { AssignedTask } from '../types';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { updateAssignedTaskCompletion } from '../lib/assignedTasksService';

export const MyAssignedTasks: React.FC = () => {
  const { userProfile } = useAuth();
  const [tasks, setTasks] = useState<AssignedTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  useEffect(() => {
    if (!userProfile || userProfile.role !== 'employee') {
      setTasks([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    return onSnapshot(
      query(collection(db, 'assignedTasks'), where('employeeUid', '==', userProfile.uid)),
      (snapshot) => {
        setTasks(snapshot.docs.map((item) => ({ id: item.id, ...item.data() }) as AssignedTask));
        setLoading(false);
      },
      (error) => {
        setLoading(false);
        handleFirestoreError(error, OperationType.LIST, 'assignedTasks');
      }
    );
  }, [userProfile]);

  const sortedTasks = useMemo(
    () => [...tasks].sort((a, b) => Number(a.completed) - Number(b.completed) ||
      (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0)),
    [tasks]
  );

  const handleToggle = async (task: AssignedTask) => {
    setUpdatingId(task.id);
    try {
      await updateAssignedTaskCompletion(task, !task.completed);
    } catch {
      toast.error('Could not update this task. Please try again.');
    } finally {
      setUpdatingId(null);
    }
  };

  if (loading) {
    return <section className="h-36 animate-pulse rounded-xl border border-slate-200 bg-white" aria-label="Loading assigned tasks" />;
  }

  if (!tasks.length) return null;

  const completedCount = tasks.filter((task) => task.completed).length;

  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 sm:px-6">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-emerald-50 text-emerald-700"><ClipboardCheck className="h-5 w-5" /></span>
          <div>
            <h3 className="text-base font-semibold text-slate-900">Tasks assigned to you</h3>
            <p className="mt-0.5 text-xs text-slate-500">Check each item as you complete it.</p>
          </div>
        </div>
        <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">{completedCount} of {tasks.length} done</span>
      </div>
      <ul className="divide-y divide-slate-100">
        {sortedTasks.map((task) => (
          <li key={task.id} className="flex items-start gap-3 px-5 py-4 sm:px-6">
            <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-3">
              <input
                type="checkbox"
                checked={task.completed}
                disabled={updatingId === task.id}
                onChange={() => void handleToggle(task)}
                className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                aria-label={`Mark ${task.title} ${task.completed ? 'incomplete' : 'complete'}`}
              />
              <span className="min-w-0">
                <span className={`block text-sm font-medium ${task.completed ? 'text-slate-500 line-through' : 'text-slate-900'}`}>{task.title}</span>
                {task.description && <span className="mt-1 block whitespace-pre-wrap text-sm leading-5 text-slate-600">{task.description}</span>}
                <span className="mt-1.5 block text-xs text-slate-400">Assigned by {task.assignedByName}</span>
              </span>
            </label>
            {updatingId === task.id ? <LoaderCircle className="h-4 w-4 animate-spin text-slate-400" /> : task.completed ? <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" /> : null}
          </li>
        ))}
      </ul>
    </section>
  );
};
