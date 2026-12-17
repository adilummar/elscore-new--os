'use client';

import * as React from 'react';

import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';

import { updateStudentLanguage } from '../../actions';

const LANGUAGE_SUGGESTIONS = ['English', 'Malayalam', 'Hindi', 'Arabic', 'Tamil', 'Urdu'];

/**
 * The class language Sales entered when booking the demo. The Demo team can correct it here; the Mentor receives it
 * in the admission handover. Once the student is handed over to Mentoring the API refuses the change.
 */
export function StudentLanguageField({
  studentId,
  demoId,
  language,
  canEdit,
  onSaved,
}: {
  studentId?: string;
  demoId: string;
  language?: string | null;
  canEdit: boolean;
  onSaved: () => void;
}) {
  const [editing, setEditing] = React.useState(false);
  const [value, setValue] = React.useState(language ?? '');
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const start = () => {
    setValue(language ?? '');
    setError(null);
    setEditing(true);
  };

  const save = async () => {
    const next = value.trim().replace(/\s+/g, ' ');
    if (!next) {
      setError('Enter the language for the classes.');
      return;
    }
    if (!studentId) return;
    setSaving(true);
    setError(null);
    const res = await updateStudentLanguage(studentId, next, demoId);
    setSaving(false);
    if (!res.success) {
      setError(res.error ?? 'Could not save the language.');
      return;
    }
    setEditing(false);
    onSaved();
  };

  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-medium text-slate-500">Language</p>
        {canEdit && studentId && !editing && (
          <Button size="sm" variant="outline" onClick={start}>
            {language ? 'Edit' : 'Add'}
          </Button>
        )}
      </div>
      {editing ? (
        <div className="mt-2 space-y-2">
          <Input
            list="demo-detail-language-options"
            maxLength={50}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="e.g. English"
            aria-label="Language"
            autoFocus
          />
          <datalist id="demo-detail-language-options">
            {LANGUAGE_SUGGESTIONS.map((l) => (
              <option key={l} value={l} />
            ))}
          </datalist>
          {error && <p className="text-sm text-red-600">{error}</p>}
          <div className="flex gap-2">
            <Button size="sm" onClick={save} disabled={saving}>
              {saving ? 'Saving…' : 'Save'}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)} disabled={saving}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <p className="text-slate-900 mt-1">{language || 'Not entered'}</p>
      )}
    </div>
  );
}
