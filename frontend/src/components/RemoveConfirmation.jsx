import ConfirmationDialog from './ConfirmationDialog.jsx';

export default function RemoveConfirmation({ book, busy, cancel, confirm }) {
  return <ConfirmationDialog className="remove-dialog" title="책장에서 제거할까요?" cancel={cancel} confirm={confirm}
    busy={busy} pendingLabel="제거 중…" confirmLabel="책장에서 제거" confirmClass="btn-danger remove-confirm">
    <strong>{book.title}</strong>을 내 책장에서 제거합니다. 작성한 감상 기록은 유지됩니다.
  </ConfirmationDialog>;
}
