"use client";
import * as React from 'react';
import { getUsersAction, createUserAction, updateUserStatusAction, getDepartmentsAction, getRolesAction, assignRoleAction } from '../actions';
import { Card } from '@/components/ui/Card';
import { Table, TableHeader, TableHead, TableBody, TableRow, TableCell } from '@/components/ui/Table';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { usePermissions } from '@/components/providers/AuthProvider';
import { filterRolesForDepartment } from '@/lib/rbac/department-roles';
import { validateCreateUserForm } from '@/lib/forms/create-user';
import { GENERIC_ACTION_ERROR } from '@/lib/api/action-result';
import { showError } from '@/lib/errors/notify';
import { plainError } from '@/lib/errors/plain-error';

export default function UsersPage() {
  const [users, setUsers] = React.useState<any[]>([]);
  const [departments, setDepartments] = React.useState<any[]>([]);
  const [roles, setRoles] = React.useState<any[]>([]);
  const [isOpen, setIsOpen] = React.useState(false);
  const [formData, setFormData] = React.useState({ email: '', password: '', firstName: '', lastName: '', departmentId: '', roleId: '' });
  const [formError, setFormError] = React.useState<string | null>(null);
  const { hasPermission } = usePermissions();

  const loadData = async () => {
    const res = await getUsersAction('');
    setUsers((res as any)?.data || []);
    const [deps, rls] = await Promise.all([getDepartmentsAction(), getRolesAction('limit=100')]);
    const deptList = Array.isArray(deps) ? deps : (deps as any)?.data || (deps as any)?.items || [];
    setDepartments(deptList.filter((d: any) => d.status === 'ACTIVE' || !d.status));
    const roleList = Array.isArray(rls) ? rls : (rls as any)?.data || (rls as any)?.items || [];
    setRoles(roleList);
  };

  const reload = () => loadData().catch((e) => showError(e, 'Could not load the users.'));

  React.useEffect(() => { reload(); }, []);

  const EMPTY_FORM = { email: '', password: '', firstName: '', lastName: '', departmentId: '', roleId: '' };

  const handleOpenModal = () => {
    setFormData(EMPTY_FORM);
    setFormError(null);
    setIsOpen(true);
  };

  const handleCreate = async () => {
    const problems = validateCreateUserForm(formData);
    if (problems.length > 0) {
      setFormError(problems.join(' '));
      return;
    }
    setFormError(null);
    try {
      const result = await createUserAction({ ...formData, email: formData.email.trim(), firstName: formData.firstName.trim(), lastName: formData.lastName.trim() });
      if (!result.ok) {
        setFormError(result.message);
        return;
      }
      setFormData(EMPTY_FORM);
      setIsOpen(false);
      reload();
    } catch (e: any) {
      setFormError(plainError(e, GENERIC_ACTION_ERROR));
    }
  };

  const handleStatus = async (id: string, status: string) => {
    try {
      await updateUserStatusAction(id, status);
      reload();
    } catch (e: any) {
      showError(e, 'Could not change this account.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <h1 className="text-2xl font-bold">Users</h1>
        {hasPermission('user.create') && <Button onClick={handleOpenModal}>Create User</Button>}
      </div>
      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Email</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Employee</TableHead>
              <TableHead>Roles</TableHead>
              <TableHead>Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {users.map(u => (
              <TableRow key={u.id}>
                <TableCell>{u.email}</TableCell>
                <TableCell><StatusBadge status={u.status} /></TableCell>
                <TableCell>{u.employee?.firstName} {u.employee?.lastName}</TableCell>
                <TableCell>{u.userRoles?.map((ur: any) => ur.role.code).join(', ')}</TableCell>
                <TableCell>
                  {hasPermission('user.update') && u.status === 'ACTIVE' && (
                    <Button variant="danger" size="sm" onClick={() => handleStatus(u.id, 'SUSPENDED')}>Suspend</Button>
                  )}
                  {hasPermission('user.update') && u.status === 'SUSPENDED' && (
                    <Button variant="primary" size="sm" onClick={() => handleStatus(u.id, 'ACTIVE')}>Activate</Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
      
      <Modal isOpen={isOpen} onClose={() => setIsOpen(false)}>
        <h2 className="text-xl font-bold text-slate-900 mb-4">Create User</h2>
        <div className="space-y-4">
          <div><label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-1.5">Email</label><Input value={formData.email} onChange={e => setFormData({...formData, email: e.target.value})} /></div>
          <div><label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-1.5">Password</label><Input type="password" value={formData.password} onChange={e => setFormData({...formData, password: e.target.value})} /></div>
          <div><label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-1.5">First Name</label><Input value={formData.firstName} onChange={e => setFormData({...formData, firstName: e.target.value})} /></div>
          <div><label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-1.5">Last Name</label><Input value={formData.lastName} onChange={e => setFormData({...formData, lastName: e.target.value})} /></div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-1.5">Department</label>
            <Select value={formData.departmentId} onChange={e => {
              setFormData({...formData, departmentId: e.target.value, roleId: ''});
            }}>
              <option value="">Select...</option>
              {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
            </Select>
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-1.5">Role</label>
            <Select value={formData.roleId} onChange={e => setFormData({...formData, roleId: e.target.value})} disabled={!formData.departmentId}>
              <option value="">Select...</option>
              {filterRolesForDepartment(roles, departments.find(d => d.id === formData.departmentId)?.code).map(r => <option key={r.id} value={r.id}>{r.name || r.code}</option>)}
            </Select>
          </div>
          {formError && <p role="alert" className="text-sm text-red-600">{formError}</p>}
          <Button onClick={handleCreate} className="w-full">Create</Button>
        </div>
      </Modal>
    </div>
  );
}
