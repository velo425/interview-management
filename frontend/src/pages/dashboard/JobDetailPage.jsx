import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import UserMenu from '../../components/dashboard/UserMenu';
import {
  buildJobFactDisplay,
  parseJobDescription,
} from '../../lib/jobDescription';
import { fetchJobById } from '../../lib/teamApi';
import './TeamDetailPages.css';

function JobDetailPage() {
  const { jobId } = useParams();
  const navigate = useNavigate();
  const [job, setJob] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    async function load() {
      setLoading(true);
      setError('');
      try {
        const row = await fetchJobById(jobId);
        if (active) setJob(row);
      } catch (err) {
        if (active) setError(err.message || 'Failed to load job.');
      } finally {
        if (active) setLoading(false);
      }
    }

    load();
    return () => {
      active = false;
    };
  }, [jobId]);

  const facts = useMemo(
    () => buildJobFactDisplay(job?.job_description),
    [job?.job_description],
  );
  const blocks = useMemo(
    () => parseJobDescription(job?.job_description),
    [job?.job_description],
  );

  return (
    <div className="team-detail team-detail--job">
      <header className="team-detail__header">
        <div>
          <button
            type="button"
            className="team-detail__back"
            onClick={() => navigate('/dashboard/jobs')}
          >
            ← Back to jobs
          </button>
        </div>
        <UserMenu />
      </header>

      {error ? <div className="team-detail__error">{error}</div> : null}
      {loading ? <div className="team-detail__status">Loading...</div> : null}

      {!loading && job ? (
        <article className="job-detail">
          <header className="job-detail__head">
            <h2>{job.job_title}</h2>
            <p>{job.company_name}</p>
            {job.job_link ? (
              <a href={job.job_link} target="_blank" rel="noreferrer">
                {job.job_link}
              </a>
            ) : null}
          </header>

          {facts.location || facts.chips.length ? (
            <div className="job-detail__facts">
              {facts.location ? (
                <p className="job-detail__location">
                  <svg
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                    focusable="false"
                  >
                    <path
                      d="M12 21s7-5.4 7-11a7 7 0 1 0-14 0c0 5.6 7 11 7 11Z"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                    />
                    <circle
                      cx="12"
                      cy="10"
                      r="2.2"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                    />
                  </svg>
                  <span>{facts.location}</span>
                </p>
              ) : null}
              {facts.chips.length ? (
                <div className="job-detail__chips">
                  {facts.chips.map((chip) => (
                    <span
                      key={chip.key}
                      className={`job-detail__chip job-detail__chip--${chip.key}`}
                    >
                      {chip.label}
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          <section className="job-detail__description">
            <h3>Job description</h3>
            {blocks.length ? (
              blocks.map((block, index) => {
                if (block.type === 'heading') {
                  return <h4 key={`${block.text}-${index}`}>{block.text}</h4>;
                }
                if (block.type === 'list') {
                  return (
                    <ul key={`list-${index}`}>
                      {block.items.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  );
                }
                if (block.type === 'skills') {
                  return (
                    <div key={`skills-${index}`} className="job-detail__skills">
                      {block.items.map((item) => (
                        <span key={item} className="job-detail__skill">
                          {item}
                        </span>
                      ))}
                    </div>
                  );
                }
                return <p key={`p-${index}`}>{block.text}</p>;
              })
            ) : (
              <p className="job-detail__empty">No job description yet.</p>
            )}
          </section>
        </article>
      ) : null}

      {!loading && !job && !error ? (
        <div className="team-detail__status">
          Job not found. <Link to="/dashboard/jobs">Return to jobs</Link>
        </div>
      ) : null}
    </div>
  );
}

export default JobDetailPage;
