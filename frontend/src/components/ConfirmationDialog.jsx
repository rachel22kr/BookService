import { useEffect, useId, useRef } from 'react';

export default function ConfirmationDialog({
  title, children, option, cancel, confirm, confirmLabel, busy = false, pendingLabel, className = '', confirmClass = 'btn-primary',
}) {
  const id = useId();
  const dialog = useRef(null);
  const cancelButton = useRef(null);

  useEffect(() => {
    const previous = document.activeElement;
    const element = dialog.current;
    if (element.showModal) element.showModal();
    else element.setAttribute('open', '');
    cancelButton.current.focus();
    return () => {
      element.close?.();
      if (previous?.isConnected) previous.focus();
    };
  }, []);

  function dismiss(event) {
    event.preventDefault();
    if (!busy) cancel();
  }

  return <dialog ref={dialog} className={`confirmation-dialog ${className}`}
    aria-labelledby={`${id}-title`} aria-describedby={`${id}-description`}
    onCancel={dismiss} onKeyDown={event => { if (event.key === 'Escape') dismiss(event); }}>
    <h2 id={`${id}-title`}>{title}</h2>
    <p id={`${id}-description`}>{children}</p>
    <div className="confirmation-actions">
      {option}
      <button ref={cancelButton} type="button" className="btn-secondary" disabled={busy} onClick={cancel}>취소</button>
      <button type="button" className={confirmClass} disabled={busy} onClick={confirm}>
        {busy ? pendingLabel : confirmLabel}
      </button>
    </div>
  </dialog>;
}
