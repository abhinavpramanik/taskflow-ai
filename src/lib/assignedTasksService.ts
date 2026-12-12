import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import { AssignedTask, UserProfile } from '../types';
import { auth, db, handleFirestoreError, OperationType } from './firebase';

export async function assignTask(params: {
  employee: UserProfile;
  title: string;
  description: string;
  assignedBy: UserProfile;
}): Promise<void> {
  const title = params.title.trim().slice(0, 200);
  const description = params.description.trim().slice(0, 1000);
  if (!title) throw new Error('Enter a task title.');
  if (params.employee.role !== 'employee' || params.employee.accountStatus !== 'active') {
    throw new Error('Choose an active employee.');
  }
  if (params.assignedBy.role !== 'super_admin' || auth.currentUser?.uid !== params.assignedBy.uid) {
    throw new Error('Only a super admin can assign tasks.');
  }

  try {
    await addDoc(collection(db, 'assignedTasks'), {
      employeeUid: params.employee.uid,
      employeeName: params.employee.fullName,
      employeeId: params.employee.employeeId,
      title,
      description,
      assignedByUid: params.assignedBy.uid,
      assignedByName: params.assignedBy.fullName,
      completed: false,
      completedAt: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'assignedTasks');
  }
}

export async function updateAssignedTaskCompletion(
  task: AssignedTask,
  completed: boolean
): Promise<void> {
  try {
    await updateDoc(doc(db, 'assignedTasks', task.id), {
      completed,
      completedAt: completed ? serverTimestamp() : null,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `assignedTasks/${task.id}`);
  }
}

export async function deleteAssignedTask(taskId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'assignedTasks', taskId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `assignedTasks/${taskId}`);
  }
}
