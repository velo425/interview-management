import { useCallback, useEffect, useState } from 'react';
import UserMenu from '../../components/dashboard/UserMenu';
import TeamMemberFormModal from '../../components/team/TeamMemberFormModal';
import { DeleteButton, EditButton } from '../../components/ui/ActionButtons';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import { useAuth } from '../../context/AuthContext';
import { openDashboardPath } from '../../lib/navigation';
import { canEditWorkspace, isTeamMemberRole } from '../../lib/roles';
import {
  createTeamMember,
  deleteTeamMembers,
  fetchTeamMembers,
  updateTeamMember,
  uploadResume,
} from '../../lib/teamApi';
import './TeamManagementPage.css';

function formatBirthDate(value) {
  if (!value) return '—';
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function placeFromMember(member) {
  return {
    city: String(member?.city || '').trim(),
    state: String(member?.state || '').trim(),
    zipcode: String(member?.zipcode || '').trim(),
    address: String(member?.address || '').trim(),
  };
}

function TeamManagementPage() {
  const { profile } = useAuth();
  const canEdit = canEditWorkspace(profile?.user_role);
  const isTeamMember = isTeamMemberRole(profile?.user_role);
  const [members, setMembers] = useState([]);
  const [memberFormOpen, setMemberFormOpen] = useState(false);
  const [editingMember, setEditingMember] = useState(null);
  const [pendingDelete, setPendingDelete] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const memberRows = await fetchTeamMembers();
      setMembers(memberRows);
    } catch (err) {
      setError(err.message || 'Failed to load team data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const deleteMessage = pendingDelete
    ? `Delete ${pendingDelete.name}? This cannot be undone.`
    : '';

  function openCreateMember() {
    setEditingMember(null);
    setMemberFormOpen(true);
  }

  function openEditMember(member) {
    setEditingMember(member);
    setMemberFormOpen(true);
  }

  async function handleSaveMember({ member, resumeFile }) {
    if (editingMember?.id) {
      await updateTeamMember(editingMember.id, member);
      if (resumeFile) {
        await uploadResume(editingMember.id, resumeFile);
      }
    } else {
      const created = await createTeamMember(member);
      if (resumeFile) {
        await uploadResume(created.id, resumeFile);
      }
    }
    setEditingMember(null);
    await loadData();
  }

  async function confirmDeleteMember() {
    if (!pendingDelete?.id) return;

    setBusy(true);
    setError('');
    try {
      await deleteTeamMembers([pendingDelete.id]);
      setPendingDelete(null);
      await loadData();
    } catch (err) {
      setError(
        err.message?.includes('foreign key')
          ? 'Cannot delete a team member who is linked to interviews.'
          : err.message || 'Failed to delete team member.',
      );
      setPendingDelete(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="team-page">
      <header className="team-page__header">
        <div>
          <h1>Profile</h1>
          <p>
            {isTeamMember
              ? 'View profiles and resumes (read-only).'
              : 'Manage invited profiles and resumes.'}
          </p>
        </div>
        <UserMenu />
      </header>

      {error ? <div className="team-page__error">{error}</div> : null}
      {loading ? <div className="team-page__status">Loading...</div> : null}

      {!loading ? (
        <section className="team-panel" aria-label="Profiles">
          <div className="team-panel__toolbar">
            <div>
              <h2>Profiles</h2>
              <p>
                {members.length} profile{members.length === 1 ? '' : 's'}
              </p>
            </div>
            {canEdit ? (
              <div className="team-panel__actions">
                <button
                  type="button"
                  className="team-btn-primary"
                  onClick={openCreateMember}
                >
                  + Add
                </button>
              </div>
            ) : (
              <p className="team-panel__readonly">Read-only</p>
            )}
          </div>

          {members.length === 0 ? (
            <div className="team-cards__empty">
              {canEdit
                ? 'No profiles yet. Click Add to create one.'
                : 'No profiles available for your account.'}
            </div>
          ) : (
            <div className="team-cards">
              {members.map((member) => {
                const place = placeFromMember(member);
                return (
                <article key={member.id} className="team-card">
                  <button
                    type="button"
                    className="team-card__name"
                    onClick={() =>
                      openDashboardPath(`/dashboard/team/members/${member.id}`)
                    }
                  >
                    {member.name}
                  </button>
                  <p className="team-card__email">{member.email}</p>
                  <dl className="team-card__fields">
                    <div>
                      <dt>Phone</dt>
                      <dd>{member.phone_number || '—'}</dd>
                    </div>
                    <div>
                      <dt>Date of birth</dt>
                      <dd>{formatBirthDate(member.date_of_birth)}</dd>
                    </div>
                    <div>
                      <dt>SSN last four</dt>
                      <dd>{member.ssn_last4 || '—'}</dd>
                    </div>
                    <div>
                      <dt>City</dt>
                      <dd>{place.city || '—'}</dd>
                    </div>
                    <div>
                      <dt>State</dt>
                      <dd>{place.state || '—'}</dd>
                    </div>
                    <div>
                      <dt>Zipcode</dt>
                      <dd>{place.zipcode || '—'}</dd>
                    </div>
                    <div>
                      <dt>Full address</dt>
                      <dd>{place.address || '—'}</dd>
                    </div>
                    <div>
                      <dt>LinkedIn</dt>
                      <dd>
                        {member.linkedin_url ? (
                          <a
                            href={member.linkedin_url}
                            target="_blank"
                            rel="noreferrer"
                          >
                            {member.linkedin_url}
                          </a>
                        ) : (
                          '—'
                        )}
                      </dd>
                    </div>
                  </dl>
                  {canEdit ? (
                    <div className="team-card__actions">
                      <EditButton onClick={() => openEditMember(member)} />
                      <DeleteButton onClick={() => setPendingDelete(member)} />
                    </div>
                  ) : null}
                </article>
                );
              })}
            </div>
          )}
        </section>
      ) : null}

      {canEdit ? (
        <>
          <TeamMemberFormModal
            open={memberFormOpen}
            member={editingMember}
            onClose={() => {
              setMemberFormOpen(false);
              setEditingMember(null);
            }}
            onSubmit={handleSaveMember}
          />

          <ConfirmDialog
            open={Boolean(pendingDelete)}
            title="Delete profile"
            message={deleteMessage}
            confirmLabel="Delete"
            cancelLabel="Cancel"
            busy={busy}
            onCancel={() => setPendingDelete(null)}
            onConfirm={confirmDeleteMember}
          />
        </>
      ) : null}
    </div>
  );
}

export default TeamManagementPage;
