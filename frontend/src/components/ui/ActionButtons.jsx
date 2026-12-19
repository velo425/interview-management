import './ActionButtons.css';

function PencilIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M4 20h4.2L19.4 8.8a1.8 1.8 0 0 0 0-2.5l-1.7-1.7a1.8 1.8 0 0 0-2.5 0L4 15.8V20z"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <path d="M13.2 6.2l4.6 4.6" stroke="currentColor" strokeWidth="1.7" />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M5 7h14M9 7V5h6v2M8 7l.8 12h6.4L16 7"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function EditButton({
  onClick,
  disabled = false,
  children = 'Edit',
  type = 'button',
  iconOnly = false,
  label,
}) {
  const text = label || (typeof children === 'string' ? children : 'Edit');
  return (
    <button
      type={type}
      className={`action-btn action-btn--edit${iconOnly ? ' action-btn--icon' : ''}`}
      onClick={onClick}
      disabled={disabled}
      aria-label={iconOnly ? text : undefined}
      title={iconOnly ? text : undefined}
    >
      <PencilIcon />
      {iconOnly ? null : children}
    </button>
  );
}

export function DeleteButton({
  onClick,
  disabled = false,
  children = 'Delete',
  type = 'button',
  iconOnly = false,
  label,
}) {
  const text = label || (typeof children === 'string' ? children : 'Delete');
  return (
    <button
      type={type}
      className={`action-btn action-btn--delete${iconOnly ? ' action-btn--icon' : ''}`}
      onClick={onClick}
      disabled={disabled}
      aria-label={iconOnly ? text : undefined}
      title={iconOnly ? text : undefined}
    >
      <TrashIcon />
      {iconOnly ? null : children}
    </button>
  );
}
