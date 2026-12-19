import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import UserMenu from '../../components/dashboard/UserMenu';
import { DeleteButton, EditButton } from '../../components/ui/ActionButtons';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import { useAuth } from '../../context/AuthContext';
import {
  formatDisplayDate,
  formatTimeBySetting,
  loadCalendarSettings,
} from '../../lib/calendarSettings';
import { fetchDriveStatus, startDriveConnect } from '../../lib/driveVideoApi';
import {
  DEFAULT_INTERVIEW_STAGE,
  INTERVIEW_STAGES,
} from '../../lib/interviewStages';
import {
  clearInterviewVideo,
  deleteInterview,
  downloadInterviewVideo,
  fetchCallers,
  fetchInterviews,
  fetchTeamMembers,
  getInterviewVideoPlayback,
  interviewCompanyName,
  interviewHasConcluded,
  interviewJobTitle,
  updateInterview,
  uploadInterviewVideo,
} from '../../lib/interviewsApi';
import {
  buildMemberColorMap,
  getCallerColor,
  getMemberColor,
} from '../../lib/callerColors';
import {
  canEditWorkspace,
  interviewCallerScopeId,
  isCallerRole,
  isTeamMemberRole,
} from '../../lib/roles';
import './ReportPage.css';

const VIDEO_ACCEPT = 'video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov';

function DonutChart({ slices, activeId, onHover }) {
  const total = slices.reduce((sum, slice) => sum + slice.value, 0);
  const radius = 78;
  const circumference = 2 * Math.PI * radius;
  const activeSlice = slices.find((slice) => slice.id === activeId);
  let offset = 0;

  return (
    <svg
      className="report-donut"
      viewBox="0 0 220 220"
      role="img"
      aria-label="Interviews by profile"
    >
      <circle
        cx="110"
        cy="110"
        r={radius}
        fill="none"
        stroke="#e2e8f0"
        strokeWidth="22"
      />
      {slices.map((slice) => {
        const length = total ? (slice.value / total) * circumference : 0;
        const isActive = !activeId || slice.id === activeId;
        const circle = (
          <circle
            key={slice.id}
            className={`report-donut__slice${slice.id === activeId ? ' is-active' : ''}`}
            cx="110"
            cy="110"
            r={radius}
            fill="none"
            stroke={slice.color}
            strokeWidth={slice.id === activeId ? 30 : 22}
            strokeDasharray={`${length} ${circumference - length}`}
            strokeDashoffset={-offset}
            transform="rotate(-90 110 110)"
            opacity={isActive ? 1 : 0.28}
            onMouseEnter={() => onHover?.(slice.id)}
            onMouseLeave={() => onHover?.('')}
          />
        );
        offset += length;
        return circle;
      })}
      <text x="110" y="104" textAnchor="middle" className="report-donut__total">
        {activeSlice ? activeSlice.value : total}
      </text>
      <text x="110" y="128" textAnchor="middle" className="report-donut__label">
        {activeSlice
          ? activeSlice.name.length > 18
            ? `${activeSlice.name.slice(0, 16)}…`
            : activeSlice.name
          : 'interviews'}
      </text>
    </svg>
  );
}

function ProfileDonut({ stats, memberColors }) {
  const [activeId, setActiveId] = useState('');
  const slices = stats.map((profileStat) => ({
    id: profileStat.id,
    name: profileStat.name,
    value: profileStat.count,
    color: getMemberColor(profileStat.id, memberColors).soft,
  }));

  return (
    <div className="report-profile-chart">
      <DonutChart slices={slices} activeId={activeId} onHover={setActiveId} />
      <ul>
        {stats.map((profileStat) => {
          const color = getMemberColor(profileStat.id, memberColors);
          return (
            <li
              key={profileStat.id}
              className={activeId === profileStat.id ? 'is-active' : ''}
              onMouseEnter={() => setActiveId(profileStat.id)}
              onMouseLeave={() => setActiveId('')}
            >
              <span style={{ background: color.soft }} />
              <strong>{profileStat.name}</strong>
              <b>{profileStat.count}</b>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function sameInterviewProcess(current, other) {
  const currentMember = current.invited_member_id || current.invited_member?.id;
  const otherMember = other.invited_member_id || other.invited_member?.id;
  if (currentMember && otherMember && currentMember !== otherMember) return false;
  if (current.job_id && other.job_id && current.job_id !== other.job_id) {
    return false;
  }
  return Boolean(
    (currentMember && otherMember) || (current.job_id && other.job_id),
  );
}

function callerRates(items, interviews) {
  const concluded = items.filter((item) => interviewHasConcluded(item));
  const marked = concluded.filter(
    (item) => item.attendance === 'join' || item.attendance === 'miss',
  );
  const joined = marked.filter((item) => item.attendance === 'join').length;
  const completed = concluded.filter((item) => {
    const stage = item.stage || '';
    if (stage === 'Onboarding' || stage === 'Final Decision and Job Offer') {
      return true;
    }
    return interviews.some(
      (other) =>
        other.id !== item.id &&
        (other.stage === 'Onboarding' ||
          other.stage === 'Final Decision and Job Offer') &&
        sameInterviewProcess(item, other),
    );
  }).length;
  const nextRound = concluded.filter((item) => {
    const index = INTERVIEW_STAGES.indexOf(item.stage || DEFAULT_INTERVIEW_STAGE);
    const next =
      index >= 0 && index < INTERVIEW_STAGES.length - 1
        ? INTERVIEW_STAGES[index + 1]
        : '';
    if (!next) return false;
    return interviews.some(
      (other) =>
        other.id !== item.id &&
        other.stage === next &&
        sameInterviewProcess(item, other),
    );
  }).length;
  const rounds = concluded.length;
  return {
    attendance: marked.length ? Math.round((joined / marked.length) * 100) : 0,
    nextRound: rounds ? Math.round((nextRound / rounds) * 100) : 0,
    completion: rounds ? Math.round((completed / rounds) * 100) : 0,
  };
}

const RESULTS_PAGE_SIZE = 10;

function visibleResultPages(current, total) {
  if (total <= 7) {
    return Array.from({ length: total }, (_, index) => index + 1);
  }
  const start = Math.max(1, Math.min(current - 2, total - 4));
  const end = Math.min(total, start + 4);
  return Array.from({ length: end - start + 1 }, (_, index) => start + index);
}

function interviewDateKey(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function ReportPage() {
  const { profile } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const canEdit = canEditWorkspace(profile?.user_role);
  const isCaller = isCallerRole(profile?.user_role);
  const isTeamMember = isTeamMemberRole(profile?.user_role);
  const callerScopeId = interviewCallerScopeId(profile);
  const showCallerFilter = !callerScopeId;
  const settings = useMemo(() => loadCalendarSettings(), []);
  const fileInputs = useRef({});
  const driveJustConnected = useRef(false);

  const [interviews, setInterviews] = useState([]);
  const [callers, setCallers] = useState([]);
  const [teamMembers, setTeamMembers] = useState([]);
  const [callerFilter, setCallerFilter] = useState('all');
  const [memberFilter, setMemberFilter] = useState('all');
  const [stageFilter, setStageFilter] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState(() => interviewDateKey(new Date()));
  const [search, setSearch] = useState('');
  const [reportTab, setReportTab] = useState('analytics');
  const [analyticsFrom, setAnalyticsFrom] = useState('');
  const [analyticsTo, setAnalyticsTo] = useState(() =>
    interviewDateKey(new Date()),
  );
  const [profileFrom, setProfileFrom] = useState('');
  const [profileTo, setProfileTo] = useState(() => interviewDateKey(new Date()));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [driveConfigured, setDriveConfigured] = useState(true);
  const [driveBusy, setDriveBusy] = useState(false);
  const [savingId, setSavingId] = useState('');
  const [videoBusyId, setVideoBusyId] = useState('');
  const [uploadProgress, setUploadProgress] = useState({});
  const [preview, setPreview] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [editingResultId, setEditingResultId] = useState('');
  const [deletingId, setDeletingId] = useState('');
  const [resultsPage, setResultsPage] = useState(1);

  const loadData = useCallback(async () => {
    if (!profile) return;
    setLoading(true);
    setError('');
    try {
      const loadDirectory = !callerScopeId;
      const [interviewRows, callerRows, memberRows, drive] = await Promise.all([
        fetchInterviews({
          callerOnlyId: callerScopeId || undefined,
        }),
        loadDirectory ? fetchCallers() : Promise.resolve([]),
        loadDirectory ? fetchTeamMembers() : Promise.resolve([]),
        fetchDriveStatus().catch(() => ({ configured: false })),
      ]);
      setInterviews(interviewRows);
      setCallers(callerRows);
      setTeamMembers(memberRows);
      if (!driveJustConnected.current) {
        setDriveConfigured(Boolean(drive?.configured));
      }
    } catch (err) {
      setError(err.message || 'Failed to load report data.');
    } finally {
      setLoading(false);
    }
  }, [profile, callerScopeId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (searchParams.get('drive_connected')) {
      driveJustConnected.current = true;
      setStatus('Google Drive connected. You can upload interview videos.');
      setDriveConfigured(true);
      navigate('/dashboard/report', { replace: true });
      fetchDriveStatus()
        .then((drive) => setDriveConfigured(Boolean(drive?.configured)))
        .catch(() => setDriveConfigured(true));
      return;
    }
    const driveError = searchParams.get('drive_error');
    if (driveError) {
      setError(decodeURIComponent(driveError));
      navigate('/dashboard/report', { replace: true });
    }
  }, [searchParams, navigate]);

  async function handleConnectDrive() {
    setDriveBusy(true);
    setError('');
    try {
      sessionStorage.setItem('drive_oauth_return', '/dashboard/report');
      const authUrl = await startDriveConnect();
      window.location.assign(authUrl);
    } catch (err) {
      setError(err.message || 'Failed to start Google Drive connection.');
      setDriveBusy(false);
    }
  }

  const filterCallers = useMemo(() => {
    if (callers.length) return callers;
    const map = new Map();
    for (const item of interviews) {
      if (!item.caller?.id) continue;
      map.set(item.caller.id, {
        id: item.caller.id,
        username: item.caller.profile?.name || item.caller.username,
        name: item.caller.profile?.name || item.caller.username,
      });
    }
    return [...map.values()];
  }, [callers, interviews]);

  const filterMembers = useMemo(() => {
    if (teamMembers.length) return teamMembers;
    const map = new Map();
    for (const item of interviews) {
      if (!item.invited_member?.id) continue;
      map.set(item.invited_member.id, {
        id: item.invited_member.id,
        name: item.invited_member.name,
      });
    }
    return [...map.values()];
  }, [teamMembers, interviews]);

  const memberColors = useMemo(
    () => buildMemberColorMap(filterMembers),
    [filterMembers],
  );

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return interviews.filter((item) => {
      // Results appear only after the scheduled session has ended.
      if (!interviewHasConcluded(item)) return false;
      if (callerFilter !== 'all' && item.caller_id !== callerFilter) return false;
      if (memberFilter !== 'all' && item.invited_member_id !== memberFilter) {
        return false;
      }
      if (stageFilter !== 'all' && item.stage !== stageFilter) return false;
      const dateKey = interviewDateKey(item.start_time);
      if (fromDate && dateKey < fromDate) return false;
      if (toDate && dateKey > toDate) return false;
      if (!q) return true;
      return (
        item.interview_name?.toLowerCase().includes(q) ||
        interviewJobTitle(item).toLowerCase().includes(q) ||
        interviewCompanyName(item).toLowerCase().includes(q) ||
        item.caller?.username?.toLowerCase().includes(q) ||
        item.invited_member?.name?.toLowerCase().includes(q)
      );
    });
  }, [
    interviews,
    callerFilter,
    memberFilter,
    stageFilter,
    fromDate,
    toDate,
    search,
  ]);

  const resultsPageCount = Math.max(
    1,
    Math.ceil(rows.length / RESULTS_PAGE_SIZE),
  );
  const currentResultsPage = Math.min(resultsPage, resultsPageCount);
  const pagedRows = rows.slice(
    (currentResultsPage - 1) * RESULTS_PAGE_SIZE,
    currentResultsPage * RESULTS_PAGE_SIZE,
  );

  useEffect(() => {
    setResultsPage(1);
  }, [callerFilter, memberFilter, stageFilter, fromDate, toDate, search]);

  const analyticsPeriodRows = useMemo(() => {
    return interviews.filter((item) => {
      const dateKey = interviewDateKey(item.start_time);
      if (analyticsFrom && dateKey < analyticsFrom) return false;
      if (analyticsTo && dateKey > analyticsTo) return false;
      return true;
    });
  }, [interviews, analyticsFrom, analyticsTo]);

  const callerRateSeries = useMemo(() => {
    const callerMap = new Map();
    if (callerScopeId) {
      callerMap.set(callerScopeId, {
        id: callerScopeId,
        name:
          filterCallers.find((caller) => caller.id === callerScopeId)?.name ||
          'Caller',
      });
    } else {
      for (const caller of filterCallers) {
        if (!caller?.id) continue;
        callerMap.set(caller.id, {
          id: caller.id,
          name: caller.name || caller.username || 'Caller',
        });
      }
      for (const item of interviews) {
        if (!item.caller_id || callerMap.has(item.caller_id)) continue;
        callerMap.set(item.caller_id, {
          id: item.caller_id,
          name:
            item.caller?.profile?.name || item.caller?.username || 'Caller',
        });
      }
    }
    return [...callerMap.values()]
      .map((caller) => {
        const items = analyticsPeriodRows.filter(
          (item) => item.caller_id === caller.id,
        );
        return {
          id: caller.id,
          name: caller.name,
          color: getCallerColor(caller.id).soft,
          ...callerRates(items, interviews),
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [
    analyticsPeriodRows,
    interviews,
    filterCallers,
    callerScopeId,
  ]);

  const callerChartData = useMemo(
    () => [
      {
        metric: 'Attendance rate',
        ...Object.fromEntries(
          callerRateSeries.map((caller) => [caller.id, caller.attendance]),
        ),
      },
      {
        metric: 'Next-round rate',
        ...Object.fromEntries(
          callerRateSeries.map((caller) => [caller.id, caller.nextRound]),
        ),
      },
      {
        metric: 'Completion rate',
        ...Object.fromEntries(
          callerRateSeries.map((caller) => [caller.id, caller.completion]),
        ),
      },
    ],
    [callerRateSeries],
  );

  const callerStageRows = useMemo(() => {
    return callerRateSeries.map((caller) => {
      const counts = Object.fromEntries(
        INTERVIEW_STAGES.map((stage) => [stage, 0]),
      );
      for (const item of analyticsPeriodRows) {
        if (item.caller_id !== caller.id) continue;
        const stage = INTERVIEW_STAGES.includes(item.stage)
          ? item.stage
          : DEFAULT_INTERVIEW_STAGE;
        counts[stage] += 1;
      }
      return {
        id: caller.id,
        name: caller.name,
        color: caller.color,
        counts,
      };
    });
  }, [callerRateSeries, analyticsPeriodRows]);

  const profileStats = useMemo(() => {
    const counts = new Map();
    for (const member of filterMembers) {
      if (!member?.id) continue;
      counts.set(member.id, {
        id: member.id,
        name: member.name || 'Profile',
        count: 0,
      });
    }
    for (const item of interviews) {
      const dateKey = interviewDateKey(item.start_time);
      if (profileFrom && dateKey < profileFrom) continue;
      if (profileTo && dateKey > profileTo) continue;
      const id = item.invited_member_id || item.invited_member?.id;
      if (!id) continue;
      const current = counts.get(id) || {
        id,
        name: item.invited_member?.name || 'Profile',
        count: 0,
      };
      current.count += 1;
      counts.set(id, current);
    }
    return [...counts.values()]
      .filter((profileStat) => profileStat.count > 0)
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [interviews, filterMembers, profileFrom, profileTo]);

  async function patchInterview(item, payload) {
    if (!interviewHasConcluded(item)) {
      setError(
        'Interview results can only be added after the interview session has concluded.',
      );
      return;
    }
    setSavingId(item.id);
    setError('');
    try {
      const updated = await updateInterview(item.id, payload);
      setInterviews((current) =>
        current.map((row) => (row.id === item.id ? updated : row)),
      );
    } catch (err) {
      setError(err.message || 'Failed to update interview result.');
    } finally {
      setSavingId('');
    }
  }

  async function handleVideoUpload(item, file) {
    if (!file) return;
    if (!canUploadVideo(item)) {
      setError(
        interviewHasConcluded(item)
          ? 'You cannot upload a video for this interview.'
          : 'Interview results can only be added after the interview session has concluded.',
      );
      return;
    }
    const name = (file.name || '').toLowerCase();
    const allowedExt =
      name.endsWith('.mp4') || name.endsWith('.webm') || name.endsWith('.mov');
    const allowedMime = ['video/mp4', 'video/webm', 'video/quicktime'].includes(
      file.type,
    );
    if (!allowedMime && !allowedExt) {
      setError('Please choose an MP4, WebM, or MOV video.');
      return;
    }

    setVideoBusyId(item.id);
    setUploadProgress((current) => ({ ...current, [item.id]: 0 }));
    setError('');
    try {
      const updated = await uploadInterviewVideo(
        item.id,
        file,
        item.video_path,
        (percent) => {
          setUploadProgress((current) => ({
            ...current,
            [item.id]: percent,
          }));
        },
      );
      setInterviews((current) =>
        current.map((row) => (row.id === item.id ? updated : row)),
      );
      setStatus('Interview video uploaded.');
    } catch (err) {
      setError(err.message || 'Failed to upload interview video.');
    } finally {
      setVideoBusyId('');
      setUploadProgress((current) => {
        const next = { ...current };
        delete next[item.id];
        return next;
      });
    }
  }

  async function handleWatch(item) {
    setVideoBusyId(item.id);
    setError('');
    try {
      const playback = await getInterviewVideoPlayback(
        item.id,
        item.video_path,
      );
      if (!playback) throw new Error('Video is not available.');
      setPreview({
        title: item.interview_name,
        kind: playback.kind,
        url: playback.url || playback.streamUrl || '',
        previewUrl: playback.previewUrl || '',
      });
    } catch (err) {
      setError(err.message || 'Failed to open video.');
    } finally {
      setVideoBusyId('');
    }
  }

  async function handleDownload(item) {
    setVideoBusyId(item.id);
    setError('');
    try {
      const safe = (item.interview_name || 'interview')
        .replace(/[^a-zA-Z0-9._-]+/g, '_')
        .slice(0, 60);
      await downloadInterviewVideo(
        item.video_path,
        `${safe}.mp4`,
        item.id,
      );
    } catch (err) {
      setError(err.message || 'Failed to download video.');
    } finally {
      setVideoBusyId('');
    }
  }

  async function confirmDeleteResult() {
    const item = deleteTarget;
    if (!item) return;
    setDeletingId(item.id);
    setError('');
    try {
      if (item.video_path) {
        try {
          await clearInterviewVideo(item.id, item.video_path);
        } catch {
          // Still delete the interview row if Drive cleanup fails.
        }
      }
      await deleteInterview(item.id);
      setInterviews((current) => current.filter((row) => row.id !== item.id));
      setDeleteTarget(null);
      setStatus(`Deleted interview result “${item.interview_name}”.`);
    } catch (err) {
      setError(err.message || 'Failed to delete interview result.');
      setDeleteTarget(null);
    } finally {
      setDeletingId('');
    }
  }

  function canUploadVideo(item) {
    // Only the assigned caller may upload, and only after the interview ends.
    if (!isCaller || item.caller_id !== profile?.id) return false;
    return interviewHasConcluded(item);
  }

  function canWatchVideo(item) {
    if (canEdit || isTeamMember) return true;
    // Assigned caller can watch their own uploaded recording.
    return isCaller && item?.caller_id === profile?.id;
  }

  function canDownloadVideo() {
    return canEdit || isTeamMember;
  }

  function canDeleteResult() {
    return canEdit;
  }

  function canEditStage(item) {
    return canEdit && interviewHasConcluded(item);
  }

  function canEditOutcome(item) {
    return canEdit && interviewHasConcluded(item);
  }

  return (
    <div className="report-page">
      <header className="report-page__header">
        <div>
          <h1>Analysis</h1>
          <p>
            {isTeamMember
              ? 'View interview stages, results, and recordings (read-only).'
              : 'Review interview stages, results, and recordings. Results and videos can only be added after the interview session has concluded.'}
          </p>
        </div>
        <UserMenu />
      </header>

      {error ? <div className="report-page__error">{error}</div> : null}
      {status ? <div className="report-page__status">{status}</div> : null}

      {!driveConfigured && canEdit ? (
        <div className="report-page__error">
          Google Drive is not connected.{' '}
          <button
            type="button"
            className="report-video-btn report-video-btn--primary"
            disabled={driveBusy}
            onClick={handleConnectDrive}
          >
            {driveBusy ? 'Redirecting…' : 'Connect Google Drive'}
          </button>
        </div>
      ) : null}

      <div className="report-page__body">
        <div className="report-tabs" role="tablist" aria-label="Report views">
          <button
            type="button"
            role="tab"
            aria-selected={reportTab === 'analytics'}
            className={`report-tabs__tab${reportTab === 'analytics' ? ' is-active' : ''}`}
            onClick={() => setReportTab('analytics')}
          >
            Analytics
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={reportTab === 'record'}
            className={`report-tabs__tab${reportTab === 'record' ? ' is-active' : ''}`}
            onClick={() => setReportTab('record')}
          >
            Record
          </button>
        </div>

        {reportTab === 'record' ? (
        <div className="report-filters report-filters--top" aria-label="Report filters">
          <label className="report-field">
            <span>From</span>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
            />
          </label>
          <label className="report-field">
            <span>To</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
            />
          </label>
          <label className="report-field report-field--search">
            <span>Search</span>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Name, job, caller..."
            />
          </label>

          {showCallerFilter ? (
            <label className="report-field">
              <span>Caller</span>
              <select
                value={callerFilter}
                onChange={(e) => setCallerFilter(e.target.value)}
              >
                <option value="all">All callers</option>
                {filterCallers.map((caller) => (
                  <option key={caller.id} value={caller.id}>
                    {caller.name || caller.username}
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          <label className="report-field">
            <span>Invited team member</span>
            <select
              value={memberFilter}
              onChange={(e) => setMemberFilter(e.target.value)}
            >
              <option value="all">All members</option>
              {filterMembers.map((member) => (
                <option key={member.id} value={member.id}>
                  {member.name}
                </option>
              ))}
            </select>
          </label>

          <label className="report-field">
            <span>Stage</span>
            <select
              value={stageFilter}
              onChange={(e) => setStageFilter(e.target.value)}
            >
              <option value="all">All stages</option>
              {INTERVIEW_STAGES.map((stage) => (
                <option key={stage} value={stage}>
                  {stage}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            className="report-filters__reset"
            onClick={() => {
              setCallerFilter('all');
              setMemberFilter('all');
              setStageFilter('all');
              setFromDate('');
              setToDate(interviewDateKey(new Date()));
              setSearch('');
            }}
          >
            Reset
          </button>
        </div>
        ) : null}

        {reportTab === 'analytics' ? (
          <section className="report-analytics" aria-label="Analytics">
            <section className="report-performance" aria-label="Profile analysis">
              <div className="report-performance__head">
                <h2>Profile analysis</h2>
                <p>Interview invitations for each profile.</p>
              </div>
              <div
                className="report-filters report-filters--panel report-filters--profile"
                aria-label="Profile analysis dates"
              >
                <label className="report-field">
                  <span>From</span>
                  <input
                    type="date"
                    value={profileFrom}
                    onChange={(e) => setProfileFrom(e.target.value)}
                  />
                </label>
                <label className="report-field">
                  <span>To</span>
                  <input
                    type="date"
                    value={profileTo}
                    onChange={(e) => setProfileTo(e.target.value)}
                  />
                </label>
              </div>
              {profileStats.length === 0 ? (
                <p className="report-analytics__hint">
                  No profile invitations in this period.
                </p>
              ) : (
                <ProfileDonut stats={profileStats} memberColors={memberColors} />
              )}
            </section>

            <section className="report-performance" aria-label="Caller analysis">
              <div className="report-performance__head">
                <h2>Caller analysis</h2>
                <p>
                  Attendance, next-round, and completion rates for each caller.
                </p>
              </div>
              <div
                className="report-filters report-filters--panel"
                aria-label="Caller analysis dates"
              >
                <label className="report-field">
                  <span>From</span>
                  <input
                    type="date"
                    value={analyticsFrom}
                    onChange={(e) => setAnalyticsFrom(e.target.value)}
                  />
                </label>
                <label className="report-field">
                  <span>To</span>
                  <input
                    type="date"
                    value={analyticsTo}
                    onChange={(e) => setAnalyticsTo(e.target.value)}
                  />
                </label>
              </div>
              {callerRateSeries.length === 0 ? (
                <p className="report-analytics__hint">No callers to show.</p>
              ) : (
                <div className="report-caller-chart">
                  <ResponsiveContainer width="100%" height={360}>
                    <BarChart
                      data={callerChartData}
                      margin={{ top: 8, right: 8, left: 0, bottom: 4 }}
                      barCategoryGap="18%"
                      barGap={2}
                    >
                      <CartesianGrid strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="metric" tick={{ fill: '#334155', fontSize: 12 }} />
                      <YAxis
                        domain={[0, 100]}
                        tickFormatter={(value) => `${value}%`}
                        tick={{ fill: '#64748b', fontSize: 12 }}
                      />
                      <Tooltip formatter={(value) => `${value}%`} />
                      <Legend wrapperStyle={{ paddingTop: 8 }} />
                      {callerRateSeries.map((caller) => (
                        <Bar
                          key={caller.id}
                          dataKey={caller.id}
                          name={caller.name}
                          fill={caller.color}
                          radius={[3, 3, 0, 0]}
                          isAnimationActive={false}
                        />
                      ))}
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
              {callerStageRows.length > 0 ? (
                <div className="report-stage-table-wrap">
                  <table className="report-stage-table">
                    <thead>
                      <tr>
                        <th>Caller</th>
                        {INTERVIEW_STAGES.map((stage) => (
                          <th key={stage}>{stage}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {callerStageRows.map((row) => (
                        <tr key={row.id} style={{ color: row.color }}>
                          <td>{row.name}</td>
                          {INTERVIEW_STAGES.map((stage) => (
                            <td key={stage}>{row.counts[stage]}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </section>
          </section>
        ) : null}

        {reportTab === 'record' ? (
        <section className="report-table-panel" aria-label="Interview results">
          <div className="report-table-panel__toolbar">
            <div>
              <h2>Interview results</h2>
              <p>
                {loading
                  ? 'Loading...'
                  : `${rows.length} interview${rows.length === 1 ? '' : 's'}`}
              </p>
            </div>
            {rows.length > 0 ? (
              <div className="report-pagination">
                <p>
                  Showing {(currentResultsPage - 1) * RESULTS_PAGE_SIZE + 1}–
                  {Math.min(
                    currentResultsPage * RESULTS_PAGE_SIZE,
                    rows.length,
                  )}{' '}
                  of {rows.length}
                </p>
                <div className="report-pagination__controls">
                  <button
                    type="button"
                    className="report-pagination__arrow"
                    disabled={currentResultsPage <= 1}
                    aria-label="Previous page"
                    onClick={() => setResultsPage(currentResultsPage - 1)}
                  >
                    ‹
                  </button>
                  {visibleResultPages(currentResultsPage, resultsPageCount).map(
                    (page) => (
                      <button
                        key={page}
                        type="button"
                        className={
                          page === currentResultsPage ? 'is-active' : ''
                        }
                        onClick={() => setResultsPage(page)}
                      >
                        {page}
                      </button>
                    ),
                  )}
                  <button
                    type="button"
                    className="report-pagination__arrow"
                    disabled={currentResultsPage >= resultsPageCount}
                    aria-label="Next page"
                    onClick={() => setResultsPage(currentResultsPage + 1)}
                  >
                    ›
                  </button>
                </div>
              </div>
            ) : null}
          </div>

          <div className="report-table-wrap">
            <table className="report-table">
              <thead>
                <tr>
                  <th>Interview</th>
                  <th>Date / Time</th>
                  <th>Job</th>
                  <th>Caller</th>
                  <th>Invited member</th>
                  <th>Stage</th>
                  <th>Attendance</th>
                  <th>Result</th>
                  <th>Video</th>
                </tr>
              </thead>
              <tbody>
                {!loading && rows.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="report-table__empty">
                      No concluded interview results yet. Sessions appear here
                      after their end time.
                    </td>
                  </tr>
                ) : null}
                {pagedRows.map((item) => {
                  const start = new Date(item.start_time);
                  const end = new Date(item.end_time);
                  const busy =
                    savingId === item.id ||
                    videoBusyId === item.id ||
                    deletingId === item.id;
                  const hasVideo = Boolean(item.video_path);
                  const progress = uploadProgress[item.id];
                  const editing = editingResultId === item.id;
                  return (
                    <tr key={item.id}>
                      <td>
                        <strong>{item.interview_name}</strong>
                      </td>
                      <td>
                        <div>
                          {formatDisplayDate(
                            start,
                            settings.dateFormat,
                            settings.timeZone,
                          )}
                        </div>
                        <span className="report-table__muted">
                          {formatTimeBySetting(
                            start,
                            settings.timeFormat,
                            settings.timeZone,
                          )}
                          {' – '}
                          {formatTimeBySetting(
                            end,
                            settings.timeFormat,
                            settings.timeZone,
                          )}
                        </span>
                      </td>
                      <td>
                        <div>{interviewJobTitle(item) || '—'}</div>
                        <span className="report-table__muted">
                          {interviewCompanyName(item) || ''}
                        </span>
                      </td>
                      <td>
                        {item.caller?.profile?.name ||
                          item.caller?.username ||
                          '—'}
                      </td>
                      <td>{item.invited_member?.name || '—'}</td>
                      <td>
                        {canEditStage(item) && editing ? (
                          <select
                            className="report-inline-select"
                            value={item.stage || DEFAULT_INTERVIEW_STAGE}
                            disabled={busy}
                            onChange={(e) =>
                              patchInterview(item, { stage: e.target.value })
                            }
                          >
                            {INTERVIEW_STAGES.map((stage) => (
                              <option key={stage} value={stage}>
                                {stage}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <div>
                            <div>{item.stage || DEFAULT_INTERVIEW_STAGE}</div>
                            {!interviewHasConcluded(item) ? (
                              <span className="report-table__muted">
                                Locked until session ends
                              </span>
                            ) : null}
                          </div>
                        )}
                      </td>
                      <td>
                        {canEditOutcome(item) && editing ? (
                          <select
                            className={`report-inline-select report-inline-select--attendance${
                              item.attendance === 'join'
                                ? ' is-join'
                                : item.attendance === 'miss'
                                  ? ' is-miss'
                                  : ''
                            }`}
                            value={item.attendance || ''}
                            disabled={busy}
                            onChange={(e) =>
                              patchInterview(item, {
                                attendance: e.target.value || null,
                              })
                            }
                          >
                            <option value="">Unknown</option>
                            <option value="join">Join</option>
                            <option value="miss">Miss</option>
                          </select>
                        ) : (
                          <div>
                            <div>
                              {item.attendance === 'join'
                                ? 'Join'
                                : item.attendance === 'miss'
                                  ? 'Miss'
                                  : '—'}
                            </div>
                            {!interviewHasConcluded(item) ? (
                              <span className="report-table__muted">
                                Locked until session ends
                              </span>
                            ) : null}
                          </div>
                        )}
                      </td>
                      <td>
                        {canEditOutcome(item) && editing ? (
                          <select
                            className={`report-inline-select report-inline-select--result${
                              item.result === 'pass'
                                ? ' is-pass'
                                : item.result === 'fail'
                                  ? ' is-fail'
                                  : ''
                            }`}
                            value={item.result || ''}
                            disabled={busy}
                            onChange={(e) =>
                              patchInterview(item, {
                                result: e.target.value || null,
                              })
                            }
                          >
                            <option value="">Unknown</option>
                            <option value="pass">Pass</option>
                            <option value="fail">Fail</option>
                          </select>
                        ) : (
                          <div>
                            <div>
                              {item.result === 'pass'
                                ? 'Pass'
                                : item.result === 'fail'
                                  ? 'Fail'
                                  : '—'}
                            </div>
                            {!interviewHasConcluded(item) ? (
                              <span className="report-table__muted">
                                Locked until session ends
                              </span>
                            ) : null}
                          </div>
                        )}
                      </td>
                      <td>
                        <div className="report-video-actions">
                          {hasVideo && canWatchVideo(item) ? (
                            <button
                              type="button"
                              className="report-video-btn"
                              disabled={busy}
                              onClick={() => handleWatch(item)}
                            >
                              Watch
                            </button>
                          ) : null}

                          {!hasVideo &&
                          progress == null &&
                          !canUploadVideo(item) ? (
                            <span className="report-table__muted">
                              {interviewHasConcluded(item)
                                ? 'No video'
                                : 'Locked until session ends'}
                            </span>
                          ) : null}

                          {hasVideo && canDownloadVideo() ? (
                            <button
                              type="button"
                              className="report-video-btn"
                              disabled={busy}
                              onClick={() => handleDownload(item)}
                            >
                              Download
                            </button>
                          ) : null}

                          {canUploadVideo(item) ? (
                            <>
                              <input
                                ref={(el) => {
                                  fileInputs.current[item.id] = el;
                                }}
                                type="file"
                                accept={VIDEO_ACCEPT}
                                hidden
                                onChange={(e) => {
                                  const file = e.target.files?.[0];
                                  e.target.value = '';
                                  handleVideoUpload(item, file);
                                }}
                              />
                              <button
                                type="button"
                                className="report-video-btn report-video-btn--primary"
                                disabled={busy}
                                onClick={() =>
                                  fileInputs.current[item.id]?.click()
                                }
                              >
                                {progress != null
                                  ? `Uploading ${progress}%`
                                  : hasVideo
                                    ? 'Replace'
                                    : 'Upload'}
                              </button>
                            </>
                          ) : null}

                          {canEditStage(item) || canEditOutcome(item) ? (
                            <EditButton
                              iconOnly
                              label={editing ? 'Done' : 'Edit'}
                              disabled={busy}
                              onClick={() =>
                                setEditingResultId(editing ? '' : item.id)
                              }
                            />
                          ) : null}

                          {canDeleteResult() ? (
                            <DeleteButton
                              iconOnly
                              disabled={busy}
                              onClick={() => setDeleteTarget(item)}
                            />
                          ) : null}

                          {progress != null ? (
                            <div
                              className="report-video-progress"
                              role="progressbar"
                              aria-valuenow={progress}
                              aria-valuemin={0}
                              aria-valuemax={100}
                            >
                              <span style={{ width: `${progress}%` }} />
                            </div>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
        ) : null}
      </div>

      {preview ? (
        <div
          className="report-video-modal-backdrop"
          onClick={() => setPreview(null)}
        >
          <div
            className="report-video-modal"
            role="dialog"
            aria-modal="true"
            aria-label={preview.title}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="report-video-modal__head">
              <strong>{preview.title}</strong>
              <button
                type="button"
                className="report-video-modal__close"
                onClick={() => setPreview(null)}
              >
                ×
              </button>
            </div>
            <video
              src={preview.url || preview.streamUrl || ''}
              controls
              autoPlay
              className="report-video-player"
            />
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete interview result?"
        message={
          deleteTarget
            ? `Delete “${deleteTarget.interview_name}” from Interview results? Any uploaded video will also be removed. This cannot be undone.`
            : ''
        }
        confirmLabel="Delete result"
        busy={Boolean(deleteTarget && deletingId === deleteTarget.id)}
        onConfirm={confirmDeleteResult}
        onCancel={() => {
          if (!deletingId) setDeleteTarget(null);
        }}
      />
    </div>
  );
}

export default ReportPage;
