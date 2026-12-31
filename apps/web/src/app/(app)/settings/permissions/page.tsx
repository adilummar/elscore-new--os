"use client";
import * as React from 'react';
import { getAllPermissionsAction } from '../actions';
import { Card } from '@/components/ui/Card';
import { Table, TableHeader, TableHead, TableBody, TableRow, TableCell } from '@/components/ui/Table';
import { Badge } from '@/components/ui/Badge';
import { showError } from '@/lib/errors/notify';
import { plainWords } from '@/lib/plain-words';

export default function PermissionsPage() {
  const [permissions, setPermissions] = React.useState<any[]>([]);

  React.useEffect(() => {
    getAllPermissionsAction().then(res => setPermissions((res as any)?.data || [])).catch((e) => showError(e, 'Could not load the permissions.'));
  }, []);

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Permissions Catalogue</h1>
      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Code</TableHead>
              <TableHead>Resource</TableHead>
              <TableHead>Action</TableHead>
              <TableHead>Delegatable</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {permissions.map(p => (
              <TableRow key={p.id}>
                <TableCell className="font-mono text-sm">{p.code}</TableCell>
                <TableCell>{plainWords(p.resource)}</TableCell>
                <TableCell>{plainWords(p.action)}</TableCell>
                <TableCell>
                  {p.isDelegatable ? <Badge variant="success">Yes</Badge> : <Badge variant="default">No</Badge>}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}
