import { useEffect, useRef } from 'react';

export default function RemoveConfirmation({ book, busy, cancel, confirm }) {
  const dialog = useRef(null);
  const cancelButton = useRef(null);
  useEffect(() => {
    const previous = document.activeElement;
    const element = dialog.current;
    if (element.showModal) element.showModal();
    else element.setAttribute('open', ''); // jsdom accessibility fallback; browsers use the modal top layer.
    cancelButton.current.focus();
    return () => {
      element.close?.();
      if (previous?.isConnected) previous.focus();
    };
  }, []);
  return <dialog ref={dialog} className="remove-dialog" aria-labelledby="remove-title" aria-describedby="remove-description" onCancel={event => { event.preventDefault(); if (!busy) cancel(); }} onKeyDown={event => {
    if (event.key === 'Escape') { event.preventDefault(); if (!busy) cancel(); }
  }}><h2 id="remove-title">책장에서 제거할까요?</h2><p id="remove-description"><strong>{book.title}</strong>을 내 책장에서 제거합니다. 작성한 감상 기록은 유지됩니다.</p><div className="remove-controls"><button ref={cancelButton} className="btn-secondary" disabled={busy} onClick={cancel}>취소</button><button className="btn-danger remove-confirm" disabled={busy} onClick={confirm}>{busy ? '제거 중…' : '책장에서 제거'}</button></div></dialog>;
}
