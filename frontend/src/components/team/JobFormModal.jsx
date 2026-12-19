import { useEffect, useState } from 'react';
import './TeamModals.css';

const EMPTY = {
  job_link: '',
  job_title: '',
  company_name: '',
  job_description: '',
};

function jobToForm(job) {
  return {
    job_link: job?.job_link || '',
    job_title: job?.job_title || '',
    company_name: job?.company_name || '',
    job_description: job?.job_description || '',
  };
}

function JobFormModal({ open, job = null, onClose, onSubmit }) {
  const isEdit = Boolean(job?.id);
  const [form, setForm] = useState(EMPTY);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setForm(job ? jobToForm(job) : EMPTY);
    setError('');
    setSubmitting(false);
  }, [open, job]);

  if (!open) return null;

  function updateField(key, value) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');

    if (!form.job_link.trim()) {
      setError('Job link is required.');
      return;
    }

    try {
      const parsed = new URL(form.job_link.trim());
      if (!['http:', 'https:'].includes(parsed.protocol)) {
        setError('Job link must be an http or https URL.');
        return;
      }
    } catch {
      setError('Enter a valid job link URL.');
      return;
    }

    if (!form.job_title.trim() || !form.company_name.trim()) {
      setError('Job title and company are required.');
      return;
    }

    setSubmitting(true);
    try {
      await onSubmit({
        job_link: form.job_link.trim(),
        job_title: form.job_title.trim(),
        company_name: form.company_name.trim(),
        job_description: form.job_description.trim(),
      });
      onClose();
    } catch (err) {
      setError(err.message || 'Could not save job.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="team-modal-backdrop" onClick={submitting ? undefined : onClose}>
      <div
        className="team-modal team-modal--wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="job-form-title"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id="job-form-title">{isEdit ? 'Edit job' : 'Add job'}</h2>
        <p className="team-modal__hint">
          {isEdit
            ? 'Update this job and its description.'
            : 'Add a job and paste the job description.'}
        </p>

        <form className="team-form" onSubmit={handleSubmit}>
          {error ? <div className="team-error">{error}</div> : null}

          <div className="team-form__grid">
            <label className="team-field team-field--full">
              <span>Job link *</span>
              <input
                type="url"
                value={form.job_link}
                onChange={(e) => updateField('job_link', e.target.value)}
                placeholder="https://..."
                required
                disabled={submitting}
              />
            </label>

            <label className="team-field">
              <span>Job title *</span>
              <input
                value={form.job_title}
                onChange={(e) => updateField('job_title', e.target.value)}
                required
                disabled={submitting}
              />
            </label>
            <label className="team-field">
              <span>Company *</span>
              <input
                value={form.company_name}
                onChange={(e) => updateField('company_name', e.target.value)}
                required
                disabled={submitting}
              />
            </label>

            <label className="team-field team-field--full">
              <span>Job description</span>
              <textarea
                className="team-field__description"
                value={form.job_description}
                onChange={(e) => updateField('job_description', e.target.value)}
                placeholder="Paste the job description"
                disabled={submitting}
              />
            </label>
          </div>

          <div className="team-actions">
            <button
              type="button"
              className="team-btn-ghost"
              onClick={onClose}
              disabled={submitting}
            >
              Cancel
            </button>
            <button type="submit" className="team-btn-primary" disabled={submitting}>
              {submitting ? 'Saving...' : isEdit ? 'Save changes' : 'Add job'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default JobFormModal;
