import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import UserMenu from '../../components/dashboard/UserMenu';
import JobFormModal from '../../components/team/JobFormModal';
import { DeleteButton, EditButton } from '../../components/ui/ActionButtons';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import { useAuth } from '../../context/AuthContext';
import {
  fetchCallers,
  fetchInterviews,
  fetchTeamMembers,
} from '../../lib/interviewsApi';
import { openDashboardPath } from '../../lib/navigation';
import { canEditWorkspace, isTeamMemberRole } from '../../lib/roles';
import { createJob, deleteJobs, fetchJobs, updateJob } from '../../lib/teamApi';
import './TeamManagementPage.css';

function interviewDateKey(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatInterviewDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function shortenLink(url) {
  const text = String(url || '').trim();
  if (!text) return '';
  try {
    const parsed = new URL(text);
    const host = parsed.hostname.replace(/^www\./i, '');
    const hasPath = parsed.pathname && parsed.pathname !== '/';
    return hasPath ? `${host}/...` : host;
  } catch {
    return text.length > 42 ? `${text.slice(0, 42)}…` : text;
  }
}

function JobsPage() {
  const navigate = useNavigate();
  const { profile } = useAuth();
  const canEdit = canEditWorkspace(profile?.user_role);
  const isTeamMember = isTeamMemberRole(profile?.user_role);
  const [jobs, setJobs] = useState([]);
  const [interviews, setInterviews] = useState([]);
  const [members, setMembers] = useState([]);
  const [callers, setCallers] = useState([]);
  const [dateFilter, setDateFilter] = useState('');
  const [profileFilter, setProfileFilter] = useState('all');
  const [callerFilter, setCallerFilter] = useState('all');
  const [jobFormOpen, setJobFormOpen] = useState(false);
  const [editingJob, setEditingJob] = useState(null);
  const [pendingDelete, setPendingDelete] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [jobRows, interviewRows, memberRows, callerRows] = await Promise.all([
        fetchJobs(),
        fetchInterviews(),
        fetchTeamMembers(),
        fetchCallers(),
      ]);
      setJobs(jobRows);
      setInterviews(interviewRows);
      setMembers(memberRows);
      setCallers(callerRows);
    } catch (err) {
      setError(err.message || 'Failed to load jobs.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const interviewsByJob = useMemo(() => {
    const map = new Map();
    for (const interview of interviews) {
      const jobId = interview.job_id || interview.job?.id;
      if (!jobId) continue;
      if (!map.has(jobId)) map.set(jobId, []);
      map.get(jobId).push(interview);
    }
    for (const rows of map.values()) {
      rows.sort((a, b) => new Date(b.start_time) - new Date(a.start_time));
    }
    return map;
  }, [interviews]);

  const visibleJobs = useMemo(() => {
    const filtersOn =
      Boolean(dateFilter) || profileFilter !== 'all' || callerFilter !== 'all';
    if (!filtersOn) return jobs;

    return jobs.filter((job) => {
      const linked = interviewsByJob.get(job.id) || [];
      return linked.some((interview) => {
        if (dateFilter && interviewDateKey(interview.start_time) !== dateFilter) {
          return false;
        }
        const memberId =
          interview.invited_member_id || interview.invited_member?.id || '';
        if (profileFilter !== 'all' && memberId !== profileFilter) return false;
        if (callerFilter !== 'all' && interview.caller_id !== callerFilter) {
          return false;
        }
        return true;
      });
    });
  }, [jobs, interviewsByJob, dateFilter, profileFilter, callerFilter]);

  function openCreateJob() {
    setEditingJob(null);
    setJobFormOpen(true);
  }

  function openEditJob(job) {
    setEditingJob(job);
    setJobFormOpen(true);
  }

  async function handleSaveJob(payload) {
    try {
      if (editingJob?.id) {
        await updateJob(editingJob.id, payload);
      } else {
        await createJob(payload);
      }
      setEditingJob(null);
      await loadData();
    } catch (err) {
      setError(err.message || 'Failed to save job.');
      throw err;
    }
  }

  async function confirmDeleteJob() {
    if (!pendingDelete?.id) return;

    setBusy(true);
    setError('');
    try {
      await deleteJobs([pendingDelete.id]);
      setPendingDelete(null);
      await loadData();
    } catch (err) {
      setError(err.message || 'Failed to delete job.');
      setPendingDelete(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="team-page">
      <header className="team-page__header">
        <div>
          <h1>Jobs</h1>
          <p>
            {isTeamMember
              ? 'Browse suggested jobs for interviews (read-only).'
              : 'Browse and manage suggested jobs for interviews.'}
          </p>
        </div>
        <UserMenu />
      </header>

      {error ? <div className="team-page__error">{error}</div> : null}
      {loading ? <div className="team-page__status">Loading...</div> : null}

      {!loading ? (
        <section className="team-panel" aria-label="Jobs">
          <div className="team-panel__toolbar">
            <div>
              <h2>Suggested jobs</h2>
              <p>
                {visibleJobs.length} job{visibleJobs.length === 1 ? '' : 's'}
              </p>
            </div>
            {canEdit ? (
              <div className="team-panel__actions">
                <button
                  type="button"
                  className="team-btn-primary"
                  onClick={openCreateJob}
                >
                  + Add
                </button>
              </div>
            ) : (
              <p className="team-panel__readonly">Read-only</p>
            )}
          </div>

          <div className="job-filters" aria-label="Filter jobs by interview">
            <label>
              <span>Date</span>
              <input
                type="date"
                value={dateFilter}
                onChange={(event) => setDateFilter(event.target.value)}
              />
            </label>
            <label>
              <span>Profile</span>
              <select
                value={profileFilter}
                onChange={(event) => setProfileFilter(event.target.value)}
              >
                <option value="all">All profiles</option>
                {members.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Caller</span>
              <select
                value={callerFilter}
                onChange={(event) => setCallerFilter(event.target.value)}
              >
                <option value="all">All callers</option>
                {callers.map((caller) => (
                  <option key={caller.id} value={caller.id}>
                    {caller.name || caller.username}
                  </option>
                ))}
              </select>
            </label>
            {dateFilter || profileFilter !== 'all' || callerFilter !== 'all' ? (
              <button
                type="button"
                className="job-filters__clear"
                onClick={() => {
                  setDateFilter('');
                  setProfileFilter('all');
                  setCallerFilter('all');
                }}
              >
                Clear filters
              </button>
            ) : null}
          </div>

          {visibleJobs.length === 0 ? (
            <div className="team-cards__empty">
              {jobs.length === 0
                ? canEdit
                  ? 'No jobs yet. Click Add to create a suggested job.'
                  : 'No jobs available for your account.'
                : 'No jobs match these interview filters.'}
            </div>
          ) : (
            <div className="team-cards">
              {visibleJobs.map((job) => {
                const linked = interviewsByJob.get(job.id) || [];
                return (
                  <article key={job.id} className="team-card job-card">
                    <button
                      type="button"
                      className="team-card__name"
                      onClick={() => openDashboardPath(`/dashboard/jobs/${job.id}`)}
                    >
                      {job.job_title}
                    </button>
                    <p className="team-card__email">{job.company_name}</p>
                    <dl className="team-card__fields">
                      <div>
                        <dt>Link</dt>
                        <dd>
                          {job.job_link ? (
                            <a
                              className="team-card__link"
                              href={job.job_link}
                              target="_blank"
                              rel="noreferrer"
                              title={job.job_link}
                            >
                              {shortenLink(job.job_link)}
                            </a>
                          ) : (
                            '—'
                          )}
                        </dd>
                      </div>
                    </dl>
                    <div className="job-card__interviews">
                      <p>Linked interviews</p>
                      {linked.length === 0 ? (
                        <span>Not linked to an interview yet.</span>
                      ) : (
                        <ul>
                          {linked.map((interview) => {
                            const profileLabel =
                              interview.invited_member?.name || '—';
                            const callerLabel =
                              interview.caller?.profile?.name ||
                              interview.caller?.username ||
                              '—';
                            return (
                              <li key={interview.id}>
                                <button
                                  type="button"
                                  className="job-card__interview-line"
                                  onClick={() =>
                                    navigate(
                                      `/dashboard/schedule?interview=${interview.id}`,
                                    )
                                  }
                                >
                                  {formatInterviewDate(interview.start_time)}
                                  {' · '}
                                  {profileLabel}
                                  {' · '}
                                  {callerLabel}
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                    {canEdit ? (
                      <div className="team-card__actions">
                        <EditButton onClick={() => openEditJob(job)} />
                        <DeleteButton onClick={() => setPendingDelete(job)} />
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
          <JobFormModal
            open={jobFormOpen}
            job={editingJob}
            onClose={() => {
              setJobFormOpen(false);
              setEditingJob(null);
            }}
            onSubmit={handleSaveJob}
          />

          <ConfirmDialog
            open={Boolean(pendingDelete)}
            title="Delete job"
            message={
              pendingDelete
                ? `Delete ${pendingDelete.job_title}? Linked interviews will keep no job. This cannot be undone.`
                : ''
            }
            confirmLabel="Delete"
            cancelLabel="Cancel"
            busy={busy}
            onCancel={() => setPendingDelete(null)}
            onConfirm={confirmDeleteJob}
          />
        </>
      ) : null}
    </div>
  );
}

export default JobsPage;
