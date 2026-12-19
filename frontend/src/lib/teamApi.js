import { supabase } from './supabase';

const MEMBER_SELECT =
  'id, name, professional_title, email, phone_number, city, state, zipcode, address, date_of_birth, linkedin_url, ssn_last4, resume_file, created_at, updated_at';

const MEMBER_SELECT_LEGACY =
  'id, name, professional_title, email, phone_number, resume_file, created_at, updated_at';

const PROFILE_COLUMNS = [
  'city',
  'state',
  'zipcode',
  'address',
  'date_of_birth',
  'linkedin_url',
  'ssn_last4',
];

function isMissingProfileColumn(error) {
  const message = String(error?.message || error || '').toLowerCase();
  return (
    message.includes('column') &&
    PROFILE_COLUMNS.some((column) => message.includes(column))
  );
}

function normalizeMember(row) {
  if (!row) return row;
  return {
    city: '',
    state: '',
    zipcode: '',
    address: '',
    date_of_birth: '',
    linkedin_url: '',
    ssn_last4: '',
    ...row,
  };
}

function missingProfileError() {
  return new Error(
    'Team profile columns are missing. Run supabase/add_team_member_profile_fields.sql in Supabase.',
  );
}

const JOB_SELECT =
  'id, job_title, company_name, job_link, job_description, created_at, updated_at';

const JOB_SELECT_LEGACY =
  'id, job_title, company_name, job_link, created_at, updated_at';

function isMissingJobDescription(error) {
  const message = String(error?.message || error || '').toLowerCase();
  return message.includes('job_description') && message.includes('column');
}

function normalizeJob(row) {
  if (!row) return row;
  return { job_description: '', ...row };
}

function missingJobDescriptionError() {
  return new Error(
    'Job description column is missing. Run supabase/job_description_only.sql in Supabase.',
  );
}

const RESUME_BUCKET = 'resumes';

export async function fetchTeamMembers() {
  const first = await supabase
    .from('teammembers')
    .select(MEMBER_SELECT)
    .order('name');

  if (!first.error) return (first.data || []).map(normalizeMember);
  if (!isMissingProfileColumn(first.error)) throw first.error;

  const fallback = await supabase
    .from('teammembers')
    .select(MEMBER_SELECT_LEGACY)
    .order('name');
  if (fallback.error) throw fallback.error;
  return (fallback.data || []).map(normalizeMember);
}

export async function fetchTeamMemberById(id) {
  const first = await supabase
    .from('teammembers')
    .select(MEMBER_SELECT)
    .eq('id', id)
    .single();

  if (!first.error) return normalizeMember(first.data);
  if (!isMissingProfileColumn(first.error)) throw first.error;

  const fallback = await supabase
    .from('teammembers')
    .select(MEMBER_SELECT_LEGACY)
    .eq('id', id)
    .single();
  if (fallback.error) throw fallback.error;
  return normalizeMember(fallback.data);
}

export async function createTeamMember(payload) {
  const { data, error } = await supabase
    .from('teammembers')
    .insert(payload)
    .select(MEMBER_SELECT)
    .single();

  if (!error) return normalizeMember(data);
  if (isMissingProfileColumn(error)) throw missingProfileError();
  throw error;
}

export async function updateTeamMember(id, payload) {
  const { data, error } = await supabase
    .from('teammembers')
    .update(payload)
    .eq('id', id)
    .select(MEMBER_SELECT)
    .single();

  if (!error) return normalizeMember(data);
  if (isMissingProfileColumn(error)) throw missingProfileError();
  throw error;
}

export async function deleteTeamMembers(ids) {
  if (!ids?.length) return;

  const members = await Promise.all(ids.map((id) => fetchTeamMemberById(id)));
  const resumePaths = members
    .map((member) => member.resume_file)
    .filter(Boolean);

  const { error } = await supabase.from('teammembers').delete().in('id', ids);
  if (error) throw error;

  if (resumePaths.length) {
    await supabase.storage.from(RESUME_BUCKET).remove(resumePaths);
  }
}

export async function uploadResume(memberId, file) {
  const extension = file.name.includes('.')
    ? file.name.slice(file.name.lastIndexOf('.'))
    : '';
  const safeName = file.name
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_+/g, '_');
  const path = `${memberId}/${Date.now()}-${safeName || `resume${extension}`}`;

  const { error: uploadError } = await supabase.storage
    .from(RESUME_BUCKET)
    .upload(path, file, {
      cacheControl: '3600',
      upsert: false,
      contentType: file.type || undefined,
    });

  if (uploadError) throw uploadError;

  const { data, error } = await supabase
    .from('teammembers')
    .update({ resume_file: path })
    .eq('id', memberId)
    .select(MEMBER_SELECT)
    .single();

  if (!error) return normalizeMember(data);
  if (!isMissingProfileColumn(error)) throw error;

  const fallback = await supabase
    .from('teammembers')
    .select(MEMBER_SELECT_LEGACY)
    .eq('id', memberId)
    .single();
  if (fallback.error) throw fallback.error;
  return normalizeMember(fallback.data);
}

export async function getResumeSignedUrl(path, expiresIn = 3600) {
  if (!path) return null;
  const { data, error } = await supabase.storage
    .from(RESUME_BUCKET)
    .createSignedUrl(path, expiresIn);

  if (error) throw error;
  return data?.signedUrl || null;
}

export async function fetchJobs() {
  const first = await supabase
    .from('jobs')
    .select(JOB_SELECT)
    .order('created_at', { ascending: false });

  if (!first.error) return (first.data || []).map(normalizeJob);
  if (!isMissingJobDescription(first.error)) throw first.error;

  const fallback = await supabase
    .from('jobs')
    .select(JOB_SELECT_LEGACY)
    .order('created_at', { ascending: false });
  if (fallback.error) throw fallback.error;
  return (fallback.data || []).map(normalizeJob);
}

export async function fetchJobById(id) {
  const first = await supabase
    .from('jobs')
    .select(JOB_SELECT)
    .eq('id', id)
    .single();

  if (!first.error) return normalizeJob(first.data);
  if (!isMissingJobDescription(first.error)) throw first.error;

  const fallback = await supabase
    .from('jobs')
    .select(JOB_SELECT_LEGACY)
    .eq('id', id)
    .single();
  if (fallback.error) throw fallback.error;
  return normalizeJob(fallback.data);
}

function normalizeJobKeyPart(value) {
  return String(value || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

/** Same title + company + link (case-insensitive) is treated as a duplicate. */
export function isSameJobPosting(a, b) {
  return (
    normalizeJobKeyPart(a?.job_title) === normalizeJobKeyPart(b?.job_title) &&
    normalizeJobKeyPart(a?.company_name) === normalizeJobKeyPart(b?.company_name) &&
    normalizeJobKeyPart(a?.job_link) === normalizeJobKeyPart(b?.job_link)
  );
}

export async function findDuplicateJob(payload) {
  const title = String(payload?.job_title || '').trim();
  const company = String(payload?.company_name || '').trim();
  if (!title || !company) return null;

  const first = await supabase
    .from('jobs')
    .select(JOB_SELECT)
    .ilike('job_title', title)
    .ilike('company_name', company);

  let rows = first.data;
  if (first.error) {
    if (!isMissingJobDescription(first.error)) throw first.error;
    const fallback = await supabase
      .from('jobs')
      .select(JOB_SELECT_LEGACY)
      .ilike('job_title', title)
      .ilike('company_name', company);
    if (fallback.error) throw fallback.error;
    rows = fallback.data;
  }

  return (rows || []).map(normalizeJob).find((row) => isSameJobPosting(row, payload)) || null;
}

export async function createJob(payload) {
  const duplicate = await findDuplicateJob(payload);
  if (duplicate) {
    throw new Error(
      `A job with the same title, company, and link already exists (“${duplicate.job_title}” at ${duplicate.company_name}).`,
    );
  }

  const { data, error } = await supabase
    .from('jobs')
    .insert(payload)
    .select(JOB_SELECT)
    .single();

  if (error) {
    if (isMissingJobDescription(error)) throw missingJobDescriptionError();
    if (
      error.code === '23505' ||
      /duplicate|unique/i.test(String(error.message || ''))
    ) {
      throw new Error(
        'A job with the same title, company, and link already exists.',
      );
    }
    throw error;
  }
  return normalizeJob(data);
}

export async function updateJob(id, payload) {
  const duplicate = await findDuplicateJob(payload);
  if (duplicate && duplicate.id !== id) {
    throw new Error(
      `A job with the same title, company, and link already exists (“${duplicate.job_title}” at ${duplicate.company_name}).`,
    );
  }

  const { data, error } = await supabase
    .from('jobs')
    .update(payload)
    .eq('id', id)
    .select(JOB_SELECT)
    .single();

  if (error) {
    if (isMissingJobDescription(error)) throw missingJobDescriptionError();
    if (
      error.code === '23505' ||
      /duplicate|unique/i.test(String(error.message || ''))
    ) {
      throw new Error(
        'A job with the same title, company, and link already exists.',
      );
    }
    throw error;
  }
  return normalizeJob(data);
}

export async function deleteJobs(ids) {
  if (!ids?.length) return;

  // Clear the job on linked interviews first so the job row can be deleted.
  const { error: unlinkError } = await supabase
    .from('interviews')
    .update({ job_id: null, job_title: '' })
    .in('job_id', ids);
  if (unlinkError) throw unlinkError;

  const { error } = await supabase.from('jobs').delete().in('id', ids);
  if (error) throw error;
}
