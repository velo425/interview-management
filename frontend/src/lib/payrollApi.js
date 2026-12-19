import { supabase } from './supabase';

const REQUEST_SELECT = `
  id,
  interview_id,
  caller_id,
  requested_minutes,
  approved_minutes,
  status,
  work_date,
  comment,
  ticket_id,
  caller_seen,
  reviewed_at,
  created_at,
  interview:interviews!caller_time_requests_interview_id_fkey (
    id,
    interview_name,
    start_time,
    end_time,
    job_title,
    company_name
  )
`;

function missingPayrollSchema(error) {
  const message = String(error?.message || error || '').toLowerCase();
  return (
    message.includes('caller_time_requests') ||
    message.includes('caller_time_tickets') ||
    message.includes('caller_time_replies') ||
    message.includes('caller_payments') ||
    message.includes('hourly_rate') ||
    message.includes('ticket_id') ||
    message.includes('caller_seen') ||
    (message.includes('column') && message.includes('does not exist')) ||
    message.includes('schema cache')
  );
}

export function payrollSchemaError() {
  return new Error(
    'Payroll tables are missing. Run supabase/caller_payroll.sql in Supabase.',
  );
}

export function formatMoney(value) {
  const amount = Number(value) || 0;
  return amount.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
  });
}

export function formatMinutes(totalMinutes) {
  const minutes = Math.max(0, Math.round(Number(totalMinutes) || 0));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours <= 0) return `${rest} min`;
  if (rest === 0) return `${hours}h`;
  return `${hours}h ${rest}m`;
}

export function interviewMinutes(interview) {
  const start = new Date(interview?.start_time).getTime();
  const end = new Date(interview?.end_time).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 30;
  return Math.max(1, Math.round((end - start) / 60000));
}

export function localDateKey(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export async function fetchCallerRates() {
  const { data, error } = await supabase
    .from('callers')
    .select('id, name, hourly_rate, active')
    .order('name');
  if (error) {
    if (missingPayrollSchema(error)) throw payrollSchemaError();
    throw error;
  }
  return (data || []).map((row) => ({
    id: row.id,
    name: row.name || 'Caller',
    hourly_rate: Number(row.hourly_rate) || 0,
    active: row.active !== false,
  }));
}

export async function updateCallerRate(callerId, hourlyRate) {
  const rate = Number(hourlyRate);
  if (!Number.isFinite(rate) || rate < 0) {
    throw new Error('Enter a valid hourly rate.');
  }
  const { error } = await supabase
    .from('callers')
    .update({ hourly_rate: rate })
    .eq('id', callerId);
  if (error) {
    if (missingPayrollSchema(error)) throw payrollSchemaError();
    throw error;
  }
}

export async function fetchTimeRequests() {
  const { data, error } = await supabase
    .from('caller_time_requests')
    .select(REQUEST_SELECT)
    .order('created_at', { ascending: false });
  if (error) {
    if (missingPayrollSchema(error)) throw payrollSchemaError();
    throw error;
  }
  return data || [];
}

export async function fetchTimeTickets() {
  const { data, error } = await supabase
    .from('caller_time_tickets')
    .select(
      `
      id,
      caller_id,
      created_at,
      replies:caller_time_replies (
        id,
        ticket_id,
        author_id,
        body,
        caller_seen,
        created_at
      )
    `,
    )
    .order('created_at', { ascending: false });
  if (error) {
    if (missingPayrollSchema(error)) throw payrollSchemaError();
    throw error;
  }
  return (data || []).map((ticket) => ({
    ...ticket,
    replies: [...(ticket.replies || [])].sort(
      (a, b) => new Date(a.created_at) - new Date(b.created_at),
    ),
  }));
}

export async function sendTicketReply({ ticketId, authorId, body }) {
  const text = String(body || '').trim();
  if (!ticketId) throw new Error('Choose a request ticket.');
  if (!text) throw new Error('Enter a reply before sending.');
  const { data, error } = await supabase
    .from('caller_time_replies')
    .insert({
      ticket_id: ticketId,
      author_id: authorId || null,
      body: text,
      caller_seen: false,
    })
    .select('id, ticket_id, author_id, body, created_at')
    .single();
  if (error) {
    if (missingPayrollSchema(error)) throw payrollSchemaError();
    throw error;
  }
  return data;
}

async function createTimeTicket(callerId) {
  const { data, error } = await supabase
    .from('caller_time_tickets')
    .insert({ caller_id: callerId })
    .select('id, caller_id, created_at')
    .single();
  if (error) {
    if (missingPayrollSchema(error)) throw payrollSchemaError();
    throw error;
  }
  return data;
}

function parseMinutes(value) {
  const minutes = Math.round(Number(value));
  if (!Number.isFinite(minutes) || minutes <= 0) {
    throw new Error('Enter the interview time in minutes.');
  }
  return minutes;
}

function alreadyHandledError() {
  return new Error(
    'This request was already handled or deleted. Refresh and try again.',
  );
}

export async function submitTimeRequest({
  interviewId,
  callerId,
  requestedMinutes,
  workDate,
  comment,
  ticketId,
}) {
  const minutes = parseMinutes(requestedMinutes);
  const { data, error } = await supabase
    .from('caller_time_requests')
    .insert({
      interview_id: interviewId,
      caller_id: callerId,
      requested_minutes: minutes,
      work_date: workDate,
      comment: String(comment || '').trim(),
      ticket_id: ticketId || null,
      status: 'pending',
    })
    .select(REQUEST_SELECT)
    .single();
  if (error) {
    if (missingPayrollSchema(error)) throw payrollSchemaError();
    throw error;
  }
  return data;
}

export async function submitTimeRequests(items) {
  if (!items?.length) {
    throw new Error('Add at least one interview before submitting.');
  }
  const ticket = await createTimeTicket(items[0].callerId);
  const saved = [];
  try {
    const fresh = items.filter((item) => !item.existingId);
    const resubmits = items.filter((item) => item.existingId);
    if (fresh.length) {
      const { data, error } = await supabase
        .from('caller_time_requests')
        .insert(
          fresh.map((item) => ({
            interview_id: item.interviewId,
            caller_id: item.callerId,
            requested_minutes: parseMinutes(item.requestedMinutes),
            work_date: item.workDate,
            comment: String(item.comment || '').trim(),
            ticket_id: ticket.id,
            status: 'pending',
          })),
        )
        .select(REQUEST_SELECT);
      if (error) {
        if (missingPayrollSchema(error)) throw payrollSchemaError();
        throw error;
      }
      saved.push(...(data || []));
    }
    for (const item of resubmits) {
      const { data, error } = await supabase
        .from('caller_time_requests')
        .update({
          requested_minutes: parseMinutes(item.requestedMinutes),
          work_date: item.workDate,
          comment: String(item.comment || '').trim(),
          ticket_id: ticket.id,
          status: 'pending',
          approved_minutes: null,
          reviewed_by: null,
          reviewed_at: null,
          caller_seen: true,
          updated_at: new Date().toISOString(),
        })
        .eq('id', item.existingId)
        .eq('status', 'rejected')
        .select(REQUEST_SELECT)
        .maybeSingle();
      if (error) {
        if (missingPayrollSchema(error)) throw payrollSchemaError();
        throw error;
      }
      if (!data) throw alreadyHandledError();
      saved.push(data);
    }
  } catch (error) {
    if (!saved.length) {
      await supabase.from('caller_time_tickets').delete().eq('id', ticket.id);
    }
    throw error;
  }
  return saved;
}

export async function updatePendingTimeRequest(id, requestedMinutes, comment) {
  const minutes = parseMinutes(requestedMinutes);
  const payload = {
    requested_minutes: minutes,
    updated_at: new Date().toISOString(),
  };
  if (comment != null) payload.comment = String(comment).trim();
  const { data, error } = await supabase
    .from('caller_time_requests')
    .update(payload)
    .eq('id', id)
    .eq('status', 'pending')
    .select(REQUEST_SELECT)
    .maybeSingle();
  if (error) {
    if (missingPayrollSchema(error)) throw payrollSchemaError();
    throw error;
  }
  if (!data) throw alreadyHandledError();
  return data;
}

export async function deletePendingTimeRequest(id) {
  const { data, error } = await supabase
    .from('caller_time_requests')
    .delete()
    .eq('id', id)
    .eq('status', 'pending')
    .select('id');
  if (error) {
    if (missingPayrollSchema(error)) throw payrollSchemaError();
    throw error;
  }
  if (!data?.length) throw alreadyHandledError();
}

export async function fetchCallerHandledNotice() {
  const [{ count: handledCount, error: handledError }, { count: replyCount, error: replyError }] =
    await Promise.all([
      supabase
        .from('caller_time_requests')
        .select('id', { count: 'exact', head: true })
        .in('status', ['approved', 'rejected'])
        .eq('caller_seen', false),
      supabase
        .from('caller_time_replies')
        .select('id', { count: 'exact', head: true })
        .eq('caller_seen', false),
    ]);
  if (handledError || replyError) {
    const error = handledError || replyError;
    if (missingPayrollSchema(error)) return { handledCount: 0, replyCount: 0 };
    throw error;
  }
  return {
    handledCount: handledCount || 0,
    replyCount: replyCount || 0,
  };
}

export async function markCallerTimeRequestsSeen() {
  const { error } = await supabase.rpc('mark_own_time_requests_seen');
  if (error) {
    if (missingPayrollSchema(error)) return;
    throw error;
  }
}

export async function fetchPendingTimeRequestCount() {
  const { count, error } = await supabase
    .from('caller_time_requests')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'pending');
  if (error) {
    if (missingPayrollSchema(error)) return 0;
    throw error;
  }
  return count || 0;
}

export async function reviewTimeRequest(id, { status, approvedMinutes, reviewerId }) {
  const payload = {
    status,
    reviewed_by: reviewerId || null,
    reviewed_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    caller_seen: false,
  };
  if (status === 'approved') {
    payload.approved_minutes = parseMinutes(approvedMinutes);
  }
  const { data, error } = await supabase
    .from('caller_time_requests')
    .update(payload)
    .eq('id', id)
    .eq('status', 'pending')
    .select(REQUEST_SELECT)
    .maybeSingle();
  if (error) {
    if (missingPayrollSchema(error)) throw payrollSchemaError();
    throw error;
  }
  if (!data) throw alreadyHandledError();
  return data;
}

export async function fetchPayments() {
  const { data, error } = await supabase
    .from('caller_payments')
    .select('id, caller_id, amount, paid_on, note, created_at')
    .order('paid_on', { ascending: false });
  if (error) {
    if (missingPayrollSchema(error)) throw payrollSchemaError();
    throw error;
  }
  return (data || []).map((row) => ({
    ...row,
    amount: Number(row.amount) || 0,
  }));
}

export async function recordPayment({ callerId, amount, paidOn, note, createdBy }) {
  const value = Number(amount);
  if (!callerId) throw new Error('Choose a caller.');
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error('Enter a payment amount.');
  }
  if (!paidOn) throw new Error('Choose the payment date.');
  const { data, error } = await supabase
    .from('caller_payments')
    .insert({
      caller_id: callerId,
      amount: value,
      paid_on: paidOn,
      note: String(note || '').trim(),
      created_by: createdBy || null,
    })
    .select('id, caller_id, amount, paid_on, note, created_at')
    .single();
  if (error) {
    if (missingPayrollSchema(error)) throw payrollSchemaError();
    throw error;
  }
  return { ...data, amount: Number(data.amount) || 0 };
}
