import { useEffect, useId, useRef } from 'react';

export function DeleteConfirmation({ title, children, cancel, confirm }) {
  return <ConfirmationDialog className="remove-dialog" title={title} cancel={cancel} confirm={confirm}
    confirmLabel="삭제" confirmClass="btn-danger remove-confirm">{children}</ConfirmationDialog>;
}

export default function ConfirmationDialog({
  title, children, option, cancel, confirm, confirmLabel, busy = false, pendingLabel, className = '', confirmClass = 'btn-primary', hideCancel = false,
}) {
  const id = useId();
  const dialog = useRef(null);
  const cancelButton = useRef(null);
  const confirmButton = useRef(null);

  useEffect(() => {
    const previous = document.activeElement;
    const element = dialog.current;
    if (element.showModal) element.showModal();
    else element.setAttribute('open', '');
    (cancelButton.current ?? confirmButton.current)?.focus();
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
      {!hideCancel && <button ref={cancelButton} type="button" className="btn-secondary" disabled={busy} onClick={cancel}>취소</button>}
      <button ref={confirmButton} type="button" className={confirmClass} disabled={busy} onClick={confirm}>
        {busy ? pendingLabel : confirmLabel}
      </button>
    </div>
  </dialog>;
}
