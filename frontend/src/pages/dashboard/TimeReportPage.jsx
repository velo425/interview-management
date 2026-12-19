import { useCallback, useEffect, useMemo, useState } from 'react';
import Accordion from '@mui/material/Accordion';
import AccordionDetails from '@mui/material/AccordionDetails';
import AccordionSummary from '@mui/material/AccordionSummary';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import UserMenu from '../../components/dashboard/UserMenu';
import { DeleteButton, EditButton } from '../../components/ui/ActionButtons';
import { useAuth } from '../../context/AuthContext';
import { getCallerColor } from '../../lib/callerColors';
import { fetchInterviews, interviewHasConcluded } from '../../lib/interviewsApi';
import {
  deletePendingTimeRequest,
  fetchCallerRates,
  fetchTimeRequests,
  fetchTimeTickets,
  formatMinutes,
  formatMoney,
  interviewMinutes,
  localDateKey,
  markCallerTimeRequestsSeen,
  reviewTimeRequest,
  sendTicketReply,
  submitTimeRequests,
  updatePendingTimeRequest,
} from '../../lib/payrollApi';
import { canEditWorkspace, isCallerRole } from '../../lib/roles';
import './PayrollPage.css';

function interviewOptionLabel(callerInterviewId, interviews) {
  if (!callerInterviewId) return 'Select interview';
  return (
    interviews.find((item) => item.id === callerInterviewId)?.interview_name ||
    'Select interview'
  );
}

function formatStatus(status) {
  const value = String(status || 'pending');
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function ticketStatus(requests) {
  const statuses = [...new Set(requests.map((request) => request.status))];
  if (statuses.includes('pending')) return 'pending';
  if (statuses.length === 1) return statuses[0];
  return statuses.join(', ');
}

function formatSubmittedAt(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function buildTicketGroups(tickets, requests, { callerId, pendingOnly } = {}) {
  const requestsByTicket = new Map();
  const orphans = [];

  for (const request of requests) {
    if (callerId && request.caller_id !== callerId) continue;
    if (request.ticket_id) {
      const list = requestsByTicket.get(request.ticket_id) || [];
      list.push(request);
      requestsByTicket.set(request.ticket_id, list);
    } else {
      orphans.push(request);
    }
  }

  const grouped = tickets
    .filter((ticket) => !callerId || ticket.caller_id === callerId)
    .map((ticket) => ({
      ...ticket,
      requests: (requestsByTicket.get(ticket.id) || []).sort(
        (a, b) => new Date(a.created_at) - new Date(b.created_at),
      ),
    }))
    .filter((ticket) => ticket.requests.length > 0);

  for (const request of orphans) {
    grouped.push({
      id: `request-${request.id}`,
      caller_id: request.caller_id,
      created_at: request.created_at,
      replies: [],
      requests: [request],
      orphan: true,
    });
  }

  const bundled = bundleSameTimeTickets(grouped);
  const visible = pendingOnly
    ? bundled.filter((ticket) =>
        ticket.requests.some((request) => request.status === 'pending'),
      )
    : bundled;

  return visible.sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
  );
}

function bundleSameTimeTickets(tickets) {
  const ordered = [...tickets].sort((a, b) => {
    const callerOrder = String(a.caller_id).localeCompare(String(b.caller_id));
    if (callerOrder !== 0) return callerOrder;
    return new Date(a.created_at) - new Date(b.created_at);
  });
  const bundled = [];

  for (const ticket of ordered) {
    const previous = bundled[bundled.length - 1];
    const sameCaller = previous && previous.caller_id === ticket.caller_id;
    const bothUnticketed = previous?.orphan && ticket.orphan;
    const closeInTime =
      previous &&
      Math.abs(
        new Date(ticket.created_at).getTime() -
          new Date(previous.created_at).getTime(),
      ) <= 30000;

    if (sameCaller && bothUnticketed && closeInTime) {
      previous.requests = [...previous.requests, ...ticket.requests].sort(
        (a, b) => new Date(a.created_at) - new Date(b.created_at),
      );
      previous.replies = [...(previous.replies || []), ...(ticket.replies || [])].sort(
        (a, b) => new Date(a.created_at) - new Date(b.created_at),
      );
      previous.created_at =
        new Date(previous.created_at) < new Date(ticket.created_at)
          ? previous.created_at
          : ticket.created_at;
      continue;
    }

    bundled.push({
      ...ticket,
      requests: [...ticket.requests],
      replies: [...(ticket.replies || [])],
    });
  }

  return bundled;
}

function TimeReportPage() {
  const { profile } = useAuth();
  const isAdmin = canEditWorkspace(profile?.user_role);
  const isCaller = isCallerRole(profile?.user_role);

  const [callers, setCallers] = useState([]);
  const [requests, setRequests] = useState([]);
  const [tickets, setTickets] = useState([]);
  const [interviews, setInterviews] = useState([]);
  const [workDate, setWorkDate] = useState(localDateKey(new Date()));
  const [draftInterviewId, setDraftInterviewId] = useState('');
  const [draftMinutes, setDraftMinutes] = useState('');
  const [draftComment, setDraftComment] = useState('');
  const [draftItems, setDraftItems] = useState([]);
  const [editingDraftId, setEditingDraftId] = useState('');
  const [editingPendingId, setEditingPendingId] = useState('');
  const [pendingMinutes, setPendingMinutes] = useState({});
  const [pendingComments, setPendingComments] = useState({});
  const [approveMinutes, setApproveMinutes] = useState({});
  const [replyDrafts, setReplyDrafts] = useState({});
  const [interviewSelectWidth, setInterviewSelectWidth] = useState(188);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');

  const loadData = useCallback(async () => {
    if (!profile) return;
    setLoading(true);
    setError('');
    try {
      const [callerRows, requestRows, ticketRows, interviewRows] =
        await Promise.all([
          fetchCallerRates(),
          fetchTimeRequests(),
          fetchTimeTickets(),
          fetchInterviews({
            callerOnlyId: isCaller ? profile.id : undefined,
          }),
        ]);
      setCallers(
        isCaller
          ? callerRows.filter((caller) => caller.id === profile.id)
          : callerRows,
      );
      setRequests(requestRows);
      setTickets(ticketRows);
      setInterviews(interviewRows);
      setApproveMinutes((current) => {
        const next = { ...current };
        for (const request of requestRows) {
          if (request.status === 'pending' && next[request.id] == null) {
            next[request.id] = String(request.requested_minutes);
          }
        }
        return next;
      });
      if (isCaller) {
        await markCallerTimeRequestsSeen();
      }
    } catch (err) {
      setError(err.message || 'Failed to load report requests.');
    } finally {
      setLoading(false);
    }
  }, [profile, isCaller]);


  useEffect(() => {
    loadData();
  }, [loadData]);

  const callerName = useCallback(
    (callerId) =>
      callers.find((caller) => caller.id === callerId)?.name || 'Caller',
    [callers],
  );

  const callerRate = useCallback(
    (callerId) =>
      callers.find((caller) => caller.id === callerId)?.hourly_rate || 0,
    [callers],
  );

  const requestByInterview = useMemo(() => {
    const map = new Map();
    for (const request of requests) {
      map.set(request.interview_id, request);
    }
    return map;
  }, [requests]);

  const dayInterviews = useMemo(() => {
    if (!isCaller) return [];
    const drafted = new Set(draftItems.map((item) => item.interviewId));
    return interviews.filter((interview) => {
      if (!interviewHasConcluded(interview)) return false;
      if (localDateKey(interview.start_time) !== workDate) return false;
      if (drafted.has(interview.id)) return false;
      const existing = requestByInterview.get(interview.id);
      if (existing && existing.status !== 'rejected') return false;
      return true;
    });
  }, [interviews, isCaller, workDate, draftItems, requestByInterview]);

  useEffect(() => {
    const label = interviewOptionLabel(draftInterviewId, interviews);
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) return;
    context.font = '600 14px "Plus Jakarta Sans", sans-serif';
    const nextWidth = Math.min(
      352,
      Math.max(188, Math.ceil(context.measureText(label).width) + 48),
    );
    setInterviewSelectWidth(nextWidth);
  }, [draftInterviewId, interviews]);

  const visibleTickets = useMemo(() => {
    if (isCaller) {
      return buildTicketGroups(tickets, requests, { callerId: profile?.id });
    }
    return buildTicketGroups(tickets, requests, { pendingOnly: true });
  }, [tickets, requests, isCaller, profile?.id]);

  function handleAddDraft() {
    const interview = dayInterviews.find((item) => item.id === draftInterviewId);
    if (!interview) {
      setError('Select an interview handled that day.');
      return;
    }
    const minutes = Math.round(
      Number(draftMinutes || interviewMinutes(interview)),
    );
    if (!Number.isFinite(minutes) || minutes <= 0) {
      setError('Enter the committed time in minutes.');
      return;
    }
    const existing = requestByInterview.get(interview.id);
    setDraftItems((current) => [
      ...current,
      {
        interviewId: interview.id,
        interviewName: interview.interview_name,
        workDate,
        minutes: String(minutes),
        comment: draftComment.trim(),
        existingId: existing?.status === 'rejected' ? existing.id : '',
      },
    ]);
    setDraftInterviewId('');
    setDraftMinutes('');
    setDraftComment('');
    setError('');
  }

  function handleDeleteDraft(interviewId) {
    setDraftItems((current) =>
      current.filter((item) => item.interviewId !== interviewId),
    );
    if (editingDraftId === interviewId) setEditingDraftId('');
  }

  async function handleSubmitDraft() {
    setBusy(true);
    setError('');
    setStatus('');
    try {
      await submitTimeRequests(
        draftItems.map((item) => ({
          interviewId: item.interviewId,
          callerId: profile.id,
          requestedMinutes: item.minutes,
          workDate: item.workDate,
          comment: item.comment,
          existingId: item.existingId,
        })),
      );
      setDraftItems([]);
      setEditingDraftId('');
      setStatus('Time request sent to the admin.');
      await loadData();
    } catch (err) {
      setError(err.message || 'Could not send the time request.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSavePending(request) {
    setBusy(true);
    setError('');
    setStatus('');
    try {
      await updatePendingTimeRequest(
        request.id,
        pendingMinutes[request.id] ?? request.requested_minutes,
        pendingComments[request.id] ?? request.comment ?? '',
      );
      setEditingPendingId('');
      setStatus('Request updated.');
      await loadData();
    } catch (err) {
      setError(err.message || 'Could not update the time request.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeletePending(request) {
    setBusy(true);
    setError('');
    setStatus('');
    try {
      await deletePendingTimeRequest(request.id);
      setStatus('Time request deleted.');
      await loadData();
    } catch (err) {
      setError(err.message || 'Could not delete the time request.');
    } finally {
      setBusy(false);
    }
  }

  async function handleApprove(request) {
    setBusy(true);
    setError('');
    setStatus('');
    try {
      const minutes = approveMinutes[request.id] ?? request.requested_minutes;
      await reviewTimeRequest(request.id, {
        status: 'approved',
        approvedMinutes: minutes,
        reviewerId: profile.id,
      });
      const pay =
        (Math.round(Number(minutes)) / 60) * callerRate(request.caller_id);
      setStatus(`Time approved. Payment calculated: ${formatMoney(pay)}.`);
      await loadData();
    } catch (err) {
      setError(err.message || 'Could not approve the request.');
    } finally {
      setBusy(false);
    }
  }

  async function handleReject(request) {
    setBusy(true);
    setError('');
    setStatus('');
    try {
      await reviewTimeRequest(request.id, {
        status: 'rejected',
        reviewerId: profile.id,
      });
      setStatus('Time request rejected.');
      await loadData();
    } catch (err) {
      setError(err.message || 'Could not reject the request.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSendReply(ticket) {
    if (ticket.orphan) {
      setError('Re-run supabase/caller_payroll.sql so replies can be saved.');
      return;
    }
    setBusy(true);
    setError('');
    setStatus('');
    try {
      await sendTicketReply({
        ticketId: ticket.id,
        authorId: profile.id,
        body: replyDrafts[ticket.id],
      });
      setReplyDrafts((current) => ({ ...current, [ticket.id]: '' }));
      setStatus('Reply sent to the caller.');
      await loadData();
    } catch (err) {
      setError(err.message || 'Could not send the reply.');
    } finally {
      setBusy(false);
    }
  }

  function renderTicket(ticket) {
    const color = getCallerColor(ticket.caller_id);
    const status = ticketStatus(ticket.requests);

    return (
      <Accordion
        key={ticket.id}
        disableGutters
        elevation={0}
        className="report-ticket"
        sx={{
          '--ticket-bg': color.bg,
          '--ticket-border': color.border,
          '--ticket-text': color.text,
        }}
      >
        <AccordionSummary expandIcon={<ExpandMoreIcon />}>
          <span className="report-ticket__title">
            <strong>{callerName(ticket.caller_id)}</strong>
            <span>{formatSubmittedAt(ticket.created_at)}</span>
          </span>
          <span
            className={`report-ticket__status is-${status.replace(', ', '-')}`}
          >
            {status
              .split(', ')
              .map((item) => formatStatus(item))
              .join(', ')}
          </span>
        </AccordionSummary>
        <AccordionDetails>
          <div className="report-ticket__body">
            {ticket.requests.map((request) => {
              const minutes =
                approveMinutes[request.id] ?? String(request.requested_minutes);
              const pay =
                (Math.max(0, Number(minutes) || 0) / 60) *
                callerRate(request.caller_id);
              return (
                <div key={request.id} className="report-ticket__request">
                  <div className="report-ticket__job">
                    <strong>
                      {request.interview?.interview_name || 'Interview'}
                    </strong>
                    <span className="payroll-muted">{request.work_date}</span>
                  </div>
                  <div>
                    <span className="report-ticket__label">Time</span>
                    {isAdmin && request.status === 'pending' ? (
                      <input
                        className="payroll-inline-input"
                        type="number"
                        min="1"
                        value={minutes}
                        onChange={(e) =>
                          setApproveMinutes((current) => ({
                            ...current,
                            [request.id]: e.target.value,
                          }))
                        }
                      />
                    ) : isCaller &&
                      editingPendingId === request.id &&
                      request.status === 'pending' ? (
                      <input
                        className="payroll-inline-input"
                        type="number"
                        min="1"
                        value={
                          pendingMinutes[request.id] ??
                          String(request.requested_minutes)
                        }
                        onChange={(e) =>
                          setPendingMinutes((current) => ({
                            ...current,
                            [request.id]: e.target.value,
                          }))
                        }
                      />
                    ) : (
                      formatMinutes(
                        request.status === 'approved'
                          ? request.approved_minutes
                          : request.requested_minutes,
                      )
                    )}
                  </div>
                  <div className="report-ticket__comment">
                    <span className="report-ticket__label">Comment</span>
                    {isCaller &&
                    editingPendingId === request.id &&
                    request.status === 'pending' ? (
                      <textarea
                        className="payroll-comment-input"
                        rows={2}
                        value={
                          pendingComments[request.id] ?? request.comment ?? ''
                        }
                        onChange={(e) =>
                          setPendingComments((current) => ({
                            ...current,
                            [request.id]: e.target.value,
                          }))
                        }
                      />
                    ) : (
                      <p>{request.comment || '—'}</p>
                    )}
                  </div>
                  {isAdmin ? (
                    <div>
                      <span className="report-ticket__label">Payment</span>
                      {formatMoney(
                        request.status === 'approved'
                          ? ((Number(request.approved_minutes) || 0) / 60) *
                              callerRate(request.caller_id)
                          : pay,
                      )}
                    </div>
                  ) : null}
                  <div className="report-ticket__status-cell">
                    <span className="report-ticket__label">Status</span>
                    <span
                      className={`report-ticket__status is-${request.status}`}
                    >
                      {formatStatus(request.status)}
                    </span>
                  </div>
                  <div className="payroll-row-actions">
                    {isAdmin && request.status === 'pending' ? (
                      <>
                        <button
                          type="button"
                          className="is-primary"
                          disabled={busy}
                          onClick={() => handleApprove(request)}
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          className="is-danger"
                          disabled={busy}
                          onClick={() => handleReject(request)}
                        >
                          Reject
                        </button>
                      </>
                    ) : null}
                    {isCaller && request.status === 'pending' ? (
                      <>
                        {editingPendingId === request.id ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleSavePending(request)}
                          >
                            Save
                          </button>
                        ) : (
                          <EditButton
                            iconOnly
                            onClick={() => {
                              setEditingPendingId(request.id);
                              setPendingMinutes((current) => ({
                                ...current,
                                [request.id]: String(request.requested_minutes),
                              }));
                              setPendingComments((current) => ({
                                ...current,
                                [request.id]: request.comment || '',
                              }));
                            }}
                          />
                        )}
                        <DeleteButton
                          iconOnly
                          disabled={busy}
                          onClick={() => handleDeletePending(request)}
                        />
                      </>
                    ) : null}
                  </div>
                </div>
              );
            })}

            <div className="report-ticket__thread">
              {(ticket.replies || []).length === 0 ? (
                <p className="payroll-empty">No reply yet.</p>
              ) : (
                ticket.replies.map((reply) => (
                  <div key={reply.id} className="report-ticket__reply">
                    <span>{formatSubmittedAt(reply.created_at)}</span>
                    <p>{reply.body}</p>
                  </div>
                ))
              )}
            </div>

            {isAdmin ? (
              <div className="report-ticket__compose">
                <label>
                  <span>Reply</span>
                  <textarea
                    rows={3}
                    value={replyDrafts[ticket.id] || ''}
                    onChange={(e) =>
                      setReplyDrafts((current) => ({
                        ...current,
                        [ticket.id]: e.target.value,
                      }))
                    }
                    placeholder="Write a reply to the caller"
                  />
                </label>
                <button
                  type="button"
                  className="is-primary"
                  disabled={busy}
                  onClick={() => handleSendReply(ticket)}
                >
                  Submit
                </button>
              </div>
            ) : null}
          </div>
        </AccordionDetails>
      </Accordion>
    );
  }

  return (
    <div className="payroll-page">
      <header className="payroll-page__header">
        <div>
          <h1>Report</h1>
          <p>
            {isCaller
              ? 'Add the interviews you handled, enter the committed time and a comment, then submit the request to the admin.'
              : 'Open a caller ticket, review the requests, reply, and approve the committed time.'}
          </p>
        </div>
        <UserMenu />
      </header>

      {error ? <div className="payroll-page__error">{error}</div> : null}
      {status ? <div className="payroll-page__status">{status}</div> : null}

      {isCaller ? (
        <section className="payroll-panel">
          <div className="payroll-panel__head">
            <h2>Submit interview time</h2>
            <p>
              Select a day, add each interview you handled, leave a comment, then
              submit the request to the admin.
            </p>
          </div>
          <div className="payroll-draft-form">
            <label className="payroll-day-field">
              <span>Day</span>
              <input
                type="date"
                value={workDate}
                onChange={(e) => {
                  setWorkDate(e.target.value);
                  setDraftInterviewId('');
                }}
              />
            </label>
            <label className="payroll-interview-field">
              <span>Interview</span>
              <select
                value={draftInterviewId}
                style={{ width: `${interviewSelectWidth}px` }}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setDraftInterviewId(nextId);
                  const interview = dayInterviews.find(
                    (item) => item.id === nextId,
                  );
                  setDraftMinutes(
                    interview ? String(interviewMinutes(interview)) : '',
                  );
                }}
              >
                <option value="">Select interview</option>
                {dayInterviews.map((interview) => (
                  <option key={interview.id} value={interview.id}>
                    {interview.interview_name}
                  </option>
                ))}
              </select>
            </label>
            <label className="payroll-time-field">
              <span>Committed time (minutes)</span>
              <input
                type="number"
                min="1"
                value={draftMinutes}
                onChange={(e) => setDraftMinutes(e.target.value)}
              />
            </label>
            <button type="button" onClick={handleAddDraft} disabled={busy}>
              Add
            </button>
            <label className="payroll-comment-field">
              <span>Comment</span>
              <textarea
                rows={2}
                value={draftComment}
                onChange={(e) => setDraftComment(e.target.value)}
                placeholder="Leave a comment about the interview"
              />
            </label>
          </div>

          {draftItems.length === 0 ? (
            <p className="payroll-empty">
              No interviews added yet. Add the interviews for this request.
            </p>
          ) : (
            <table className="payroll-table">
              <thead>
                <tr>
                  <th>Interview</th>
                  <th>Day</th>
                  <th>Committed time</th>
                  <th>Comment</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {draftItems.map((item) => (
                  <tr key={item.interviewId}>
                    <td>{item.interviewName}</td>
                    <td>{item.workDate}</td>
                    <td>
                      {editingDraftId === item.interviewId ? (
                        <input
                          className="payroll-inline-input"
                          type="number"
                          min="1"
                          value={item.minutes}
                          onChange={(e) =>
                            setDraftItems((current) =>
                              current.map((row) =>
                                row.interviewId === item.interviewId
                                  ? { ...row, minutes: e.target.value }
                                  : row,
                              ),
                            )
                          }
                        />
                      ) : (
                        formatMinutes(item.minutes)
                      )}
                    </td>
                    <td>
                      {editingDraftId === item.interviewId ? (
                        <textarea
                          className="payroll-comment-input"
                          rows={2}
                          value={item.comment}
                          onChange={(e) =>
                            setDraftItems((current) =>
                              current.map((row) =>
                                row.interviewId === item.interviewId
                                  ? { ...row, comment: e.target.value }
                                  : row,
                              ),
                            )
                          }
                        />
                      ) : (
                        item.comment || '—'
                      )}
                    </td>
                    <td>
                      <div className="payroll-row-actions">
                        {editingDraftId === item.interviewId ? (
                          <button
                            type="button"
                            onClick={() => setEditingDraftId('')}
                          >
                            Done
                          </button>
                        ) : (
                          <EditButton
                            iconOnly
                            onClick={() => setEditingDraftId(item.interviewId)}
                          />
                        )}
                        <DeleteButton
                          iconOnly
                          onClick={() => handleDeleteDraft(item.interviewId)}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          <button
            type="button"
            className="payroll-submit"
            disabled={busy || draftItems.length === 0}
            onClick={handleSubmitDraft}
          >
            Submit
          </button>
        </section>
      ) : null}

      <section className="payroll-panel">
        <div className="payroll-panel__head">
          <h2>{isCaller ? 'Your submitted requests' : 'Submitted requests'}</h2>
          <p>
            {isCaller
              ? 'Open a ticket to review the interviews, comments, and any admin reply.'
              : 'Open a ticket to review each request, reply to the caller, and approve the time. A ticket leaves this list after every request in it is handled.'}
          </p>
        </div>
        {loading ? <p className="payroll-empty">Loading...</p> : null}
        {!loading && visibleTickets.length === 0 ? (
          <p className="payroll-empty">
            {isCaller
              ? 'No submitted requests yet.'
              : 'No submitted requests waiting for review.'}
          </p>
        ) : (
          <div className="report-ticket-list">
            {visibleTickets.map((ticket) => renderTicket(ticket))}
          </div>
        )}
      </section>
    </div>
  );
}

export default TimeReportPage;
