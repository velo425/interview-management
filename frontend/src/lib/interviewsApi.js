import { authJson } from './authFetch';
import {
  deleteDriveVideo,
  downloadDriveVideo,
  extractDriveFileId,
  getDriveWatchPayload,
  isDriveVideoPath,
  uploadFileViaDriveProxy,
  validateInterviewVideoFile,
} from './driveVideoApi';
import { supabase } from './supabase';

const VIDEO_BUCKET = 'interview-videos';

const INTERVIEW_SELECT = `
  id,
  interview_name,
  caller_id,
  invited_member_id,
  job_id,
  job_title,
  company_name,
  meeting_link,
  stage,
  interview_prompt,
  attendance,
  result,
  video_path,
  reminder_minutes,
  google_event_id,
  gmail_account_id,
  google_event_data,
  source,
  start_time,
  end_time,
  created_by,
  created_at,
  updated_at,
  caller:users!interviews_caller_id_fkey (
    id,
    username,
    user_id,
    email,
    profile:callers!callers_id_fkey (
      name,
      location,
      email,
      whatsapp_number,
      linkedin_url,
      freelancer_profile_url
    )
  ),
  invited_member:teammembers!interviews_invited_member_id_fkey (
    id,
    name,
    professional_title,
    email
  ),
  job:jobs!interviews_job_id_fkey (
    id,
    job_title,
    company_name,
    job_link
  )
`;

export function interviewJobTitle(interview) {
  return (
    String(interview?.job_title || '').trim() ||
    interview?.job?.job_title ||
    ''
  );
}

export function interviewCompanyName(interview) {
  return (
    String(interview?.company_name || '').trim() ||
    interview?.job?.company_name ||
    ''
  );
}

export function isGoogleCalendarInterview(interview) {
  return (
    interview?.source === 'google_calendar' ||
    Boolean(interview?.google_event_id)
  );
}

export function interviewOrganizerParts(interview) {
  const organizer = interview?.google_event_data?.organizer;
  if (!organizer || typeof organizer !== 'object') {
    return { name: '', email: '' };
  }
  return {
    name: String(organizer.displayName || '').trim(),
    email: String(organizer.email || '').trim(),
  };
}

export function interviewOrganizerLabel(interview) {
  const { name, email } = interviewOrganizerParts(interview);
  if (name && email) return `${name}(${email})`;
  return name || email;
}

export function interviewAttendeeLabels(interview) {
  const attendees = interview?.google_event_data?.attendees;
  if (!Array.isArray(attendees)) return [];
  return attendees
    .map((attendee) => {
      if (!attendee || typeof attendee !== 'object') return '';
      const name = String(attendee.displayName || '').trim();
      const email = String(attendee.email || '').trim();
      const base = name && email ? `${name}(${email})` : name || email;
      if (!base) return '';
      const status = String(attendee.responseStatus || '').trim();
      return status ? `${base} (${status})` : base;
    })
    .filter(Boolean);
}

export async function fetchCallers() {
  const { data, error } = await supabase
    .from('callers')
    .select(
      `
      id,
      name,
      location,
      email,
      whatsapp_number,
      linkedin_url,
      freelancer_profile_url,
      notes,
      active,
      user:users!callers_id_fkey (
        id,
        username,
        user_id,
        email,
        user_role,
        status
      )
    `,
    )
    .eq('active', true)
    .order('name');

  if (error) {
    // Fallback while callers profile columns are rolling out
    const fallback = await supabase
      .from('users')
      .select('id, username, user_id, email, user_role, status')
      .eq('user_role', 'caller')
      .eq('status', 'allowed')
      .order('username');
    if (fallback.error) throw error;
    return fallback.data || [];
  }

  return (data || [])
    .map((row) => ({
      id: row.id,
      name: row.name || row.user?.username || 'Caller',
      location: row.location || '',
      email: row.email || row.user?.email || '',
      whatsapp_number: row.whatsapp_number || '',
      linkedin_url: row.linkedin_url || '',
      freelancer_profile_url: row.freelancer_profile_url || '',
      notes: row.notes,
      active: row.active,
      username: row.user?.username || row.name || 'Caller',
      user_id: row.user?.user_id || '',
      user_role: row.user?.user_role || 'caller',
      status: row.user?.status || 'allowed',
    }))
    .filter((row) => row.status === 'allowed')
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function fetchTeamMembers() {
  const { data, error } = await supabase
    .from('teammembers')
    .select(
      'id, name, professional_title, email, phone_number, resume_file',
    )
    .order('name');

  if (error) throw error;
  return data || [];
}

export async function fetchJobs() {
  const first = await supabase
    .from('jobs')
    .select('id, job_title, company_name, job_link, job_description')
    .order('job_title');

  if (!first.error) {
    return (first.data || []).map((row) => ({ job_description: '', ...row }));
  }

  const message = String(first.error.message || '').toLowerCase();
  if (!message.includes('job_description') || !message.includes('column')) {
    throw first.error;
  }

  const fallback = await supabase
    .from('jobs')
    .select('id, job_title, company_name, job_link')
    .order('job_title');
  if (fallback.error) throw fallback.error;
  return (fallback.data || []).map((row) => ({ job_description: '', ...row }));
}

const OPTIONAL_INTERVIEW_COLUMNS = ['interview_prompt', 'attendance'];

function stripInterviewColumns(select, columns) {
  return columns.reduce(
    (next, column) => next.replace(new RegExp(`^\\s*${column},\\s*$`, 'm'), ''),
    select,
  );
}

function missingOptionalColumn(error) {
  const message = String(error?.message || error || '').toLowerCase();
  if (!message.includes('column')) return null;
  return (
    OPTIONAL_INTERVIEW_COLUMNS.find((column) => message.includes(column)) ||
    null
  );
}

function withOptionalDefaults(row) {
  return {
    interview_prompt: null,
    attendance: null,
    ...row,
  };
}

export async function fetchInterviews({ from, to, callerOnlyId } = {}) {
  async function run(select) {
    let query = supabase
      .from('interviews')
      .select(select)
      .order('start_time', { ascending: true });

    if (from) query = query.gte('start_time', from.toISOString());
    if (to) query = query.lte('start_time', to.toISOString());
    if (callerOnlyId) query = query.eq('caller_id', callerOnlyId);
    return query;
  }

  const omitted = [];
  let select = INTERVIEW_SELECT;
  for (let attempt = 0; attempt <= OPTIONAL_INTERVIEW_COLUMNS.length; attempt += 1) {
    const result = await run(select);
    if (!result.error) {
      return (result.data || []).map(withOptionalDefaults);
    }
    const column = missingOptionalColumn(result.error);
    if (!column || omitted.includes(column)) throw result.error;
    omitted.push(column);
    select = stripInterviewColumns(INTERVIEW_SELECT, omitted);
  }

  throw new Error('Failed to load interviews.');
}

export async function createInterview(payload) {
  const { data, error } = await supabase
    .from('interviews')
    .insert(payload)
    .select(INTERVIEW_SELECT)
    .single();

  if (error) throw error;
  return data;
}

/** Admin: pull team members' Google Calendar events into Schedule. */
export async function syncGoogleCalendar(options = {}) {
  return authJson('/api/calendar/sync', {
    method: 'POST',
    body: {
      daysBack: options.daysBack ?? 7,
      daysForward: options.daysForward ?? 60,
    },
  });
}

/** True when the scheduled interview end time is in the past. */
export function interviewHasConcluded(interview) {
  const end = new Date(interview?.end_time || 0).getTime();
  return Number.isFinite(end) && end > 0 && Date.now() >= end;
}

/** True when the scheduled interview start time has been reached. */
export function interviewHasStarted(interview) {
  const start = new Date(interview?.start_time || 0).getTime();
  return Number.isFinite(start) && start > 0 && Date.now() >= start;
}

export async function updateInterview(id, payload) {
  const next = payload || {};
  // Stage/caller/job enrichment may be edited before the session.
  // Result + video uploads stay locked until the interview has ended.
  const touchesResult = Object.prototype.hasOwnProperty.call(next, 'result');
  const touchesAttendance = Object.prototype.hasOwnProperty.call(
    next,
    'attendance',
  );
  const touchesVideo = Object.prototype.hasOwnProperty.call(next, 'video_path');
  const clearingVideo = touchesVideo && !String(next.video_path || '').trim();
  const addingResult =
    touchesResult || touchesAttendance || (touchesVideo && !clearingVideo);

  if (addingResult) {
    const { data: row, error: readError } = await supabase
      .from('interviews')
      .select('id, end_time')
      .eq('id', id)
      .single();
    if (readError) throw readError;
    if (!interviewHasConcluded(row)) {
      throw new Error(
        'Interview results can only be added after the interview session has concluded.',
      );
    }
  }

  const omitted = [];
  let select = INTERVIEW_SELECT;
  let body = payload;
  for (let attempt = 0; attempt <= OPTIONAL_INTERVIEW_COLUMNS.length; attempt += 1) {
    const { data, error } = await supabase
      .from('interviews')
      .update(body)
      .eq('id', id)
      .select(select)
      .single();

    if (!error) return withOptionalDefaults(data);
    const column = missingOptionalColumn(error);
    if (!column || omitted.includes(column)) throw error;
    if (Object.prototype.hasOwnProperty.call(body, column)) {
      const file =
        column === 'attendance'
          ? 'supabase/add_interview_attendance.sql'
          : 'supabase/add_interview_prompt.sql';
      throw new Error(
        `${column} column is missing. Run ${file} in Supabase.`,
      );
    }
    omitted.push(column);
    select = stripInterviewColumns(INTERVIEW_SELECT, omitted);
  }

  throw new Error('Failed to update interview.');
}

export async function deleteInterview(id) {
  const { error } = await supabase.from('interviews').delete().eq('id', id);
  if (error) throw error;
}

function sanitizeVideoName(filename = 'recording.mp4') {
  const safe = filename.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/_+/g, '_');
  return safe || 'recording.mp4';
}

/**
 * Upload interview video to Google Drive, then store the Drive file URL in
 * interviews.video_path. onProgress receives 0-100.
 */
export async function uploadInterviewVideo(
  interviewId,
  file,
  previousPath = '',
  onProgress,
) {
  if (!interviewId || !file) {
    throw new Error('Interview and video file are required.');
  }

  const { data: interviewRow, error: interviewError } = await supabase
    .from('interviews')
    .select('id, end_time, caller_id')
    .eq('id', interviewId)
    .single();
  if (interviewError) throw interviewError;
  if (!interviewHasConcluded(interviewRow)) {
    throw new Error(
      'Interview results can only be added after the interview session has concluded.',
    );
  }

  const { mimeType } = validateInterviewVideoFile(file);
  onProgress?.(1);

  const completed = await uploadFileViaDriveProxy({
    interviewId,
    file,
    mimeType,
    filename: sanitizeVideoName(file.name),
    previousVideoPath: previousPath,
    onProgress: (percent) => {
      onProgress?.(Math.min(97, Math.max(1, percent)));
    },
  });

  const updated = await updateInterview(interviewId, {
    video_path: completed.fileUrl,
  });
  onProgress?.(100);

  // Clean up legacy Supabase storage paths if replacing an old upload
  if (previousPath && !isDriveVideoPath(previousPath)) {
    await supabase.storage.from(VIDEO_BUCKET).remove([previousPath]);
  }

  return updated;
}

export async function clearInterviewVideo(interviewId, path) {
  if (path) {
    if (isDriveVideoPath(path) && extractDriveFileId(path)) {
      await deleteDriveVideo({ interviewId, videoPath: path });
    } else {
      await supabase.storage.from(VIDEO_BUCKET).remove([path]);
    }
  }
  return updateInterview(interviewId, { video_path: '' });
}

export async function getInterviewVideoPlayback(interviewId, path) {
  if (!path) return null;

  if (isDriveVideoPath(path)) {
    const data = await getDriveWatchPayload({ interviewId, videoPath: path });
    // Prefer authenticated stream proxy so private Drive files play in-app.
    return {
      kind: 'drive',
      url: data.streamUrl || '',
      streamUrl: data.streamUrl,
      previewUrl: '',
      fileUrl: data.fileUrl,
    };
  }

  const { data, error } = await supabase.storage
    .from(VIDEO_BUCKET)
    .createSignedUrl(path, 3600);
  if (error) throw error;
  return {
    kind: 'storage',
    url: data?.signedUrl || null,
  };
}

/** @deprecated use getInterviewVideoPlayback */
export async function getInterviewVideoSignedUrl(path, expiresIn = 3600) {
  if (!path) return null;
  if (isDriveVideoPath(path)) {
    const data = await getDriveWatchPayload({ videoPath: path });
    return data.streamUrl || data.previewUrl;
  }
  const { data, error } = await supabase.storage
    .from(VIDEO_BUCKET)
    .createSignedUrl(path, expiresIn);
  if (error) throw error;
  return data?.signedUrl || null;
}

export async function downloadInterviewVideo(
  path,
  filename = 'interview-video.mp4',
  interviewId = '',
) {
  if (!path) throw new Error('No video available.');

  if (isDriveVideoPath(path)) {
    await downloadDriveVideo({ interviewId, videoPath: path, filename });
    return;
  }

  const { data, error } = await supabase.storage.from(VIDEO_BUCKET).download(path);
  if (error) throw error;

  const url = URL.createObjectURL(data);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
