import { useCallback, useEffect, useMemo, useState } from 'react';
import UserMenu from '../../components/dashboard/UserMenu';
import { useAuth } from '../../context/AuthContext';
import {
  fetchCallerRates,
  fetchPayments,
  fetchTimeRequests,
  formatMinutes,
  formatMoney,
  localDateKey,
  recordPayment,
  updateCallerRate,
} from '../../lib/payrollApi';
import './PayrollPage.css';

function monthRange() {
  const now = new Date();
  const from = new Date(now.getFullYear(), now.getMonth(), 1);
  const to = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  return { from: localDateKey(from), to: localDateKey(to) };
}

function inRange(dateKey, from, to) {
  if (!dateKey) return false;
  if (from && dateKey < from) return false;
  if (to && dateKey > to) return false;
  return true;
}

function PayrollPage() {
  const { profile } = useAuth();
  const initialRange = useMemo(() => monthRange(), []);

  const [fromDate, setFromDate] = useState(initialRange.from);
  const [toDate, setToDate] = useState(initialRange.to);
  const [callerFilter, setCallerFilter] = useState('all');
  const [callers, setCallers] = useState([]);
  const [requests, setRequests] = useState([]);
  const [payments, setPayments] = useState([]);
  const [rateDrafts, setRateDrafts] = useState({});
  const [paymentForm, setPaymentForm] = useState({
    callerId: '',
    amount: '',
    paidOn: localDateKey(new Date()),
    note: '',
  });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');

  const loadData = useCallback(async () => {
    if (!profile) return;
    setLoading(true);
    setError('');
    try {
      const [callerRows, requestRows, paymentRows] = await Promise.all([
        fetchCallerRates(),
        fetchTimeRequests(),
        fetchPayments(),
      ]);
      const visibleCallers = callerRows.filter((caller) => caller.active);
      setCallers(visibleCallers);
      setRequests(requestRows);
      setPayments(paymentRows);
      setRateDrafts(
        Object.fromEntries(
          visibleCallers.map((caller) => [caller.id, String(caller.hourly_rate)]),
        ),
      );
    } catch (err) {
      setError(err.message || 'Failed to load payroll.');
    } finally {
      setLoading(false);
    }
  }, [profile]);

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

  const analysisRequests = useMemo(() => {
    return requests.filter((request) => {
      if (callerFilter !== 'all' && request.caller_id !== callerFilter) {
        return false;
      }
      return inRange(request.work_date, fromDate, toDate);
    });
  }, [requests, callerFilter, fromDate, toDate]);

  const analysisPending = analysisRequests.filter(
    (request) => request.status === 'pending',
  );
  const analysisApproved = analysisRequests.filter(
    (request) => request.status === 'approved',
  );

  const visiblePayments = useMemo(() => {
    return payments.filter((payment) => {
      if (callerFilter !== 'all' && payment.caller_id !== callerFilter) {
        return false;
      }
      return inRange(payment.paid_on, fromDate, toDate);
    });
  }, [payments, callerFilter, fromDate, toDate]);

  const summary = useMemo(() => {
    const pendingMinutesTotal = analysisPending.reduce(
      (sum, request) => sum + (request.requested_minutes || 0),
      0,
    );
    const approvedMinutesTotal = analysisApproved.reduce(
      (sum, request) => sum + (request.approved_minutes || 0),
      0,
    );
    const spend = analysisApproved.reduce((sum, request) => {
      return (
        sum + ((request.approved_minutes || 0) / 60) * callerRate(request.caller_id)
      );
    }, 0);
    return {
      workMinutes: pendingMinutesTotal + approvedMinutesTotal,
      pendingMinutes: pendingMinutesTotal,
      pendingCount: analysisPending.length,
      approvedMinutes: approvedMinutesTotal,
      approvedCount: analysisApproved.length,
      spend,
    };
  }, [analysisPending, analysisApproved, callerRate]);

  const paymentRows = useMemo(() => {
    const ids = new Set([
      ...callers.map((caller) => caller.id),
      ...analysisApproved.map((request) => request.caller_id),
    ]);
    return [...ids]
      .filter((id) => callerFilter === 'all' || id === callerFilter)
      .map((callerId) => {
        const caller = callers.find((item) => item.id === callerId);
        const approved = analysisApproved.filter(
          (request) => request.caller_id === callerId,
        );
        const minutes = approved.reduce(
          (sum, request) => sum + (request.approved_minutes || 0),
          0,
        );
        const rate = caller?.hourly_rate || 0;
        const earned = (minutes / 60) * rate;
        const paid = visiblePayments
          .filter((payment) => payment.caller_id === callerId)
          .reduce((sum, payment) => sum + payment.amount, 0);
        return {
          callerId,
          name: caller?.name || callerName(callerId),
          rate,
          interviews: approved.length,
          minutes,
          earned,
          paid,
          pending: Math.max(0, earned - paid),
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [
    callers,
    analysisApproved,
    visiblePayments,
    callerFilter,
    callerName,
  ]);

  const dailyRows = useMemo(() => {
    const map = new Map();
    for (const request of analysisApproved) {
      const key = `${request.work_date}|${request.caller_id}`;
      const current = map.get(key) || {
        date: request.work_date,
        callerId: request.caller_id,
        interviews: 0,
        minutes: 0,
      };
      current.interviews += 1;
      current.minutes += request.approved_minutes || 0;
      map.set(key, current);
    }
    return [...map.values()].sort((a, b) => b.date.localeCompare(a.date));
  }, [analysisApproved]);

  const paidByDate = useMemo(() => {
    const map = new Map();
    for (const payment of visiblePayments) {
      const current = map.get(payment.paid_on) || {
        date: payment.paid_on,
        amount: 0,
        items: [],
      };
      current.amount += payment.amount;
      current.items.push(payment);
      map.set(payment.paid_on, current);
    }
    return [...map.values()].sort((a, b) => b.date.localeCompare(a.date));
  }, [visiblePayments]);

  async function handleSaveRate(callerId) {
    setBusy(true);
    setError('');
    try {
      await updateCallerRate(callerId, rateDrafts[callerId]);
      setStatus('Caller rate saved.');
      await loadData();
    } catch (err) {
      setError(err.message || 'Could not save the caller rate.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRecordPayment(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setStatus('');
    try {
      await recordPayment({
        callerId: paymentForm.callerId,
        amount: paymentForm.amount,
        paidOn: paymentForm.paidOn,
        note: paymentForm.note,
        createdBy: profile.id,
      });
      setPaymentForm((current) => ({ ...current, amount: '', note: '' }));
      setStatus('Payment recorded.');
      await loadData();
    } catch (err) {
      setError(err.message || 'Could not record the payment.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="payroll-page">
      <header className="payroll-page__header">
        <div>
          <h1>Payroll</h1>
          <p>Track approved pay by caller and date.</p>
        </div>
        <UserMenu />
      </header>

      {error ? <div className="payroll-page__error">{error}</div> : null}
      {status ? <div className="payroll-page__status">{status}</div> : null}
      {loading ? <p className="payroll-empty">Loading...</p> : null}

      <div className="payroll-filters">
        <label>
          <span>From</span>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
          />
        </label>
        <label>
          <span>To</span>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
          />
        </label>
        <label>
          <span>Caller</span>
          <select
            value={callerFilter}
            onChange={(e) => setCallerFilter(e.target.value)}
          >
            <option value="all">All callers</option>
            {callers.map((caller) => (
              <option key={caller.id} value={caller.id}>
                {caller.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="payroll-cards">
        <article>
          <span>Interview caller work</span>
          <strong>{formatMinutes(summary.workMinutes)}</strong>
        </article>
        <article>
          <span>Pending time approval</span>
          <strong>
            {formatMinutes(summary.pendingMinutes)} · {summary.pendingCount}{' '}
            requests
          </strong>
        </article>
        <article>
          <span>Approved interview work</span>
          <strong>
            {formatMinutes(summary.approvedMinutes)} · {summary.approvedCount}{' '}
            interviews
          </strong>
        </article>
        <article>
          <span>Approved interview spend</span>
          <strong>{formatMoney(summary.spend)}</strong>
        </article>
      </div>

      <section className="payroll-panel">
        <div className="payroll-panel__head">
          <h2>Approved time by day</h2>
          <p>Approved hours and interview counts recorded for each day.</p>
        </div>
        {dailyRows.length === 0 ? (
          <p className="payroll-empty">
            No approved interview time in this range.
          </p>
        ) : (
          <table className="payroll-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Caller</th>
                <th>Interviews</th>
                <th>Approved time</th>
              </tr>
            </thead>
            <tbody>
              {dailyRows.map((row) => (
                <tr key={`${row.date}-${row.callerId}`}>
                  <td>{row.date}</td>
                  <td>{callerName(row.callerId)}</td>
                  <td>{row.interviews}</td>
                  <td>{formatMinutes(row.minutes)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="payroll-panel">
        <div className="payroll-panel__head">
          <h2>Payment analysis</h2>
          <p>Pay is approved hours multiplied by each caller’s rate.</p>
        </div>
        <table className="payroll-table">
          <thead>
            <tr>
              <th>Caller</th>
              <th>Rate</th>
              <th>Approved time</th>
              <th>Earned</th>
              <th>Paid</th>
              <th>Pending payment</th>
            </tr>
          </thead>
          <tbody>
            {paymentRows.length === 0 ? (
              <tr>
                <td colSpan={6}>No callers to show.</td>
              </tr>
            ) : (
              paymentRows.map((row) => (
                <tr key={row.callerId}>
                  <td>{row.name}</td>
                  <td>
                    <span className="payroll-rate">
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={rateDrafts[row.callerId] ?? ''}
                        onChange={(e) =>
                          setRateDrafts((current) => ({
                            ...current,
                            [row.callerId]: e.target.value,
                          }))
                        }
                      />
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleSaveRate(row.callerId)}
                      >
                        Save
                      </button>
                    </span>
                  </td>
                  <td>
                    {formatMinutes(row.minutes)} · {row.interviews}
                  </td>
                  <td>{formatMoney(row.earned)}</td>
                  <td>{formatMoney(row.paid)}</td>
                  <td>{formatMoney(row.pending)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>

        <form className="payroll-pay" onSubmit={handleRecordPayment}>
          <label>
            <span>Caller</span>
            <select
              value={paymentForm.callerId}
              onChange={(e) =>
                setPaymentForm((current) => ({
                  ...current,
                  callerId: e.target.value,
                }))
              }
              required
            >
              <option value="">Select caller</option>
              {callers.map((caller) => (
                <option key={caller.id} value={caller.id}>
                  {caller.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Amount</span>
            <input
              type="number"
              min="0.01"
              step="0.01"
              value={paymentForm.amount}
              onChange={(e) =>
                setPaymentForm((current) => ({
                  ...current,
                  amount: e.target.value,
                }))
              }
              required
            />
          </label>
          <label>
            <span>Paid on</span>
            <input
              type="date"
              value={paymentForm.paidOn}
              onChange={(e) =>
                setPaymentForm((current) => ({
                  ...current,
                  paidOn: e.target.value,
                }))
              }
              required
            />
          </label>
          <label>
            <span>Note</span>
            <input
              value={paymentForm.note}
              onChange={(e) =>
                setPaymentForm((current) => ({
                  ...current,
                  note: e.target.value,
                }))
              }
            />
          </label>
          <button type="submit" disabled={busy}>
            Record payment
          </button>
        </form>

        <h3>Paid by date</h3>
        {paidByDate.length === 0 ? (
          <p className="payroll-empty">
            No payments recorded in this date range.
          </p>
        ) : (
          <table className="payroll-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Caller</th>
                <th>Amount</th>
                <th>Note</th>
              </tr>
            </thead>
            <tbody>
              {paidByDate.flatMap((group) =>
                group.items.map((payment) => (
                  <tr key={payment.id}>
                    <td>{payment.paid_on}</td>
                    <td>{callerName(payment.caller_id)}</td>
                    <td>{formatMoney(payment.amount)}</td>
                    <td>{payment.note || '—'}</td>
                  </tr>
                )),
              )}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

export default PayrollPage;
