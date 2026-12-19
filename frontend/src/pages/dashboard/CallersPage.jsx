import { useCallback, useEffect, useState } from 'react';
import UserMenu from '../../components/dashboard/UserMenu';
import { DeleteButton, EditButton } from '../../components/ui/ActionButtons';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import { useAuth } from '../../context/AuthContext';
import {
  fetchCallerProfiles,
  formatJoinedAt,
  updateCallerProfile,
} from '../../lib/callersApi';
import { updateCallerRate } from '../../lib/payrollApi';
import { canEditWorkspace, isCallerRole } from '../../lib/roles';
import { deleteUserAccount } from '../../lib/usersApi';
import './CallersPage.css';

function CallersPage() {
  const { profile } = useAuth();
  const canEdit = canEditWorkspace(profile?.user_role);
  const showDirectory = !isCallerRole(profile?.user_role);

  const [callers, setCallers] = useState([]);
  const [loading, setLoading] = useState(showDirectory);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [editingId, setEditingId] = useState('');
  const [draft, setDraft] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const loadData = useCallback(async () => {
    if (!showDirectory) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const rows = await fetchCallerProfiles({ activeOnly: true });
      setCallers(rows.filter((row) => row.status === 'allowed' || !row.status));
    } catch (err) {
      setError(err.message || 'Failed to load callers.');
    } finally {
      setLoading(false);
    }
  }, [showDirectory]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  function startEdit(caller) {
    setEditingId(caller.id);
    setDraft({
      name: caller.name || '',
      location: caller.location || '',
      email: caller.email || '',
      whatsapp_number: caller.whatsapp_number || '',
      hourly_rate: String(caller.hourly_rate ?? 0),
    });
    setError('');
  }

  function cancelEdit() {
    setEditingId('');
    setDraft(null);
  }

  async function saveEdit() {
    if (!editingId || !draft) return;
    if (!draft.name.trim()) {
      setError('Caller name is required.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await updateCallerProfile(editingId, {
        name: draft.name.trim(),
        location: draft.location.trim(),
        email: draft.email.trim(),
        whatsapp_number: draft.whatsapp_number.trim(),
      });
      await updateCallerRate(editingId, draft.hourly_rate);
      cancelEdit();
      await loadData();
    } catch (err) {
      setError(err.message || 'Failed to save the caller.');
    } finally {
      setBusy(false);
    }
  }

  async function confirmDelete() {
    if (!canEdit || !deleteTarget) return;
    setBusy(true);
    setError('');
    try {
      if (deleteTarget.id === profile?.id) {
        throw new Error('You cannot delete your own account.');
      }
      await deleteUserAccount(deleteTarget.id);
      setDeleteTarget(null);
      await loadData();
    } catch (err) {
      setError(
        err.message?.includes('foreign key') ||
          err.message?.includes('violates')
          ? 'Cannot delete a caller who is still linked to interviews.'
          : err.message || 'Failed to delete the caller.',
      );
      setDeleteTarget(null);
    } finally {
      setBusy(false);
    }
  }

  const tableColSpan = canEdit ? 7 : 6;

  return (
    <div className="callers-page">
      <header className="callers-page__header">
        <div>
          <h1>Callers</h1>
          <p>
            {showDirectory
              ? 'Caller directory and hourly rates.'
              : 'Caller accounts are managed by an admin.'}
          </p>
        </div>
        <UserMenu />
      </header>

      {error ? <div className="callers-page__error">{error}</div> : null}

      {showDirectory ? (
        <>
          {loading ? (
            <div className="callers-page__status">Loading callers…</div>
          ) : (
            <section className="callers-panel" aria-label="Caller directory">
              <div className="callers-panel__toolbar">
                <div>
                  <h2>Caller directory</h2>
                  <p>
                    {canEdit
                      ? 'View, edit, and remove caller accounts.'
                      : 'View-only caller contact list.'}
                  </p>
                </div>
                {!canEdit ? (
                  <p className="callers-panel__readonly">View only</p>
                ) : null}
              </div>

              <div className="callers-table-wrap">
                <table className="callers-table">
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Location</th>
                      <th>Email</th>
                      <th>WhatsApp</th>
                      <th>Joined at</th>
                      <th>Rate</th>
                      {canEdit ? <th>Actions</th> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {callers.length === 0 ? (
                      <tr>
                        <td colSpan={tableColSpan}>No callers found.</td>
                      </tr>
                    ) : (
                      callers.map((caller) => {
                        const editing = editingId === caller.id && draft;
                        return (
                          <tr key={caller.id}>
                            <td>
                              {editing ? (
                                <input
                                  className="callers-inline-input"
                                  value={draft.name}
                                  onChange={(e) =>
                                    setDraft((current) => ({
                                      ...current,
                                      name: e.target.value,
                                    }))
                                  }
                                />
                              ) : (
                                caller.name || '—'
                              )}
                            </td>
                            <td>
                              {editing ? (
                                <input
                                  className="callers-inline-input"
                                  value={draft.location}
                                  onChange={(e) =>
                                    setDraft((current) => ({
                                      ...current,
                                      location: e.target.value,
                                    }))
                                  }
                                />
                              ) : (
                                caller.location || '—'
                              )}
                            </td>
                            <td>
                              {editing ? (
                                <input
                                  className="callers-inline-input"
                                  type="email"
                                  value={draft.email}
                                  onChange={(e) =>
                                    setDraft((current) => ({
                                      ...current,
                                      email: e.target.value,
                                    }))
                                  }
                                />
                              ) : caller.email ? (
                                <a href={`mailto:${caller.email}`}>
                                  {caller.email}
                                </a>
                              ) : (
                                '—'
                              )}
                            </td>
                            <td>
                              {editing ? (
                                <input
                                  className="callers-inline-input"
                                  value={draft.whatsapp_number}
                                  onChange={(e) =>
                                    setDraft((current) => ({
                                      ...current,
                                      whatsapp_number: e.target.value,
                                    }))
                                  }
                                />
                              ) : (
                                caller.whatsapp_number || '—'
                              )}
                            </td>
                            <td>{formatJoinedAt(caller.created_at)}</td>
                            <td>
                              {editing ? (
                                <input
                                  className="callers-inline-input callers-inline-input--rate"
                                  type="number"
                                  min="0"
                                  step="0.01"
                                  value={draft.hourly_rate}
                                  onChange={(e) =>
                                    setDraft((current) => ({
                                      ...current,
                                      hourly_rate: e.target.value,
                                    }))
                                  }
                                />
                              ) : (
                                <>
                                  {Number(caller.hourly_rate || 0).toLocaleString(
                                    'en-US',
                                    { style: 'currency', currency: 'USD' },
                                  )}
                                  /hr
                                </>
                              )}
                            </td>
                            {canEdit ? (
                              <td>
                                <div className="callers-row-actions">
                                  {editing ? (
                                    <>
                                      <button
                                        type="button"
                                        className="callers-save"
                                        disabled={busy}
                                        onClick={saveEdit}
                                      >
                                        Save
                                      </button>
                                      <button
                                        type="button"
                                        className="callers-cancel"
                                        disabled={busy}
                                        onClick={cancelEdit}
                                      >
                                        Cancel
                                      </button>
                                    </>
                                  ) : (
                                    <EditButton
                                      disabled={busy || Boolean(editingId)}
                                      onClick={() => startEdit(caller)}
                                    />
                                  )}
                                  <DeleteButton
                                    disabled={busy}
                                    onClick={() => setDeleteTarget(caller)}
                                  />
                                </div>
                              </td>
                            ) : null}
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      ) : null}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete caller"
        message={
          deleteTarget
            ? `Delete ${deleteTarget.name || 'this caller'}? This removes their login and cannot be undone.`
            : ''
        }
        confirmLabel={busy ? 'Deleting…' : 'Delete'}
        busy={busy}
        onConfirm={confirmDelete}
        onCancel={() => {
          if (!busy) setDeleteTarget(null);
        }}
      />
    </div>
  );
}

export default CallersPage;
