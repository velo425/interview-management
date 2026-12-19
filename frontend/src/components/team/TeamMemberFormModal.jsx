import { useEffect, useState } from 'react';
import { parseResumeFile } from '../../lib/resumeParseApi';
import './TeamModals.css';

const EMPTY = {
  name: '',
  professional_title: '',
  email: '',
  phone_number: '',
  city: '',
  state: '',
  zipcode: '',
  address: '',
  date_of_birth: '',
  linkedin_url: '',
  ssn_last4: '',
};

function memberToForm(member) {
  return {
    name: member?.name || '',
    professional_title: member?.professional_title || '',
    email: member?.email || '',
    phone_number: member?.phone_number || '',
    city: member?.city || '',
    state: member?.state || '',
    zipcode: member?.zipcode || '',
    address: member?.address || '',
    date_of_birth: member?.date_of_birth || '',
    linkedin_url: member?.linkedin_url || '',
    ssn_last4: member?.ssn_last4 || '',
  };
}

function TeamMemberFormModal({ open, member = null, onClose, onSubmit }) {
  const isEdit = Boolean(member?.id);
  const [form, setForm] = useState(EMPTY);
  const [resumeFile, setResumeFile] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [error, setError] = useState('');
  const [importNote, setImportNote] = useState('');

  useEffect(() => {
    if (!open) return;
    setForm(member ? memberToForm(member) : EMPTY);
    setResumeFile(null);
    setError('');
    setImportNote('');
    setSubmitting(false);
    setParsing(false);
  }, [open, member]);

  if (!open) return null;

  function updateField(key, value) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function handleResumeSelected(file) {
    setResumeFile(file || null);
    setError('');
    setImportNote('');
    if (!file) return;

    setParsing(true);
    try {
      const data = await parseResumeFile(file);
      setForm((current) => ({
        ...current,
        name: data.name || current.name,
        professional_title: data.professional_title || current.professional_title,
        email: data.email || current.email,
        phone_number: data.phone_number || current.phone_number,
        city: data.city || current.city,
        state: data.state || current.state,
        zipcode: data.zipcode || current.zipcode,
        address: data.address || current.address,
        linkedin_url: data.linkedin_url || current.linkedin_url,
      }));
      setImportNote(
        'Filled available fields from the resume, including city and state. Review and edit before saving.',
      );
    } catch (err) {
      setError(err.message || 'Could not import fields from that resume.');
    } finally {
      setParsing(false);
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');

    if (!form.name.trim() || !form.email.trim()) {
      setError('Name and email are required.');
      return;
    }

    const ssnLast4 = form.ssn_last4.trim();
    if (ssnLast4 && !/^\d{4}$/.test(ssnLast4)) {
      setError('SSN must be the last 4 digits.');
      return;
    }

    setSubmitting(true);
    try {
      const city = form.city.trim();
      const state = form.state.trim();
      const payload = {
        name: form.name.trim(),
        professional_title: form.professional_title.trim(),
        email: form.email.trim(),
        phone_number: form.phone_number.trim(),
        city,
        state,
        zipcode: form.zipcode.trim(),
        address: form.address.trim(),
        date_of_birth: form.date_of_birth || null,
        linkedin_url: form.linkedin_url.trim(),
        ssn_last4: ssnLast4,
      };
      if (!isEdit) payload.resume_file = '';
      await onSubmit({
        member: payload,
        resumeFile,
      });
      onClose();
    } catch (err) {
      setError(err.message || 'Could not save team member.');
    } finally {
      setSubmitting(false);
    }
  }

  const busy = submitting || parsing;

  return (
    <div className="team-modal-backdrop" onClick={busy ? undefined : onClose}>
      <div
        className="team-modal team-modal--wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="team-member-form-title"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id="team-member-form-title">
          {isEdit ? 'Edit profile' : 'Add profile'}
        </h2>
        <p className="team-modal__hint">
          {isEdit
            ? 'Update this member. A new resume replaces the current file.'
            : 'Enter details manually, or import a resume to autofill the form.'}
        </p>

        <form className="team-form" onSubmit={handleSubmit}>
          {error ? <div className="team-error">{error}</div> : null}
          {importNote ? <div className="team-success">{importNote}</div> : null}

          <div className="team-form__grid">
            <div className="team-field team-field--full">
              <span>Resume</span>
              <div className="team-file">
                <input
                  type="file"
                  accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
                  onChange={(e) =>
                    handleResumeSelected(e.target.files?.[0] || null)
                  }
                  disabled={busy}
                />
                <small>
                  PDF, DOCX, or TXT up to 10MB. Import fills name, title, email,
                  phone, city, and state when found. You can still edit
                  everything manually.
                </small>
                {resumeFile ? (
                  <small className="team-file__selected">
                    Selected: {resumeFile.name}
                    {parsing ? ' — importing…' : ''}
                  </small>
                ) : null}
              </div>
            </div>

            <label className="team-field">
              <span>Name *</span>
              <input
                value={form.name}
                onChange={(e) => updateField('name', e.target.value)}
                required
                disabled={busy}
              />
            </label>
            <label className="team-field">
              <span>Professional title</span>
              <input
                value={form.professional_title}
                onChange={(e) => updateField('professional_title', e.target.value)}
                disabled={busy}
              />
            </label>
            <label className="team-field">
              <span>Email *</span>
              <input
                type="email"
                value={form.email}
                onChange={(e) => updateField('email', e.target.value)}
                required
                disabled={busy}
              />
            </label>
            <label className="team-field">
              <span>Phone number</span>
              <input
                value={form.phone_number}
                onChange={(e) => updateField('phone_number', e.target.value)}
                disabled={busy}
              />
            </label>

            <div className="team-form__place team-field--full">
              <label className="team-field">
                <span>City</span>
                <input
                  value={form.city}
                  onChange={(e) => updateField('city', e.target.value)}
                  disabled={busy}
                />
              </label>
              <label className="team-field">
                <span>State</span>
                <input
                  value={form.state}
                  onChange={(e) => updateField('state', e.target.value)}
                  disabled={busy}
                />
              </label>
              <label className="team-field">
                <span>Zipcode</span>
                <input
                  value={form.zipcode}
                  onChange={(e) => updateField('zipcode', e.target.value)}
                  disabled={busy}
                />
              </label>
            </div>

            <label className="team-field team-field--full">
              <span>Full address</span>
              <input
                value={form.address}
                onChange={(e) => updateField('address', e.target.value)}
                disabled={busy}
              />
            </label>

            <label className="team-field">
              <span>Date of birth</span>
              <input
                type="date"
                value={form.date_of_birth}
                onChange={(e) => updateField('date_of_birth', e.target.value)}
                disabled={busy}
              />
            </label>
            <label className="team-field">
              <span>LinkedIn URL</span>
              <input
                type="url"
                value={form.linkedin_url}
                onChange={(e) => updateField('linkedin_url', e.target.value)}
                placeholder="https://www.linkedin.com/in/..."
                disabled={busy}
              />
            </label>
            <label className="team-field">
              <span>Last 4 digits of SSN</span>
              <input
                value={form.ssn_last4}
                onChange={(e) =>
                  updateField('ssn_last4', e.target.value.replace(/\D/g, '').slice(0, 4))
                }
                inputMode="numeric"
                maxLength={4}
                placeholder="1234"
                disabled={busy}
              />
            </label>
          </div>

          <div className="team-actions">
            <button
              type="button"
              className="team-btn-ghost"
              onClick={onClose}
              disabled={busy}
            >
              Cancel
            </button>
            <button type="submit" className="team-btn-primary" disabled={busy}>
              {submitting
                ? 'Saving...'
                : parsing
                  ? 'Importing...'
                  : isEdit
                    ? 'Save changes'
                    : 'Add member'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default TeamMemberFormModal;
