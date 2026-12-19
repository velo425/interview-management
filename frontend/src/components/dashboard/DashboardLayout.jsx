import { useEffect, useState } from 'react';
import { Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { NAV_ITEMS } from '../../lib/navigation';
import {
  fetchCallerHandledNotice,
  fetchPendingTimeRequestCount,
  markCallerTimeRequestsSeen,
} from '../../lib/payrollApi';
import { canEditWorkspace, isCallerRole } from '../../lib/roles';
import Sidebar from './Sidebar';
import './DashboardLayout.css';

const REPORT_PATH =
  NAV_ITEMS.find((item) => item.id === 'report')?.path || '/dashboard/requests';

function DashboardLayout() {
  const { profile } = useAuth();
  const navigate = useNavigate();
  const isAdmin = canEditWorkspace(profile?.user_role);
  const isCaller = isCallerRole(profile?.user_role);
  const [pendingCount, setPendingCount] = useState(0);
  const [callerNotice, setCallerNotice] = useState({
    handledCount: 0,
    replyCount: 0,
  });
  const [dismissed, setDismissed] = useState(false);
  const [callerDismissed, setCallerDismissed] = useState(false);

  useEffect(() => {
    if (!isAdmin && !isCaller) {
      setPendingCount(0);
      setCallerNotice({ handledCount: 0, replyCount: 0 });
      return undefined;
    }
    let cancelled = false;
    async function loadNotice() {
      try {
        if (isAdmin) {
          const count = await fetchPendingTimeRequestCount();
          if (!cancelled) setPendingCount(count);
        }
        if (isCaller) {
          const notice = await fetchCallerHandledNotice();
          if (!cancelled) setCallerNotice(notice);
        }
      } catch {
        if (!cancelled) {
          setPendingCount(0);
          setCallerNotice({ handledCount: 0, replyCount: 0 });
        }
      }
    }
    loadNotice();
    const timer = window.setInterval(loadNotice, 60000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [isAdmin, isCaller, profile?.id]);

  async function dismissCallerNotice() {
    setCallerDismissed(true);
    try {
      await markCallerTimeRequestsSeen();
    } catch {
      /* keep the local dismiss even if the seen flag cannot be saved */
    }
  }

  return (
    <div className="dashboard-shell">
      <Sidebar />
      <div className="dashboard-shell__main">
        {isAdmin && pendingCount > 0 && !dismissed ? (
          <div className="dashboard-notice" role="status">
            <p>
              {pendingCount} payroll time request
              {pendingCount === 1 ? '' : 's'} waiting for review.
            </p>
            <button type="button" onClick={() => navigate(REPORT_PATH)}>
              Review requests
            </button>
            <button
              type="button"
              onClick={() => setDismissed(true)}
              aria-label="Dismiss payroll notification"
            >
              Dismiss
            </button>
          </div>
        ) : null}
        {isCaller &&
        !callerDismissed &&
        (callerNotice.handledCount > 0 || callerNotice.replyCount > 0) ? (
          <div className="dashboard-notice" role="status">
            <p>
              {callerNotice.handledCount > 0
                ? `The admin handled ${callerNotice.handledCount} of your time request${
                    callerNotice.handledCount === 1 ? '' : 's'
                  }.`
                : 'The admin replied to your time request.'}
            </p>
            <button type="button" onClick={() => navigate(REPORT_PATH)}>
              View report
            </button>
            <button
              type="button"
              onClick={dismissCallerNotice}
              aria-label="Dismiss request notification"
            >
              Dismiss
            </button>
          </div>
        ) : null}
        <Outlet />
      </div>
    </div>
  );
}

export default DashboardLayout;
