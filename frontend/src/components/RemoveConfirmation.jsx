import ConfirmationDialog from './ConfirmationDialog.jsx';

export default function RemoveConfirmation({ book, busy, cancel, confirm }) {
  return <ConfirmationDialog className="remove-dialog" title="책장에서 제거할까요?" cancel={cancel} confirm={confirm}
    busy={busy} pendingLabel="제거 중…" confirmLabel="책장에서 제거" confirmClass="btn-danger remove-confirm">
    <strong>{book.title}</strong>을 내 책장에서 제거하면 읽은 페이지가 초기화됩니다. 남긴 한줄평은 유지됩니다.
  </ConfirmationDialog>;
}
